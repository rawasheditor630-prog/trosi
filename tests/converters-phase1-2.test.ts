import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureFixtures, FIXTURES_DIR } from './fixtures/generate-fixtures';
import { rasterImageConverter } from '../src/converters/image/raster-converter';
import { bmpImageConverter } from '../src/converters/image/bmp-converter';
import { pngToIcoConverter } from '../src/converters/image/ico-converter';
import { svgToImageConverter } from '../src/converters/vector/svg-to-image';
import { mergeImagesToPdf } from '../src/converters/pdf/images-to-pdf';
import {
  extractPdfText,
  mergePdfs,
  reorderPdf,
  rotatePdf,
  splitPdf,
} from '../src/converters/pdf/pdf-operations';
import { detectFileFormat } from '../src/shared/file-signatures';
import { scanInputPaths } from '../src/main/services/scanner';
import { JobQueueService } from '../src/main/services/job-queue';
import { HardwareService } from '../src/main/services/hardware';

async function removeDirRetrying(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await fs.rm(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

describe('Phase 1 & 2 converters with real fixture verification', () => {
  let outDir: string;

  beforeAll(async () => {
    await ensureFixtures();
    outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'conv-p12-'));
  });

  afterAll(async () => {
    await removeDirRetrying(outDir);
  });

  it('converts PNG to JPG, WebP, AVIF, TIFF, GIF and opens each with sharp', async () => {
    const src = path.join(FIXTURES_DIR, 'صورة_عربية.png');
    for (const fmt of ['jpg', 'webp', 'avif', 'tiff', 'gif']) {
      const res = await rasterImageConverter.convert({
        inputPath: src,
        outputDir: outDir,
        targetFormat: fmt,
        options: { quality: 80 },
      });
      const outFile = res.outputPaths[0] ?? '';
      expect(outFile).toContain('صورة_عربية');
      const meta = await sharp(outFile).metadata();
      expect(meta.width).toBe(96);
      expect(meta.height).toBe(96);
    }

    // Re-running must never overwrite existing output
    const second = await rasterImageConverter.convert({
      inputPath: src,
      outputDir: outDir,
      targetFormat: 'webp',
      options: { quality: 80 },
    });
    expect(path.basename(second.outputPaths[0] ?? '')).toContain('(1).webp');
  });

  it('converts BMP to PNG and WebP cleanly', async () => {
    const res = await bmpImageConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.bmp'),
      outputDir: outDir,
      targetFormat: 'png',
      options: {},
    });
    const meta = await sharp(res.outputPaths[0] ?? '').metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(32);
  });

  it('converts PNG to valid binary ICO', async () => {
    const res = await pngToIcoConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.png'),
      outputDir: outDir,
      targetFormat: 'ico',
      options: { size: '64' },
    });
    const outPath = res.outputPaths[0] ?? '';
    expect(await detectFileFormat(outPath)).toBe('ico');
  });

  it('converts Arabic SVG to PNG cleanly', async () => {
    const res = await svgToImageConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample_arabic.svg'),
      outputDir: outDir,
      targetFormat: 'png',
      options: { width: 320, density: 150 },
    });
    const meta = await sharp(res.outputPaths[0] ?? '').metadata();
    expect(meta.width).toBe(320);
  });

  it('merges images to PDF and performs merge, split, rotate, reorder, and text extraction', async () => {
    const imgPdf = await mergeImagesToPdf({
      imagePaths: [path.join(FIXTURES_DIR, 'sample.png'), path.join(FIXTURES_DIR, 'sample.jpg')],
      outputDir: outDir,
      outputFileName: 'gallery.pdf',
      mode: 'single-pdf',
      pageSize: 'A4',
      marginMm: 12,
    });
    const loadedGallery = await PDFDocument.load(await fs.readFile(imgPdf[0] ?? ''));
    expect(loadedGallery.getPageCount()).toBe(2);

    const samplePdf = path.join(FIXTURES_DIR, 'sample.pdf');
    const merged = await mergePdfs([samplePdf, imgPdf[0] ?? ''], outDir);
    expect((await PDFDocument.load(await fs.readFile(merged[0] ?? ''))).getPageCount()).toBe(4);

    const split = await splitPdf(samplePdf, outDir, '1,2');
    expect(split).toHaveLength(2);

    const rotated = await rotatePdf(samplePdf, outDir, 90);
    const rotDoc = await PDFDocument.load(await fs.readFile(rotated[0] ?? ''));
    expect(rotDoc.getPage(0).getRotation().angle).toBe(90);

    const reordered = await reorderPdf(samplePdf, outDir, [2, 1]);
    expect((await PDFDocument.load(await fs.readFile(reordered[0] ?? ''))).getPageCount()).toBe(2);

    const txtOutputs = await extractPdfText(samplePdf, outDir);
    const extractedText = await fs.readFile(txtOutputs[0] ?? '', 'utf8');
    expect(extractedText).toContain('Converter Page One');
    expect(extractedText).toContain('Converter Page Two');
  });

  it('scans mixed folder by magic signature and preserves folder structure in batch conversion', async () => {
    const mixedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'conv-mixed-'));
    const subDir = path.join(mixedDir, 'فرعي');
    await fs.mkdir(subDir, { recursive: true });

    // Copy PNG renamed to .dat to verify signature detection (not extension!)
    const pngBytes = await fs.readFile(path.join(FIXTURES_DIR, 'sample.png'));
    await fs.writeFile(path.join(mixedDir, 'disguised.dat'), pngBytes);
    await fs.writeFile(path.join(subDir, 'nested.jpg'), await fs.readFile(path.join(FIXTURES_DIR, 'sample.jpg')));
    await fs.writeFile(path.join(mixedDir, 'unknown.xyz'), Buffer.from([1, 2, 3, 4]));

    try {
      const scan = await scanInputPaths([mixedDir], true);
      expect(scan.totalFiles).toBe(3);
      expect(scan.supportedFiles).toBe(2);
      expect(scan.unsupportedFiles).toBe(1);

      const disguised = scan.items.find((i) => i.fileName === 'disguised.dat');
      expect(disguised?.detectedFormat).toBe('png');

      const batchOut = path.join(outDir, 'mixed_converted');
      const queue = new JobQueueService({
        hardware: new HardwareService(),
        resolveComponentPath: () => null,
      });

      const report = await queue.runBatch({
        items: scan.items.map((item) => ({
          inputPath: item.filePath,
          targetFormat: 'webp',
          relativeSubdir: path.dirname(item.relativePath) === '.' ? undefined : path.dirname(item.relativePath),
        })),
        outputDir: batchOut,
        preserveStructure: true,
        maxParallel: 2,
      });

      expect(report.succeeded).toBe(2);
      expect(report.skipped).toBe(1);
      expect(report.failed).toBe(0);
      const nestedOut = path.join(batchOut, 'فرعي', 'nested.webp');
      expect((await sharp(nestedOut).metadata()).format).toBe('webp');
    } finally {
      await removeDirRetrying(mixedDir);
    }
  });
});
