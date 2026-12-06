const INVALID_WIN_CHARS = /[<>:"/\\|?*]/g;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Strips characters forbidden on Windows filesystems, control chars,
 * trailing dots/spaces, and reserved Windows device names.
 */
export function sanitizeWindowsName(raw: string, fallback = 'output'): string {
  const withoutControl = Array.from(raw)
    .filter((ch) => ch.charCodeAt(0) >= 0x20)
    .join('');

  let cleaned = withoutControl
    .replace(INVALID_WIN_CHARS, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');

  if (!cleaned) {
    cleaned = fallback;
  }

  const base = cleaned.split('.')[0] ?? cleaned;
  if (WINDOWS_RESERVED.test(base)) {
    cleaned = `_${cleaned}`;
  }

  return cleaned.slice(0, 180);
}

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/**
 * Natural sort comparator ("2" before "10") supporting Arabic and Latin filenames.
 */
export function compareNatural(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

/**
 * Expands naming templates like "{video}_{fps}fps" or "frame_{number}" safely.
 */
export function renderNameTemplate(
  template: string,
  vars: Record<string, string | number>,
  fallback = 'output'
): string {
  const expanded = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    const value = vars[key];
    return value === undefined ? '' : String(value);
  });
  return sanitizeWindowsName(expanded, fallback);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}
