import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const NETPBM_FORMATS = ['ppm', 'pgm', 'pbm', 'pnm'];

interface DecodedRaster {
  width: number;
  height: number;
  channels: 1 | 3;
  data: Buffer;
}

function readTokens(buffer: Buffer, count: number): { tokens: string[]; offset: number } {
  const tokens: string[] = [];
  let offset = 0;
  while (tokens.length < count && offset < buffer.length) {
    const byte = buffer[offset] ?? 0;
    if (byte === 0x23) {
      while (offset < buffer.length && buffer[offset] !== 0x0a) offset += 1;
      continue;
    }
    if (byte === 0x20 || byte === 0x09 || byte === 0x0a || byte === 0x0d) {
      offset += 1;
      continue;
    }
    const start = offset;
    while (offset < buffer.length) {
      const c = buffer[offset] ?? 0;
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d || c === 0x23) break;
      offset += 1;
    }
    tokens.push(buffer.subarray(start, offset).toString('ascii'));
  }
  return { tokens, offset };
}

function decodeNetpbm(buffer: Buffer): DecodedRaster {
  const magic = buffer.subarray(0, 2).toString('ascii');
  if (!['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].includes(magic)) {
    throw new Error('NETPBM_INVALID_MAGIC');
  }
  const isBitmap = magic === 'P1' || magic === 'P4';
  const headerCount = isBitmap ? 3 : 4;
  const { tokens, offset } = readTokens(buffer, headerCount);
  const width = Number(tokens[1]);
  const height = Number(tokens[2]);
  if (!width || !height) throw new Error('NETPBM_INVALID_DIMENSIONS');
  const maxval = isBitmap ? 1 : Number(tokens[3] ?? 255);
  const channels = magic === 'P3' || magic === 'P6' ? 3 : 1;
  const scale = (value: number) => Math.round((value / Math.max(1, maxval)) * 255);

  if (magic === 'P1' || magic === 'P2' || magic === 'P3') {
    const body = buffer.subarray(offset).toString('ascii');
    const values = body
      .split(/[\s#]+/)
      .filter(Boolean)
      .map((v) => Number(v));
    const data = Buffer.alloc(values.length * (isBitmap ? 1 : 1));
    for (let i = 0; i < values.length; i += 1) {
      const sample = Number(values[i] ?? 0);
      data[i] = isBitmap ? (sample === 0 ? 255 : 0) : scale(sample);
    }
    return { width, height, channels: channels as 1 | 3, data };
  }

  // Binary formats: a single whitespace byte separates header from raster.
  let start = offset;
  if (start < buffer.length) start += 1;
  if (isBitmap) {
    const rowBytes = Math.ceil(width / 8);
    const data = Buffer.alloc(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const byte = buffer[start + y * rowBytes + Math.floor(x / 8)] ?? 0;
        const bit = (byte >> (7 - (x % 8))) & 1;
        data[y * width + x] = bit === 1 ? 0 : 255;
      }
    }
    return { width, height, channels: 1, data };
  }

  const bytesPerSample = maxval > 255 ? 2 : 1;
  const totalSamples = width * height * channels;
  const data = Buffer.alloc(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) {
    let sample = 0;
    if (bytesPerSample === 1) {
      sample = buffer[start + i] ?? 0;
    } else {
      sample = ((buffer[start + i * 2] ?? 0) << 8) | (buffer[start + i * 2 + 1] ?? 0);
    }
    data[i] = scale(sample);
  }
  return { width, height, channels: channels as 1 | 3, data };
}

function encodeNetpbm(raster: DecodedRaster, target: string): Buffer {
  if (target === 'pbm') {
    const rowBytes = Math.ceil(raster.width / 8);
    const body = Buffer.alloc(rowBytes * raster.height);
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        const idx = (y * raster.width + x) * raster.channels;
        const r = raster.data[idx] ?? 0;
        const g = raster.channels === 3 ? raster.data[idx + 1] ?? r : r;
        const b = raster.channels === 3 ? raster.data[idx + 2] ?? r : r;
        const luminance = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        if (luminance < 128) {
          const byteIndex = y * rowBytes + Math.floor(x / 8);
          body[byteIndex] = (body[byteIndex] ?? 0) | (1 << (7 - (x % 8)));
        }
      }
    }
    return Buffer.concat([Buffer.from(`P4\n${raster.width} ${raster.height}\n`, 'ascii'), body]);
  }
  if (target === 'pgm') {
    let gray = raster.data;
    if (raster.channels === 3) {
      gray = Buffer.alloc(raster.width * raster.height);
      for (let i = 0; i < raster.width * raster.height; i += 1) {
        const r = raster.data[i * 3] ?? 0;
        const g = raster.data[i * 3 + 1] ?? 0;
        const b = raster.data[i * 3 + 2] ?? 0;
        gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
    }
    return Buffer.concat([Buffer.from(`P5\n${raster.width} ${raster.height}\n255\n`, 'ascii'), gray]);
  }
  // PPM (convert grayscale by replication)
  let rgb = raster.data;
  if (raster.channels === 1) {
    rgb = Buffer.alloc(raster.data.length * 3);
    for (let i = 0; i < raster.data.length; i += 1) {
      const v = raster.data[i] ?? 0;
      rgb[i * 3] = v;
      rgb[i * 3 + 1] = v;
      rgb[i * 3 + 2] = v;
    }
  }
  return Buffer.concat([Buffer.from(`P6\n${raster.width} ${raster.height}\n255\n`, 'ascii'), rgb]);
}

export const netpbmImageConverter: ConverterManifest = {
  id: 'image-netpbm',
  category: 'image',
  labelKey: 'converters.imageNetpbm',
  inputs: [...NETPBM_FORMATS, 'jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'gif'],
  outputs: ['ppm', 'pgm', 'pbm', 'png', 'jpg', 'webp'],
  concurrencyClass: 'light',
  options: [
    { key: 'quality', labelKey: 'options.quality', type: 'number', defaultValue: 85, min: 1, max: 100 },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(10);
    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const target = ctx.targetFormat.toLowerCase();
    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    const inputBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));
    const inputFormat = path.extname(ctx.inputPath).replace(/^\./, '').toLowerCase();
    let raster: DecodedRaster;
    if (NETPBM_FORMATS.includes(inputFormat) || inputBuffer.subarray(0, 1).toString() === 'P') {
      raster = decodeNetpbm(inputBuffer);
    } else {
      const decoded = await sharp(inputBuffer)
        .raw()
        .toBuffer({ resolveWithObject: true });
      const channels = decoded.info.channels === 4 ? 3 : (decoded.info.channels as 1 | 3);
      let data = decoded.data;
      if (decoded.info.channels === 4) {
        data = Buffer.alloc(decoded.info.width * decoded.info.height * 3);
        for (let i = 0; i < decoded.info.width * decoded.info.height; i += 1) {
          data[i * 3] = decoded.data[i * 4] ?? 0;
          data[i * 3 + 1] = decoded.data[i * 4 + 1] ?? 0;
          data[i * 3 + 2] = decoded.data[i * 4 + 2] ?? 0;
        }
      } else if (decoded.info.channels === 2) {
        data = Buffer.alloc(decoded.info.width * decoded.info.height);
        for (let i = 0; i < decoded.info.width * decoded.info.height; i += 1) {
          data[i] = decoded.data[i * 2] ?? 0;
        }
      }
      raster = { width: decoded.info.width, height: decoded.info.height, channels, data };
    }

    ctx.onProgress?.(50);
    let outBuffer: Buffer;
    if (target === 'ppm' || target === 'pgm' || target === 'pbm') {
      outBuffer = encodeNetpbm(raster, target);
    } else {
      const pipeline = sharp(raster.data, {
        raw: { width: raster.width, height: raster.height, channels: raster.channels },
      });
      if (target === 'png') outBuffer = await pipeline.png().toBuffer();
      else if (target === 'webp') outBuffer = await pipeline.webp({ quality: Number(ctx.options.quality ?? 85) }).toBuffer();
      else outBuffer = await pipeline.flatten({ background: '#ffffff' }).jpeg({ quality: Number(ctx.options.quality ?? 85) }).toBuffer();
    }
    await fs.writeFile(toLongSafePath(outputPath), outBuffer);
    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
