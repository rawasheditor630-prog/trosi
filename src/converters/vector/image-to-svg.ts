import fs from 'node:fs/promises';
import path from 'node:path';
import {
  vectorize,
  type ColorMode,
  type Hierarchical,
  type PathSimplifyMode,
} from '@neplex/vectorizer';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { sanitizeSvgOffline } from '@shared/svg-sanitizer';

export const imageToSvgConverter: ConverterManifest = {
  id: 'vector-image-to-svg',
  category: 'vector',
  labelKey: 'converters.imageToSvg',
  inputs: ['png', 'jpg'],
  outputs: ['svg'],
  concurrencyClass: 'heavy',
  options: [
    {
      key: 'colorMode',
      labelKey: 'options.colorMode',
      type: 'select',
      defaultValue: 'color',
      choices: [
        { value: 'color', labelKey: 'options.colorFull' },
        { value: 'binary', labelKey: 'options.colorBinary' },
      ],
    },
    {
      key: 'detailLevel',
      labelKey: 'options.detailLevel',
      type: 'select',
      defaultValue: 'balanced',
      choices: [
        { value: 'simple', labelKey: 'options.detailSimple' },
        { value: 'balanced', labelKey: 'options.detailBalanced' },
        { value: 'detailed', labelKey: 'options.detailHigh' },
      ],
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(15);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const inputBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));

    const colorMode = (ctx.options.colorMode === 'binary' ? 1 : 0) as ColorMode;
    const detail = String(ctx.options.detailLevel ?? 'balanced');
    const filterSpeckle = detail === 'simple' ? 8 : detail === 'detailed' ? 2 : 4;
    const colorPrecision = detail === 'simple' ? 5 : detail === 'detailed' ? 8 : 6;

    ctx.onProgress?.(40);
    const svgText = await vectorize(inputBuffer, {
      colorMode,
      hierarchical: 0 as Hierarchical,
      filterSpeckle,
      colorPrecision,
      layerDifference: 16,
      mode: 2 as PathSimplifyMode,
      cornerThreshold: 60,
      lengthThreshold: 4,
      maxIterations: 10,
      spliceThreshold: 45,
      pathPrecision: 3,
    });

    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const safeSvg = sanitizeSvgOffline(svgText);
    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'svg');
    await fs.writeFile(toLongSafePath(outputPath), safeSvg, 'utf8');

    ctx.onProgress?.(100);
    return { outputPaths: [outputPath] };
  },
};
