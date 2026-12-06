import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readImagePreview } from '../src/main/services/image-preview';

const fixturesDir = path.join(import.meta.dirname, 'fixtures');

describe('readImagePreview', () => {
  it('returns a resized PNG data URL for a PNG fixture', async () => {
    const preview = await readImagePreview(path.join(fixturesDir, 'sample.png'), 128);
    expect(preview.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(preview.width).toBeGreaterThan(0);
    expect(preview.width).toBeLessThanOrEqual(128);
    expect(preview.height).toBeLessThanOrEqual(128);
  });

  it('returns a JPEG data URL for a JPG fixture', async () => {
    const preview = await readImagePreview(path.join(fixturesDir, 'sample.jpg'), 128);
    expect(preview.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(preview.width).toBeGreaterThan(0);
    expect(preview.width).toBeLessThanOrEqual(128);
  });

  it('rejects non-image files', async () => {
    await expect(readImagePreview(path.join(fixturesDir, 'sample.pdf'))).rejects.toThrow(
      'IMAGE_PREVIEW_UNSUPPORTED'
    );
  });

  it('rejects missing files', async () => {
    await expect(
      readImagePreview(path.join(fixturesDir, 'does-not-exist.png'))
    ).rejects.toThrow();
  });
});
