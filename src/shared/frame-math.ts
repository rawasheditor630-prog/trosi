import type { FrameEstimate, VideoInfo } from './types';

export interface FrameEstimateInput {
  video: VideoInfo;
  targetFps: number;
  useSourceFps: boolean;
  format: 'png' | 'jpg' | 'webp';
  quality: number;
  startSec?: number;
  endSec?: number;
  availableDiskBytes?: number;
}

/**
 * Estimates total frame count, expected disk size, frame-duplication warning,
 * and disk space sufficiency BEFORE starting extraction.
 */
export function estimateVideoFrames(input: FrameEstimateInput): FrameEstimate {
  const { video, format, quality, availableDiskBytes } = input;
  const start = Math.max(0, input.startSec ?? 0);
  const end = input.endSec !== undefined ? Math.min(video.durationSec, input.endSec) : video.durationSec;
  const duration = Math.max(0, end - start);

  const effectiveFps = input.useSourceFps ? Math.max(1, video.fps) : Math.max(0.1, input.targetFps);
  const expectedFrames = Math.max(1, Math.round(duration * effectiveFps));
  const willDuplicateFrames = !input.useSourceFps && effectiveFps > video.fps + 0.01;

  const pixels = Math.max(1, video.width * video.height);
  const qualityFactor = Math.min(1, Math.max(0.15, quality / 100));

  // Conservative bytes-per-pixel estimates for natural video frames
  let bytesPerPixel = 0.65; // PNG compressed RGB average
  if (format === 'jpg') {
    bytesPerPixel = 0.08 + 0.24 * qualityFactor;
  } else if (format === 'webp') {
    bytesPerPixel = 0.06 + 0.18 * qualityFactor;
  }

  const estimatedPerFrameBytes = Math.round(pixels * bytesPerPixel);
  const estimatedTotalBytes = estimatedPerFrameBytes * expectedFrames;

  // Require 15% safety headroom on disk
  const requiredWithHeadroom = Math.round(estimatedTotalBytes * 1.15);
  const diskSpaceSufficient =
    availableDiskBytes === undefined ? true : availableDiskBytes >= requiredWithHeadroom;

  return {
    expectedFrames,
    estimatedTotalBytes,
    estimatedPerFrameBytes,
    effectiveFps: Number(effectiveFps.toFixed(2)),
    willDuplicateFrames,
    availableDiskBytes,
    diskSpaceSufficient,
  };
}
