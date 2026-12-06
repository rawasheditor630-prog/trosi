import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { rasterImageConverter } from '../src/converters/image/raster-converter';
import { netpbmImageConverter } from '../src/converters/image/netpbm-converter';
import { compressPdf, splitPdfBySize } from '../src/converters/pdf/pdf-operations';
import { ocrConverter, ocrPdfFiles } from '../src/converters/document/ocr-converter';
import { JobQueueService } from '../src/main/services/job-queue';
import { HardwareService, cpuLoadFactor, cpuLoadFromSnapshots } from '../src/main/services/hardware';
import {
  buildPowerCommand,
  executeBatchCompleteAction,
  shouldNotifyBatch,
  shouldRunBatchAction,
} from '../src/main/services/post-batch';
import { imageSizeWidth, parseContextMenuArgs } from '../src/main/services/shell-integration';
import { getFileDateParts } from '../src/main/services/file-date';

const tesseractPath = path.join(
  import.meta.dirname,
  '..',
  'resources',
  'components',
  'tesseract',
  'tesseract.exe'
);
const hasTesseract = fs.existsSync(tesseractPath);

async function makeTempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'trosi-remaining-'));
}

async function removeTempDir(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

function ctxFor(
  inputPath: string,
  outputDir: string,
  targetFormat: string,
  options: Record<string, unknown> = {},
  extra: Record<string, unknown> = {}
) {
  return {
    inputPath,
    outputDir,
    targetFormat,
    options,
    ...extra,
  } as unknown as Parameters<typeof rasterImageConverter.convert>[0];
}

describe('hardware dynamic throttling', () => {
  it('maps CPU load to a concurrency factor', () => {
    expect(cpuLoadFactor(10)).toBe(1);
    expect(cpuLoadFactor(65)).toBe(0.75);
    expect(cpuLoadFactor(80)).toBe(0.5);
    expect(cpuLoadFactor(95)).toBe(0.25);
  });

  it('computes load percent from CPU time snapshots', () => {
    const before = [{ idle: 900, total: 1000 }];
    const after = [{ idle: 950, total: 1400 }];
    // 50 idle of 400 total elapsed = 87.5% busy, clamped by the pure helper.
    expect(cpuLoadFromSnapshots(before, after)).toBeCloseTo(87.5, 1);
    expect(cpuLoadFromSnapshots(before, before)).toBe(0);
  });

  it('keeps the static limit when throttling is disabled', () => {
    const hardware = new HardwareService();
    const enabled = hardware.getDynamicConcurrencyLimit(8, 'performance', true);
    const disabled = hardware.getDynamicConcurrencyLimit(8, 'performance', false);
    expect(enabled).toBeGreaterThanOrEqual(1);
    expect(disabled).toBeGreaterThanOrEqual(enabled);
  });
});

describe('post-batch notification and actions', () => {
  const report = {
    startedAt: '2026-01-01T00:00:00.000Z',
    finishedAt: '2026-01-01T00:00:30.000Z',
    total: 2,
    succeeded: 2,
    failed: 0,
    skipped: 0,
    cancelled: 0,
    batchId: 'b1',
    outputDir: 'C:\\out',
    items: [],
  };

  it('notifies only for long successful batches when enabled', () => {
    expect(shouldNotifyBatch({ notifyOnBatchComplete: true }, report)).toBe(true);
    expect(shouldNotifyBatch({ notifyOnBatchComplete: false }, report)).toBe(false);
    expect(
      shouldNotifyBatch({ notifyOnBatchComplete: true }, { ...report, succeeded: 0 })
    ).toBe(false);
  });

  it('builds power commands and guards unsafe actions', () => {
    expect(buildPowerCommand('sleep')?.file).toBe('rundll32.exe');
    expect(buildPowerCommand('shutdown')?.file).toBe('shutdown.exe');
    expect(buildPowerCommand('none')).toBeNull();
    expect(shouldRunBatchAction({ batchCompleteAction: 'quit' }, report, false)).toBe(true);
    expect(shouldRunBatchAction({ batchCompleteAction: 'quit' }, report, true)).toBe(false);
    expect(
      shouldRunBatchAction({ batchCompleteAction: 'quit' }, { ...report, cancelled: 1 }, false)
    ).toBe(false);
  });

  it('executes open-output and quit through injected deps', async () => {
    const opened: string[] = [];
    let quitCalls = 0;
    const commands: string[] = [];
    const deps = {
      openPath: async (p: string) => {
        opened.push(p);
      },
      quit: () => {
        quitCalls += 1;
      },
      runCommand: async (cmd: { file: string }) => {
        commands.push(cmd.file);
      },
    };
    await executeBatchCompleteAction(
      { batchCompleteAction: 'open-output' } as never,
      report as never,
      deps
    );
    await executeBatchCompleteAction({ batchCompleteAction: 'quit' } as never, report as never, deps);
    await executeBatchCompleteAction(
      { batchCompleteAction: 'sleep' } as never,
      report as never,
      deps
    );
    expect(opened).toEqual(['C:\\out']);
    expect(quitCalls).toBe(1);
    expect(commands).toEqual(['rundll32.exe']);
  });
});

describe('context menu image sizes', () => {
  it('parses --context-image-size invocations', () => {
    const parsed = parseContextMenuArgs(['Trosi.exe', '--context-image-size', 'M', 'C:\\a.png']);
    expect(parsed?.action).toBe('image-size');
    expect(parsed?.targetFormat).toBe('M');
    expect(imageSizeWidth('S')).toBe(800);
    expect(imageSizeWidth('custom')).toBeNull();
  });
});

describe('raster extras and Netpbm', () => {
  it('crops to exact dimensions', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      await sharp({ create: { width: 128, height: 64, channels: 4, background: { r: 10, g: 20, b: 200, alpha: 1 } } })
        .png()
        .toFile(inputPath);
      const result = await rasterImageConverter.convert(
        ctxFor(inputPath, path.join(dir, 'out'), 'png', {
          cropX: 10,
          cropY: 5,
          cropWidth: 32,
          cropHeight: 16,
        })
      );
      const meta = await sharp(result.outputPaths[0] as string).metadata();
      expect(meta.width).toBe(32);
      expect(meta.height).toBe(16);
    } finally {
      await removeTempDir(dir);
    }
  });

  it('composites a logo watermark at the center', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      const logoPath = path.join(dir, 'logo.png');
      await sharp({ create: { width: 128, height: 64, channels: 4, background: { r: 0, g: 0, b: 200, alpha: 1 } } })
        .png()
        .toFile(inputPath);
      await sharp({ create: { width: 24, height: 24, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } } })
        .png()
        .toFile(logoPath);
      const result = await rasterImageConverter.convert(
        ctxFor(inputPath, path.join(dir, 'out'), 'png', {
          watermarkLogoPath: logoPath,
          watermarkPosition: 'center',
          watermarkOpacity: 100,
        })
      );
      const { data } = await sharp(result.outputPaths[0] as string)
        .raw()
        .toBuffer({ resolveWithObject: true });
      const meta = await sharp(result.outputPaths[0] as string).metadata();
      const cx = Math.floor((meta.width ?? 0) / 2);
      const cy = Math.floor((meta.height ?? 0) / 2);
      const idx = (cy * (meta.width ?? 0) + cx) * 4;
      expect(data[idx]).toBeGreaterThan(180);
      expect(data[idx + 2]).toBeLessThan(120);
    } finally {
      await removeTempDir(dir);
    }
  });

  it('round-trips PNG to PPM/PBM and back to PNG', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      await sharp({ create: { width: 16, height: 8, channels: 3, background: { r: 200, g: 100, b: 50 } } })
        .png()
        .toFile(inputPath);
      const ppmResult = await netpbmImageConverter.convert(
        ctxFor(inputPath, path.join(dir, 'ppm'), 'ppm') as never
      );
      const ppmPath = ppmResult.outputPaths[0] as string;
      expect((await fsp.readFile(ppmPath)).subarray(0, 2).toString()).toBe('P6');

      const pbmResult = await netpbmImageConverter.convert(
        ctxFor(inputPath, path.join(dir, 'pbm'), 'pbm') as never
      );
      expect((await fsp.readFile(pbmResult.outputPaths[0] as string)).subarray(0, 2).toString()).toBe(
        'P4'
      );

      const pngResult = await netpbmImageConverter.convert(
        ctxFor(ppmPath, path.join(dir, 'png'), 'png') as never
      );
      const meta = await sharp(pngResult.outputPaths[0] as string).metadata();
      expect(meta.width).toBe(16);
      expect(meta.height).toBe(8);
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe('job queue chain conversion', () => {
  it('feeds each step output into the next step', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      await sharp({ create: { width: 32, height: 32, channels: 4, background: { r: 10, g: 200, b: 10, alpha: 1 } } })
        .png()
        .toFile(inputPath);
      const queue = new JobQueueService({
        hardware: new HardwareService(),
        resolveComponentPath: () => null,
      });
      const report = await queue.runBatch({
        items: [{ inputPath, targetFormat: 'jpg', chainTargetFormats: ['webp'], options: {} }],
        outputDir: path.join(dir, 'out'),
        preserveStructure: false,
        maxParallel: 1,
      });
      expect(report.succeeded).toBe(1);
      const outputs = report.items[0]?.outputPaths ?? [];
      expect(outputs.length).toBe(2);
      expect(outputs[0]?.endsWith('.jpg')).toBe(true);
      expect(outputs[1]?.endsWith('.webp')).toBe(true);
      expect((await sharp(outputs[1] as string).metadata()).format).toBe('webp');
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe('PDF split by size and compress', () => {
  it('splits into multiple size-bounded parts', async () => {
    const dir = await makeTempDir();
    try {
      const doc = await PDFDocument.create();
      for (let pageIndex = 0; pageIndex < 3; pageIndex += 1) {
        const size = 128;
        const raw = randomBytes(size * size * 3);
        void pageIndex;
        const png = await sharp(raw, { raw: { width: size, height: size, channels: 3 } }).png().toBuffer();
        const image = await doc.embedPng(png);
        const page = doc.addPage([200, 200]);
        page.drawImage(image, { x: 10, y: 10, width: 128, height: 128 });
      }
      const inputPath = path.join(dir, 'big.pdf');
      await fsp.writeFile(inputPath, await doc.save());
      const outputs = await splitPdfBySize(inputPath, path.join(dir, 'out'), 70 * 1024);
      expect(outputs.length).toBeGreaterThanOrEqual(2);
      for (const out of outputs) {
        const loaded = await PDFDocument.load(await fsp.readFile(out));
        expect(loaded.getPageCount()).toBeGreaterThanOrEqual(1);
      }
    } finally {
      await removeTempDir(dir);
    }
  });

  it('compresses an embedded JPEG photo PDF', async () => {
    const dir = await makeTempDir();
    try {
      const size = 256;
      const raw = Buffer.alloc(size * size * 3);
      for (let i = 0; i < raw.length; i += 1) raw[i] = (i * 41 + (i >> 3)) % 251;
      const jpeg = await sharp(raw, { raw: { width: size, height: size, channels: 3 } })
        .jpeg({ quality: 95 })
        .toBuffer();
      const doc = await PDFDocument.create();
      const image = await doc.embedJpg(jpeg);
      const page = doc.addPage([300, 300]);
      page.drawImage(image, { x: 10, y: 10, width: 256, height: 256 });
      const inputPath = path.join(dir, 'photo.pdf');
      const originalBytes = await doc.save();
      await fsp.writeFile(inputPath, originalBytes);

      const outputs = await compressPdf(inputPath, path.join(dir, 'out'), 25);
      const compressedSize = (await fsp.stat(outputs[0] as string)).size;
      expect(compressedSize).toBeLessThan(originalBytes.length);
      const loaded = await PDFDocument.load(await fsp.readFile(outputs[0] as string));
      expect(loaded.getPageCount()).toBe(1);
    } finally {
      await removeTempDir(dir);
    }
  });
});

describe('file date and OCR', () => {
  it('returns an mtime-based date for rename patterns', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'in.png');
      await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } })
        .png()
        .toFile(inputPath);
      const parts = await getFileDateParts(inputPath);
      expect(parts.date).toMatch(/^\d{8}$/);
      expect(parts.time).toMatch(/^\d{6}$/);
    } finally {
      await removeTempDir(dir);
    }
  });

  it.skipIf(!hasTesseract)('OCRs an image with bundled Tesseract', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'text.png');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="220"><rect width="100%" height="100%" fill="white"/><text x="40" y="130" font-family="Arial" font-size="90" fill="black">TROSI OCR</text></svg>`;
      await sharp(Buffer.from(svg)).png().toFile(inputPath);
      const result = await ocrConverter.convert(
        ctxFor(inputPath, path.join(dir, 'out'), 'txt', { ocrLanguage: 'eng' }, {
          resolveComponentPath: () => tesseractPath,
        }) as never
      );
      const text = await fsp.readFile(result.outputPaths[0] as string, 'utf8');
      expect(text.toUpperCase()).toContain('TROSI');
      expect(text.toUpperCase()).toContain('OCR');
    } finally {
      await removeTempDir(dir);
    }
  });

  it.skipIf(!hasTesseract)('produces searchable PDF + txt from a scanned PDF', async () => {
    const dir = await makeTempDir();
    try {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="220"><rect width="100%" height="100%" fill="white"/><text x="40" y="130" font-family="Arial" font-size="90" fill="black">TROSI OCR</text></svg>`;
      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      const doc = await PDFDocument.create();
      const image = await doc.embedPng(png);
      const page = doc.addPage([1000, 220]);
      page.drawImage(image, { x: 0, y: 0, width: 1000, height: 220 });
      const inputPath = path.join(dir, 'scan.pdf');
      await fsp.writeFile(inputPath, await doc.save());

      const outputs = await ocrPdfFiles([inputPath], path.join(dir, 'out'), tesseractPath, 'eng', '3');
      const txt = outputs.find((p) => p.endsWith('.txt')) as string;
      const pdf = outputs.find((p) => p.endsWith('_searchable.pdf')) as string;
      expect((await fsp.readFile(txt, 'utf8')).toUpperCase()).toContain('TROSI');
      expect((await PDFDocument.load(await fsp.readFile(pdf))).getPageCount()).toBe(1);
    } finally {
      await removeTempDir(dir);
    }
  });
});
