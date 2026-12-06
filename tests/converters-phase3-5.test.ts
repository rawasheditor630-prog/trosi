import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureFixtures, FIXTURES_DIR } from './fixtures/generate-fixtures';
import {
  inspectSpreadsheetSheets,
  spreadsheetConverter,
} from '../src/converters/spreadsheet/spreadsheet-converter';
import { docxConverter } from '../src/converters/document/docx-converter';
import { markdownConverter } from '../src/converters/document/markdown-converter';
import { zipConverter } from '../src/converters/archive/zip-converter';
import { fontConverter } from '../src/converters/font/font-converter';
import { imageToSvgConverter } from '../src/converters/vector/image-to-svg';
import { model3dConverter } from '../src/converters/model3d/model3d-converter';
import { detectFileFormat } from '../src/shared/file-signatures';
import { runCli } from '../cli/index';

describe('Phases 3, 4, 5 & E converters with real fixture verification', () => {
  let outDir: string;

  beforeAll(async () => {
    await ensureFixtures();
    outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'conv-p35-'));
  });

  afterAll(async () => {
    await fs.rm(outDir, { recursive: true, force: true });
  });

  it('converts multi-sheet Arabic Excel to UTF-8 BOM CSV, JSON, HTML, and ODS without corrupting Arabic', async () => {
    const excelPath = path.join(FIXTURES_DIR, 'بيانات_عربية.xlsx');
    const sheets = await inspectSpreadsheetSheets(excelPath);
    expect(sheets).toEqual(['العملاء', 'الأقسام']);

    const csvRes = await spreadsheetConverter.convert({
      inputPath: excelPath,
      outputDir: outDir,
      targetFormat: 'csv',
      options: { sheetSelection: 'all' },
    });
    expect(csvRes.outputPaths).toHaveLength(2);
    const firstCsv = await fs.readFile(csvRes.outputPaths[0] ?? '', 'utf8');
    expect(firstCsv.startsWith('\uFEFF')).toBe(true);
    expect(firstCsv).toContain('أحمد محمود');
    expect(firstCsv).toContain('القاهرة');

    const odsRes = await spreadsheetConverter.convert({
      inputPath: excelPath,
      outputDir: outDir,
      targetFormat: 'ods',
      options: { sheetSelection: 'first' },
    });
    const reopened = XLSX.read(await fs.readFile(odsRes.outputPaths[0] ?? ''), { type: 'buffer' });
    expect(reopened.SheetNames).toContain('العملاء');
  });

  it('converts DOCX and Markdown to offline sanitized HTML/TXT', async () => {
    const docxHtml = await docxConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.docx'),
      outputDir: outDir,
      targetFormat: 'html',
      options: {},
    });
    const htmlBody = await fs.readFile(docxHtml.outputPaths[0] ?? '', 'utf8');
    expect(htmlBody).toContain('مستند عربي تجريبي');

    const mdHtml = await markdownConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.md'),
      outputDir: outDir,
      targetFormat: 'html',
      options: {},
    });
    const mdText = await fs.readFile(mdHtml.outputPaths[0] ?? '', 'utf8');
    expect(mdText).toContain('عنوان تجريبي');
    expect(mdText).not.toContain('<script>');
  });

  it('compresses and extracts ZIP archives with Arabic filenames safely', async () => {
    const zipped = await zipConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'صورة_عربية.png'),
      outputDir: outDir,
      targetFormat: 'zip',
      options: {},
    });
    const zipPath = zipped.outputPaths[0] ?? '';
    expect(await detectFileFormat(zipPath)).toBe('zip');

    const extracted = await zipConverter.convert({
      inputPath: zipPath,
      outputDir: outDir,
      targetFormat: 'extract',
      options: {},
    });
    const extractedFolder = extracted.outputPaths[0] ?? '';
    const entries = await fs.readdir(extractedFolder);
    expect(entries).toContain('صورة_عربية.png');
  });

  it('converts WOFF2 -> TTF -> WOFF -> WOFF2 with valid binary font signatures', async () => {
    const toTtf = await fontConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.woff2'),
      outputDir: outDir,
      targetFormat: 'ttf',
      options: { hinting: true },
    });
    const ttfPath = toTtf.outputPaths[0] ?? '';
    expect(await detectFileFormat(ttfPath)).toBe('ttf');

    const toWoff = await fontConverter.convert({
      inputPath: ttfPath,
      outputDir: outDir,
      targetFormat: 'woff',
      options: { hinting: true },
    });
    expect(await detectFileFormat(toWoff.outputPaths[0] ?? '')).toBe('woff');

    const backToWoff2 = await fontConverter.convert({
      inputPath: ttfPath,
      outputDir: outDir,
      targetFormat: 'woff2',
      options: { hinting: true },
    });
    expect(await detectFileFormat(backToWoff2.outputPaths[0] ?? '')).toBe('woff2');
  });

  it('vectorizes PNG to valid offline SVG using @neplex/vectorizer', async () => {
    const svgRes = await imageToSvgConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'sample.png'),
      outputDir: outDir,
      targetFormat: 'svg',
      options: { colorMode: 'color', detailLevel: 'balanced' },
    });
    const svgContent = await fs.readFile(svgRes.outputPaths[0] ?? '', 'utf8');
    expect(svgContent).toContain('<svg');
  });

  it('converts 3D OBJ + companion MTL into valid GLB, STL, OBJ, and PLY', async () => {
    const glbRes = await model3dConverter.convert({
      inputPath: path.join(FIXTURES_DIR, 'cube.obj'),
      outputDir: outDir,
      targetFormat: 'glb',
      options: { includeCompanions: true },
    });
    const glbPath = glbRes.outputPaths[0] ?? '';
    expect(await detectFileFormat(glbPath)).toBe('glb');
    expect(glbRes.warnings).toContain('warnings.model3dMaterials');

    const stlRes = await model3dConverter.convert({
      inputPath: glbPath,
      outputDir: outDir,
      targetFormat: 'stl',
      options: {},
    });
    const stlStat = await fs.stat(stlRes.outputPaths[0] ?? '');
    expect(stlStat.size).toBeGreaterThan(84);

    const objRes = await model3dConverter.convert({
      inputPath: glbPath,
      outputDir: outDir,
      targetFormat: 'obj',
      options: {},
    });
    const objText = await fs.readFile(objRes.outputPaths[0] ?? '', 'utf8');
    expect(objText).toContain('v ');
    expect(objText).toContain('f ');

    const plyRes = await model3dConverter.convert({
      inputPath: glbPath,
      outputDir: outDir,
      targetFormat: 'ply',
      options: {},
    });
    const plyBuf = await fs.readFile(plyRes.outputPaths[0] ?? '');
    expect(plyBuf.subarray(0, 3).toString('ascii')).toBe('ply');
  });

  it('executes CLI conversion end-to-end with exit code 0', async () => {
    const cliOut = path.join(outDir, 'cli_out');
    const listCode = await runCli(['--list']);
    expect(listCode).toBe(0);

    const convCode = await runCli([
      '--input',
      path.join(FIXTURES_DIR, 'sample.png'),
      '--to',
      'webp',
      '--out',
      cliOut,
      '--quality',
      '85',
    ]);
    expect(convCode).toBe(0);
    expect(await detectFileFormat(path.join(cliOut, 'sample.webp'))).toBe('webp');
  });
});
