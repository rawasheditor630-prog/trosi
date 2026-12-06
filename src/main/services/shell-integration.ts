import { execFile } from 'node:child_process';

export interface ContextMenuInvocation {
  action: 'convert' | 'more' | 'folder' | 'merge-pdf' | 'image-size';
  targetFormat?: string;
  filePaths: string[];
}

export const IMAGE_SIZE_PRESETS = [
  { key: 'S', width: 800 },
  { key: 'M', width: 1600 },
  { key: 'L', width: 2560 },
] as const;

export const IMAGE_CONTEXT_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'bmp',
  'gif',
  'tif',
  'tiff',
  'avif',
  'heic',
  'heif',
]);

export function imageSizeWidth(key: string): number | null {
  const preset = IMAGE_SIZE_PRESETS.find((p) => p.key === key.toUpperCase());
  return preset ? preset.width : null;
}

/**
 * Parses CLI / Windows Explorer shell-verb arguments into structured context actions.
 */
export function parseContextMenuArgs(argv: string[]): ContextMenuInvocation | null {
  const convertIdx = argv.indexOf('--context-convert');
  if (convertIdx !== -1 && argv[convertIdx + 1] && argv[convertIdx + 2]) {
    return {
      action: 'convert',
      targetFormat: argv[convertIdx + 1],
      filePaths: argv.slice(convertIdx + 2).filter((arg) => !arg.startsWith('--')),
    };
  }

  const moreIdx = argv.indexOf('--context-more');
  if (moreIdx !== -1 && argv[moreIdx + 1]) {
    return {
      action: 'more',
      filePaths: argv.slice(moreIdx + 1).filter((arg) => !arg.startsWith('--')),
    };
  }

  const folderIdx = argv.indexOf('--context-folder');
  if (folderIdx !== -1 && argv[folderIdx + 1]) {
    return {
      action: 'folder',
      filePaths: [argv[folderIdx + 1] ?? ''],
    };
  }

  const imageSizeIdx = argv.indexOf('--context-image-size');
  if (imageSizeIdx !== -1 && argv[imageSizeIdx + 1]) {
    return {
      action: 'image-size',
      targetFormat: argv[imageSizeIdx + 1],
      filePaths: argv.slice(imageSizeIdx + 2).filter((arg) => !arg.startsWith('--')),
    };
  }

  const mergePdfIdx = argv.indexOf('--context-merge-pdf');
  if (mergePdfIdx !== -1 && argv[mergePdfIdx + 1]) {
    return {
      action: 'merge-pdf',
      filePaths: [argv[mergePdfIdx + 1] ?? ''],
    };
  }

  return null;
}

/**
 * Merges rapid simultaneous Windows Explorer context-menu launches (15+ selected files)
 * into a single batch dispatch rather than spawning separate conversion batches per file.
 */
export class ContextMenuBatchAggregator {
  private pending: ContextMenuInvocation | null = null;
  private timer: NodeJS.Timeout | null = null;
  private readonly windowMs: number;
  private readonly onFlush: (batch: ContextMenuInvocation) => void;

  constructor(onFlush: (batch: ContextMenuInvocation) => void, windowMs = 320) {
    this.onFlush = onFlush;
    this.windowMs = windowMs;
  }

  enqueue(invocation: ContextMenuInvocation): void {
    if (
      this.pending &&
      this.pending.action === invocation.action &&
      this.pending.targetFormat === invocation.targetFormat
    ) {
      const existing = new Set(this.pending.filePaths);
      for (const p of invocation.filePaths) existing.add(p);
      this.pending.filePaths = Array.from(existing);
    } else {
      if (this.pending) {
        this.flushNow();
      }
      this.pending = {
        action: invocation.action,
        targetFormat: invocation.targetFormat,
        filePaths: [...invocation.filePaths],
      };
    }

    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flushNow(), this.windowMs);
  }

  flushNow(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.pending) return;
    const batch = this.pending;
    this.pending = null;
    this.onFlush(batch);
  }
}

/**
 * Checks whether another Windows application is currently running fullscreen
 * (games, video players, presentations) using Win32 SHQueryUserNotificationState.
 * Returns false on non-Windows platforms.
 */
export function isAnotherAppFullscreen(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false);

  const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class FullscreenProbe {
  [DllImport("shell32.dll")]
  public static extern int SHQueryUserNotificationState(out int state);
}
"@
$state = 0
[FullscreenProbe]::SHQueryUserNotificationState([ref]$state) | Out-Null
Write-Output $state
`;

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 1500, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve(false);
          return;
        }
        const code = Number(stdout.trim());
        // 2 = QUNS_BUSY (fullscreen), 3 = QUNS_RUNNING_D3D_FULL_SCREEN, 4 = QUNS_PRESENTATION_MODE
        resolve(code === 2 || code === 3 || code === 4);
      }
    );
  });
}

export function buildExtensionTargets(
  capabilities: Array<{ inputs: string[] }>,
  getSupportedTargets: (format: string) => string[]
): Record<string, string[]> {
  const extTargets: Record<string, string[]> = {};
  for (const cap of capabilities) {
    for (const inp of cap.inputs) {
      if (inp === 'any') continue;
      extTargets[inp] = getSupportedTargets(inp);
    }
  }
  return extTargets;
}

/**
 * Registers or unregisters per-user (HKCU) Windows Explorer context menus for
 * each supported extension dynamically so only valid targets appear per type.
 */
export async function syncWindowsContextMenus(
  enabled: boolean,
  exePath: string,
  extensionTargets: Record<string, string[]>
): Promise<boolean> {
  if (process.platform !== 'win32') return false;

  const runReg = (args: string[]) =>
    new Promise<void>((resolve) => {
      execFile('reg.exe', args, { windowsHide: true }, () => resolve());
    });

  for (const [ext, targets] of Object.entries(extensionTargets)) {
    const baseKey = `HKCU\\Software\\Classes\\SystemFileAssociations\\.${ext}\\shell\\TrosiTo`;
    const legacyBaseKey = `HKCU\\Software\\Classes\\SystemFileAssociations\\.${ext}\\shell\\ConverterTo`;
    await runReg(['delete', legacyBaseKey, '/f']);
    if (!enabled) {
      await runReg(['delete', baseKey, '/f']);
      continue;
    }

    await runReg(['add', baseKey, '/v', 'MUIVerb', '/t', 'REG_SZ', '/d', 'Trosi • تحويل ذكي', '/f']);
    await runReg(['add', baseKey, '/v', 'Icon', '/t', 'REG_SZ', '/d', `"${exePath}",0`, '/f']);
    await runReg(['add', baseKey, '/v', 'MultiSelectModel', '/t', 'REG_SZ', '/d', 'Player', '/f']);
    await runReg(['add', baseKey, '/v', 'SubCommands', '/t', 'REG_SZ', '/d', '', '/f']);

    for (let i = 0; i < Math.min(targets.length, 8); i += 1) {
      const target = targets[i];
      if (!target) continue;
      const subKey = `${baseKey}\\shell\\${String(i + 1).padStart(2, '0')}_${target}`;
      await runReg(['add', subKey, '/ve', '/t', 'REG_SZ', '/d', target.toUpperCase(), '/f']);
      await runReg([
        'add',
        `${subKey}\\command`,
        '/ve',
        '/t',
        'REG_SZ',
        '/d',
        `"${exePath}" --context-convert ${target} "%1"`,
        '/f',
      ]);
    }

    if (IMAGE_CONTEXT_EXTENSIONS.has(ext.toLowerCase())) {
      for (const preset of IMAGE_SIZE_PRESETS) {
        const sizeKey = `${baseKey}\\shell\\img${preset.key}_${ext}`;
        await runReg(['add', sizeKey, '/ve', '/t', 'REG_SZ', '/d', `${preset.key} (${preset.width})`, '/f']);
        await runReg([
          'add',
          `${sizeKey}\\command`,
          '/ve',
          '/t',
          'REG_SZ',
          '/d',
          `"${exePath}" --context-image-size ${preset.key} "%1"`,
          '/f',
        ]);
      }
      const customKey = `${baseKey}\\shell\\imgCustom_${ext}`;
      await runReg(['add', customKey, '/ve', '/t', 'REG_SZ', '/d', 'مخصص...', '/f']);
      await runReg([
        'add',
        `${customKey}\\command`,
        '/ve',
        '/t',
        'REG_SZ',
        '/d',
        `"${exePath}" --context-image-size custom "%1"`,
        '/f',
      ]);
    }

    const moreKey = `${baseKey}\\shell\\99_more`;
    await runReg(['add', moreKey, '/ve', '/t', 'REG_SZ', '/d', 'إعدادات أكثر...', '/f']);
    await runReg([
      'add',
      `${moreKey}\\command`,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      `"${exePath}" --context-more "%1"`,
      '/f',
    ]);
  }

  const folderVerbs: Array<{ key: string; arg: string }> = [
    { key: 'Directory', arg: '%1' },
    { key: 'DesktopBackground', arg: '%v' },
  ];
  for (const { key, arg } of folderVerbs) {
    const verbKey = `HKCU\\Software\\Classes\\${key}\\shell\\TrosiTo`;
    if (!enabled) {
      await runReg(['delete', verbKey, '/f']);
      continue;
    }
    await runReg(['add', verbKey, '/v', 'MUIVerb', '/t', 'REG_SZ', '/d', 'Trosi • تحويل ذكي', '/f']);
    await runReg(['add', verbKey, '/v', 'Icon', '/t', 'REG_SZ', '/d', `"${exePath}",0`, '/f']);
    await runReg([
      'add',
      `${verbKey}\\command`,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      `"${exePath}" --context-folder "${arg}"`,
      '/f',
    ]);
  }

  const allFilesKey = 'HKCU\\Software\\Classes\\*\\shell\\TrosiOpen';
  if (!enabled) {
    await runReg(['delete', allFilesKey, '/f']);
  } else {
    await runReg(['add', allFilesKey, '/v', 'MUIVerb', '/t', 'REG_SZ', '/d', 'فتح في Trosi', '/f']);
    await runReg(['add', allFilesKey, '/v', 'Icon', '/t', 'REG_SZ', '/d', `"${exePath}",0`, '/f']);
    await runReg([
      'add',
      `${allFilesKey}\\command`,
      '/ve',
      '/t',
      'REG_SZ',
      '/d',
      `"${exePath}" --context-more "%1"`,
      '/f',
    ]);
  }

  return true;
}
