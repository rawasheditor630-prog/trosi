import fs from 'node:fs/promises';
import path from 'node:path';
import mammoth from 'mammoth';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { sanitizeHtmlOffline } from '@shared/svg-sanitizer';

export const docxConverter: ConverterManifest = {
  id: 'document-docx',
  category: 'document',
  labelKey: 'converters.docx',
  inputs: ['docx'],
  outputs: ['html', 'txt'],
  concurrencyClass: 'light',
  options: [],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(20);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const buffer = await fs.readFile(toLongSafePath(ctx.inputPath));
    const baseName = path.parse(ctx.inputPath).name;
    const target = ctx.targetFormat.toLowerCase();

    if (target === 'txt') {
      const result = await mammoth.extractRawText({ buffer });
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'txt');
      await fs.writeFile(toLongSafePath(outPath), `\uFEFF${result.value}`, 'utf8');
      ctx.onProgress?.(100);
      return { outputPaths: [outPath] };
    }

    if (target === 'html') {
      const result = await mammoth.convertToHtml({ buffer });
      const safeBody = sanitizeHtmlOffline(result.value);
      const doc = `<!doctype html><html lang="ar" dir="auto"><head><meta charset="utf-8"><title>${baseName}</title><style>body{font-family:sans-serif;max-width:820px;margin:32px auto;padding:0 20px;line-height:1.7;color:#1d1d1f}</style></head><body>${safeBody}</body></html>`;
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'html');
      await fs.writeFile(toLongSafePath(outPath), doc, 'utf8');
      ctx.onProgress?.(100);
      return { outputPaths: [outPath] };
    }

    throw new Error(`Unsupported DOCX target format: ${target}`);
  },
};
