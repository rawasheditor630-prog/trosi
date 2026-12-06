import { existsSync } from 'node:fs';
import path from 'node:path';

const PRELOAD_CANDIDATES = ['index.cjs', 'index.js', 'index.mjs'] as const;

/**
 * Resolves the built preload script located next to the main-process output.
 * Two failure modes must be avoided: pointing Electron at a file that does
 * not exist (electron-vite emits `.mjs` for ESM projects by default), and
 * pointing it at an ESM preload, which the sandboxed preload loader cannot
 * execute ("Cannot use import statement outside a module"). Both leave
 * `window.converterApi` undefined and every renderer action a no-op.
 * electron.vite.config.ts therefore forces CommonJS preload output; this
 * resolver prefers CJS candidates so a stale `.mjs` build output can never
 * shadow the loadable one, and falls back to `index.cjs` when no build
 * output is present (e.g. unit tests).
 */
export function resolvePreloadPath(mainDir: string): string {
  const preloadDir = path.join(mainDir, '..', 'preload');
  for (const candidate of PRELOAD_CANDIDATES) {
    const candidatePath = path.join(preloadDir, candidate);
    if (existsSync(candidatePath)) {
      return candidatePath;
    }
  }
  return path.join(preloadDir, PRELOAD_CANDIDATES[0]);
}
