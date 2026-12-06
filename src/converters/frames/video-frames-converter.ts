import fs from 'node:fs/promises';
import path from 'node:path';
import type { ConverterManifest } from '@shared/types';
import { estimateVideoFrames } from '@shared/frame-math';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
  runFfmpegWithProgress,
  verifyFfmpegLgpl,
} from '@shared/ffmpeg-process';
import {
  renderNameTemplate,
  resolveUniqueDirPath,
  sanitizeWindowsName,
  toLongSafePath,
} from '@shared/path-utils';

export async function getAvailableDiskBytes(targetDir: string): Promise<number | undefined> {
  try {
    await fs.mkdir(toLongSafePath(targetDir), { recursive: true });
    const stat = await fs.statfs(toLongSafePath(targetDir));
    return stat.bavail * stat.bsize;
  } catch {
    return undefined;
  }
}

export const videoFramesConverter: ConverterManifest = {
  id: 'video-to-frames',
  category: 'frames',
  labelKey: 'converters.videoToFrames',
  inputs: ['mp4', 'mkv', 'mov', 'avi', 'webm'],
  outputs: ['png', 'jpg', 'webp'],
  concurrencyClass: 'heavy',
  requiresComponent: 'ffmpeg',
  options: [
    {
      key: 'targetFps',
      labelKey: 'options.fps',
      type: 'number',
      defaultValue: 30,
      min: 1,
      max: 240,
      step: 1,
    },
    {
      key: 'useSourceFps',
      labelKey: 'options.useSourceFps',
      type: 'boolean',
      defaultValue: false,
    },
    {
      key: 'interpolate',
      labelKey: 'options.frameInterpolation',
      type: 'boolean',
      defaultValue: false,
      descriptionKey: 'warnings.interpolationSlow',
    },
    {
      key: 'quality',
      labelKey: 'options.quality',
      type: 'number',
      defaultValue: 90,
      min: 1,
      max: 100,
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
    {
      key: 'folderTemplate',
      labelKey: 'options.folderTemplate',
      type: 'text',
      defaultValue: '{video}_{fps}fps',
    },
    {
      key: 'fileTemplate',
      labelKey: 'options.fileTemplate',
      type: 'text',
      defaultValue: 'frame_{number}',
    },
    {
      key: 'customFolderName',
      labelKey: 'options.customFolderName',
      type: 'text',
      defaultValue: '',
    },
  ],
  async convert(ctx) {
    const ffmpegPath = ctx.resolveComponentPath?.('ffmpeg');
    if (!ffmpegPath) throw new Error('COMPONENT_MISSING:ffmpeg');

    const lgplCheck = await verifyFfmpegLgpl(ffmpegPath);
    if (!lgplCheck.ok) {
      throw new Error('FFMPEG_LICENSE_VIOLATION: GPL or nonfree FFmpeg build is not allowed.');
    }

    const ffprobePath = resolveSiblingFfprobe(ffmpegPath);
    const info = await probeVideoInfo(ffprobePath, ctx.inputPath);
    const format = (ctx.targetFormat.toLowerCase() as 'png' | 'jpg' | 'webp') || 'png';
    const useSourceFps = Boolean(ctx.options.useSourceFps ?? false);
    const targetFps = Math.max(1, Number(ctx.options.targetFps ?? 30));
    const interpolate = Boolean(ctx.options.interpolate ?? false);
    const quality = Math.min(100, Math.max(1, Number(ctx.options.quality ?? 90)));
    const startSec = Math.max(0, Number(ctx.options.startSec ?? 0));
    const rawEnd = Number(ctx.options.endSec ?? 0);
    const endSec = rawEnd > startSec ? rawEnd : undefined;

    const availableDiskBytes = await getAvailableDiskBytes(ctx.outputDir);
    const estimate = estimateVideoFrames({
      video: info,
      targetFps,
      useSourceFps,
      format,
      quality,
      startSec,
      endSec,
      availableDiskBytes,
    });

    if (!estimate.diskSpaceSufficient) {
      throw new Error('INSUFFICIENT_DISK_SPACE: Available disk space is lower than estimated frame output.');
    }

    const videoName = sanitizeWindowsName(path.parse(ctx.inputPath).name, 'video');
    const customFolder = String(ctx.options.customFolderName ?? '').trim();
    const folderTemplate = String(ctx.options.folderTemplate ?? '{video}_{fps}fps');
    const desiredFolder = customFolder
      ? sanitizeWindowsName(customFolder, videoName)
      : renderNameTemplate(folderTemplate, { video: videoName, fps: Math.round(estimate.effectiveFps) }, videoName);

    const outFolder = await resolveUniqueDirPath(ctx.outputDir, desiredFolder);
    await fs.mkdir(toLongSafePath(outFolder), { recursive: true });

    const fileTemplate = String(ctx.options.fileTemplate ?? 'frame_{number}');
    const padWidth = Math.max(4, String(estimate.expectedFrames).length);
    const patternBase = fileTemplate.includes('{number}')
      ? fileTemplate.replace(/\{number\}/g, `%0${padWidth}d`)
      : `${sanitizeWindowsName(fileTemplate, 'frame')}_%0${padWidth}d`;
    const safePattern = patternBase.replace(/[<>:"/\\|?*]/g, '_');
    const outputPattern = path.join(outFolder, `${safePattern}.${format}`);

    const args: string[] = ['-y'];
    if (startSec > 0) args.push('-ss', String(startSec));
    args.push('-i', toLongSafePath(ctx.inputPath));
    const effectiveDuration = (endSec ?? info.durationSec) - startSec;
    if (endSec !== undefined && endSec > startSec) {
      args.push('-t', String(endSec - startSec));
    }

    if (!useSourceFps) {
      if (interpolate) {
        args.push('-vf', `minterpolate=fps=${targetFps}:mi_mode=mci:mc_mode=aobmc:vsbmc=1`);
      } else {
        args.push('-vf', `fps=${targetFps}`);
      }
    } else {
      args.push('-vsync', '0');
    }

    if (format === 'jpg') {
      const qscale = Math.max(2, Math.min(31, Math.round(31 - (quality / 100) * 29)));
      args.push('-q:v', String(qscale));
    } else if (format === 'webp') {
      args.push('-quality', String(quality));
    }

    args.push(toLongSafePath(outputPattern));

    await runFfmpegWithProgress({
      ffmpegPath,
      args,
      durationSec: Math.max(0.1, effectiveDuration),
      signal: ctx.signal,
      onProgress: ctx.onProgress,
    });

    const warnings: string[] = [];
    if (estimate.willDuplicateFrames && !interpolate) {
      warnings.push('warnings.framesDuplicated');
    }
    if (interpolate) {
      warnings.push('warnings.interpolationSlow');
    }

    return {
      outputPaths: [outFolder],
      warnings: warnings.length > 0 ? warnings : undefined,
      metadata: {
        expectedFrames: estimate.expectedFrames,
        outputFolder: outFolder,
      },
    };
  },
};
