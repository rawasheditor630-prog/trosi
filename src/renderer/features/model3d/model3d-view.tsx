import { useEffect, useRef, useState, type PointerEvent } from 'react';
import * as THREE from 'three';
import { Box, Play, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n/use-i18n';
import { useAppStore } from '../../state/use-app-store';
import {
  Button,
  FieldLabel,
  Panel,
  SelectField,
  StatusBanner,
  SwitchField,
} from '../../components/ui/primitives';
import { applyWireframe, disposeObject3D, loadModelObject } from './model-loader';

export function Model3dView() {
  const { t } = useI18n();
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const meshRef = useRef<THREE.Object3D | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const wireframeRef = useRef(false);
  const renderFnRef = useRef<(() => void) | null>(null);
  const dragStateRef = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  const [inputFiles, setInputFiles] = useState<string[]>([]);
  const [targetFormat, setTargetFormat] = useState<'glb' | 'obj' | 'stl' | 'ply'>('glb');
  const [wireframe, setWireframe] = useState(false);
  const [includeCompanions, setIncludeCompanions] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // On-demand Three.js WebGL preview (zero continuous RAF burn on CPU/software WebGL)
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }

    const width = Math.max(320, host.clientWidth);
    const height = Math.max(240, host.clientHeight);
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    host.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(2.4, 1.9, 3.0);
    camera.lookAt(0, 0, 0);

    scene.add(new THREE.AmbientLight(0xffffff, 0.75));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
    keyLight.position.set(4, 6, 4);
    scene.add(keyLight);

    const grid = new THREE.GridHelper(6, 12, 0x888890, 0xc8c8ce);
    grid.position.y = -0.8;
    scene.add(grid);

    const geometry = new THREE.BoxGeometry(1.4, 1.4, 1.4);
    const material = new THREE.MeshStandardMaterial({
      color: 0x0071e3,
      roughness: 0.45,
      metalness: 0.1,
      wireframe: false,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.rotation.set(0.35, 0.55, 0);
    scene.add(mesh);
    sceneRef.current = scene;
    meshRef.current = mesh;

    const renderOnce = () => {
      renderer?.render(scene, camera);
    };
    renderFnRef.current = renderOnce;
    renderOnce();

    const resizeObserver = new ResizeObserver(() => {
      if (!host || !renderer) return;
      const w = Math.max(240, host.clientWidth);
      const h = Math.max(200, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderOnce();
    });
    resizeObserver.observe(host);

    return () => {
      resizeObserver.disconnect();
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
      renderFnRef.current = null;
      meshRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    wireframeRef.current = wireframe;
    if (meshRef.current) applyWireframe(meshRef.current, wireframe);
    renderFnRef.current?.();
  }, [wireframe]);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    dragStateRef.current = { active: true, x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || !meshRef.current) return;
    const dx = e.clientX - dragStateRef.current.x;
    const dy = e.clientY - dragStateRef.current.y;
    dragStateRef.current.x = e.clientX;
    dragStateRef.current.y = e.clientY;
    meshRef.current.rotation.y += dx * 0.01;
    meshRef.current.rotation.x += dy * 0.01;
    renderFnRef.current?.();
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const handleResetCamera = () => {
    if (!meshRef.current) return;
    meshRef.current.rotation.set(0.35, 0.55, 0);
    renderFnRef.current?.();
  };

  const handlePick3d = async () => {
    const paths = await window.converterApi?.pickPath({
      mode: 'files',
      multiple: true,
      filters: [
        {
          name: '3D Models',
          extensions: ['fbx', 'obj', 'stl', 'ply', '3ds', 'dae', 'glb', 'gltf', '3mf', 'mtl'],
        },
      ],
    });
    if (paths && paths.length > 0) {
      setInputFiles(paths);
      setStatusMsg(null);
      setErrorMsg(null);
    }
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'model3d') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    const models = paths.filter((p) =>
      ['.fbx', '.obj', '.stl', '.ply', '.3ds', '.dae', '.glb', '.gltf', '.3mf', '.mtl'].some(
        (ext) => p.toLowerCase().endsWith(ext)
      )
    );
    if (models.length > 0) {
      setInputFiles(models);
      setStatusMsg(null);
      setErrorMsg(null);
    }
  }, [sectionDrop, clearSectionDrop]);

  useEffect(() => {
    let cancelled = false;
    const mainModel = inputFiles.find((p) => !p.toLowerCase().endsWith('.mtl'));
    const readBinaryFile = window.converterApi?.readBinaryFile;
    if (!mainModel || !readBinaryFile) return;

    void (async () => {
      try {
        const { base64 } = await readBinaryFile({ filePath: mainModel });
        if (cancelled) return;
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const model = await loadModelObject(mainModel, bytes.buffer as ArrayBuffer);
        const scene = sceneRef.current;
        if (!model || cancelled || !scene || !meshRef.current) return;
        scene.remove(meshRef.current);
        disposeObject3D(meshRef.current);
        scene.add(model);
        applyWireframe(model, wireframeRef.current);
        meshRef.current = model;
        renderFnRef.current?.();
      } catch {
        // Keep the placeholder cube when the model cannot be previewed.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [inputFiles]);

  const handleConvert = async () => {
    const api = window.converterApi;
    if (!api || inputFiles.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const outDir = dirs[0];
    if (!outDir) return;

    const mainModel =
      inputFiles.find((p) => !p.toLowerCase().endsWith('.mtl')) ?? inputFiles[0] ?? '';
    const companions = inputFiles.filter((p) => p !== mainModel);

    const report = await api.startBatch({
      items: [
        {
          inputPath: mainModel,
          additionalInputPaths: companions,
          targetFormat,
          converterId: 'model3d-assimp',
          options: { includeCompanions },
        },
      ],
      outputDir: outDir,
    });
    const first = report.items[0];
    if (first?.status === 'success') {
      setStatusMsg(first.outputPaths.join(', '));
    } else if (first?.errorMessage) {
      setErrorMsg(first.errorMessage);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--color-text)]">
              {t('model3d.title')}
            </h2>
            <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">
              {t('model3d.subtitle')}
            </p>
          </div>
          <Button variant="primary" onClick={handlePick3d}>
            <Box className="w-4 h-4" />
            <span>{t('actions.addFiles')}</span>
          </Button>
        </div>

        <StatusBanner tone="warning">{t('model3d.warning')}</StatusBanner>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel className="lg:col-span-2 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-[var(--color-text)]">
              {t('model3d.previewTitle')}
            </span>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => setWireframe((w) => !w)}>
                <span>{t('model3d.wireframe')}</span>
              </Button>
              <Button size="sm" variant="secondary" onClick={handleResetCamera}>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('model3d.resetCamera')}</span>
              </Button>
            </div>
          </div>

          <div
            ref={canvasHostRef}
            data-testid="model3d-viewport"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="h-80 w-full rounded-[var(--radius-control)] border border-[var(--color-border)] bg-[var(--color-background)] overflow-hidden cursor-grab active:cursor-grabbing"
          />
        </Panel>

        <Panel className="p-4 space-y-4">
          <div>
            <FieldLabel>{t('convert.targetFormat')}</FieldLabel>
            <SelectField
              ariaLabel={t('convert.targetFormat')}
              value={targetFormat}
              onValueChange={(v) => setTargetFormat(v as 'glb' | 'obj' | 'stl' | 'ply')}
              options={[
                { value: 'glb', label: 'GLB (glTF 2.0)' },
                { value: 'obj', label: 'OBJ' },
                { value: 'stl', label: 'STL' },
                { value: 'ply', label: 'PLY' },
              ]}
            />
          </div>

          <SwitchField
            id="model3d-companions"
            label={t('options.includeCompanions')}
            checked={includeCompanions}
            onCheckedChange={setIncludeCompanions}
          />

          <Button
            variant="primary"
            className="w-full"
            disabled={inputFiles.length === 0}
            onClick={handleConvert}
          >
            <Play className="w-4 h-4" />
            <span>{t('actions.startConversion')}</span>
          </Button>

          {statusMsg ? <StatusBanner tone="success">{statusMsg}</StatusBanner> : null}
          {errorMsg ? <StatusBanner tone="error">{errorMsg}</StatusBanner> : null}
        </Panel>
      </div>
    </div>
  );
}
