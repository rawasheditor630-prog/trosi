import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { VideoInfo } from './types';
import { toLongSafePath } from './path-utils';

export interface FfmpegRunOptions {
  ffmpegPath: string;
  args: string[];
  durationSec?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number, detail?: string) => void;
}

/**
 * Verifies that the provided FFmpeg binary was built under LGPL only
 * (no --enable-gpl, no --enable-nonfree, no libx264/libx265).
 */
export async function verifyFfmpegLgpl(ffmpegPath: string): Promise<{ ok: boolean; buildConf: string }> {
  const output = await runTextCommand(ffmpegPath, ['-buildconf']);
  const lower = output.toLowerCase();
  const hasForbidden =
    lower.includes('--enable-gpl') ||
    lower.includes('--enable-nonfree') ||
    lower.includes('--enable-libx264') ||
    lower.includes('--enable-libx265');
  return { ok: !hasForbidden, buildConf: output };
}

export function runTextCommand(binPath: string, args: string[], timeoutMs = 15_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(binPath, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Command timed out: ${path.basename(binPath)}`));
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout || stderr);
      } else {
        reject(new Error(stderr.trim() || `Process exited with code ${code}`));
      }
    });
  });
}

/**
 * Actually tests hardware / OS H.264 encoders with a 1-frame synthetic test encode
 * rather than assuming an encoder listed by FFmpeg works on this machine.
 */
export async function probeAvailableH264Encoders(ffmpegPath: string): Promise<string[]> {
  const candidates =
    process.platform === 'win32'
      ? ['h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_mf']
      : ['h264_nvenc', 'h264_vaapi', 'h264_qsv', 'libopenh264'];

  const available: string[] = [];
  for (const encoder of candidates) {
    try {
      await runTextCommand(
        ffmpegPath,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-f',
          'lavfi',
          '-i',
          'color=c=black:s=64x64:d=0.1',
          '-frames:v',
          '1',
          '-c:v',
          encoder,
          '-f',
          'null',
          '-',
        ],
        6000
      );
      available.push(encoder);
    } catch {
      // Encoder not supported on current GPU/OS driver
    }
  }
  return available;
}

export async function probeVideoInfo(ffprobePath: string, filePath: string): Promise<VideoInfo> {
  const safePath = toLongSafePath(filePath);
  const stats = await fs.stat(safePath);
  const raw = await runTextCommand(ffprobePath, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    safePath,
  ]);

  const parsed = JSON.parse(raw) as {
    format?: { duration?: string; bit_rate?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
    }>;
  };

  const videoStream = parsed.streams?.find((s) => s.codec_type === 'video');
  const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');

  const parseRate = (rate?: string): number => {
    if (!rate || !rate.includes('/')) return Number(rate) || 30;
    const [numStr, denStr] = rate.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (!den || !Number.isFinite(num / den) || num / den <= 0) return 30;
    return Number((num / den).toFixed(3));
  };

  const durationSec = Number(parsed.format?.duration ?? 0);
  const bitrateKbps = parsed.format?.bit_rate
    ? Math.round(Number(parsed.format.bit_rate) / 1000)
    : undefined;

  return {
    filePath,
    durationSec: Number.isFinite(durationSec) ? durationSec : 0,
    fps: parseRate(videoStream?.avg_frame_rate ?? videoStream?.r_frame_rate),
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    videoCodec: videoStream?.codec_name ?? 'unknown',
    audioCodec: audioStream?.codec_name,
    bitrateKbps,
    sizeBytes: stats.size,
  };
}

export function runFfmpegWithProgress(opts: FfmpegRunOptions): Promise<void> {
  return new Promise((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }

    const args = ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats', ...opts.args];
    const child = spawn(opts.ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      child.kill('SIGTERM');
      setTimeout(() => {
        if (!child.killed) child.kill('SIGKILL');
      }, 1500);
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString('utf8').split(/\r?\n/);
      for (const line of lines) {
        if (line.startsWith('out_time_us=')) {
          const us = Number(line.slice('out_time_us='.length));
          if (opts.durationSec && opts.durationSec > 0 && Number.isFinite(us)) {
            const pct = Math.min(99, Math.max(0, Math.round((us / 1_000_000 / opts.durationSec) * 100)));
            opts.onProgress?.(pct);
          }
        } else if (line === 'progress=end') {
          opts.onProgress?.(100);
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      settled = true;
      opts.signal?.removeEventListener('abort', onAbort);
      reject(err);
    });

    child.on('close', (code) => {
      settled = true;
      opts.signal?.removeEventListener('abort', onAbort);
      if (opts.signal?.aborted) {
        reject(new Error('CANCELLED'));
      } else if (code === 0) {
        opts.onProgress?.(100);
        resolve();
      } else {
        reject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
      }
    });
  });
}

export function resolveSiblingFfprobe(ffmpegPath: string): string {
  const dir = path.dirname(ffmpegPath);
  const exeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  return path.join(dir, exeName);
}
