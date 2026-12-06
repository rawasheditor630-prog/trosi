import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const externalDeps = [
  'sharp',
  'onnxruntime-node',
  '@neplex/vectorizer',
  'assimpjs',
  'pdfjs-dist',
  'xlsx',
  'chokidar',
  'electron-updater',
  'fonteditor-core',
  'wawoff2',
  'yazl',
  'yauzl',
  'bmp-js',
  'png-to-ico',
  'mammoth',
  'pdf-lib',
];

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@converters': resolve('src/converters'),
      },
    },
    build: {
      outDir: 'out/main',
      rollupOptions: {
        input: {
          index: resolve('src/main/index.ts'),
          'worker-runner': resolve('src/workers/conversion-worker.ts'),
        },
        external: externalDeps,
      },
    },
  },
  preload: {
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
      },
    },
    build: {
      outDir: 'out/preload',
      // The sandboxed preload loader can only require `electron`; every
      // other dependency (e.g. zod via @shared/ipc-schemas) must be bundled
      // into the single preload file instead of left as an external require.
      externalizeDeps: false,
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve('src/preload/index.ts'),
        },
        // Sandboxed preload scripts must be CommonJS: Electron's sandbox
        // loader cannot execute ESM `import` statements, which would leave
        // window.converterApi undefined and every renderer action a no-op.
        output: {
          format: 'cjs',
        },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@renderer': resolve('src/renderer'),
      },
    },
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve('out/renderer'),
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
        },
      },
    },
  },
});
