import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import type { ConverterManifest } from '@shared/types';
import { runTextCommand } from '@shared/ffmpeg-process';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { extractPdfImages } from '@shared/pdf-images';

const IMAGE_INPUTS = ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'gif'];

function ocrSettings(ctx: { options: Record<string, string | number | boolean | undefined> }) {
  const language = String(ctx.options.ocrLanguage ?? 'ara+eng').trim() || 'ara+eng';
  const psmRaw = String(ctx.options.psm ?? '3').trim();
  const psm = ['3', '6', '11'].includes(psmRaw) ? psmRaw : '3';
  return { language, psm };
}

async function ocrImageToText(
  tesseractPath: string,
  imagePath: string,
  language: string,
  psm: string
): Promise<string> {
  const text = await runTextCommand(
    tesseractPath,
    [toLongSafePath(imagePath), 'stdout', '-l', language, '--psm', psm],
    300_000
  );
  return text.replace(/\r\n/g, '\n').trim();
}

async function removeDirQuietly(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    try {
      await fs.rm(toLongSafePath(dir), { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/**
 * OCRs every embedded raster image of a scanned PDF. Returns concatenated
 * text plus a searchable PDF built by merging Tesseract's per-image PDF/A
 * output (image layer + hidden text layer).
 */
export async function ocrPdfFiles(
  inputPaths: string[],
  outputDir: string,
  tesseractPath: string,
  language: string,
  psm: string
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const outputs: string[] = [];
  for (const inputPath of inputPaths) {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trosi-ocr-pdf-'));
    try {
      const images = await extractPdfImages([inputPath], tempDir);
      if (images.length === 0) throw new Error('OCR_NO_EMBEDDED_IMAGES');
      const texts: string[] = [];
      const searchable = await PDFDocument.create();
      for (let i = 0; i < images.length; i += 1) {
        const imagePath = images[i] ?? '';
        texts.push(await ocrImageToText(tesseractPath, imagePath, language, psm));
        const base = path.join(tempDir, `page-${i}`);
        await runTextCommand(
          tesseractPath,
          [toLongSafePath(imagePath), base, '-l', language, '--psm', psm, 'pdf'],
          300_000
        );
        const pagePdfBytes = await fs.readFile(toLongSafePath(`${base}.pdf`));
        const pagePdf = await PDFDocument.load(pagePdfBytes);
        const copied = await searchable.copyPages(pagePdf, pagePdf.getPageIndices());
        for (const page of copied) searchable.addPage(page);
      }
      const baseName = path.parse(inputPath).name;
      const txtPath = await resolveUniqueFilePath(outputDir, baseName, 'txt');
      await fs.writeFile(toLongSafePath(txtPath), texts.join('\n\n'), 'utf8');
      const pdfPath = await resolveUniqueFilePath(outputDir, `${baseName}_searchable`, 'pdf');
      await fs.writeFile(toLongSafePath(pdfPath), await searchable.save({ useObjectStreams: true }));
      outputs.push(txtPath, pdfPath);
    } finally {
      await removeDirQuietly(tempDir);
    }
  }
  return outputs;
}

export const ocrConverter: ConverterManifest = {
  id: 'ocr-tesseract',
  category: 'document',
  labelKey: 'converters.ocr',
  inputs: IMAGE_INPUTS,
  outputs: ['txt', 'pdf'],
  concurrencyClass: 'heavy',
  requiresComponent: 'tesseract',
  options: [
    {
      key: 'ocrLanguage',
      labelKey: 'options.ocrLanguage',
      type: 'select',
      defaultValue: 'ara+eng',
      choices: [
        { value: 'ara+eng', labelKey: 'options.langAraEng' },
        { value: 'ara', labelKey: 'options.langAraOnly' },
        { value: 'eng', labelKey: 'options.langEngOnly' },
      ],
    },
    {
      key: 'psm',
      labelKey: 'options.ocrPsm',
      type: 'select',
      defaultValue: '3',
      choices: [
        { value: '3', labelKey: 'options.psmAuto' },
        { value: '6', labelKey: 'options.psmBlock' },
        { value: '11', labelKey: 'options.psmSparse' },
      ],
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const tesseractPath = ctx.resolveComponentPath?.('tesseract');
    if (!tesseractPath) throw new Error('COMPONENT_MISSING:tesseract');
    const { language, psm } = ocrSettings(ctx);
    const target = ctx.targetFormat.toLowerCase();
    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const baseName = path.parse(ctx.inputPath).name;
    ctx.onProgress?.(20);

    if (target === 'txt') {
      const text = await ocrImageToText(tesseractPath, ctx.inputPath, language, psm);
      const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'txt');
      await fs.writeFile(toLongSafePath(outputPath), text, 'utf8');
      ctx.onProgress?.(100);
      return { outputPaths: [outputPath] };
    }

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trosi-ocr-'));
    try {
      const outputBase = path.join(tempDir, 'ocr');
      await runTextCommand(
        tesseractPath,
        [toLongSafePath(ctx.inputPath), outputBase, '-l', language, '--psm', psm, 'pdf'],
        300_000
      );
      const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'pdf');
      await fs.copyFile(toLongSafePath(`${outputBase}.pdf`), toLongSafePath(outputPath));
      ctx.onProgress?.(100);
      return { outputPaths: [outputPath] };
    } finally {
      await removeDirQuietly(tempDir);
    }
  },
};

export const pdfOcrConverter: ConverterManifest = {
  id: 'pdf-ocr',
  category: 'pdf',
  labelKey: 'converters.ocr',
  inputs: ['pdf'],
  outputs: ['txt', 'pdf'],
  concurrencyClass: 'heavy',
  requiresComponent: 'tesseract',
  options: ocrConverter.options,
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const tesseractPath = ctx.resolveComponentPath?.('tesseract');
    if (!tesseractPath) throw new Error('COMPONENT_MISSING:tesseract');
    const { language, psm } = ocrSettings(ctx);
    ctx.onProgress?.(20);
    const outputs = await ocrPdfFiles(
      [ctx.inputPath, ...(ctx.additionalInputPaths ?? [])],
      ctx.outputDir,
      tesseractPath,
      language,
      psm
    );
    ctx.onProgress?.(100);
    const target = ctx.targetFormat.toLowerCase();
    return { outputPaths: outputs.filter((p) => p.toLowerCase().endsWith(`.${target}`)) };
  },
};
