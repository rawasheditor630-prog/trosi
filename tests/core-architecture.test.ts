import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import arDict from '../src/renderer/i18n/ar.json';
import enDict from '../src/renderer/i18n/en.json';
import { converterRegistry } from '../src/converters/registry';
import { settingsPatchSchema, startBatchSchema } from '../src/shared/ipc-schemas';
import {
  compareNatural,
  renderNameTemplate,
  resolveContainedPath,
  resolveUniqueFilePath,
  sanitizeWindowsName,
} from '../src/shared/path-utils';
import { estimateVideoFrames } from '../src/shared/frame-math';
import { sanitizeHtmlOffline, sanitizeSvgOffline } from '../src/shared/svg-sanitizer';
import {
  ContextMenuBatchAggregator,
  parseContextMenuArgs,
} from '../src/main/services/shell-integration';

function collectKeysAndValues(obj: Record<string, unknown>, prefix = ''): Array<[string, string]> {
  const result: Array<[string, string]> = [];
  for (const [key, value] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') {
      result.push([nextKey, value]);
    } else if (value && typeof value === 'object') {
      result.push(...collectKeysAndValues(value as Record<string, unknown>, nextKey));
    }
  }
  return result;
}

describe('Core architecture, i18n, security, and math invariants', () => {
  it('registers all implemented converters and exposes capabilities', () => {
    const caps = converterRegistry.listCapabilities();
    expect(caps.length).toBeGreaterThanOrEqual(15);
    expect(converterRegistry.findConverter('png', 'webp')?.id).toBe('image-raster');
    expect(converterRegistry.findConverter('bmp', 'png')?.id).toBe('image-bmp');
    expect(converterRegistry.findConverter('png', 'ico')?.id).toBe('image-ico');
    expect(converterRegistry.findConverter('xlsx', 'csv')?.id).toBe('spreadsheet-sheetjs');
    expect(converterRegistry.findConverter('3mf', 'glb')?.id).toBe('model3d-assimp');
  });

  it('keeps ar.json and en.json keys identical and strictly free of emojis', () => {
    const arEntries = collectKeysAndValues(arDict as Record<string, unknown>);
    const enEntries = collectKeysAndValues(enDict as Record<string, unknown>);
    const arKeys = arEntries.map(([k]) => k).sort();
    const enKeys = enEntries.map(([k]) => k).sort();
    expect(arKeys).toEqual(enKeys);

    const emojiRegex = /\p{Extended_Pictographic}/u;
    for (const [k, val] of [...arEntries, ...enEntries]) {
      expect(emojiRegex.test(val), `Emoji found in i18n key ${k}`).toBe(false);
    }
  });

  it('validates IPC payloads strictly with Zod', () => {
    expect(settingsPatchSchema.safeParse({ locale: 'ar', maxParallelJobs: 4 }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ locale: 'fr' }).success).toBe(false);
    expect(startBatchSchema.safeParse({ items: [], outputDir: '/tmp' }).success).toBe(false);
  });

  it('sanitizes Windows forbidden characters, reserved names, natural sorting, and Zip Slip', async () => {
    expect(sanitizeWindowsName('video:01*?<>|')).toBe('video_01_____');
    expect(sanitizeWindowsName('CON')).toBe('_CON');
    expect(renderNameTemplate('{video}_{fps}fps', { video: 'مقطع 1', fps: 60 })).toBe('مقطع 1_60fps');

    const sorted = ['10.png', '2.png', '1.png', '20.png'].sort(compareNatural);
    expect(sorted).toEqual(['1.png', '2.png', '10.png', '20.png']);

    expect(() => resolveContainedPath('/tmp/out', '../../etc/passwd')).not.toThrow();
    const contained = resolveContainedPath('/tmp/out', '../../etc/passwd');
    expect(contained.startsWith(path.resolve('/tmp/out'))).toBe(true);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'conv-uniq-'));
    try {
      const p1 = await resolveUniqueFilePath(tmpDir, 'photo', 'png');
      await fs.writeFile(p1, 'a');
      const p2 = await resolveUniqueFilePath(tmpDir, 'photo', 'png');
      expect(path.basename(p2)).toBe('photo (1).png');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('strips scripts and external network URLs from SVG and HTML', () => {
    const dirtySvg =
      '<svg onload="evil()"><script>alert(1)</script><image href="https://evil.com/a.png"/></svg>';
    const cleanSvg = sanitizeSvgOffline(dirtySvg);
    expect(cleanSvg).not.toContain('<script');
    expect(cleanSvg).not.toContain('onload');
    expect(cleanSvg).not.toContain('https://evil.com');

    const cleanHtml = sanitizeHtmlOffline('<p onclick="x()">Hi</p><script>bad()</script>');
    expect(cleanHtml).not.toContain('<script');
    expect(cleanHtml).not.toContain('onclick');
  });

  it('calculates exact frame counts (30s @ 30/60/120fps) and duplication warnings', () => {
    const baseVideo = {
      filePath: 'clip.mp4',
      durationSec: 30,
      fps: 30,
      width: 1920,
      height: 1080,
      videoCodec: 'h264',
      sizeBytes: 30_000_000,
    };

    const est30 = estimateVideoFrames({
      video: baseVideo,
      targetFps: 30,
      useSourceFps: false,
      format: 'png',
      quality: 90,
      availableDiskBytes: 50_000_000_000,
    });
    expect(est30.expectedFrames).toBe(900);
    expect(est30.willDuplicateFrames).toBe(false);
    expect(est30.diskSpaceSufficient).toBe(true);

    const est60 = estimateVideoFrames({
      video: baseVideo,
      targetFps: 60,
      useSourceFps: false,
      format: 'jpg',
      quality: 85,
    });
    expect(est60.expectedFrames).toBe(1800);
    expect(est60.willDuplicateFrames).toBe(true);

    const est120 = estimateVideoFrames({
      video: baseVideo,
      targetFps: 120,
      useSourceFps: false,
      format: 'webp',
      quality: 80,
      availableDiskBytes: 1024,
    });
    expect(est120.expectedFrames).toBe(3600);
    expect(est120.diskSpaceSufficient).toBe(false);
  });

  it('aggregates 20 simultaneous Windows right-click invocations into a single batch', () => {
    const flushed: Array<{ count: number; target?: string }> = [];
    const aggregator = new ContextMenuBatchAggregator((batch) => {
      flushed.push({ count: batch.filePaths.length, target: batch.targetFormat });
    }, 5000);

    for (let i = 1; i <= 20; i += 1) {
      const parsed = parseContextMenuArgs(['Converter.exe', '--context-convert', 'webp', `C:\\img_${i}.png`]);
      expect(parsed).not.toBeNull();
      if (parsed) aggregator.enqueue(parsed);
    }
    aggregator.flushNow();

    expect(flushed).toHaveLength(1);
    expect(flushed[0]).toEqual({ count: 20, target: 'webp' });
  });
});
