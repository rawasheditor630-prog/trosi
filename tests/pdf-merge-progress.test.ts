import { readFile } from 'node:fs/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { mergeImagesToPdf } from '../src/converters/pdf/images-to-pdf';

describe('mergeImagesToPdf progress reporting', () => {
  let outDir = '';

  afterAll(async () => {
    if (outDir) {
      await fs.promises.rm(outDir, { recursive: true, force: true });
    }
  });

  it('reports monotonic progress ending at 100 and writes a valid PDF', async () => {
    outDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'converter-merge-progress-'));
    const fixturesDir = path.join(import.meta.dirname, 'fixtures');
    const imagePaths = [
      path.join(fixturesDir, 'sample.png'),
      path.join(fixturesDir, 'sample.jpg'),
    ];

    const percents: number[] = [];
    const outputs = await mergeImagesToPdf({
      imagePaths,
      outputDir: outDir,
      outputFileName: 'progress-test.pdf',
      mode: 'single-pdf',
      pageSize: 'A4',
      marginMm: 10,
      preserveProvidedOrder: true,
      onProgress: (percent) => percents.push(percent),
    });

    expect(outputs).toHaveLength(1);
    expect(percents.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < percents.length; i += 1) {
      expect(percents[i]).toBeGreaterThanOrEqual(percents[i - 1] ?? 0);
    }
    expect(percents[percents.length - 1]).toBe(100);
    expect(percents.every((p) => p >= 0 && p <= 100)).toBe(true);

    const header = await readFile(outputs[0] as string, 'utf8').then((c) => c.slice(0, 4));
    expect(header).toBe('%PDF');
  });
});
