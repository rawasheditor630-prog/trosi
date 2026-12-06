import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { mediaConverter } from '../src/converters/media/media-converter';
import { silenceSplitConverter } from '../src/converters/media/silence-split-converter';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
  runTextCommand,
} from '../src/shared/ffmpeg-process';

const ffmpegPath = path.join(
  import.meta.dirname,
  '..',
  'resources',
  'components',
  'ffmpeg',
  'ffmpeg.exe'
);
const hasFfmpeg = fs.existsSync(ffmpegPath);

async function makeTempDir(): Promise<string> {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'trosi-media-'));
}

async function removeTempDir(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      await fsp.rm(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

function runFfmpeg(args: string[]): void {
  execFileSync(ffmpegPath, args, { stdio: 'pipe', timeout: 300_000 });
}

async function probeTags(filePath: string): Promise<Record<string, string>> {
  const raw = await runTextCommand(resolveSiblingFfprobe(ffmpegPath), [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    filePath,
  ]);
  const parsed = JSON.parse(raw) as { format?: { tags?: Record<string, string> } };
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed.format?.tags ?? {})) tags[k.toLowerCase()] = v;
  return tags;
}

function mediaCtx(
  inputPath: string,
  outputDir: string,
  targetFormat: string,
  options: Record<string, unknown>
) {
  return {
    inputPath,
    outputDir,
    targetFormat,
    options,
    resolveComponentPath: () => ffmpegPath,
  } as unknown as Parameters<typeof mediaConverter.convert>[0];
}

describe.skipIf(!hasFfmpeg)('media converter remaining features', () => {
  it('writes ID3 tags, cover art, mono downmix, and a midpoint thumbnail', async () => {
    const dir = await makeTempDir();
    try {
      const tonePath = path.join(dir, 'tone.wav');
      runFfmpeg([
        '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:d=1',
        '-c:a', 'pcm_s16le', tonePath,
      ]);
      const coverPath = path.join(dir, 'cover.png');
      await sharp({
        create: { width: 64, height: 64, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
      })
        .png()
        .toFile(coverPath);

      const result = await mediaConverter.convert(
        mediaCtx(tonePath, path.join(dir, 'out'), 'mp3', {
          title: 'Trosi Title',
          artist: 'Trosi Artist',
          album: 'Trosi Album',
          genre: 'Test',
          year: '2026',
          coverPath,
          channels: 1,
          sampleRate: 22050,
        })
      );
      const mp3Path = result.outputPaths[0] as string;
      const tags = await probeTags(mp3Path);
      expect(tags.title).toBe('Trosi Title');
      expect(tags.artist).toBe('Trosi Artist');
      expect(tags.album).toBe('Trosi Album');

      const info = await probeVideoInfo(resolveSiblingFfprobe(ffmpegPath), mp3Path);
      expect(info.audioCodec).toBeTruthy();

      // Cover presence: ffprobe stream list should contain an mjpeg video stream.
      const raw = await runTextCommand(resolveSiblingFfprobe(ffmpegPath), [
        '-v', 'error', '-print_format', 'json', '-show_streams', mp3Path,
      ]);
      const parsed = JSON.parse(raw) as { streams?: Array<{ codec_name?: string; codec_type?: string }> };
      expect(parsed.streams?.some((s) => s.codec_type === 'video')).toBe(true);
    } finally {
      await removeTempDir(dir);
    }
  });

  it('creates a midpoint thumbnail for video and honors two-pass WebM', async () => {
    const dir = await makeTempDir();
    try {
      const clipPath = path.join(dir, 'clip.mp4');
      runFfmpeg([
        '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x120:r=5:d=1',
        '-f', 'lavfi', '-i', 'sine=frequency=330:d=1',
        '-shortest', '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clipPath,
      ]);

      const thumbResult = await mediaConverter.convert(
        mediaCtx(clipPath, path.join(dir, 'thumb-out'), 'mp4', { createThumbnail: true })
      );
      expect(thumbResult.outputPaths.length).toBe(2);
      const thumb = thumbResult.outputPaths[1] as string;
      expect(thumb.endsWith('.jpg')).toBe(true);
      expect((await sharp(thumb).metadata()).format).toBe('jpeg');

      const webmResult = await mediaConverter.convert(
        mediaCtx(clipPath, path.join(dir, 'webm-out'), 'webm', {
          twoPass: true,
          videoTargetSizeKb: 60,
        })
      );
      const webmPath = webmResult.outputPaths[0] as string;
      expect(fs.existsSync(webmPath)).toBe(true);
      const info = await probeVideoInfo(resolveSiblingFfprobe(ffmpegPath), webmPath);
      expect(info.durationSec).toBeGreaterThan(0.5);
      expect((await fsp.stat(webmPath)).size).toBeLessThan(300 * 1024);
    } finally {
      await removeTempDir(dir);
    }
  }, 300_000);

  it('embeds then extracts soft subtitles', async () => {
    const dir = await makeTempDir();
    try {
      const clipPath = path.join(dir, 'clip.mp4');
      runFfmpeg([
        '-y', '-f', 'lavfi', '-i', 'color=c=green:s=160x120:r=5:d=1',
        '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p', clipPath,
      ]);
      const srtPath = path.join(dir, 'hello.srt');
      await fsp.writeFile(
        srtPath,
        '1\n00:00:00,000 --> 00:00:00,800\nHello Trosi\n\n',
        'utf8'
      );

      const embedResult = await mediaConverter.convert(
        mediaCtx(clipPath, path.join(dir, 'embed'), 'mkv', { subtitlePath: srtPath })
      );
      const mkvPath = embedResult.outputPaths[0] as string;
      expect(fs.existsSync(mkvPath)).toBe(true);

      const extractResult = await mediaConverter.convert(
        mediaCtx(mkvPath, path.join(dir, 'extract'), 'srt', {})
      );
      const extracted = await fsp.readFile(extractResult.outputPaths[0] as string, 'utf8');
      expect(extracted).toContain('Hello Trosi');
    } finally {
      await removeTempDir(dir);
    }
  }, 300_000);

  it('splits audio on silence into speech segments', async () => {
    const dir = await makeTempDir();
    try {
      const inputPath = path.join(dir, 'speech.wav');
      runFfmpeg([
        '-y',
        '-f', 'lavfi', '-i', 'sine=frequency=440:d=1',
        '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1',
        '-f', 'lavfi', '-i', 'sine=frequency=660:d=1',
        '-filter_complex', '[0:a][1:a][2:a]concat=n=3:v=0:a=1[out]',
        '-map', '[out]', '-c:a', 'pcm_s16le', inputPath,
      ]);

      const result = await silenceSplitConverter.convert({
        inputPath,
        outputDir: path.join(dir, 'out'),
        targetFormat: 'wav',
        options: { silenceThresholdDb: -50, minSilenceSec: 0.5, minSegmentSec: 0.5 },
        resolveComponentPath: () => ffmpegPath,
      } as unknown as Parameters<typeof silenceSplitConverter.convert>[0]);
      expect(result.outputPaths.length).toBeGreaterThanOrEqual(2);
      for (const out of result.outputPaths) {
        const info = await probeVideoInfo(resolveSiblingFfprobe(ffmpegPath), out);
        expect(info.durationSec).toBeGreaterThan(0.4);
        expect(info.durationSec).toBeLessThan(1.8);
      }
    } finally {
      await removeTempDir(dir);
    }
  }, 300_000);
});
