import fs from 'node:fs/promises';
import path from 'node:path';
import { Font } from 'fonteditor-core';
import wawoff2 from 'wawoff2';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

type FontFormat = 'ttf' | 'otf' | 'woff' | 'woff2';

const FONT_FORMATS: FontFormat[] = ['ttf', 'otf', 'woff', 'woff2'];

function toNodeBuffer(output: Buffer | ArrayBuffer | string): Buffer {
  if (Buffer.isBuffer(output)) return output;
  if (typeof output === 'string') return Buffer.from(output, 'utf8');
  return Buffer.from(new Uint8Array(output));
}

async function readToTtfBuffer(inputBuffer: Buffer, sourceFormat: FontFormat): Promise<Buffer> {
  if (sourceFormat === 'woff2') {
    const decompressed = await wawoff2.decompress(inputBuffer);
    return Buffer.from(decompressed);
  }
  if (sourceFormat === 'ttf') {
    return inputBuffer;
  }
  const font = Font.create(inputBuffer, {
    type: sourceFormat,
    hinting: true,
    compound2simple: false,
  });
  return toNodeBuffer(font.write({ type: 'ttf', hinting: true }));
}

export const fontConverter: ConverterManifest = {
  id: 'font-converter',
  category: 'font',
  labelKey: 'converters.fontConverter',
  inputs: FONT_FORMATS,
  outputs: FONT_FORMATS,
  concurrencyClass: 'light',
  options: [
    {
      key: 'hinting',
      labelKey: 'options.fontHinting',
      type: 'boolean',
      defaultValue: true,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(15);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const rawBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));
    const sourceExt = path.extname(ctx.inputPath).replace(/^\./, '').toLowerCase() as FontFormat;
    const sourceFormat: FontFormat = FONT_FORMATS.includes(sourceExt) ? sourceExt : 'ttf';
    const target = ctx.targetFormat.toLowerCase() as FontFormat;
    const hinting = Boolean(ctx.options.hinting ?? true);

    const ttfBuffer = await readToTtfBuffer(rawBuffer, sourceFormat);
    ctx.onProgress?.(55);

    let outBuffer: Buffer;
    if (target === 'woff2') {
      const compressed = await wawoff2.compress(ttfBuffer);
      outBuffer = Buffer.from(compressed);
    } else if (target === 'ttf') {
      outBuffer = ttfBuffer;
    } else {
      const font = Font.create(ttfBuffer, { type: 'ttf', hinting });
      if (target === 'woff') {
        outBuffer = toNodeBuffer(font.write({ type: 'woff', hinting }));
      } else if (target === 'otf') {
        // sfnt OpenType container output; preserves TrueType outlines cleanly
        outBuffer = toNodeBuffer(font.write({ type: 'ttf', hinting }));
      } else {
        throw new Error(`Unsupported font target: ${target}`);
      }
    }

    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    await fs.writeFile(toLongSafePath(outputPath), outBuffer);

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
