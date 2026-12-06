import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument, PageSizes } from 'pdf-lib';
import type { ConverterManifest } from '@shared/types';
import { compareNatural, resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const MM_TO_PT = 72 / 25.4;

/**
 * Yields to the event loop between images. The merge IPC handler runs this
 * loop in the main process; without yielding, embedding hundreds of images
 * starves the loop and the window cannot be restored or focused until the
 * whole merge finishes.
 */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function embedImageIntoDoc(pdfDoc: PDFDocument, imagePath: string) {
  const inputBuffer = await fs.readFile(toLongSafePath(imagePath));
  const meta = await sharp(inputBuffer).metadata();
  if (meta.format === 'jpeg') {
    return pdfDoc.embedJpg(inputBuffer);
  }
  const pngBuffer =
    meta.format === 'png' ? inputBuffer : await sharp(inputBuffer).png().toBuffer();
  return pdfDoc.embedPng(pngBuffer);
}

function addImagePage(
  pdfDoc: PDFDocument,
  embedded: Awaited<ReturnType<typeof embedImageIntoDoc>>,
  pageSize: string,
  marginMm: number
): void {
  const marginPt = Math.max(0, marginMm) * MM_TO_PT;
  const imgW = embedded.width;
  const imgH = embedded.height;

  if (pageSize === 'Fit') {
    const page = pdfDoc.addPage([imgW + marginPt * 2, imgH + marginPt * 2]);
    page.drawImage(embedded, { x: marginPt, y: marginPt, width: imgW, height: imgH });
    return;
  }

  const [baseW, baseH] = pageSize === 'Letter' ? PageSizes.Letter : PageSizes.A4;
  const pageW = imgW > imgH ? baseH : baseW;
  const pageH = imgW > imgH ? baseW : baseH;
  const page = pdfDoc.addPage([pageW, pageH]);

  const availW = Math.max(10, pageW - marginPt * 2);
  const availH = Math.max(10, pageH - marginPt * 2);
  const scale = Math.min(availW / imgW, availH / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const x = (pageW - drawW) / 2;
  const y = (pageH - drawH) / 2;

  page.drawImage(embedded, { x, y, width: drawW, height: drawH });
}

export async function mergeImagesToPdf(params: {
  imagePaths: string[];
  outputDir: string;
  outputFileName?: string;
  mode?: 'single-pdf' | 'one-per-image';
  pageSize?: 'A4' | 'Letter' | 'Fit';
  marginMm?: number;
  preserveProvidedOrder?: boolean;
  onProgress?: (percent: number) => void;
}): Promise<string[]> {
  await fs.mkdir(toLongSafePath(params.outputDir), { recursive: true });
  const ordered = params.preserveProvidedOrder
    ? [...params.imagePaths]
    : [...params.imagePaths].sort((a, b) => compareNatural(path.basename(a), path.basename(b)));

  const pageSize = params.pageSize ?? 'A4';
  const marginMm = params.marginMm ?? 10;
  const mode = params.mode ?? 'single-pdf';

  if (mode === 'one-per-image') {
    const outputs: string[] = [];
    for (let i = 0; i < ordered.length; i += 1) {
      const imgPath = ordered[i];
      if (!imgPath) continue;
      const doc = await PDFDocument.create();
      const embedded = await embedImageIntoDoc(doc, imgPath);
      addImagePage(doc, embedded, pageSize, marginMm);
      const outPath = await resolveUniqueFilePath(params.outputDir, path.parse(imgPath).name, 'pdf');
      await fs.writeFile(toLongSafePath(outPath), await doc.save());
      outputs.push(outPath);
      params.onProgress?.(((i + 1) / ordered.length) * 100);
      await yieldToEventLoop();
    }
    return outputs;
  }

  const pdfDoc = await PDFDocument.create();
  for (let i = 0; i < ordered.length; i += 1) {
    const imgPath = ordered[i];
    if (!imgPath) continue;
    const embedded = await embedImageIntoDoc(pdfDoc, imgPath);
    addImagePage(pdfDoc, embedded, pageSize, marginMm);
    params.onProgress?.(((i + 1) / ordered.length) * 90);
    await yieldToEventLoop();
  }

  const baseName = path.parse(params.outputFileName ?? 'merged-images.pdf').name;
  const outPath = await resolveUniqueFilePath(params.outputDir, baseName, 'pdf');
  params.onProgress?.(95);
  await fs.writeFile(toLongSafePath(outPath), await pdfDoc.save());
  params.onProgress?.(100);
  return [outPath];
}

export const imagesToPdfConverter: ConverterManifest = {
  id: 'pdf-from-images',
  category: 'pdf',
  labelKey: 'converters.imagesToPdf',
  inputs: ['jpg', 'png', 'webp', 'tiff', 'gif'],
  outputs: ['pdf'],
  concurrencyClass: 'medium',
  options: [
    {
      key: 'pageSize',
      labelKey: 'options.pageSize',
      type: 'select',
      defaultValue: 'A4',
      choices: [
        { value: 'A4', labelKey: 'options.pageA4' },
        { value: 'Letter', labelKey: 'options.pageLetter' },
        { value: 'Fit', labelKey: 'options.pageFit' },
      ],
    },
    {
      key: 'marginMm',
      labelKey: 'options.marginMm',
      type: 'number',
      defaultValue: 10,
      min: 0,
      max: 50,
      step: 1,
    },
  ],
  async convert(ctx) {
    const inputs = [ctx.inputPath, ...(ctx.additionalInputPaths ?? [])];
    const mode = inputs.length > 1 && ctx.options.mode !== 'one-per-image' ? 'single-pdf' : 'one-per-image';
    const outputPaths = await mergeImagesToPdf({
      imagePaths: inputs,
      outputDir: ctx.outputDir,
      outputFileName: `${path.parse(ctx.inputPath).name}.pdf`,
      mode,
      pageSize: (ctx.options.pageSize as 'A4' | 'Letter' | 'Fit') ?? 'A4',
      marginMm: Number(ctx.options.marginMm ?? 10),
      preserveProvidedOrder: true,
      onProgress: ctx.onProgress,
    });
    return { outputPaths };
  },
};
