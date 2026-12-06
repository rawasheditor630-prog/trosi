import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { rasterImageConverter } from '../src/converters/image/raster-converter';
import { extractPdfImages } from '../src/converters/pdf/extract-images';
import { splitPdf } from '../src/converters/pdf/pdf-operations';
import { videosJoinConverter } from '../src/converters/media/videos-join-converter';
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

async function makeTempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'trosi-plan-batch-'));
}

async function removeTempDir(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe('raster converter extras', () => {
  it('rotates by 90 degrees (dimensions swap)', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      await sharp({ create: { width: 128, height: 64, channels: 4, background: { r: 200, g: 40, b: 40, alpha: 1 } } })
        .png()
        .toFile(inputPath);
      const outDir = path.join(dir, 'out');
      const ctx = {
        inputPath,
        outputDir: outDir,
        targetFormat: 'png',
        options: { rotateDeg: 90 },
      } as unknown as Parameters<typeof rasterImageConverter.convert>[0];
      const result = await rasterImageConverter.convert(ctx);
      const meta = await sharp(result.outputPaths[0] as string).metadata();
      expect(meta.width).toBe(64);
      expect(meta.height).toBe(128);
    } finally {
      await removeTempDir(dir);
    }
  });

  it('encodes lossless WebP and honors a target-size budget for JPEG', async () => {
    const dir = await makeTempDir();
    try {
      const size = 256;
      const raw = Buffer.alloc(size * size * 3);
      for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 37) % 251;
      const inputPath = path.join(dir, 'noise.png');
      await sharp(raw, { raw: { width: size, height: size, channels: 3 } })
        .png()
        .toFile(inputPath);

      const makeCtx = (outDir: string, targetFormat: string, options: Record<string, unknown>) =>
        ({
          inputPath,
          outputDir: outDir,
          targetFormat,
          options,
        }) as unknown as Parameters<typeof rasterImageConverter.convert>[0];

      const webpDir = path.join(dir, 'webp-out');
      const webpResult = await rasterImageConverter.convert(
        makeCtx(webpDir, 'webp', { lossless: true })
      );
      const webpMeta = await sharp(webpResult.outputPaths[0] as string).metadata();
      expect(webpMeta.format).toBe('webp');

      const jpgDir = path.join(dir, 'jpg-out');
      const jpgResult = await rasterImageConverter.convert(
        makeCtx(jpgDir, 'jpg', { quality: 95, targetSizeKb: 20 })
      );
      const jpgOut = jpgResult.outputPaths[0] as string;
      const jpgMeta = await sharp(jpgOut).metadata();
      expect(jpgMeta.format).toBe('jpeg');
      const jpgBytes = (await fsp.stat(jpgOut)).size;
      expect(jpgBytes).toBeLessThanOrEqual(20 * 1024);
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe('PDF operations batch', () => {
  it('splits every page into its own PDF when no ranges are given', async () => {
    const dir = await makeTempDir();
    try {
      const doc = await PDFDocument.create();
      doc.addPage([200, 200]);
      doc.addPage([200, 200]);
      doc.addPage([200, 200]);
      const inputPath = path.join(dir, 'three-pages.pdf');
      await fsp.writeFile(inputPath, await doc.save());

      const outDir = path.join(dir, 'out');
      const outputs = await splitPdf(inputPath, outDir);
      expect(outputs).toHaveLength(3);
      for (const out of outputs) {
        const part = await PDFDocument.load(await fsp.readFile(out));
        expect(part.getPageCount()).toBe(1);
      }
    } finally {
      await removeTempDir(dir);
    }
  });

  it('extracts embedded PNG images from a PDF', async () => {
    const dir = await makeTempDir();
    try {
      const pngBuffer = await sharp({
        create: { width: 32, height: 24, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
      })
        .png()
        .toBuffer();
      const doc = await PDFDocument.create();
      const image = await doc.embedPng(pngBuffer);
      const page = doc.addPage([200, 200]);
      page.drawImage(image, { x: 10, y: 10, width: 32, height: 24 });
      const inputPath = path.join(dir, 'with-image.pdf');
      await fsp.writeFile(inputPath, await doc.save());

      const outDir = path.join(dir, 'out');
      const outputs = await extractPdfImages([inputPath], outDir);
      expect(outputs.length).toBeGreaterThanOrEqual(1);
      const meta = await sharp(outputs[0] as string).metadata();
      expect(meta.width).toBe(32);
      expect(meta.height).toBe(24);
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe('videos join converter', () => {
  it.skipIf(!hasFfmpeg)(
    'joins two clips with stream copy preserving total duration',
    async () => {
      const dir = await makeTempDir();
      try {
        const clip = async (name: string, color: string) => {
          const out = path.join(dir, name);
          execFileSync(
            ffmpegPath,
            [
              '-y',
              '-f',
              'lavfi',
              '-i',
              `color=c=${color}:s=128x96:r=5:d=1`,
              '-c:v',
              'mpeg4',
              '-pix_fmt',
              'yuv420p',
              out,
            ],
            { stdio: 'pipe', timeout: 120000 }
          );
          return out;
        };
        const first = await clip('a.mp4', 'red');
        const second = await clip('b.mp4', 'blue');
        const outDir = path.join(dir, 'out');

        const ctx = {
          inputPath: first,
          additionalInputPaths: [second],
          outputDir: outDir,
          targetFormat: 'mp4',
          options: {},
          resolveComponentPath: () => ffmpegPath,
          onProgress: undefined,
          signal: undefined,
        } as unknown as Parameters<typeof videosJoinConverter.convert>[0];

        const result = await videosJoinConverter.convert(ctx);
        expect(result.outputPaths).toHaveLength(1);
        const info = await probeVideoInfo(
          resolveSiblingFfprobe(ffmpegPath),
          result.outputPaths[0] as string
        );
        expect(info.durationSec).toBeGreaterThanOrEqual(1.6);
        expect(info.durationSec).toBeLessThanOrEqual(2.4);
      } finally {
        await removeTempDir(dir);
      }
    },
    240_000
  );
});
