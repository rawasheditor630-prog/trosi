import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConverterManifest } from '@shared/types';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
  runFfmpegWithProgress,
  runTextCommand,
  verifyFfmpegLgpl,
} from '@shared/ffmpeg-process';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const AUDIO_OUTPUTS = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'];
const INPUTS = [...AUDIO_OUTPUTS, 'mp4', 'mkv', 'mov', 'avi', 'webm'];

interface Segment {
  start: number;
  end: number;
}

export function parseSilenceSegments(detectOutput: string, durationSec: number): Segment[] {
  const starts = Array.from(detectOutput.matchAll(/silence_start:\s*([0-9.]+)/g)).map((m) =>
    Number(m[1])
  );
  const ends = Array.from(detectOutput.matchAll(/silence_end:\s*([0-9.]+)/g)).map((m) =>
    Number(m[1])
  );
  const silences: Segment[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const start = starts[i] ?? 0;
    const end = ends[i] ?? (durationSec > 0 ? durationSec : start);
    if (end > start) silences.push({ start, end });
  }
  if (silences.length === 0) {
    return durationSec > 0 ? [{ start: 0, end: durationSec }] : [];
  }
  const segments: Segment[] = [];
  let cursor = 0;
  for (const silence of silences) {
    if (silence.start > cursor) segments.push({ start: cursor, end: silence.start });
    cursor = Math.max(cursor, silence.end);
  }
  if (durationSec > cursor) segments.push({ start: cursor, end: durationSec });
  return segments.filter((s) => s.end > s.start);
}

function audioCodecArgs(target: string, bitrateKbps: number): string[] {
  switch (target) {
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', `${Math.min(320, bitrateKbps)}k`];
    case 'flac':
      return ['-c:a', 'flac'];
    case 'aac':
    case 'm4a':
      return ['-c:a', 'aac', '-b:a', `${Math.min(320, bitrateKbps)}k`];
    case 'ogg':
      return ['-c:a', 'libvorbis', '-b:a', `${Math.min(320, bitrateKbps)}k`];
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', `${Math.min(256, bitrateKbps)}k`];
    case 'wav':
    default:
      return ['-c:a', 'pcm_s16le'];
  }
}

export const silenceSplitConverter: ConverterManifest = {
  id: 'audio-silence-split',
  category: 'media',
  labelKey: 'converters.silenceSplit',
  inputs: INPUTS,
  outputs: AUDIO_OUTPUTS,
  concurrencyClass: 'heavy',
  requiresComponent: 'ffmpeg',
  warningKey: 'warnings.codecPatents',
  options: [
    { key: 'silenceThresholdDb', labelKey: 'options.silenceThreshold', type: 'number', defaultValue: -50, min: -90, max: 0, step: 1 },
    { key: 'minSilenceSec', labelKey: 'options.minSilence', type: 'number', defaultValue: 0.5, min: 0, max: 30, step: 0.1 },
    { key: 'minSegmentSec', labelKey: 'options.minSegment', type: 'number', defaultValue: 1, min: 0, max: 120, step: 0.5 },
    { key: 'bitrateKbps', labelKey: 'options.bitrateKbps', type: 'number', defaultValue: 192, min: 64, max: 320, step: 32 },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const ffmpegPath = ctx.resolveComponentPath?.('ffmpeg');
    if (!ffmpegPath) throw new Error('COMPONENT_MISSING:ffmpeg');
    const lgplCheck = await verifyFfmpegLgpl(ffmpegPath);
    if (!lgplCheck.ok) {
      throw new Error('FFMPEG_LICENSE_VIOLATION: GPL or nonfree FFmpeg build is not allowed.');
    }

    const target = ctx.targetFormat.toLowerCase();
    const thresholdDb = Math.min(0, Math.max(-90, Number(ctx.options.silenceThresholdDb ?? -50)));
    const minSilenceSec = Math.max(0, Number(ctx.options.minSilenceSec ?? 0.5));
    const minSegmentSec = Math.max(0, Number(ctx.options.minSegmentSec ?? 1));
    const bitrate = Math.max(64, Number(ctx.options.bitrateKbps ?? 192));
    const ffprobePath = resolveSiblingFfprobe(ffmpegPath);
    let durationSec = 0;
    try {
      durationSec = (await probeVideoInfo(ffprobePath, ctx.inputPath)).durationSec;
    } catch {
      durationSec = 0;
    }

    ctx.onProgress?.(10);
    const detectOutput = await runTextCommand(
      ffmpegPath,
      [
        '-hide_banner',
        '-i',
        toLongSafePath(ctx.inputPath),
        '-af',
        `silencedetect=noise=${thresholdDb}dB:d=${minSilenceSec}`,
        '-f',
        'null',
        '-',
      ],
      600_000
    ).catch(() => '');
    const segments = parseSilenceSegments(detectOutput, durationSec).filter(
      (s) => s.end - s.start >= minSegmentSec
    );
    const usable = segments.length > 0 ? segments : durationSec > 0 ? [{ start: 0, end: durationSec }] : [];
    if (usable.length === 0) throw new Error('SILENCE_SPLIT_NO_SEGMENTS');

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const baseName = path.parse(ctx.inputPath).name;
    const outputs: string[] = [];
    for (let i = 0; i < usable.length; i += 1) {
      if (ctx.signal?.aborted) throw new Error('CANCELLED');
      const segment = usable[i] as Segment;
      const segmentDuration = segment.end - segment.start;
      const outputPath = await resolveUniqueFilePath(
        ctx.outputDir,
        `${baseName}_part${String(i + 1).padStart(2, '0')}`,
        target
      );
      await runFfmpegWithProgress({
        ffmpegPath,
        args: [
          '-y',
          '-ss',
          segment.start.toFixed(3),
          '-i',
          toLongSafePath(ctx.inputPath),
          '-t',
          segmentDuration.toFixed(3),
          '-vn',
          ...audioCodecArgs(target, bitrate),
          toLongSafePath(outputPath),
        ],
        durationSec: segmentDuration,
        signal: ctx.signal,
        onProgress: (p) =>
          ctx.onProgress?.(
            Math.round(10 + ((i + Math.min(100, Math.max(0, p)) / 100) / usable.length) * 90)
          ),
      });
      outputs.push(outputPath);
    }

    ctx.onProgress?.(100);
    return {
      outputPaths: outputs,
      warnings:
        target === 'aac' || target === 'm4a' ? ['warnings.codecPatents'] : undefined,
    };
  },
};
