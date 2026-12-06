import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { toLongSafePath } from '@shared/path-utils';

export interface ImagePreviewResult {
  dataUrl: string;
  width: number;
  height: number;
  format: string;
}

const PREVIEW_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const PREVIEW_FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_INPUT_BYTES = 64 * 1024 * 1024;
const MIN_DIMENSION = 64;
const MAX_DIMENSION = 2048;

/**
 * Loads a local image as a small data-URL preview for the renderer.
 * The file never leaves the device and is never exposed through a
 * `file://` URL: the main process validates the extension, size and the
 * decoded format, then returns a resized copy (max dimension bounded).
 */
export async function readImagePreview(
  filePath: string,
  maxDimension = 1024
): Promise<ImagePreviewResult> {
  const extension = path.extname(filePath).toLowerCase();
  if (!PREVIEW_EXTENSIONS.has(extension)) {
    throw new Error('IMAGE_PREVIEW_UNSUPPORTED');
  }

  const safePath = toLongSafePath(filePath);
  const stat = await fs.stat(safePath);
  if (!stat.isFile() || stat.size > MAX_INPUT_BYTES) {
    throw new Error('IMAGE_PREVIEW_TOO_LARGE');
  }

  const metadata = await sharp(safePath, { failOnError: true }).metadata();
  if (!metadata.format || !PREVIEW_FORMATS.has(metadata.format)) {
    throw new Error('IMAGE_PREVIEW_UNSUPPORTED');
  }

  const boundedDimension = Math.min(
    MAX_DIMENSION,
    Math.max(MIN_DIMENSION, Math.floor(maxDimension) || MIN_DIMENSION)
  );

  let pipeline = sharp(safePath, { failOnError: true })
    .rotate()
    .resize({
      width: boundedDimension,
      height: boundedDimension,
      fit: 'inside',
      withoutEnlargement: true,
    });
  pipeline =
    metadata.format === 'jpeg' ? pipeline.jpeg({ quality: 82 }) : pipeline.png();

  const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
  const mime = info.format === 'jpeg' ? 'image/jpeg' : 'image/png';

  return {
    dataUrl: `data:${mime};base64,${data.toString('base64')}`,
    width: info.width,
    height: info.height,
    format: info.format,
  };
}
