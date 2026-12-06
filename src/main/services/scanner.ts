import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { FileScanItem, FolderGroupSummary, FolderScanSummary } from '@shared/types';
import { detectFileFormat } from '@shared/file-signatures';
import { compareNatural, toLongSafePath } from '@shared/path-utils';
import { converterRegistry } from '@converters/registry';

async function collectFiles(
  targetPath: string,
  includeSubfolders: boolean,
  rootBase: string,
  acc: Array<{ filePath: string; relativePath: string; sizeBytes: number }>
): Promise<void> {
  const safePath = toLongSafePath(targetPath);
  const stat = await fs.stat(safePath);

  if (stat.isFile()) {
    acc.push({
      filePath: targetPath,
      relativePath: path.relative(rootBase, targetPath) || path.basename(targetPath),
      sizeBytes: stat.size,
    });
    return;
  }

  if (stat.isDirectory()) {
    const entries = await fs.readdir(safePath, { withFileTypes: true });
    entries.sort((a, b) => compareNatural(a.name, b.name));
    for (const entry of entries) {
      const childPath = path.join(targetPath, entry.name);
      if (entry.isFile()) {
        const childStat = await fs.stat(toLongSafePath(childPath));
        acc.push({
          filePath: childPath,
          relativePath: path.relative(rootBase, childPath),
          sizeBytes: childStat.size,
        });
      } else if (entry.isDirectory() && includeSubfolders) {
        await collectFiles(childPath, true, rootBase, acc);
      }
    }
  }
}

export async function scanInputPaths(
  inputPaths: string[],
  includeSubfolders: boolean
): Promise<FolderScanSummary> {
  const firstPath = inputPaths[0] ?? '';
  let rootDir = firstPath;
  try {
    const firstStat = await fs.stat(toLongSafePath(firstPath));
    if (firstStat.isFile()) {
      rootDir = path.dirname(firstPath);
    }
  } catch {
    rootDir = path.dirname(firstPath);
  }

  const rawFiles: Array<{ filePath: string; relativePath: string; sizeBytes: number }> = [];
  for (const inputPath of inputPaths) {
    try {
      await collectFiles(inputPath, includeSubfolders, rootDir, rawFiles);
    } catch {
      // Skip inaccessible paths cleanly without crashing the scan
    }
  }

  const items: FileScanItem[] = [];
  const groupMap = new Map<string, FolderGroupSummary>();
  let totalBytes = 0;
  let supportedFiles = 0;
  let unsupportedFiles = 0;

  for (const raw of rawFiles) {
    let detectedFormat = 'unknown';
    try {
      detectedFormat = await detectFileFormat(raw.filePath);
    } catch {
      detectedFormat = path.extname(raw.filePath).replace(/^\./, '').toLowerCase() || 'unknown';
    }

    const category = converterRegistry.getCategoryForFormat(detectedFormat);
    const supportedTargets =
      category === 'unsupported'
        ? []
        : converterRegistry.getSupportedTargetsForFormat(detectedFormat);

    if (category === 'unsupported') unsupportedFiles += 1;
    else supportedFiles += 1;
    totalBytes += raw.sizeBytes;

    const item: FileScanItem = {
      id: crypto.randomUUID(),
      filePath: raw.filePath,
      fileName: path.basename(raw.filePath),
      relativePath: raw.relativePath,
      extension: path.extname(raw.filePath).replace(/^\./, '').toLowerCase(),
      detectedFormat,
      category,
      sizeBytes: raw.sizeBytes,
      supportedTargets,
    };
    items.push(item);

    const existing = groupMap.get(detectedFormat);
    if (existing) {
      existing.count += 1;
      existing.totalBytes += raw.sizeBytes;
    } else {
      groupMap.set(detectedFormat, {
        format: detectedFormat,
        category,
        count: 1,
        totalBytes: raw.sizeBytes,
        supportedTargets,
      });
    }
  }

  items.sort((a, b) => compareNatural(a.relativePath, b.relativePath));
  const groups = Array.from(groupMap.values()).sort((a, b) => b.count - a.count);

  return {
    rootDir,
    includeSubfolders,
    totalFiles: items.length,
    supportedFiles,
    unsupportedFiles,
    totalBytes,
    groups,
    items,
  };
}
