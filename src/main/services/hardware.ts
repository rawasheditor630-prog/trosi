import os from 'node:os';
import sharp from 'sharp';
import type { HardwareProfile, ResourceMode } from '@shared/types';
import { probeAvailableH264Encoders } from '@shared/ffmpeg-process';

type CpuTimesSnapshot = Array<{ idle: number; total: number }>;

/** Pure load-to-factor mapping used for dynamic (thermal/load) throttling. */
export function cpuLoadFactor(loadPercent: number): number {
  if (!Number.isFinite(loadPercent) || loadPercent <= 0) return 1;
  if (loadPercent >= 90) return 0.25;
  if (loadPercent >= 75) return 0.5;
  if (loadPercent >= 60) return 0.75;
  return 1;
}

export function snapshotCpuTimes(
  cpus: Array<{ times: { idle: number; user: number; nice: number; sys: number; irq: number } }> = os.cpus()
): CpuTimesSnapshot {
  return cpus.map((c) => {
    const t = c.times;
    return { idle: t.idle, total: t.user + t.nice + t.sys + t.idle + t.irq };
  });
}

export function cpuLoadFromSnapshots(before: CpuTimesSnapshot, after: CpuTimesSnapshot): number {
  let idleDelta = 0;
  let totalDelta = 0;
  const count = Math.min(before.length, after.length);
  for (let i = 0; i < count; i += 1) {
    const b = before[i];
    const a = after[i];
    if (!b || !a) continue;
    idleDelta += Math.max(0, a.idle - b.idle);
    totalDelta += Math.max(0, a.total - b.total);
  }
  if (totalDelta <= 0) return 0;
  return Math.min(100, Math.max(0, (1 - idleDelta / totalDelta) * 100));
}

export class HardwareService {
  private cachedEncoders: string[] | null = null;
  private lastCpuSnapshot: CpuTimesSnapshot | null = null;
  private lastCpuLoadPercent = 0;

  /** Samples instantaneous CPU load from os.cpus() deltas (0 on first call). */
  getCpuLoadPercent(): number {
    const current = snapshotCpuTimes();
    if (this.lastCpuSnapshot) {
      this.lastCpuLoadPercent = cpuLoadFromSnapshots(this.lastCpuSnapshot, current);
    }
    this.lastCpuSnapshot = current;
    return this.lastCpuLoadPercent;
  }

  /**
   * Dynamic limit for starting new parallel jobs. When the CPU is already
   * saturated (a thermal/load proxy available without drivers), fewer new
   * jobs are started; running jobs are never killed.
   */
  getDynamicConcurrencyLimit(
    requestedJobs: number,
    mode: ResourceMode = 'balanced',
    enabled = true
  ): number {
    const base = this.getEffectiveConcurrency(requestedJobs, mode);
    if (!enabled) return base;
    const factor = cpuLoadFactor(this.getCpuLoadPercent());
    return Math.max(1, Math.floor(base * factor));
  }

  /** Small deterministic sharp benchmark (resize+rotate+encode) in ms/op. */
  async benchmarkSharpImageOps(rounds = 3): Promise<number> {
    const started = Date.now();
    for (let i = 0; i < rounds; i += 1) {
      await sharp({
        create: { width: 1024, height: 1024, channels: 3, background: { r: 120, g: 140, b: 160 } },
      })
        .resize(512, 512)
        .rotate(90)
        .jpeg({ quality: 80 })
        .toBuffer();
    }
    return Math.round((Date.now() - started) / Math.max(1, rounds));
  }

  getRecommendedConcurrency(freeMemoryGb?: number): number {
    const cores = Math.max(1, os.cpus().length);
    const freeGb = freeMemoryGb ?? os.freemem() / (1024 * 1024 * 1024);
    if (freeGb < 2) return 1;
    if (freeGb < 4) return Math.min(2, cores);
    return Math.max(1, Math.min(6, Math.floor(cores / 2)));
  }

  /**
   * Effective worker parallelism for a batch: the user's requested jobs
   * bounded by the RAM free right now and by the selected resource mode,
   * so conversions use the machine without saturating the CPU or risking OOM.
   */
  getEffectiveConcurrency(
    requestedJobs: number,
    mode: ResourceMode = 'balanced',
    freeMemoryGb?: number
  ): number {
    const requested = Math.max(1, Math.floor(requestedJobs) || 1);
    const ramCap = this.getRecommendedConcurrency(freeMemoryGb);
    const factor = mode === 'performance' ? 1 : mode === 'economy' ? 0.4 : 0.65;
    const modeCap = Math.max(1, Math.round(requested * factor));
    return Math.max(1, Math.min(requested, ramCap, mode === 'performance' ? requested : modeCap));
  }

  /**
   * Guards against out-of-memory crashes when an input file exceeds safe local RAM limits.
   */
  checkMemorySafety(fileSizeBytes: number, isHeavy: boolean): { safe: boolean; reason?: string } {
    const freeBytes = os.freemem();
    const multiplier = isHeavy ? 4 : 2.5;
    if (fileSizeBytes > 50 * 1024 * 1024 && fileSizeBytes * multiplier > freeBytes) {
      return {
        safe: false,
        reason: 'FILE_EXCEEDS_AVAILABLE_MEMORY',
      };
    }
    return { safe: true };
  }

  async getProfile(ffmpegPath: string | null): Promise<HardwareProfile> {
    if (ffmpegPath && this.cachedEncoders === null) {
      try {
        this.cachedEncoders = await probeAvailableH264Encoders(ffmpegPath);
      } catch {
        this.cachedEncoders = [];
      }
    }

    const gb = 1024 * 1024 * 1024;
    return {
      cpuCores: os.cpus().length,
      totalMemoryGb: Number((os.totalmem() / gb).toFixed(1)),
      freeMemoryGb: Number((os.freemem() / gb).toFixed(1)),
      recommendedConcurrency: this.getRecommendedConcurrency(),
      availableH264Encoders: this.cachedEncoders ?? [],
      platform: process.platform,
      cpuLoadPercent: Number(this.getCpuLoadPercent().toFixed(1)),
    };
  }

  resetEncoderCache(): void {
    this.cachedEncoders = null;
  }
}
