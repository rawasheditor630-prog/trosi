import fs from 'node:fs/promises';
import path from 'node:path';
import { marked } from 'marked';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { sanitizeHtmlOffline } from '@shared/svg-sanitizer';

export const markdownConverter: ConverterManifest = {
  id: 'document-markdown',
  category: 'document',
  labelKey: 'converters.markdown',
  inputs: ['md'],
  outputs: ['html', 'pdf'],
  concurrencyClass: 'light',
  options: [
    {
      key: 'pageSize',
      labelKey: 'options.pageSize',
      type: 'select',
      defaultValue: 'A4',
      choices: [
        { value: 'A4', labelKey: 'options.pageA4' },
        { value: 'Letter', labelKey: 'options.pageLetter' },
      ],
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(20);

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const rawMd = await fs.readFile(toLongSafePath(ctx.inputPath), 'utf8');
    const rendered = await marked.parse(rawMd, { gfm: true, breaks: false });
    const safeBody = sanitizeHtmlOffline(rendered);
    const baseName = path.parse(ctx.inputPath).name;

    const fullHtml = `<!doctype html><html lang="ar" dir="auto"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';"><title>${baseName}</title><style>body{font-family:'IBM Plex Sans Arabic','Inter',sans-serif;max-width:800px;margin:32px auto;padding:0 24px;line-height:1.7;color:#1d1d1f}pre,code{font-family:monospace;background:#f5f5f7;padding:2px 6px;border-radius:6px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d2d2d7;padding:6px 10px}</style></head><body>${safeBody}</body></html>`;

    const target = ctx.targetFormat.toLowerCase();
    if (target === 'html') {
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'html');
      await fs.writeFile(toLongSafePath(outPath), fullHtml, 'utf8');
      ctx.onProgress?.(100);
      return { outputPaths: [outPath] };
    }

    if (target === 'pdf') {
      if (!ctx.renderHtmlToPdf) {
        throw new Error('PRINT_TO_PDF_UNAVAILABLE: Markdown to PDF requires Electron printToPDF.');
      }
      const outPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'pdf');
      await ctx.renderHtmlToPdf(fullHtml, outPath, {
        pageSize: (ctx.options.pageSize as 'A4' | 'Letter') ?? 'A4',
      });
      ctx.onProgress?.(100);
      return { outputPaths: [outPath] };
    }

    throw new Error(`Unsupported Markdown target: ${target}`);
  },
};
