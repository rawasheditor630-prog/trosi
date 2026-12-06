import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { imagesToVideoConverter } from '../src/converters/media/images-to-video-converter';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
} from '../src/shared/ffmpeg-process';

const ffmpegPath = path.join(
  import.meta.dirname,
  '..',
  'resources',
  'components',
  'ffmpeg',
  'ffmpeg.exe'
);
const hasFfmpeg = fs.existsSync(ffmpegPath);

describe('images-to-video converter', () => {
  it.skipIf(!hasFfmpeg)(
    'builds an MP4 slideshow honoring fps and seconds per image',
    async () => {
      const workDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'trosi-slideshow-test-'));
      try {
        const colors: Array<[number, number, number]> = [
          [220, 40, 40],
          [40, 180, 60],
          [40, 80, 220],
        ];
        const imagePaths: string[] = [];
        for (let i = 0; i < colors.length; i += 1) {
          const [r, g, b] = colors[i] ?? [0, 0, 0];
          const filePath = path.join(workDir, `slide-${i}.png`);
          await sharp({
            create: { width: 128, height: 96, channels: 4, background: { r, g, b, alpha: 1 } },
          })
            .png()
            .toFile(filePath);
          imagePaths.push(filePath);
        }

        const outputDir = path.join(workDir, 'out');
        const ctx = {
          inputPath: imagePaths[0] ?? '',
          additionalInputPaths: imagePaths.slice(1),
          outputDir,
          targetFormat: 'mp4',
          options: { fps: 5, secondsPerImage: 1, bitrateKbps: 2000 },
          resolveComponentPath: () => ffmpegPath,
          onProgress: undefined,
          signal: undefined,
        } as unknown as Parameters<typeof imagesToVideoConverter.convert>[0];

        const result = await imagesToVideoConverter.convert(ctx);
        expect(result.outputPaths).toHaveLength(1);

        const outputPath = result.outputPaths[0] as string;
        expect(fs.existsSync(outputPath)).toBe(true);
        const info = await probeVideoInfo(resolveSiblingFfprobe(ffmpegPath), outputPath);
        expect(info.width).toBe(128);
        expect(info.height).toBe(96);
        expect(info.durationSec).toBeGreaterThanOrEqual(2.4);
        expect(info.durationSec).toBeLessThanOrEqual(3.6);
      } finally {
        await fsp.rm(workDir, { recursive: true, force: true });
      }
    },
    240_000
  );
});
