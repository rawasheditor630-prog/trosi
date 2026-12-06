import fs from 'node:fs/promises';
import path from 'node:path';
import * as XLSX from 'xlsx';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, sanitizeWindowsName, toLongSafePath } from '@shared/path-utils';
import { sanitizeHtmlOffline } from '@shared/svg-sanitizer';

async function readWorkbook(inputPath: string): Promise<XLSX.WorkBook> {
  const safePath = toLongSafePath(inputPath);
  const ext = path.extname(inputPath).replace(/^\./, '').toLowerCase();

  if (ext === 'json') {
    const rawText = (await fs.readFile(safePath, 'utf8')).replace(/^\uFEFF/, '');
    const parsed: unknown = JSON.parse(rawText);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const sheet = XLSX.utils.json_to_sheet(rows as Record<string, unknown>[]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
    return wb;
  }

  const buffer = await fs.readFile(safePath);
  if (ext === 'csv') {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    return XLSX.read(text, { type: 'string', codepage: 65001 });
  }
  return XLSX.read(buffer, { type: 'buffer', codepage: 65001 });
}

export async function inspectSpreadsheetSheets(filePath: string): Promise<string[]> {
  const wb = await readWorkbook(filePath);
  return [...wb.SheetNames];
}

export const spreadsheetConverter: ConverterManifest = {
  id: 'spreadsheet-sheetjs',
  category: 'spreadsheet',
  labelKey: 'converters.spreadsheet',
  inputs: ['xlsx', 'xls', 'csv', 'ods', 'json'],
  outputs: ['xlsx', 'csv', 'ods', 'json', 'html'],
  concurrencyClass: 'light',
  options: [
    {
      key: 'sheetSelection',
      labelKey: 'options.sheetSelection',
      type: 'select',
      defaultValue: 'all',
      choices: [
        { value: 'all', labelKey: 'options.allSheets' },
        { value: 'first', labelKey: 'options.firstSheet' },
      ],
    },
    {
      key: 'sheetName',
      labelKey: 'options.specificSheetName',
      type: 'text',
      defaultValue: '',
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(20);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const wb = await readWorkbook(ctx.inputPath);
    const baseName = path.parse(ctx.inputPath).name;
    const target = ctx.targetFormat.toLowerCase();

    const specificSheet = String(ctx.options.sheetName ?? '').trim();
    const sheetSelection = String(ctx.options.sheetSelection ?? 'all');
    const selectedNames = specificSheet && wb.SheetNames.includes(specificSheet)
      ? [specificSheet]
      : sheetSelection === 'first'
        ? wb.SheetNames.slice(0, 1)
        : wb.SheetNames;

    ctx.onProgress?.(55);
    const outputPaths: string[] = [];

    if (target === 'xlsx' || target === 'ods') {
      const outWb = XLSX.utils.book_new();
      for (const name of selectedNames) {
        const ws = wb.Sheets[name];
        if (ws) XLSX.utils.book_append_sheet(outWb, ws, name);
      }
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
      const outBuf = XLSX.write(outWb, { type: 'buffer', bookType: target });
      await fs.writeFile(toLongSafePath(outPath), outBuf);
      outputPaths.push(outPath);
    } else if (target === 'csv') {
      for (const name of selectedNames) {
        const ws = wb.Sheets[name];
        if (!ws) continue;
        const csvText = XLSX.utils.sheet_to_csv(ws);
        const fileBase =
          selectedNames.length > 1
            ? `${baseName}_${sanitizeWindowsName(name, 'sheet')}`
            : baseName;
        const outPath = await resolveUniqueFilePath(ctx.outputDir, fileBase, 'csv');
        // UTF-8 with BOM (\uFEFF) ensures Arabic renders properly in Microsoft Excel
        await fs.writeFile(toLongSafePath(outPath), `\uFEFF${csvText}`, 'utf8');
        outputPaths.push(outPath);
      }
    } else if (target === 'json') {
      if (selectedNames.length === 1) {
        const ws = wb.Sheets[selectedNames[0] ?? ''];
        const rows = ws ? XLSX.utils.sheet_to_json(ws) : [];
        const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'json');
        await fs.writeFile(toLongSafePath(outPath), JSON.stringify(rows, null, 2), 'utf8');
        outputPaths.push(outPath);
      } else {
        const payload: Record<string, unknown[]> = {};
        for (const name of selectedNames) {
          const ws = wb.Sheets[name];
          if (ws) payload[name] = XLSX.utils.sheet_to_json(ws);
        }
        const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'json');
        await fs.writeFile(toLongSafePath(outPath), JSON.stringify(payload, null, 2), 'utf8');
        outputPaths.push(outPath);
      }
    } else if (target === 'html') {
      const sections = selectedNames
        .map((name) => {
          const ws = wb.Sheets[name];
          if (!ws) return '';
          return `<section><h2>${name}</h2>${XLSX.utils.sheet_to_html(ws, { editable: false })}</section>`;
        })
        .join('\n');
      const fullHtml = sanitizeHtmlOffline(
        `<!doctype html><html lang="ar" dir="auto"><head><meta charset="utf-8"><title>${baseName}</title><style>body{font-family:sans-serif;padding:24px}table{border-collapse:collapse;width:100%;margin-bottom:24px}td,th{border:1px solid #d2d2d7;padding:6px 10px}</style></head><body>${sections}</body></html>`
      );
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'html');
      await fs.writeFile(toLongSafePath(outPath), fullHtml, 'utf8');
      outputPaths.push(outPath);
    } else {
      throw new Error(`Unsupported spreadsheet target: ${target}`);
    }

    ctx.onProgress?.(100);
    return { outputPaths };
  },
};
