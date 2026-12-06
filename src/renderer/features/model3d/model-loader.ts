import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const PREVIEW_COLOR = 0x0071e3;

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry?.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (!material) continue;
        const withMap = material as THREE.MeshStandardMaterial;
        withMap.map?.dispose();
        material.dispose();
      }
    }
  });
}

export function applyWireframe(root: THREE.Object3D, enabled: boolean): void {
  root.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) {
        if (material && 'wireframe' in material) {
          (material as THREE.MeshBasicMaterial).wireframe = enabled;
        }
      }
    }
  });
}

function frameObject(object: THREE.Object3D, targetSize = 2.2): THREE.Group {
  const group = new THREE.Group();
  group.add(object);

  const initialBox = new THREE.Box3().setFromObject(group);
  const size = initialBox.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  group.scale.setScalar(targetSize / maxDim);
  group.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(group);
  const center = scaledBox.getCenter(new THREE.Vector3());
  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y -= scaledBox.min.y;
  group.position.y -= 0.8;
  return group;
}

/**
 * Loads a previewable 3D model (GLB/glTF/OBJ/STL/PLY) from raw bytes and
 * frames it inside a unit group. Returns null for unsupported formats or
 * parse failures; callers keep their placeholder then.
 */
export async function loadModelObject(
  filePath: string,
  data: ArrayBuffer
): Promise<THREE.Object3D | null> {
  const extension = filePath.toLowerCase().split('.').pop() ?? '';
  try {
    if (extension === 'glb' || extension === 'gltf') {
      const gltf = await new GLTFLoader().parseAsync(data, '');
      return frameObject(gltf.scene);
    }
    if (extension === 'obj') {
      const text = new TextDecoder().decode(data);
      const object = new OBJLoader().parse(text);
      const material = new THREE.MeshStandardMaterial({
        color: PREVIEW_COLOR,
        roughness: 0.5,
        metalness: 0.1,
      });
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) child.material = material;
      });
      return frameObject(object);
    }
    if (extension === 'stl') {
      const geometry = new STLLoader().parse(data);
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: PREVIEW_COLOR,
          roughness: 0.45,
          metalness: 0.1,
        })
      );
      return frameObject(mesh);
    }
    if (extension === 'ply') {
      const geometry = new PLYLoader().parse(data);
      const hasColor = Boolean(geometry.getAttribute('color'));
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({
          vertexColors: hasColor,
          color: hasColor ? 0xffffff : PREVIEW_COLOR,
          roughness: 0.5,
          metalness: 0.1,
        })
      );
      return frameObject(mesh);
    }
  } catch {
    return null;
  }
  return null;
}
