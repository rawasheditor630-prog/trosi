import fs from 'node:fs/promises';
import { toLongSafePath } from '@shared/path-utils';

export interface BinaryFileResult {
  base64: string;
  size: number;
}

/**
 * Reads a local file as base64 for in-app previews (e.g. 3D models).
 * The file never leaves the device; oversized files are rejected before
 * reading so a huge model cannot exhaust renderer memory.
 */
export async function readBinaryFile(
  filePath: string,
  maxBytes: number
): Promise<BinaryFileResult> {
  const safePath = toLongSafePath(filePath);
  const stat = await fs.stat(safePath);
  if (!stat.isFile() || stat.size > maxBytes) {
    throw new Error('FILE_TOO_LARGE');
  }
  const data = await fs.readFile(safePath);
  return { base64: data.toString('base64'), size: data.length };
}
