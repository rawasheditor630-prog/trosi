import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ConverterManifest } from '@shared/types';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
  runFfmpegWithProgress,
  verifyFfmpegLgpl,
} from '@shared/ffmpeg-process';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const VIDEO_FORMATS = ['mp4', 'mkv', 'mov', 'avi', 'webm'];

export const videosJoinConverter: ConverterManifest = {
  id: 'videos-join',
  category: 'media',
  labelKey: 'converters.videosJoin',
  inputs: VIDEO_FORMATS,
  outputs: ['mp4', 'mkv', 'mov', 'webm'],
  concurrencyClass: 'heavy',
  requiresComponent: 'ffmpeg',
  warningKey: 'warnings.codecPatents',
  options: [],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const ffmpegPath = ctx.resolveComponentPath?.('ffmpeg');
    if (!ffmpegPath) {
      throw new Error('COMPONENT_MISSING:ffmpeg');
    }
    const lgplCheck = await verifyFfmpegLgpl(ffmpegPath);
    if (!lgplCheck.ok) {
      throw new Error('FFMPEG_LICENSE_VIOLATION: GPL or nonfree FFmpeg build is not allowed.');
    }

    const videoPaths = [ctx.inputPath, ...(ctx.additionalInputPaths ?? [])].filter(Boolean);
    if (videoPaths.length === 0) {
      throw new Error('NO_VIDEOS');
    }

    const target = ctx.targetFormat.toLowerCase();
    const baseName = `${path.parse(videoPaths[0] ?? 'joined').name}_joined`;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);

    const ffprobePath = resolveSiblingFfprobe(ffmpegPath);
    let durationSec = 0;
    for (const videoPath of videoPaths) {
      try {
        durationSec += (await probeVideoInfo(ffprobePath, videoPath)).durationSec;
      } catch {
        // Unknown durations only affect progress reporting.
      }
    }

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trosi-join-'));
    try {
      const escapeConcatPath = (p: string) => `'${toLongSafePath(p).replace(/'/g, "'\\''")}'`;
      const listPath = path.join(tempDir, 'videos.txt');
      await fs.writeFile(
        listPath,
        videoPaths.map((p) => `file ${escapeConcatPath(p)}`).join('\n'),
        'utf8'
      );

      const args = [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        toLongSafePath(listPath),
        '-c',
        'copy',
        toLongSafePath(outputPath),
      ];

      ctx.onProgress?.(10);
      await runFfmpegWithProgress({
        ffmpegPath,
        args,
        durationSec,
        signal: ctx.signal,
        onProgress: ctx.onProgress,
      });
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }

    ctx.onProgress?.(100);
    return {
      outputPaths: [outputPath],
      warnings:
        target === 'mp4' || target === 'mov' ? ['warnings.codecPatents'] : undefined,
    };
  },
};
