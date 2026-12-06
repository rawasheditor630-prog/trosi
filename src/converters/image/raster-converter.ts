import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const RASTER_FORMATS = ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif'];
const RASTER_INPUTS = [...RASTER_FORMATS, 'heic', 'heif', 'jfif'];

export const rasterImageConverter: ConverterManifest = {
  id: 'image-raster',
  category: 'image',
  labelKey: 'converters.imageRaster',
  inputs: RASTER_INPUTS,
  outputs: RASTER_FORMATS,
  concurrencyClass: 'medium',
  options: [
    {
      key: 'quality',
      labelKey: 'options.quality',
      type: 'number',
      defaultValue: 85,
      min: 1,
      max: 100,
      step: 1,
    },
    {
      key: 'width',
      labelKey: 'options.width',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 16000,
      step: 1,
    },
    {
      key: 'height',
      labelKey: 'options.height',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 16000,
      step: 1,
    },
    {
      key: 'stripMetadata',
      labelKey: 'options.stripMetadata',
      type: 'boolean',
      defaultValue: false,
    },
    {
      key: 'lossless',
      labelKey: 'options.lossless',
      type: 'boolean',
      defaultValue: false,
    },
    {
      key: 'rotateDeg',
      labelKey: 'options.rotateDeg',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 270,
      step: 90,
    },
    {
      key: 'flipHorizontal',
      labelKey: 'options.flipHorizontal',
      type: 'boolean',
      defaultValue: false,
    },
    {
      key: 'flipVertical',
      labelKey: 'options.flipVertical',
      type: 'boolean',
      defaultValue: false,
    },
    {
      key: 'watermarkText',
      labelKey: 'options.watermarkText',
      type: 'text',
      defaultValue: '',
    },
    {
      key: 'watermarkLogoPath',
      labelKey: 'options.watermarkLogoPath',
      type: 'text',
      defaultValue: '',
    },
    {
      key: 'watermarkPosition',
      labelKey: 'options.watermarkPosition',
      type: 'select',
      defaultValue: 'southeast',
      choices: [
        { value: 'southeast', labelKey: 'options.wmSoutheast' },
        { value: 'southwest', labelKey: 'options.wmSouthwest' },
        { value: 'northeast', labelKey: 'options.wmNortheast' },
        { value: 'northwest', labelKey: 'options.wmNorthwest' },
        { value: 'center', labelKey: 'options.wmCenter' },
      ],
    },
    {
      key: 'watermarkOpacity',
      labelKey: 'options.watermarkOpacity',
      type: 'number',
      defaultValue: 75,
      min: 0,
      max: 100,
      step: 5,
    },
    { key: 'cropX', labelKey: 'options.cropX', type: 'number', defaultValue: 0, min: 0, max: 100000, step: 1 },
    { key: 'cropY', labelKey: 'options.cropY', type: 'number', defaultValue: 0, min: 0, max: 100000, step: 1 },
    { key: 'cropWidth', labelKey: 'options.cropWidth', type: 'number', defaultValue: 0, min: 0, max: 100000, step: 1 },
    { key: 'cropHeight', labelKey: 'options.cropHeight', type: 'number', defaultValue: 0, min: 0, max: 100000, step: 1 },
    {
      key: 'targetSizeKb',
      labelKey: 'options.targetSizeKb',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 100000,
      step: 10,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(10);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const baseName = path.parse(ctx.inputPath).name;
    const target = ctx.targetFormat.toLowerCase();
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);

    const quality = Math.min(100, Math.max(1, Number(ctx.options.quality ?? 85)));
    const width = Number(ctx.options.width ?? 0);
    const height = Number(ctx.options.height ?? 0);
    const stripMetadata = Boolean(ctx.options.stripMetadata ?? false);
    const lossless = Boolean(ctx.options.lossless ?? false);

    const inputBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));
    let pipeline = sharp(inputBuffer, { animated: target === 'gif' || target === 'webp' });

    const cropWidth = Math.max(0, Math.round(Number(ctx.options.cropWidth ?? 0)));
    const cropHeight = Math.max(0, Math.round(Number(ctx.options.cropHeight ?? 0)));
    if (cropWidth > 0 && cropHeight > 0) {
      const meta = await sharp(inputBuffer).metadata();
      const srcWidth = meta.width ?? 0;
      const srcHeight = meta.height ?? 0;
      const left = Math.min(srcWidth - 1, Math.max(0, Math.round(Number(ctx.options.cropX ?? 0))));
      const top = Math.min(srcHeight - 1, Math.max(0, Math.round(Number(ctx.options.cropY ?? 0))));
      const extractWidth = Math.min(cropWidth, Math.max(1, srcWidth - left));
      const extractHeight = Math.min(cropHeight, Math.max(1, srcHeight - top));
      pipeline = pipeline.extract({ left, top, width: extractWidth, height: extractHeight });
    }

    if (width > 0 || height > 0) {
      pipeline = pipeline.resize({
        width: width > 0 ? Math.round(width) : undefined,
        height: height > 0 ? Math.round(height) : undefined,
        fit: 'inside',
        withoutEnlargement: false,
      });
    }

    const rotateDeg = ((Math.round(Number(ctx.options.rotateDeg ?? 0)) % 360) + 360) % 360;
    if (rotateDeg > 0) {
      pipeline = pipeline.rotate(rotateDeg);
    }
    if (ctx.options.flipHorizontal) {
      pipeline = pipeline.flop();
    }
    if (ctx.options.flipVertical) {
      pipeline = pipeline.flip();
    }
    const overlays: Array<{ input: Buffer; gravity: string }> = [];
    const wmPositionRaw = String(ctx.options.watermarkPosition ?? 'southeast');
    const wmGravity = ['southeast', 'southwest', 'northeast', 'northwest', 'center'].includes(
      wmPositionRaw
    )
      ? wmPositionRaw
      : 'southeast';
    const wmOpacity =
      Math.min(100, Math.max(0, Number(ctx.options.watermarkOpacity ?? 75))) / 100;
    const watermarkText = String(ctx.options.watermarkText ?? '').trim();
    if (watermarkText) {
      const escaped = watermarkText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="80"><text x="624" y="54" font-family="Arial, sans-serif" font-size="34" fill="white" fill-opacity="${wmOpacity}" text-anchor="end">${escaped}</text></svg>`;
      overlays.push({ input: Buffer.from(svg), gravity: wmGravity });
    }
    const watermarkLogoPath = String(ctx.options.watermarkLogoPath ?? '').trim();
    if (watermarkLogoPath) {
      const logoBuffer = await fs.readFile(toLongSafePath(watermarkLogoPath));
      const resized = sharp(logoBuffer).resize({ width: 240, withoutEnlargement: true });
      const { data, info } = await resized.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 3; i < data.length; i += 4) {
        data[i] = Math.round((data[i] ?? 255) * wmOpacity);
      }
      const logoPng = await sharp(data, {
        raw: { width: info.width, height: info.height, channels: 4 },
      })
        .png()
        .toBuffer();
      overlays.push({ input: logoPng, gravity: wmGravity });
    }
    if (overlays.length > 0) {
      pipeline = pipeline.composite(overlays);
    }

    if (!stripMetadata) {
      pipeline = pipeline.keepMetadata();
    }

    ctx.onProgress?.(45);

    const encodeOnce = async (q: number): Promise<Buffer> => {
      const p = pipeline.clone();
      switch (target) {
        case 'jpg':
        case 'jpeg':
          return p.flatten({ background: '#ffffff' }).jpeg({ quality: q, mozjpeg: true }).toBuffer();
        case 'png':
          return p.png({ compressionLevel: 9 }).toBuffer();
        case 'webp':
          return p.webp(lossless ? { lossless: true } : { quality: q }).toBuffer();
        case 'avif':
          return p.avif(lossless ? { lossless: true } : { quality: q }).toBuffer();
        case 'tiff':
          return p.tiff({ quality: q, compression: 'lzw' }).toBuffer();
        case 'gif':
          return p.gif().toBuffer();
        default:
          throw new Error(`Unsupported target raster format: ${target}`);
      }
    };

    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    let outBuffer = await encodeOnce(quality);
    const targetSizeKb = Math.max(0, Math.round(Number(ctx.options.targetSizeKb ?? 0)));
    if (
      targetSizeKb > 0 &&
      !lossless &&
      (target === 'jpg' || target === 'jpeg' || target === 'webp' || target === 'avif')
    ) {
      let q = quality;
      while (outBuffer.length > targetSizeKb * 1024 && q > 10) {
        q = Math.max(10, Math.floor(q * 0.8));
        outBuffer = await encodeOnce(q);
      }
    }
    await fs.writeFile(toLongSafePath(outputPath), outBuffer);

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
