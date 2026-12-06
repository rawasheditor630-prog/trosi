import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ConverterManifest } from '@shared/types';
import {
  probeAvailableH264Encoders,
  probeVideoInfo,
  resolveSiblingFfprobe,
  runFfmpegWithProgress,
  runTextCommand,
  verifyFfmpegLgpl,
} from '@shared/ffmpeg-process';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const AUDIO_FORMATS = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'];
const VIDEO_FORMATS = ['mp4', 'mkv', 'mov', 'avi', 'webm'];
const SUBTITLE_FORMATS = ['srt', 'vtt', 'ass'];

export async function selectH264Encoder(ffmpegPath: string): Promise<string> {
  const available = await probeAvailableH264Encoders(ffmpegPath);
  const preferred = available[0];
  if (!preferred) {
    throw new Error(
      'NO_LGPL_H264_ENCODER: No hardware or Windows Media Foundation H.264 encoder is available on this device. Export to WebM (VP9) instead.'
    );
  }
  return preferred;
}

export const mediaConverter: ConverterManifest = {
  id: 'media-ffmpeg',
  category: 'media',
  labelKey: 'converters.mediaFfmpeg',
  inputs: [...AUDIO_FORMATS, ...VIDEO_FORMATS],
  outputs: [...AUDIO_FORMATS, ...VIDEO_FORMATS, 'gif', ...SUBTITLE_FORMATS],
  concurrencyClass: 'heavy',
  requiresComponent: 'ffmpeg',
  warningKey: 'warnings.codecPatents',
  options: [
    {
      key: 'bitrateKbps',
      labelKey: 'options.bitrateKbps',
      type: 'number',
      defaultValue: 192,
      min: 64,
      max: 25000,
      step: 32,
    },
    {
      key: 'width',
      labelKey: 'options.width',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 7680,
      step: 2,
    },
    {
      key: 'height',
      labelKey: 'options.height',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 4320,
      step: 2,
    },
    {
      key: 'fps',
      labelKey: 'options.fps',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 120,
      step: 1,
    },
    {
      key: 'startSec',
      labelKey: 'options.trimStartSec',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 86400,
      step: 0.5,
    },
    {
      key: 'endSec',
      labelKey: 'options.trimEndSec',
      type: 'number',
      defaultValue: 0,
      min: 0,
      max: 86400,
      step: 0.5,
    },
    { key: 'sampleRate', labelKey: 'options.sampleRate', type: 'number', defaultValue: 0, min: 0, max: 384000, step: 1000 },
    { key: 'channels', labelKey: 'options.channels', type: 'number', defaultValue: 0, min: 0, max: 2, step: 1 },
    { key: 'title', labelKey: 'options.tagTitle', type: 'text', defaultValue: '' },
    { key: 'artist', labelKey: 'options.tagArtist', type: 'text', defaultValue: '' },
    { key: 'album', labelKey: 'options.tagAlbum', type: 'text', defaultValue: '' },
    { key: 'genre', labelKey: 'options.tagGenre', type: 'text', defaultValue: '' },
    { key: 'year', labelKey: 'options.tagYear', type: 'text', defaultValue: '' },
    { key: 'comment', labelKey: 'options.tagComment', type: 'text', defaultValue: '' },
    { key: 'coverPath', labelKey: 'options.coverPath', type: 'text', defaultValue: '' },
    { key: 'subtitlePath', labelKey: 'options.subtitlePath', type: 'text', defaultValue: '' },
    { key: 'twoPass', labelKey: 'options.twoPass', type: 'boolean', defaultValue: false },
    { key: 'videoTargetSizeKb', labelKey: 'options.videoTargetSizeKb', type: 'number', defaultValue: 0, min: 0, max: 10000000, step: 100 },
    { key: 'createThumbnail', labelKey: 'options.createThumbnail', type: 'boolean', defaultValue: false },
  ],
  async convert(ctx) {
    const ffmpegPath = ctx.resolveComponentPath?.('ffmpeg');
    if (!ffmpegPath) {
      throw new Error('COMPONENT_MISSING:ffmpeg');
    }

    const lgplCheck = await verifyFfmpegLgpl(ffmpegPath);
    if (!lgplCheck.ok) {
      throw new Error('FFMPEG_LICENSE_VIOLATION: GPL or nonfree FFmpeg build is not allowed.');
    }

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const ffprobePath = resolveSiblingFfprobe(ffmpegPath);
    let durationSec = 0;
    try {
      const info = await probeVideoInfo(ffprobePath, ctx.inputPath);
      durationSec = info.durationSec;
    } catch {
      // Duration remains unknown if ffprobe cannot inspect container metadata
    }

    const target = ctx.targetFormat.toLowerCase();
    const baseName = path.parse(ctx.inputPath).name;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);

    const startSec = Math.max(0, Number(ctx.options.startSec ?? 0));
    const endSec = Math.max(0, Number(ctx.options.endSec ?? 0));
    const width = Math.max(0, Math.round(Number(ctx.options.width ?? 0)));
    const height = Math.max(0, Math.round(Number(ctx.options.height ?? 0)));
    const fps = Math.max(0, Number(ctx.options.fps ?? 0));
    const bitrate = Math.max(64, Number(ctx.options.bitrateKbps ?? 192));
    const sampleRate = Math.max(0, Math.round(Number(ctx.options.sampleRate ?? 0)));
    const channels = Math.max(0, Math.min(2, Math.round(Number(ctx.options.channels ?? 0))));
    const subtitlePath = String(ctx.options.subtitlePath ?? '').trim();
    const coverPath = String(ctx.options.coverPath ?? '').trim();
    const twoPass = Boolean(ctx.options.twoPass ?? false);
    const videoTargetSizeKb = Math.max(0, Math.round(Number(ctx.options.videoTargetSizeKb ?? 0)));
    const effectiveDuration = (() => {
      if (endSec > startSec) return endSec - startSec;
      if (startSec > 0 && durationSec > startSec) return durationSec - startSec;
      return durationSec;
    })();
    const targetBitrateKbps =
      videoTargetSizeKb > 0 && effectiveDuration > 0
        ? Math.max(100, Math.round((videoTargetSizeKb * 8) / effectiveDuration) - 128)
        : 0;
    let selectedH264Encoder: string | undefined;

    const args: string[] = ['-y'];
    if (startSec > 0) args.push('-ss', String(startSec));
    args.push('-i', toLongSafePath(ctx.inputPath));
    if (endSec > startSec) {
      args.push('-t', String(endSec - startSec));
      durationSec = endSec - startSec;
    } else if (startSec > 0 && durationSec > startSec) {
      durationSec -= startSec;
    }

    const filters: string[] = [];
    if (width > 0 || height > 0) {
      const w = width > 0 ? String(width) : '-2';
      const h = height > 0 ? String(height) : '-2';
      filters.push(`scale=${w}:${h}`);
    }
    if (fps > 0) {
      filters.push(`fps=${fps}`);
    }

    const embedSubtitle = Boolean(subtitlePath) && !AUDIO_FORMATS.includes(target) && target !== 'gif' && !SUBTITLE_FORMATS.includes(target);
    if (embedSubtitle) {
      args.push('-i', toLongSafePath(subtitlePath));
    }
    const embedCover = Boolean(coverPath) && AUDIO_FORMATS.includes(target);
    if (embedCover) {
      args.push('-i', toLongSafePath(coverPath));
    }

    if (SUBTITLE_FORMATS.includes(target)) {
      args.push('-map', '0:s:0', '-c:s', target === 'vtt' ? 'webvtt' : target);
    } else if (AUDIO_FORMATS.includes(target)) {
      if (embedCover) {
        args.push('-map', '0:a:0', '-map', '1:v:0', '-c:v', 'mjpeg', '-id3v2_version', '3');
      } else {
        args.push('-vn');
      }
      switch (target) {
        case 'mp3':
          args.push('-c:a', 'libmp3lame', '-b:a', `${Math.min(320, bitrate)}k`);
          break;
        case 'wav':
          args.push('-c:a', 'pcm_s16le');
          break;
        case 'flac':
          args.push('-c:a', 'flac');
          break;
        case 'aac':
        case 'm4a':
          args.push('-c:a', 'aac', '-b:a', `${Math.min(320, bitrate)}k`);
          break;
        case 'ogg':
          args.push('-c:a', 'libvorbis', '-b:a', `${Math.min(320, bitrate)}k`);
          break;
        case 'opus':
          args.push('-c:a', 'libopus', '-b:a', `${Math.min(256, bitrate)}k`);
          break;
      }
    } else if (target === 'gif') {
      const gifFps = fps > 0 ? fps : 15;
      const scalePart = width > 0 || height > 0 ? `,scale=${width || -1}:${height || -1}:flags=lanczos` : '';
      args.push(
        '-vf',
        `fps=${gifFps}${scalePart},split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
        '-loop',
        '0'
      );
    } else if (target === 'webm') {
      if (filters.length > 0) args.push('-vf', filters.join(','));
      const webmBitrate = targetBitrateKbps > 0 ? targetBitrateKbps : Math.max(500, bitrate);
      if (embedSubtitle) {
        args.push('-map', '0:v:0', '-map', '0:a?', '-map', '1:0');
        args.push('-c:v', 'libvpx-vp9', '-b:v', `${webmBitrate}k`, '-c:a', 'copy', '-c:s', 'webvtt');
      } else {
        args.push('-c:v', 'libvpx-vp9', '-b:v', `${webmBitrate}k`, '-c:a', 'libopus');
      }
    } else {
      selectedH264Encoder = await selectH264Encoder(ffmpegPath);
      if (filters.length > 0) args.push('-vf', filters.join(','));
      const h264Bitrate = targetBitrateKbps > 0 ? targetBitrateKbps : Math.max(800, bitrate);
      if (embedSubtitle) {
        args.push('-map', '0:v:0', '-map', '0:a?', '-map', '1:0');
        args.push(
          '-c:v',
          selectedH264Encoder,
          '-b:v',
          `${h264Bitrate}k`,
          '-c:a',
          'copy',
          '-c:s',
          target === 'mp4' || target === 'mov' ? 'mov_text' : 'copy'
        );
      } else {
        args.push('-c:v', selectedH264Encoder, '-b:v', `${h264Bitrate}k`, '-c:a', 'aac', '-b:a', '192k');
      }
      if (target === 'mp4' || target === 'mov') {
        args.push('-movflags', '+faststart');
      }
    }

    if (!SUBTITLE_FORMATS.includes(target) && target !== 'gif') {
      if (sampleRate > 0) args.push('-ar', String(sampleRate));
      if (channels > 0) args.push('-ac', String(channels));
    }
    const metadataFields: Array<[string, string]> = [
      ['title', String(ctx.options.title ?? '').trim()],
      ['artist', String(ctx.options.artist ?? '').trim()],
      ['album', String(ctx.options.album ?? '').trim()],
      ['genre', String(ctx.options.genre ?? '').trim()],
      ['date', String(ctx.options.year ?? '').trim()],
      ['comment', String(ctx.options.comment ?? '').trim()],
    ];
    for (const [key, value] of metadataFields) {
      if (value) args.push('-metadata', `${key}=${value}`);
    }

    const canTwoPass =
      twoPass &&
      (target === 'webm' ||
        (selectedH264Encoder !== undefined &&
          ['h264_nvenc', 'h264_qsv', 'h264_amf'].includes(selectedH264Encoder)));
    if (canTwoPass) {
      const passLog = path.join(os.tmpdir(), `trosi-pass-${Date.now()}`);
      await runFfmpegWithProgress({
        ffmpegPath,
        args: [...args, '-pass', '1', '-passlogfile', passLog, '-f', 'null', '-'],
        durationSec,
        signal: ctx.signal,
        onProgress: (p) => ctx.onProgress?.(Math.round(p * 0.4)),
      });
      args.push('-pass', '2', '-passlogfile', passLog);
      await runFfmpegWithProgress({
        ffmpegPath,
        args: [...args, toLongSafePath(outputPath)],
        durationSec,
        signal: ctx.signal,
        onProgress: (p) => ctx.onProgress?.(40 + Math.round(p * 0.6)),
      });
      for (const suffix of ['', '-0.log', '-1.log', '-0.log.mbtree']) {
        await fs.rm(`${passLog}${suffix}`, { force: true }).catch(() => undefined);
      }
    } else {
      args.push(toLongSafePath(outputPath));
      await runFfmpegWithProgress({
        ffmpegPath,
        args,
        durationSec,
        signal: ctx.signal,
        onProgress: ctx.onProgress,
      });
    }

    const outputPaths = [outputPath];
    if (
      Boolean(ctx.options.createThumbnail ?? false) &&
      VIDEO_FORMATS.includes(target) &&
      !SUBTITLE_FORMATS.includes(target)
    ) {
      try {
        let thumbDuration = effectiveDuration;
        try {
          thumbDuration = (await probeVideoInfo(ffprobePath, outputPath)).durationSec || thumbDuration;
        } catch {
          // Fall back to the input/trim duration estimate.
        }
        const seek = thumbDuration > 0 ? Math.max(0, thumbDuration / 2) : 1;
        const thumbPath = await resolveUniqueFilePath(ctx.outputDir, `${baseName}_thumb`, 'jpg');
        await runTextCommand(
          ffmpegPath,
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-ss',
            seek.toFixed(3),
            '-i',
            toLongSafePath(outputPath),
            '-frames:v',
            '1',
            '-vf',
            'scale=320:-2',
            '-q:v',
            '4',
            '-y',
            toLongSafePath(thumbPath),
          ],
          30_000
        );
        outputPaths.push(thumbPath);
      } catch {
        // Thumbnail is best-effort and never fails a successful encode.
      }
    }

    return {
      outputPaths,
      warnings:
        target === 'mp4' || target === 'mov' || target === 'aac' || target === 'm4a'
          ? ['warnings.codecPatents']
          : undefined,
    };
  },
};
