import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';
import yauzl from 'yauzl';
import type { ConverterManifest } from '@shared/types';
import {
  resolveContainedPath,
  resolveUniqueDirPath,
  resolveUniqueFilePath,
  toLongSafePath,
} from '@shared/path-utils';

async function addPathToZip(zip: yazl.ZipFile, sourcePath: string, archivePrefix: string): Promise<void> {
  const safePath = toLongSafePath(sourcePath);
  const stat = await fsp.stat(safePath);
  if (stat.isDirectory()) {
    const entries = await fsp.readdir(safePath);
    if (entries.length === 0) {
      zip.addEmptyDirectory(archivePrefix);
      return;
    }
    for (const entry of entries) {
      const fullChild = path.join(sourcePath, entry);
      const childPrefix = archivePrefix ? `${archivePrefix}/${entry}` : entry;
      await addPathToZip(zip, fullChild, childPrefix);
    }
    return;
  }
  zip.addFile(safePath, archivePrefix, { compress: true });
}

export async function createZipArchive(
  inputPaths: string[],
  outputDir: string,
  archiveBaseName: string
): Promise<string> {
  await fsp.mkdir(toLongSafePath(outputDir), { recursive: true });
  const outputPath = await resolveUniqueFilePath(outputDir, archiveBaseName, 'zip');
  const zip = new yazl.ZipFile();

  for (const inputPath of inputPaths) {
    await addPathToZip(zip, inputPath, path.basename(inputPath));
  }

  await new Promise<void>((resolve, reject) => {
    const outStream = fs.createWriteStream(toLongSafePath(outputPath));
    zip.outputStream.on('error', reject);
    outStream.on('error', reject);
    outStream.on('close', () => resolve());
    zip.outputStream.pipe(outStream);
    zip.end();
  });

  return outputPath;
}

export async function extractZipArchive(zipPath: string, outputDir: string): Promise<string> {
  await fsp.mkdir(toLongSafePath(outputDir), { recursive: true });
  const targetFolder = await resolveUniqueDirPath(outputDir, path.parse(zipPath).name);
  await fsp.mkdir(toLongSafePath(targetFolder), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    yauzl.open(
      toLongSafePath(zipPath),
      { lazyEntries: true, decodeStrings: true },
      (openErr, zipfile) => {
        if (openErr || !zipfile) {
          reject(openErr ?? new Error('Unable to open ZIP archive.'));
          return;
        }

        zipfile.readEntry();
        zipfile.on('entry', (entry: yauzl.Entry) => {
          try {
            const destPath = resolveContainedPath(targetFolder, entry.fileName);
            if (/\/$/.test(entry.fileName)) {
              fsp
                .mkdir(toLongSafePath(destPath), { recursive: true })
                .then(() => zipfile.readEntry())
                .catch(reject);
              return;
            }

            fsp
              .mkdir(toLongSafePath(path.dirname(destPath)), { recursive: true })
              .then(() => {
                zipfile.openReadStream(entry, (streamErr, readStream) => {
                  if (streamErr || !readStream) {
                    reject(streamErr ?? new Error('Failed reading ZIP entry stream.'));
                    return;
                  }
                  const writeStream = fs.createWriteStream(toLongSafePath(destPath));
                  pipeline(readStream, writeStream)
                    .then(() => zipfile.readEntry())
                    .catch(reject);
                });
              })
              .catch(reject);
          } catch (securityErr) {
            zipfile.close();
            reject(securityErr);
          }
        });

        zipfile.on('end', () => resolve());
        zipfile.on('error', reject);
      }
    );
  });

  return targetFolder;
}

export const zipConverter: ConverterManifest = {
  id: 'archive-zip',
  category: 'archive',
  labelKey: 'converters.archiveZip',
  inputs: ['zip', 'any'],
  outputs: ['zip', 'extract'],
  concurrencyClass: 'medium',
  options: [],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    ctx.onProgress?.(20);

    const target = ctx.targetFormat.toLowerCase();
    if (target === 'extract') {
      const folder = await extractZipArchive(ctx.inputPath, ctx.outputDir);
      ctx.onProgress?.(100);
      return { outputPaths: [folder] };
    }

    const inputs = [ctx.inputPath, ...(ctx.additionalInputPaths ?? [])];
    const baseName =
      inputs.length > 1 ? 'archive' : path.parse(ctx.inputPath).name;
    const outZip = await createZipArchive(inputs, ctx.outputDir, baseName);
    ctx.onProgress?.(100);
    return { outputPaths: [outZip] };
  },
};
