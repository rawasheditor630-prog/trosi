import fs from 'node:fs/promises';
import path from 'node:path';
import assimpjs from 'assimpjs';
import * as THREE from 'three';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const INPUT_3D = ['fbx', 'obj', 'stl', 'ply', '3ds', 'dae', 'glb', 'gltf', '3mf'];
const OUTPUT_3D = ['glb', 'obj', 'stl', 'ply'];

interface AssimpInstance {
  FileList: new () => { AddFile: (name: string, content: Uint8Array) => void };
  ConvertFileList: (
    fileList: unknown,
    format: string
  ) => {
    IsSuccess: () => boolean;
    GetErrorCode: () => string;
    FileCount: () => number;
    GetFile: (index: number) => { GetPath: () => string; GetContent: () => Uint8Array };
  };
}

interface AssJsonMesh {
  name?: string;
  vertices?: number[];
  normals?: number[];
  texturecoords?: number[][];
  faces?: number[][];
}

interface AssJsonNode {
  name?: string;
  transformation?: number[];
  meshes?: number[];
  children?: AssJsonNode[];
}

interface AssJsonScene {
  rootnode?: AssJsonNode;
  meshes?: AssJsonMesh[];
}

let assimpPromise: Promise<AssimpInstance> | null = null;

async function getAssimp(): Promise<AssimpInstance> {
  if (!assimpPromise) {
    assimpPromise = assimpjs() as Promise<AssimpInstance>;
  }
  return assimpPromise;
}

/**
 * Automatically collects companion files (.mtl and local textures) alongside
 * .obj inputs so materials transfer into the internal GLB when present.
 */
async function collectCompanionFiles(inputPath: string, extraPaths: string[]): Promise<string[]> {
  const files = new Set<string>([inputPath, ...extraPaths]);
  const dir = path.dirname(inputPath);
  const ext = path.extname(inputPath).toLowerCase();
  const baseName = path.parse(inputPath).name;

  if (ext === '.obj') {
    const mtlPath = path.join(dir, `${baseName}.mtl`);
    try {
      await fs.access(toLongSafePath(mtlPath));
      files.add(mtlPath);
      const mtlText = await fs.readFile(toLongSafePath(mtlPath), 'utf8');
      for (const line of mtlText.split(/\r?\n/)) {
        const match = /^\s*map_\w+\s+(.+)$/i.exec(line);
        if (match?.[1]) {
          const texCandidate = path.join(dir, match[1].trim());
          try {
            await fs.access(toLongSafePath(texCandidate));
            files.add(texCandidate);
          } catch {
            // Skip missing texture reference without crashing conversion
          }
        }
      }
    } catch {
      // No companion .mtl present
    }
  }
  return Array.from(files);
}

function buildGeometryFromAssJson(mesh: AssJsonMesh): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const vertices = mesh.vertices ?? [];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));

  if (mesh.normals && mesh.normals.length === vertices.length) {
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
  }

  const uvChannel = mesh.texturecoords?.[0];
  if (uvChannel && uvChannel.length > 0) {
    const stride = uvChannel.length === (vertices.length / 3) * 2 ? 2 : 3;
    const uvs: number[] = [];
    for (let i = 0; i + 1 < uvChannel.length; i += stride) {
      uvs.push(uvChannel[i] ?? 0, uvChannel[i + 1] ?? 0);
    }
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }

  if (mesh.faces && mesh.faces.length > 0) {
    const indices: number[] = [];
    for (const face of mesh.faces) {
      if (face.length === 3) {
        indices.push(face[0]!, face[1]!, face[2]!);
      } else if (face.length > 3) {
        // Fan triangulation for quads / n-gons
        for (let i = 1; i + 1 < face.length; i += 1) {
          indices.push(face[0]!, face[i]!, face[i + 1]!);
        }
      }
    }
    if (indices.length > 0) {
      geometry.setIndex(indices);
    }
  }

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  return geometry;
}

function buildThreeGroupFromAssJson(scene: AssJsonScene): THREE.Group {
  const rootGroup = new THREE.Group();
  const meshes = scene.meshes ?? [];
  const defaultMaterial = new THREE.MeshStandardMaterial({ color: 0xcccccc });

  const visitNode = (node: AssJsonNode, parent: THREE.Object3D): void => {
    const group = new THREE.Group();
    group.name = node.name ?? '';

    if (node.transformation && node.transformation.length === 16) {
      // Assimp matrices are row-major; Matrix4.set accepts row-major order directly
      const m = new THREE.Matrix4();
      const t = node.transformation;
      m.set(
        t[0]!, t[1]!, t[2]!, t[3]!,
        t[4]!, t[5]!, t[6]!, t[7]!,
        t[8]!, t[9]!, t[10]!, t[11]!,
        t[12]!, t[13]!, t[14]!, t[15]!
      );
      group.applyMatrix4(m);
    }

    for (const meshIndex of node.meshes ?? []) {
      const assMesh = meshes[meshIndex];
      if (!assMesh) continue;
      const geometry = buildGeometryFromAssJson(assMesh);
      const threeMesh = new THREE.Mesh(geometry, defaultMaterial);
      threeMesh.name = assMesh.name ?? `mesh_${meshIndex}`;
      group.add(threeMesh);
    }

    for (const child of node.children ?? []) {
      visitNode(child, group);
    }
    parent.add(group);
  };

  if (scene.rootnode) {
    visitNode(scene.rootnode, rootGroup);
  } else {
    for (let i = 0; i < meshes.length; i += 1) {
      const geometry = buildGeometryFromAssJson(meshes[i]!);
      rootGroup.add(new THREE.Mesh(geometry, defaultMaterial));
    }
  }

  rootGroup.updateMatrixWorld(true);
  return rootGroup;
}

interface FlatMesh {
  name: string;
  positions: number[];
  normals: number[];
  indices: number[];
}

function collectFlatMeshes(group: THREE.Group): FlatMesh[] {
  const meshes: FlatMesh[] = [];
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geometry = obj.geometry.clone().applyMatrix4(obj.matrixWorld);
    const positionAttr = geometry.getAttribute('position');
    if (!positionAttr) return;
    const normalAttr = geometry.getAttribute('normal');
    const positions = Array.from(positionAttr.array as ArrayLike<number>);
    const normals = normalAttr ? Array.from(normalAttr.array as ArrayLike<number>) : [];
    const index = geometry.getIndex();
    const indices = index
      ? Array.from(index.array as ArrayLike<number>)
      : positions.map((_, i) => Math.floor(i / 3));
    meshes.push({ name: obj.name || 'mesh', positions, normals, indices });
  });
  return meshes;
}

function faceNormal(mesh: FlatMesh, a: number, b: number, c: number): [number, number, number] {
  const p = (i: number): [number, number, number] => [
    mesh.positions[i * 3] ?? 0,
    mesh.positions[i * 3 + 1] ?? 0,
    mesh.positions[i * 3 + 2] ?? 0,
  ];
  const [ax, ay, az] = p(a);
  const [bx, by, bz] = p(b);
  const [cx, cy, cz] = p(c);
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const vx = cx - ax;
  const vy = cy - ay;
  const vz = cz - az;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function exportThreeGroup(group: THREE.Group, target: string): Buffer {
  const meshes = collectFlatMeshes(group);
  if (target === 'obj') {
    const lines: string[] = ['# Trosi OBJ export'];
    let vertexOffset = 1;
    let normalOffset = 1;
    for (const mesh of meshes) {
      lines.push(`o ${mesh.name.replace(/\s+/g, '_')}`);
      const vertexCount = Math.floor(mesh.positions.length / 3);
      for (let i = 0; i < vertexCount; i += 1) {
        lines.push(
          `v ${(mesh.positions[i * 3] ?? 0).toFixed(6)} ${(mesh.positions[i * 3 + 1] ?? 0).toFixed(6)} ${(mesh.positions[i * 3 + 2] ?? 0).toFixed(6)}`
        );
      }
      const hasNormals = mesh.normals.length >= vertexCount * 3;
      if (hasNormals) {
        for (let i = 0; i < vertexCount; i += 1) {
          lines.push(
            `vn ${(mesh.normals[i * 3] ?? 0).toFixed(6)} ${(mesh.normals[i * 3 + 1] ?? 0).toFixed(6)} ${(mesh.normals[i * 3 + 2] ?? 0).toFixed(6)}`
          );
        }
      }
      for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
        const a = (mesh.indices[i] ?? 0) + vertexOffset;
        const b = (mesh.indices[i + 1] ?? 0) + vertexOffset;
        const c = (mesh.indices[i + 2] ?? 0) + vertexOffset;
        lines.push(
          hasNormals
            ? `f ${a}//${a - vertexOffset + normalOffset} ${b}//${b - vertexOffset + normalOffset} ${c}//${c - vertexOffset + normalOffset}`
            : `f ${a} ${b} ${c}`
        );
      }
      vertexOffset += vertexCount;
      if (hasNormals) normalOffset += vertexCount;
    }
    return Buffer.from(lines.join('\n'), 'utf8');
  }

  const triangles: Array<{ normal: [number, number, number]; points: number[][] }> = [];
  for (const mesh of meshes) {
    for (let i = 0; i + 2 < mesh.indices.length; i += 3) {
      const a = mesh.indices[i] ?? 0;
      const b = mesh.indices[i + 1] ?? 0;
      const c = mesh.indices[i + 2] ?? 0;
      const point = (index: number) => [
        mesh.positions[index * 3] ?? 0,
        mesh.positions[index * 3 + 1] ?? 0,
        mesh.positions[index * 3 + 2] ?? 0,
      ];
      triangles.push({ normal: faceNormal(mesh, a, b, c), points: [point(a), point(b), point(c)] });
    }
  }

  if (target === 'stl') {
    const buffer = Buffer.alloc(84 + triangles.length * 50);
    buffer.write('Trosi binary STL', 0, 'ascii');
    buffer.writeUInt32LE(triangles.length, 80);
    triangles.forEach((tri, i) => {
      const offset = 84 + i * 50;
      buffer.writeFloatLE(tri.normal[0], offset);
      buffer.writeFloatLE(tri.normal[1], offset + 4);
      buffer.writeFloatLE(tri.normal[2], offset + 8);
      tri.points.flat().forEach((value, j) => {
        buffer.writeFloatLE(value, offset + 12 + j * 4);
      });
      buffer.writeUInt16LE(0, offset + 48);
    });
    return buffer;
  }

  if (target === 'ply') {
    const vertexCount = triangles.length * 3;
    const header = [
      'ply',
      'format binary_little_endian 1.0',
      `element vertex ${vertexCount}`,
      'property float x',
      'property float y',
      'property float z',
      'property float nx',
      'property float ny',
      'property float nz',
      `element face ${triangles.length}`,
      'property list uchar int vertex_indices',
      'end_header',
      '',
    ].join('\n');
    const parts: Buffer[] = [Buffer.from(header, 'ascii')];
    for (const tri of triangles) {
      for (const point of tri.points) {
        const vertex = Buffer.alloc(24);
        vertex.writeFloatLE(point[0] ?? 0, 0);
        vertex.writeFloatLE(point[1] ?? 0, 4);
        vertex.writeFloatLE(point[2] ?? 0, 8);
        vertex.writeFloatLE(tri.normal[0], 12);
        vertex.writeFloatLE(tri.normal[1], 16);
        vertex.writeFloatLE(tri.normal[2], 20);
        parts.push(vertex);
      }
    }
    for (let i = 0; i < triangles.length; i += 1) {
      const face = Buffer.alloc(13);
      face.writeUInt8(3, 0);
      face.writeInt32LE(i * 3, 1);
      face.writeInt32LE(i * 3 + 1, 5);
      face.writeInt32LE(i * 3 + 2, 9);
      parts.push(face);
    }
    return Buffer.concat(parts);
  }

  throw new Error(`Unsupported 3D export format: ${target}`);
}

export const model3dConverter: ConverterManifest = {
  id: 'model3d-assimp',
  category: 'model3d',
  labelKey: 'converters.model3d',
  inputs: INPUT_3D,
  outputs: OUTPUT_3D,
  concurrencyClass: 'heavy',
  warningKey: 'warnings.model3dMaterials',
  options: [
    {
      key: 'includeCompanions',
      labelKey: 'options.includeCompanions',
      type: 'boolean',
      defaultValue: true,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(15);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const ajs = await getAssimp();
    const includeCompanions = ctx.options.includeCompanions !== false;
    const allInputs = includeCompanions
      ? await collectCompanionFiles(ctx.inputPath, ctx.additionalInputPaths ?? [])
      : [ctx.inputPath];

    const fileList = new ajs.FileList();
    for (const filePath of allInputs) {
      const content = new Uint8Array(await fs.readFile(toLongSafePath(filePath)));
      fileList.AddFile(path.basename(filePath), content);
    }

    const baseName = path.parse(ctx.inputPath).name;
    const target = ctx.targetFormat.toLowerCase();
    ctx.onProgress?.(45);

    if (target === 'glb') {
      const glbResult = ajs.ConvertFileList(fileList, 'glb2');
      if (!glbResult.IsSuccess() || glbResult.FileCount() === 0) {
        throw new Error(`3D import/GLB export failed: ${glbResult.GetErrorCode()}`);
      }
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'glb');
      await fs.writeFile(toLongSafePath(outPath), glbResult.GetFile(0).GetContent());
      ctx.onProgress?.(100);
      return {
        outputPaths: [outPath],
        warnings: ['warnings.model3dMaterials'],
      };
    }

    const jsonResult = ajs.ConvertFileList(fileList, 'assjson');
    if (!jsonResult.IsSuccess() || jsonResult.FileCount() === 0) {
      throw new Error(`3D import failed: ${jsonResult.GetErrorCode()}`);
    }

    const sceneText = new TextDecoder().decode(jsonResult.GetFile(0).GetContent());
    const assScene = JSON.parse(sceneText) as AssJsonScene;
    const group = buildThreeGroupFromAssJson(assScene);

    ctx.onProgress?.(80);
    const outBuffer = exportThreeGroup(group, target);
    const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    await fs.writeFile(toLongSafePath(outPath), outBuffer);

    ctx.onProgress?.(100);
    return {
      outputPaths: [outPath],
      warnings: ['warnings.model3dMaterials'],
    };
  },
};
