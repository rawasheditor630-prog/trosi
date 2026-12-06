import fs from 'node:fs/promises';
import path from 'node:path';
import { toLongSafePath } from './path-utils';

function startsWithBytes(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i += 1) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
}

function asciiAt(buf: Buffer, offset: number, len: number): string {
  if (buf.length < offset + len) return '';
  return buf.subarray(offset, offset + len).toString('ascii');
}

function detectZipSubtype(buf: Buffer, ext: string): string {
  const text = buf.toString('latin1');
  if (text.includes('word/')) return 'docx';
  if (text.includes('xl/')) return 'xlsx';
  if (text.includes('ppt/')) return 'pptx';
  if (text.includes('3D/3dmodel.model') || text.includes('[Content_Types].xml') && ext === '3mf') return '3mf';
  if (text.includes('mimetypeapplication/vnd.oasis.opendocument.spreadsheet')) return 'ods';
  if (ext === 'docx' || ext === 'xlsx' || ext === 'pptx' || ext === 'ods' || ext === '3mf') {
    return ext;
  }
  return 'zip';
}

/**
 * Detects file format using binary magic bytes first, falling back to
 * structural text inspection and finally file extension for headerless text formats.
 */
export function detectFormatFromBuffer(buf: Buffer, filePath: string): string {
  const ext = path.extname(filePath).replace(/^\./, '').toLowerCase();

  if (startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWithBytes(buf, [0xff, 0xd8, 0xff])) return 'jpg';
  if (asciiAt(buf, 0, 4) === 'RIFF' && asciiAt(buf, 8, 4) === 'WEBP') return 'webp';
  if (asciiAt(buf, 0, 4) === 'RIFF' && asciiAt(buf, 8, 4) === 'WAVE') return 'wav';
  if (asciiAt(buf, 0, 4) === 'RIFF' && asciiAt(buf, 8, 4) === 'AVI ') return 'avi';
  if (asciiAt(buf, 0, 6) === 'GIF87a' || asciiAt(buf, 0, 6) === 'GIF89a') return 'gif';
  if (startsWithBytes(buf, [0x42, 0x4d])) return 'bmp';
  if (startsWithBytes(buf, [0x49, 0x49, 0x2a, 0x00]) || startsWithBytes(buf, [0x4d, 0x4d, 0x00, 0x2a])) return 'tiff';
  if (startsWithBytes(buf, [0x00, 0x00, 0x01, 0x00])) return 'ico';
  if (asciiAt(buf, 0, 5) === '%PDF-') return 'pdf';
  if (asciiAt(buf, 0, 4) === 'fLaC') return 'flac';
  if (asciiAt(buf, 0, 4) === 'OggS') {
    const head = buf.subarray(0, 64).toString('latin1');
    return head.includes('OpusHead') ? 'opus' : 'ogg';
  }
  if (asciiAt(buf, 0, 3) === 'ID3' || (buf.length >= 2 && buf[0] === 0xff && ((buf[1] ?? 0) & 0xe0) === 0xe0)) {
    return ext === 'aac' ? 'aac' : 'mp3';
  }
  if (startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3])) {
    const head = buf.subarray(0, 64).toString('latin1');
    return head.includes('webm') ? 'webm' : 'mkv';
  }
  if (asciiAt(buf, 4, 4) === 'ftyp') {
    const brand = asciiAt(buf, 8, 4).toLowerCase();
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'mif2', 'msf1'].includes(brand)) {
      return 'heic';
    }
    if (brand === 'm4a ') return 'm4a';
    if (brand === 'qt  ') return 'mov';
    return ext === 'm4a' || ext === 'mov' || ext === 'avif' ? ext : 'mp4';
  }
  if (startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06])) {
    return detectZipSubtype(buf, ext);
  }
  if (startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return ext === 'xls' ? 'xls' : ext || 'ole';
  }
  if (asciiAt(buf, 0, 4) === 'wOFF') return 'woff';
  if (asciiAt(buf, 0, 4) === 'wOF2') return 'woff2';
  if (asciiAt(buf, 0, 4) === 'OTTO') return 'otf';
  if (startsWithBytes(buf, [0x00, 0x01, 0x00, 0x00]) || asciiAt(buf, 0, 4) === 'true') return 'ttf';
  if (asciiAt(buf, 0, 4) === 'glTF') return 'glb';
  if (asciiAt(buf, 0, 18) === 'Kaydara FBX Binary') return 'fbx';
  if (startsWithBytes(buf, [0x4d, 0x4d]) && ext === '3ds') return '3ds';
  if (asciiAt(buf, 0, 3) === 'ply') return 'ply';

  // Text-based formats inspection
  const sample = buf.subarray(0, 1024).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (sample.startsWith('<svg') || (sample.startsWith('<?xml') && sample.includes('<svg'))) return 'svg';
  if (sample.includes('<COLLADA')) return 'dae';
  if (sample.startsWith('solid ') && ext === 'stl') return 'stl';
  if (sample.startsWith('{') || sample.startsWith('[')) {
    if (ext === 'gltf' || sample.includes('"asset"') && sample.includes('"meshes"')) return 'gltf';
    return 'json';
  }
  if (ext === 'jpeg') return 'jpg';
  if (ext === 'tif') return 'tiff';
  if (ext === 'markdown') return 'md';

  return ext || 'unknown';
}

export async function detectFileFormat(filePath: string): Promise<string> {
  const handle = await fs.open(toLongSafePath(filePath), 'r');
  try {
    const buffer = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return detectFormatFromBuffer(buffer.subarray(0, bytesRead), filePath);
  } finally {
    await handle.close();
  }
}
