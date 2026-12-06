import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { sanitizeSvgOffline } from '@shared/svg-sanitizer';

export const svgToImageConverter: ConverterManifest = {
  id: 'vector-svg-to-image',
  category: 'vector',
  labelKey: 'converters.svgToImage',
  inputs: ['svg'],
  outputs: ['png', 'jpg', 'webp'],
  concurrencyClass: 'medium',
  options: [
    {
      key: 'width',
      labelKey: 'options.width',
      type: 'number',
      defaultValue: 1024,
      min: 16,
      max: 8192,
      step: 1,
    },
    {
      key: 'height',
      labelKey: 'options.height',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 8192,
      step: 1,
    },
    {
      key: 'density',
      labelKey: 'options.densityDpi',
      type: 'number',
      defaultValue: 300,
      min: 72,
      max: 600,
      step: 12,
    },
    {
      key: 'quality',
      labelKey: 'options.quality',
      type: 'number',
      defaultValue: 92,
      min: 1,
      max: 100,
      step: 1,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(15);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const rawSvg = await fs.readFile(toLongSafePath(ctx.inputPath), 'utf8');
    // Strip scripts and external URLs so SVG conversion stays strictly offline and safe
    const safeSvg = sanitizeSvgOffline(rawSvg);

    const width = Number(ctx.options.width ?? 1024);
    const height = Number(ctx.options.height ?? 0);
    const density = Math.min(600, Math.max(72, Number(ctx.options.density ?? 300)));
    const quality = Math.min(100, Math.max(1, Number(ctx.options.quality ?? 92)));
    const target = ctx.targetFormat.toLowerCase();

    ctx.onProgress?.(45);
    let pipeline = sharp(Buffer.from(safeSvg, 'utf8'), { density });
    if (width > 0 || height > 0) {
      pipeline = pipeline.resize({
        width: width > 0 ? Math.round(width) : undefined,
        height: height > 0 ? Math.round(height) : undefined,
        fit: 'inside',
      });
    }

    if (target === 'jpg') {
      pipeline = pipeline.flatten({ background: '#ffffff' }).jpeg({ quality });
    } else if (target === 'webp') {
      pipeline = pipeline.webp({ quality });
    } else {
      pipeline = pipeline.png({ compressionLevel: 9 });
    }

    const outBuffer = await pipeline.toBuffer();
    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    await fs.writeFile(toLongSafePath(outputPath), outBuffer);

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
