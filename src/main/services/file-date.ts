import fs from 'node:fs/promises';
import sharp from 'sharp';
import { toLongSafePath } from '@shared/path-utils';

export interface FileDateParts {
  date: string;
  time: string;
}

function formatDate(d: Date): FileDateParts {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`,
    time: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
  };
}

function parseExifDateTime(buffer: Buffer): Date | null {
  try {
    if (buffer.length < 8) return null;
    const littleEndian = buffer[0] === 0x49 && buffer[1] === 0x49;
    const bigEndian = buffer[0] === 0x4d && buffer[1] === 0x4d;
    if (!littleEndian && !bigEndian) return null;
    const u16 = (off: number) => (littleEndian ? buffer.readUInt16LE(off) : buffer.readUInt16BE(off));
    const u32 = (off: number) => (littleEndian ? buffer.readUInt32LE(off) : buffer.readUInt32BE(off));
    if (u16(2) !== 42) return null;
    const ifdOffset = u32(4);

    const readIfd = (offset: number) => {
      const entries = u16(offset);
      const tags = new Map<number, string>();
      let exifOffset: number | undefined;
      for (let i = 0; i < entries; i += 1) {
        const entry = offset + 2 + i * 12;
        if (entry + 12 > buffer.length) break;
        const tag = u16(entry);
        const type = u16(entry + 2);
        const count = u32(entry + 4);
        const valueOffset = entry + 8;
        if (tag === 0x8769) exifOffset = u32(valueOffset);
        if (type !== 2) continue; // ASCII only
        const byteLength = count;
        const dataOffset = byteLength <= 4 ? valueOffset : u32(valueOffset);
        if (dataOffset >= buffer.length) continue;
        const text = buffer
          .subarray(dataOffset, Math.min(buffer.length, dataOffset + byteLength))
          .toString('ascii')
          .replace(/\0.*$/s, '')
          .trim();
        if (text) tags.set(tag, text);
      }
      return { tags, exifOffset };
    };

    const parse = (value?: string): Date | null => {
      if (!value) return null;
      const m = value.match(/(\d{4}):(\d{2}):(\d{2})[ ](\d{2}):(\d{2}):(\d{2})/);
      if (!m) return null;
      const d = new Date(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6])
      );
      return Number.isFinite(d.getTime()) ? d : null;
    };

    const root = readIfd(ifdOffset);
    const original = parse(root.tags.get(0x9003) ?? root.tags.get(0x0132));
    if (original) return original;
    if (root.exifOffset) {
      const exif = readIfd(root.exifOffset);
      const parsed = parse(exif.tags.get(0x9003));
      if (parsed) return parsed;
    }
    return parse(root.tags.get(0x0132));
  } catch {
    return null;
  }
}

/**
 * Returns {date: YYYYMMDD, time: HHMMSS} for batch-rename patterns.
 * Prefers EXIF DateTimeOriginal for images, falls back to file mtime.
 */
export async function getFileDateParts(filePath: string): Promise<FileDateParts> {
  const safePath = toLongSafePath(filePath);
  try {
    const metadata = await sharp(safePath, { failOnError: false }).metadata();
    if (metadata.exif) {
      const parsed = parseExifDateTime(Buffer.from(metadata.exif));
      if (parsed) return formatDate(parsed);
    }
  } catch {
    // Fall through to mtime.
  }
  const stat = await fs.stat(safePath);
  return formatDate(stat.mtime);
}
