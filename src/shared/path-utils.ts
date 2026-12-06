import fs from 'node:fs/promises';
import path from 'node:path';
import {
  compareNatural,
  formatBytes,
  renderNameTemplate,
  sanitizeWindowsName,
} from './format-utils';

export { compareNatural, formatBytes, renderNameTemplate, sanitizeWindowsName };

/**
 * Adds the Windows extended-length prefix (\\?\) when running on win32
 * and a path exceeds 240 characters so long Arabic/nested paths never fail.
 */
export function toLongSafePath(filePath: string): string {
  const resolved = path.resolve(filePath);
  if (process.platform !== 'win32') return resolved;
  if (resolved.length < 240 || resolved.startsWith('\\\\?\\')) return resolved;
  if (resolved.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${resolved.slice(2)}`;
  }
  return `\\\\?\\${resolved}`;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(toLongSafePath(targetPath));
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves a non-overwriting file path by appending " (1)", " (2)", etc.
 * Guarantees we never overwrite existing files.
 */
export async function resolveUniqueFilePath(
  outputDir: string,
  baseName: string,
  extension: string
): Promise<string> {
  const safeBase = sanitizeWindowsName(baseName, 'file');
  const cleanExt = extension.replace(/^\.+/, '').toLowerCase();
  const suffix = cleanExt ? `.${cleanExt}` : '';
  let candidate = path.join(outputDir, `${safeBase}${suffix}`);
  let counter = 1;

  while (await pathExists(candidate)) {
    candidate = path.join(outputDir, `${safeBase} (${counter})${suffix}`);
    counter += 1;
  }

  return candidate;
}

/**
 * Resolves a non-overwriting directory path by appending " (1)", " (2)", etc.
 */
export async function resolveUniqueDirPath(parentDir: string, folderName: string): Promise<string> {
  const safeName = sanitizeWindowsName(folderName, 'output');
  let candidate = path.join(parentDir, safeName);
  let counter = 1;

  while (await pathExists(candidate)) {
    candidate = path.join(parentDir, `${safeName} (${counter})`);
    counter += 1;
  }

  return candidate;
}

/**
 * Protects archive extraction against Zip Slip path traversal attacks.
 */
export function resolveContainedPath(rootDir: string, entryName: string): string {
  const normalizedRoot = path.resolve(rootDir);
  const sanitizedSegments = entryName
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg.length > 0 && seg !== '.')
    .map((seg) => (seg === '..' ? '__parent__' : sanitizeWindowsName(seg, '_')));

  const resolved = path.resolve(normalizedRoot, ...sanitizedSegments);
  const relative = path.relative(normalizedRoot, resolved);

  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Unsafe archive path blocked: ${entryName}`);
  }
  return resolved;
}
