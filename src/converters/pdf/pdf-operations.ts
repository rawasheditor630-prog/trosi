import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
  degrees,
} from 'pdf-lib';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

export async function mergePdfs(inputPaths: string[], outputDir: string): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const merged = await PDFDocument.create();
  for (const filePath of inputPaths) {
    const bytes = await fs.readFile(toLongSafePath(filePath));
    const src = await PDFDocument.load(bytes);
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const page of copied) merged.addPage(page);
  }
  const outPath = await resolveUniqueFilePath(outputDir, 'merged', 'pdf');
  await fs.writeFile(toLongSafePath(outPath), await merged.save());
  return [outPath];
}

export async function splitPdf(inputPath: string, outputDir: string, ranges?: string): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const bytes = await fs.readFile(toLongSafePath(inputPath));
  const src = await PDFDocument.load(bytes);
  const totalPages = src.getPageCount();
  const baseName = path.parse(inputPath).name;
  const outputs: string[] = [];

  const groups: number[][] = [];
  if (ranges && ranges.trim().length > 0) {
    for (const part of ranges.split(',')) {
      const trimmed = part.trim();
      if (trimmed.includes('-')) {
        const [sStr, eStr] = trimmed.split('-');
        const start = Math.max(1, Number(sStr));
        const end = Math.min(totalPages, Number(eStr));
        const indices: number[] = [];
        for (let p = start; p <= end; p += 1) indices.push(p - 1);
        if (indices.length > 0) groups.push(indices);
      } else {
        const p = Number(trimmed);
        if (p >= 1 && p <= totalPages) groups.push([p - 1]);
      }
    }
  } else {
    for (let i = 0; i < totalPages; i += 1) groups.push([i]);
  }

  for (let i = 0; i < groups.length; i += 1) {
    const pageIndices = groups[i];
    if (!pageIndices || pageIndices.length === 0) continue;
    const partDoc = await PDFDocument.create();
    const copied = await partDoc.copyPages(src, pageIndices);
    for (const page of copied) partDoc.addPage(page);
    const outPath = await resolveUniqueFilePath(outputDir, `${baseName}_part_${i + 1}`, 'pdf');
    await fs.writeFile(toLongSafePath(outPath), await partDoc.save());
    outputs.push(outPath);
  }
  return outputs;
}

async function buildPdfFromPages(src: PDFDocument, indices: number[]): Promise<Uint8Array> {
  const partDoc = await PDFDocument.create();
  const copied = await partDoc.copyPages(src, indices);
  for (const page of copied) partDoc.addPage(page);
  return partDoc.save({ useObjectStreams: true });
}

/**
 * Splits a PDF into the fewest sequential parts whose serialized size stays
 * at or below maxBytes (a single oversized page always forms its own part).
 */
export async function splitPdfBySize(
  inputPath: string,
  outputDir: string,
  maxBytes: number
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const bytes = await fs.readFile(toLongSafePath(inputPath));
  const src = await PDFDocument.load(bytes);
  const totalPages = src.getPageCount();
  const limit = Math.max(1024, Math.round(maxBytes));
  const groups: number[][] = [];
  let current: number[] = [];

  for (let page = 0; page < totalPages; page += 1) {
    const trial = [...current, page];
    const trialBytes = await buildPdfFromPages(src, trial);
    if (current.length > 0 && trialBytes.length > limit) {
      groups.push(current);
      current = [page];
    } else {
      current = trial;
    }
  }
  if (current.length > 0) groups.push(current);

  const baseName = path.parse(inputPath).name;
  const outputs: string[] = [];
  for (let i = 0; i < groups.length; i += 1) {
    const indices = groups[i] ?? [];
    const outPath = await resolveUniqueFilePath(outputDir, `${baseName}_part_${i + 1}`, 'pdf');
    await fs.writeFile(toLongSafePath(outPath), await buildPdfFromPages(src, indices));
    outputs.push(outPath);
  }
  return outputs;
}

/**
 * Re-encodes embedded raster images at a lower JPEG quality when that makes
 * the stream smaller, shrinking photo-heavy PDFs without changing layout.
 */
export async function compressPdf(
  inputPath: string,
  outputDir: string,
  quality = 60
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const bytes = await fs.readFile(toLongSafePath(inputPath));
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const clampedQuality = Math.min(95, Math.max(10, Math.round(quality)));
  const seen = new Set<string>();

  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    const xobjects = resources?.get(PDFName.of('XObject'));
    if (!(xobjects instanceof PDFDict)) continue;
    for (const [key, ref] of xobjects.entries()) {
      const refKey = String(ref);
      if (seen.has(refKey)) continue;
      seen.add(refKey);
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      if (stream.dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue;
      void key;
      const filters: string[] = [];
      const filter = stream.dict.get(PDFName.of('Filter'));
      if (filter instanceof PDFName) filters.push(filter.asString().replace(/^\//, ''));
      if (filter instanceof PDFArray) {
        for (const entry of filter.asArray()) {
          if (entry instanceof PDFName) filters.push(entry.asString().replace(/^\//, ''));
        }
      }
      if (filters.length !== 1 || (filters[0] !== 'DCTDecode' && filters[0] !== 'FlateDecode')) {
        continue;
      }
      const width = Number(stream.dict.get(PDFName.of('Width'))?.toString());
      const height = Number(stream.dict.get(PDFName.of('Height'))?.toString());
      if (!width || !height) continue;
      const originalContents = Buffer.from(stream.getContents());
      let candidate: Buffer | null = null;
      try {
        if (filters[0] === 'DCTDecode') {
          candidate = await sharp(originalContents).jpeg({ quality: clampedQuality, mozjpeg: true }).toBuffer();
        } else {
          const decoded = decodePDFRawStream(stream).decode();
          candidate = await sharp(Buffer.from(decoded), {
            raw: { width, height, channels: 3 },
          })
            .jpeg({ quality: clampedQuality, mozjpeg: true })
            .toBuffer();
        }
      } catch {
        candidate = null;
      }
      if (!candidate || candidate.length >= originalContents.length) continue;
      const newStream = doc.context.stream(candidate, {
        Type: PDFName.of('Image'),
        Subtype: PDFName.of('Image'),
        Width: width,
        Height: height,
        ColorSpace: stream.dict.get(PDFName.of('ColorSpace')) ?? PDFName.of('DeviceRGB'),
        BitsPerComponent: 8,
        Filter: PDFName.of('DCTDecode'),
      });
      doc.context.assign(ref as never, newStream);
    }
  }

  const baseName = path.parse(inputPath).name;
  const outPath = await resolveUniqueFilePath(outputDir, `${baseName}_compressed`, 'pdf');
  await fs.writeFile(toLongSafePath(outPath), await doc.save({ useObjectStreams: true }));
  return [outPath];
}

export async function rotatePdf(
  inputPath: string,
  outputDir: string,
  angle: 90 | 180 | 270
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const bytes = await fs.readFile(toLongSafePath(inputPath));
  const doc = await PDFDocument.load(bytes);
  for (const page of doc.getPages()) {
    const current = page.getRotation().angle;
    page.setRotation(degrees((current + angle) % 360));
  }
  const baseName = path.parse(inputPath).name;
  const outPath = await resolveUniqueFilePath(outputDir, `${baseName}_rotated`, 'pdf');
  await fs.writeFile(toLongSafePath(outPath), await doc.save());
  return [outPath];
}

export async function reorderPdf(
  inputPath: string,
  outputDir: string,
  pageOrderOneBased: number[]
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const bytes = await fs.readFile(toLongSafePath(inputPath));
  const src = await PDFDocument.load(bytes);
  const count = src.getPageCount();
  const zeroBased = pageOrderOneBased
    .map((p) => p - 1)
    .filter((idx) => idx >= 0 && idx < count);

  if (zeroBased.length === 0) {
    throw new Error('Invalid page order provided.');
  }
  const dst = await PDFDocument.create();
  const copied = await dst.copyPages(src, zeroBased);
  for (const page of copied) dst.addPage(page);

  const baseName = path.parse(inputPath).name;
  const outPath = await resolveUniqueFilePath(outputDir, `${baseName}_reordered`, 'pdf');
  await fs.writeFile(toLongSafePath(outPath), await dst.save());
  return [outPath];
}

export async function extractPdfText(inputPath: string, outputDir: string): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(await fs.readFile(toLongSafePath(inputPath)));
  const loadingTask = pdfjs.getDocument({ data, disableFontFace: true });
  const pdf = await loadingTask.promise;

  const pagesText: string[] = [];
  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .trim();
    pagesText.push(text);
  }
  await pdf.destroy();

  const baseName = path.parse(inputPath).name;
  const outPath = await resolveUniqueFilePath(outputDir, baseName, 'txt');
  await fs.writeFile(toLongSafePath(outPath), `\uFEFF${pagesText.join('\n\n')}`, 'utf8');
  return [outPath];
}

export const pdfExtractConverter: ConverterManifest = {
  id: 'pdf-extract',
  category: 'pdf',
  labelKey: 'converters.pdfExtract',
  inputs: ['pdf'],
  outputs: ['txt', 'png', 'jpg'],
  concurrencyClass: 'medium',
  options: [
    {
      key: 'scale',
      labelKey: 'options.renderScale',
      type: 'number',
      defaultValue: 2,
      min: 1,
      max: 4,
      step: 0.5,
    },
  ],
  async convert(ctx) {
    const target = ctx.targetFormat.toLowerCase();
    if (target === 'txt') {
      ctx.onProgress?.(30);
      const outputPaths = await extractPdfText(ctx.inputPath, ctx.outputDir);
      ctx.onProgress?.(100);
      return { outputPaths };
    }
    // PDF -> PNG/JPG rendering executes via the hidden Electron BrowserWindow IPC pipeline
    // in src/main/windows/hidden-window.ts; throw clear error if invoked without Electron canvas
    throw new Error(
      'PDF_RENDER_REQUIRES_ELECTRON_WINDOW: PDF to PNG/JPG uses the offline hidden Electron window with pdfjs-dist.'
    );
  },
};
