import fs from 'node:fs/promises';
import path from 'node:path';
import bmp from 'bmp-js';
import sharp from 'sharp';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

/**
 * bmp-js decodes pixels in ABGR byte order; convert to RGBA for sharp raw input.
 */
function abgrToRgba(src: Buffer): Buffer {
  const dst = Buffer.allocUnsafe(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i] ?? 255;
    const b = src[i + 1] ?? 0;
    const g = src[i + 2] ?? 0;
    const r = src[i + 3] ?? 0;
    dst[i] = r;
    dst[i + 1] = g;
    dst[i + 2] = b;
    dst[i + 3] = a === 0 ? 255 : a;
  }
  return dst;
}

export const bmpImageConverter: ConverterManifest = {
  id: 'image-bmp',
  category: 'image',
  labelKey: 'converters.imageBmp',
  inputs: ['bmp'],
  outputs: ['png', 'jpg', 'webp'],
  concurrencyClass: 'medium',
  options: [
    {
      key: 'quality',
      labelKey: 'options.quality',
      type: 'number',
      defaultValue: 90,
      min: 1,
      max: 100,
      step: 1,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(15);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const rawBmp = await fs.readFile(toLongSafePath(ctx.inputPath));
    const decoded = bmp.decode(rawBmp);
    const rgba = abgrToRgba(decoded.data);

    const baseName = path.parse(ctx.inputPath).name;
    const target = ctx.targetFormat.toLowerCase();
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    const quality = Math.min(100, Math.max(1, Number(ctx.options.quality ?? 90)));

    ctx.onProgress?.(55);
    let pipeline = sharp(rgba, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    });

    if (target === 'jpg') {
      pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality });
    } else if (target === 'webp') {
      pipeline = pipeline.webp({ quality });
    } else {
      pipeline = pipeline.png({ compressionLevel: 9 });
    }

    const outBuffer = await pipeline.toBuffer();
    await fs.writeFile(toLongSafePath(outputPath), outBuffer);

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
