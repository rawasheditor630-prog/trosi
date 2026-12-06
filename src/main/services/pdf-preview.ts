import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { extractPdfImages } from '@converters/pdf/extract-images';
import { toLongSafePath } from '@shared/path-utils';
import { readImagePreview, type ImagePreviewResult } from './image-preview';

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
 * Preview for a PDF page: extracts the first embedded raster image (the
 * common case for scanned/photo PDFs) into a temp folder and previews it.
 * Vector-only pages have no embedded raster and surface as unsupported.
 */
export async function readPdfPreview(
  filePath: string,
  maxDimension = 320
): Promise<ImagePreviewResult> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trosi-pdf-preview-'));
  try {
    const outputs = await extractPdfImages([filePath], tempDir);
    const first = outputs[0];
    if (!first) throw new Error('PDF_PREVIEW_UNSUPPORTED');
    return await readImagePreview(first, maxDimension);
  } finally {
    await removeDirQuietly(tempDir);
  }
}
