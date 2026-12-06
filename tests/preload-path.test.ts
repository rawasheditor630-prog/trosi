import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePreloadPath } from '../src/main/windows/preload-path';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeLayout(preloadFiles: string[]): { mainDir: string; preloadDir: string } {
  const root = mkdtempSync(path.join(os.tmpdir(), 'converter-preload-'));
  tempDirs.push(root);
  const mainDir = path.join(root, 'main');
  const preloadDir = path.join(root, 'preload');
  mkdirSync(mainDir, { recursive: true });
  mkdirSync(preloadDir, { recursive: true });
  for (const file of preloadFiles) {
    writeFileSync(path.join(preloadDir, file), '// fake preload build output');
  }
  return { mainDir, preloadDir };
}

describe('resolvePreloadPath', () => {
  it('resolves the CommonJS preload emitted by electron-vite (index.cjs)', () => {
    const { mainDir, preloadDir } = makeLayout(['index.cjs']);
    expect(resolvePreloadPath(mainDir)).toBe(path.join(preloadDir, 'index.cjs'));
  });

  it('prefers CommonJS outputs over a stale ESM build (index.mjs)', () => {
    const { mainDir, preloadDir } = makeLayout(['index.js', 'index.mjs']);
    expect(resolvePreloadPath(mainDir)).toBe(path.join(preloadDir, 'index.js'));
  });

  it('prefers index.cjs over index.js when both exist', () => {
    const { mainDir, preloadDir } = makeLayout(['index.js', 'index.cjs']);
    expect(resolvePreloadPath(mainDir)).toBe(path.join(preloadDir, 'index.cjs'));
  });

  it('falls back to index.mjs only when it is the only preload output', () => {
    const { mainDir, preloadDir } = makeLayout(['index.mjs']);
    expect(resolvePreloadPath(mainDir)).toBe(path.join(preloadDir, 'index.mjs'));
  });

  it('defaults to index.cjs when no build output exists yet', () => {
    const { mainDir, preloadDir } = makeLayout([]);
    expect(resolvePreloadPath(mainDir)).toBe(path.join(preloadDir, 'index.cjs'));
  });

  // Regression guards for the dead-buttons bug: the path Electron loads must
  // be a file that actually exists in the real build output, and that file
  // must be loadable by the sandboxed preload loader (no ESM imports).
  const projectRoot = process.cwd();
  const builtMainDir = path.join(projectRoot, 'out', 'main');
  it.skipIf(!existsSync(builtMainDir))(
    'points at an existing, sandbox-loadable file in the real build output',
    () => {
      const resolved = resolvePreloadPath(builtMainDir);
      expect(existsSync(resolved)).toBe(true);
      expect(['index.cjs', 'index.js']).toContain(path.basename(resolved));
      const content = readFileSync(resolved, 'utf8');
      expect(content).not.toMatch(/^\s*import\s/m);
    }
  );
});
