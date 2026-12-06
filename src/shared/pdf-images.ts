import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

function nameString(value: unknown): string {
  if (value instanceof PDFName) return value.asString().replace(/^\//, '');
  return '';
}

function numberValue(value: unknown): number | undefined {
  if (value && typeof value === 'object' && 'asNumber' in value) {
    const num = (value as { asNumber: () => number }).asNumber();
    return Number.isFinite(num) ? num : undefined;
  }
  return undefined;
}

function filterNames(stream: PDFRawStream): string[] {
  const filter = stream.dict.get(PDFName.of('Filter'));
  if (filter instanceof PDFName) return [nameString(filter)];
  if (filter instanceof PDFArray) {
    return filter.asArray().map((entry) => nameString(entry));
  }
  return [];
}

function componentCount(colorSpace: unknown): number | null {
  const name =
    colorSpace instanceof PDFName
      ? nameString(colorSpace)
      : colorSpace instanceof PDFArray
        ? nameString(colorSpace.get(0))
        : '';
  if (name.includes('Gray')) return 1;
  if (name.includes('CMYK')) return 4;
  if (name.includes('RGB') || name.includes('ICCBased')) return 3;
  return null;
}

/**
 * Extracts embedded raster images from PDF pages.
 * JPEG (DCTDecode) streams are copied verbatim; FlateDecode streams are
 * decoded to raw pixels and re-encoded as PNG. Indexed/CMYK-flate and
 * non-8-bit images are skipped rather than exported corrupted.
 */
export async function extractPdfImages(
  inputPaths: string[],
  outputDir: string
): Promise<string[]> {
  await fs.mkdir(toLongSafePath(outputDir), { recursive: true });
  const outputs: string[] = [];
  const seenHashes = new Set<string>();
  let counter = 0;

  for (const inputPath of inputPaths) {
    const bytes = await fs.readFile(toLongSafePath(inputPath));
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const baseName = path.parse(inputPath).name;

    for (const page of doc.getPages()) {
      const resources = page.node.Resources();
      if (!resources) continue;
      const xobjects = resources.get(PDFName.of('XObject'));
      if (!(xobjects instanceof PDFDict)) continue;

      const smaskKeys = new Set<string>();
      for (const [, ref] of xobjects.entries()) {
        const resolved = doc.context.lookup(ref);
        if (resolved instanceof PDFRawStream) {
          const smask = resolved.dict.get(PDFName.of('SMask'));
          if (smask) smaskKeys.add(String(smask));
        }
      }

      for (const [, ref] of xobjects.entries()) {
        if (smaskKeys.has(String(ref))) continue;
        const stream = doc.context.lookup(ref);
        if (!(stream instanceof PDFRawStream)) continue;
        if (nameString(stream.dict.get(PDFName.of('Subtype'))) !== 'Image') continue;

        const width = numberValue(stream.dict.get(PDFName.of('Width')));
        const height = numberValue(stream.dict.get(PDFName.of('Height')));
        const bits = numberValue(stream.dict.get(PDFName.of('BitsPerComponent'))) ?? 8;
        if (!width || !height || bits !== 8) continue;

        const filters = filterNames(stream);
        const hash = crypto
          .createHash('sha1')
          .update(Buffer.from(stream.getContents()))
          .digest('hex');
        if (seenHashes.has(hash)) continue;
        seenHashes.add(hash);

        counter += 1;
        if (filters.includes('DCTDecode')) {
          const outPath = await resolveUniqueFilePath(
            outputDir,
            `${baseName}-img-${counter}`,
            'jpg'
          );
          await fs.writeFile(toLongSafePath(outPath), Buffer.from(stream.getContents()));
          outputs.push(outPath);
          continue;
        }

        const components = componentCount(stream.dict.get(PDFName.of('ColorSpace')));
        if (!components) continue;
        const decoded = decodePDFRawStream(stream).decode();
        let rgb = Buffer.from(decoded);
        if (components === 4) {
          const converted = Buffer.allocUnsafe(width * height * 3);
          for (let i = 0; i < width * height; i += 1) {
            const c = decoded[i * 4] ?? 0;
            const m = decoded[i * 4 + 1] ?? 0;
            const y = decoded[i * 4 + 2] ?? 0;
            const k = decoded[i * 4 + 3] ?? 0;
            converted[i * 3] = 255 - Math.min(255, c + k);
            converted[i * 3 + 1] = 255 - Math.min(255, m + k);
            converted[i * 3 + 2] = 255 - Math.min(255, y + k);
          }
          rgb = converted;
        }
        const expected = width * height * (components === 4 ? 3 : components);
        if (rgb.length < expected) continue;
        const outputChannels = (components === 4 ? 3 : components) as 1 | 3 | 4;
        const pngBuffer = await sharp(rgb, {
          raw: { width, height, channels: outputChannels },
        })
          .png()
          .toBuffer();
        const outPath = await resolveUniqueFilePath(
          outputDir,
          `${baseName}-img-${counter}`,
          'png'
        );
        await fs.writeFile(toLongSafePath(outPath), pngBuffer);
        outputs.push(outPath);
      }
    }
  }
  return outputs;
}
