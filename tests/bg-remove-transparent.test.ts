import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { backgroundRemoveConverter } from '../src/converters/background/bg-remove-converter';

const modelPath = path.join(
  import.meta.dirname,
  '..',
  'resources',
  'components',
  'birefnet',
  'birefnet-lite.onnx'
);
const hasModel = fs.existsSync(modelPath);

describe('background removal end-to-end alpha compositing', () => {
  it.skipIf(!hasModel)(
    'keeps the foreground opaque and the corners transparent (mask channel stride)',
    async () => {
      const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'trosi-bg-test-'));
      try {
        // White canvas with a solid black rectangle in the center (logo-like).
        const size = 256;
        const rgba = Buffer.alloc(size * size * 4, 255);
        for (let y = 96; y < 160; y += 1) {
          for (let x = 96; x < 160; x += 1) {
            const idx = (y * size + x) * 4;
            rgba[idx] = 0;
            rgba[idx + 1] = 0;
            rgba[idx + 2] = 0;
            rgba[idx + 3] = 255;
          }
        }
        const inputPath = path.join(workDir, 'input.png');
        await sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
          .png()
          .toFile(inputPath);
        const outputDir = path.join(workDir, 'out');

        const ctx = {
          inputPath,
          outputDir,
          targetFormat: 'png',
          options: { backgroundMode: 'transparent' },
          resolveComponentPath: () => modelPath,
          onProgress: undefined,
          signal: undefined,
        } as unknown as Parameters<typeof backgroundRemoveConverter.convert>[0];

        const result = await backgroundRemoveConverter.convert(ctx);
        expect(result.outputPaths).toHaveLength(1);

        const decoded = await sharp(result.outputPaths[0] as string)
          .raw()
          .toBuffer({ resolveWithObject: true });
        const { width, channels } = decoded.info;
        const alphaAt = (x: number, y: number) =>
          decoded.data[(y * width + x) * channels + (channels - 1)] ?? 0;

        // Regression: the resized mask comes back with 3 channels from sharp;
        // reading it as 1 channel sampled only the top third (all background)
        // and produced a fully transparent file.
        expect(alphaAt(128, 128)).toBeGreaterThan(200);
        expect(alphaAt(8, 8)).toBeLessThan(50);
      } finally {
        await fsp.rm(workDir, { recursive: true, force: true });
      }
    },
    240_000
  );
});
