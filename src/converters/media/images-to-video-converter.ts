import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { ConverterManifest } from '@shared/types';
import { runFfmpegWithProgress, verifyFfmpegLgpl } from '@shared/ffmpeg-process';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';
import { selectH264Encoder } from './media-converter';

const IMAGE_INPUTS = ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif', 'heic', 'heif', 'bmp'];
const VIDEO_OUTPUTS = ['mp4', 'webm', 'mkv', 'mov'];

export const imagesToVideoConverter: ConverterManifest = {
  id: 'images-to-video',
  category: 'media',
  labelKey: 'converters.imagesToVideo',
  inputs: IMAGE_INPUTS,
  outputs: VIDEO_OUTPUTS,
  concurrencyClass: 'heavy',
  requiresComponent: 'ffmpeg',
  warningKey: 'warnings.codecPatents',
  options: [
    {
      key: 'fps',
      labelKey: 'options.fps',
      type: 'number',
      defaultValue: 30,
      min: 1,
      max: 240,
      step: 1,
    },
    {
      key: 'secondsPerImage',
      labelKey: 'options.secondsPerImage',
      type: 'number',
      defaultValue: 1,
      min: 0.25,
      max: 60,
      step: 0.25,
    },
    {
      key: 'bitrateKbps',
      labelKey: 'options.bitrateKbps',
      type: 'number',
      defaultValue: 8000,
      min: 500,
      max: 25000,
      step: 500,
    },
  ],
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

    const imagePaths = [ctx.inputPath, ...(ctx.additionalInputPaths ?? [])].filter(Boolean);
    if (imagePaths.length === 0) {
      throw new Error('NO_IMAGES');
    }

    const fps = Math.min(240, Math.max(1, Math.round(Number(ctx.options.fps ?? 30)) || 30));
    const secondsPerImage = Math.min(
      60,
      Math.max(0.25, Number(ctx.options.secondsPerImage ?? 1) || 1)
    );
    const bitrate = Math.max(500, Math.round(Number(ctx.options.bitrateKbps ?? 8000)));
    const target = ctx.targetFormat.toLowerCase();
    const durationSec = imagePaths.length * secondsPerImage;

    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const baseName = `${path.parse(imagePaths[0] ?? 'images').name}_slideshow`;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);

    const firstMeta = await sharp(toLongSafePath(imagePaths[0] ?? '')).metadata();
    const frameW = Math.max(2, firstMeta.width ?? 1280);
    const frameH = Math.max(2, firstMeta.height ?? 720);
    const evenW = frameW % 2 === 0 ? frameW : frameW - 1;
    const evenH = frameH % 2 === 0 ? frameH : frameH - 1;

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trosi-slideshow-'));
    try {
      const escapeConcatPath = (p: string) => `'${toLongSafePath(p).replace(/'/g, "'\\''")}'`;
      const lines: string[] = [];
      for (const imagePath of imagePaths) {
        lines.push(`file ${escapeConcatPath(imagePath)}`);
        lines.push(`duration ${secondsPerImage}`);
      }
      const listPath = path.join(tempDir, 'images.txt');
      await fs.writeFile(listPath, lines.join('\n'), 'utf8');

      const videoFilter =
        `scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,` +
        `pad=${evenW}:${evenH}:(ow-iw)/2:(oh-ih)/2,fps=${fps},format=yuv420p`;

      const args: string[] = [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        toLongSafePath(listPath),
        '-vf',
        videoFilter,
      ];
      if (target === 'webm') {
        args.push('-c:v', 'libvpx-vp9', '-b:v', `${bitrate}k`);
      } else {
        const encoder = await selectH264Encoder(ffmpegPath);
        args.push('-c:v', encoder, '-b:v', `${bitrate}k`);
        if (target === 'mp4' || target === 'mov') {
          args.push('-movflags', '+faststart');
        }
      }
      args.push('-an', toLongSafePath(outputPath));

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
