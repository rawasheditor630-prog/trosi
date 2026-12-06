import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

export const pngToIcoConverter: ConverterManifest = {
  id: 'image-ico',
  category: 'image',
  labelKey: 'converters.imageIco',
  inputs: ['png'],
  outputs: ['ico'],
  concurrencyClass: 'light',
  options: [
    {
      key: 'size',
      labelKey: 'options.iconSize',
      type: 'select',
      defaultValue: '256',
      choices: [
        { value: '64', labelKey: 'options.size64' },
        { value: '128', labelKey: 'options.size128' },
        { value: '256', labelKey: 'options.size256' },
      ],
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(20);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const size = Math.min(256, Math.max(16, Number(ctx.options.size ?? 256)));
    const inputBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));

    // png-to-ico requires square PNG input; center-pad transparently if non-square
    const squarePng = await sharp(inputBuffer)
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();

    ctx.onProgress?.(60);
    const icoBuffer = await pngToIco([squarePng]);

    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'ico');
    await fs.writeFile(toLongSafePath(outputPath), icoBuffer);

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
