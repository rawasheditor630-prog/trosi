import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  probeVideoInfo,
  resolveSiblingFfprobe,
  runTextCommand,
} from '@shared/ffmpeg-process';
import { toLongSafePath } from '@shared/path-utils';
import { readImagePreview, type ImagePreviewResult } from './image-preview';

async function removeQuietly(filePath: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await fs.rm(toLongSafePath(filePath), { force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }
}

/**
 * Extracts a frame near the midpoint of a video (or a short offset for very
 * short clips) and returns it as a small data-URL preview via sharp.
 */
export async function readVideoPreview(
  filePath: string,
  ffmpegPath: string,
  maxDimension = 320
): Promise<ImagePreviewResult> {
  const bounded = Math.min(1024, Math.max(64, Math.floor(maxDimension) || 320));
  const ffprobePath = resolveSiblingFfprobe(ffmpegPath);
  let seekSec = 1;
  try {
    const info = await probeVideoInfo(ffprobePath, filePath);
    if (info.durationSec > 0) seekSec = Math.max(0, Math.min(info.durationSec / 2, Math.max(0, info.durationSec - 0.1)));
  } catch {
    seekSec = 1;
  }

  const tempPath = path.join(
    os.tmpdir(),
    `trosi-video-preview-${crypto.randomUUID()}.jpg`
  );
  try {
    await runTextCommand(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        seekSec.toFixed(3),
        '-i',
        toLongSafePath(filePath),
        '-frames:v',
        '1',
        '-vf',
        `scale='min(${bounded},iw)':-2`,
        '-q:v',
        '4',
        '-y',
        toLongSafePath(tempPath),
      ],
      30_000
    );
    return await readImagePreview(tempPath, bounded);
  } finally {
    await removeQuietly(tempPath);
  }
}
