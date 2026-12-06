import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

export const officePdfConverter: ConverterManifest = {
  id: 'document-office-pdf',
  category: 'document',
  labelKey: 'converters.officeToPdf',
  inputs: ['docx', 'xlsx', 'pptx'],
  outputs: ['pdf'],
  concurrencyClass: 'heavy',
  requiresComponent: 'libreoffice',
  options: [],
  async convert(ctx) {
    const sofficePath = ctx.resolveComponentPath?.('libreoffice');
    if (!sofficePath) {
      throw new Error('COMPONENT_MISSING:libreoffice');
    }

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'converter-lo-'));

    try {
      ctx.onProgress?.(20);
      await new Promise<void>((resolve, reject) => {
        const child = spawn(
          sofficePath,
          ['--headless', '--nologo', '--nofirststartwizard', '--convert-to', 'pdf', '--outdir', tempDir, ctx.inputPath],
          { windowsHide: true }
        );
        let stderr = '';
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString('utf8');
        });
        child.on('error', reject);
        child.on('close', (code) => {
          if (code === 0) resolve();
          else reject(new Error(stderr.trim() || `LibreOffice exited with code ${code}`));
        });
      });

      const baseName = path.parse(ctx.inputPath).name;
      const produced = path.join(tempDir, `${baseName}.pdf`);
      const finalPath = await resolveUniqueFilePath(ctx.outputDir, baseName, 'pdf');
      const data = await fs.readFile(produced);
      await fs.writeFile(toLongSafePath(finalPath), data);

      ctx.onProgress?.(100);
      return { outputPaths: [finalPath] };
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  },
};
