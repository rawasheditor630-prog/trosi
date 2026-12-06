import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  BatchReport,
  BatchReportItem,
  ConversionProgress,
  OptionalComponentId,
  PdfPrintOptions,
  ResourceMode,
} from '@shared/types';
import { detectFileFormat } from '@shared/file-signatures';
import { toLongSafePath } from '@shared/path-utils';
import { converterRegistry } from '@converters/registry';
import sharp from 'sharp';
import type { HardwareService } from './hardware';

export interface BatchJobRequestItem {
  inputPath: string;
  additionalInputPaths?: string[];
  targetFormat: string;
  converterId?: string;
  chainTargetFormats?: string[];
  relativeSubdir?: string;
  options?: Record<string, string | number | boolean>;
}

export interface BatchJobRequest {
  items: BatchJobRequestItem[];
  outputDir: string;
  preserveStructure: boolean;
  maxParallel: number;
  resourceMode?: ResourceMode;
  dynamicThrottling?: boolean;
}

export interface JobQueueDependencies {
  hardware: HardwareService;
  resolveComponentPath: (id: OptionalComponentId) => string | null;
  renderHtmlToPdf?: (html: string, outputPath: string, options?: PdfPrintOptions) => Promise<void>;
  onProgress?: (event: ConversionProgress) => void;
}

export class JobQueueService {
  private readonly activeBatches = new Map<string, AbortController>();
  private readonly deps: JobQueueDependencies;

  constructor(deps: JobQueueDependencies) {
    this.deps = deps;
    // Cap libvips threads per process so parallel conversions do not oversubscribe the CPU.
    try {
      sharp.concurrency(2);
    } catch {
      // sharp unavailable in some test environments — converters surface their own errors.
    }
  }

  hasActiveJobs(): boolean {
    return this.activeBatches.size > 0;
  }

  cancelBatch(batchId: string): boolean {
    const controller = this.activeBatches.get(batchId);
    if (!controller) return false;
    controller.abort();
    return true;
  }

  async runBatch(request: BatchJobRequest): Promise<BatchReport> {
    const batchId = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    const controller = new AbortController();
    this.activeBatches.set(batchId, controller);

    const total = request.items.length;
    const reportItems: BatchReportItem[] = [];
    let completedCount = 0;

    // Split heavy jobs (1 at a time) from light/medium jobs (parallel up to CPU/RAM limit)
    const heavyQueue: Array<{ jobId: string; item: BatchJobRequestItem }> = [];
    const parallelQueue: Array<{ jobId: string; item: BatchJobRequestItem }> = [];

    for (const item of request.items) {
      const jobId = crypto.randomUUID();
      let detected = 'unknown';
      try {
        detected = await detectFileFormat(item.inputPath);
      } catch {
        detected = path.extname(item.inputPath).replace(/^\./, '').toLowerCase();
      }
      const manifest = converterRegistry.findConverter(detected, item.targetFormat, item.converterId);
      if (manifest?.concurrencyClass === 'heavy') {
        heavyQueue.push({ jobId, item });
      } else {
        parallelQueue.push({ jobId, item });
      }
    }

    const emitProgress = (progress: Omit<ConversionProgress, 'batchId' | 'batchPercent'>) => {
      const batchPercent = total === 0 ? 100 : Math.min(100, Math.round((completedCount / total) * 100));
      this.deps.onProgress?.({
        batchId,
        batchPercent,
        ...progress,
      });
    };

    const executeOne = async (jobId: string, item: BatchJobRequestItem): Promise<void> => {
      const fileName = path.basename(item.inputPath);
      const t0 = Date.now();

      if (controller.signal.aborted) {
        completedCount += 1;
        reportItems.push({
          jobId,
          inputPath: item.inputPath,
          fileName,
          targetFormat: item.targetFormat,
          status: 'cancelled',
          outputPaths: [],
          durationMs: 0,
        });
        emitProgress({ jobId, fileName, status: 'cancelled', percent: 0 });
        return;
      }

      emitProgress({ jobId, fileName, status: 'running', percent: 0 });

      try {
        const stat = await fs.stat(toLongSafePath(item.inputPath));
        const detected = await detectFileFormat(item.inputPath);
        const manifest = converterRegistry.findConverter(detected, item.targetFormat, item.converterId);

        if (!manifest) {
          completedCount += 1;
          reportItems.push({
            jobId,
            inputPath: item.inputPath,
            fileName,
            targetFormat: item.targetFormat,
            status: 'skipped',
            outputPaths: [],
            errorMessage: `No converter found for ${detected} -> ${item.targetFormat}`,
            durationMs: Date.now() - t0,
          });
          emitProgress({ jobId, fileName, status: 'skipped', percent: 100 });
          return;
        }

        const memCheck = this.deps.hardware.checkMemorySafety(
          stat.size,
          manifest.concurrencyClass === 'heavy'
        );
        if (!memCheck.safe) {
          throw new Error(memCheck.reason ?? 'FILE_EXCEEDS_AVAILABLE_MEMORY');
        }

        const itemOutDir =
          request.preserveStructure && item.relativeSubdir
            ? path.join(request.outputDir, item.relativeSubdir)
            : request.outputDir;

        const chainTargets = [item.targetFormat, ...(item.chainTargetFormats ?? [])].filter(
          Boolean
        );
        const allOutputPaths: string[] = [];
        const allWarnings: string[] = [];
        let currentInputPath = item.inputPath;
        let currentAdditionalInputPaths = item.additionalInputPaths;

        for (let stepIndex = 0; stepIndex < chainTargets.length; stepIndex += 1) {
          const stepTarget = chainTargets[stepIndex] ?? item.targetFormat;
          const stepDetected =
            stepIndex === 0
              ? detected
              : path.extname(currentInputPath).replace(/^\./, '').toLowerCase() || detected;
          const stepManifest =
            stepIndex === 0
              ? manifest
              : converterRegistry.findConverter(stepDetected, stepTarget);
          if (!stepManifest) {
            throw new Error(`No converter found for ${stepDetected} -> ${stepTarget}`);
          }

          const stepResult = await stepManifest.convert({
            inputPath: currentInputPath,
            additionalInputPaths: stepIndex === 0 ? currentAdditionalInputPaths : undefined,
            outputDir: itemOutDir,
            targetFormat: stepTarget,
            options: item.options ?? {},
            signal: controller.signal,
            resolveComponentPath: this.deps.resolveComponentPath,
            renderHtmlToPdf: this.deps.renderHtmlToPdf,
            onProgress: (percent, detail) => {
              const overall = Math.round(
                ((stepIndex + Math.min(100, Math.max(0, percent)) / 100) / chainTargets.length) *
                  100
              );
              emitProgress({ jobId, fileName, status: 'running', percent: overall, detail });
            },
          });

          const stepOutputs = stepResult.outputPaths ?? [];
          allOutputPaths.push(...stepOutputs);
          if (stepResult.warnings) allWarnings.push(...stepResult.warnings);
          const nextInputPath = stepOutputs[0];
          if (!nextInputPath) {
            throw new Error(`Chain step ${stepIndex + 1} produced no output`);
          }
          currentInputPath = nextInputPath;
          currentAdditionalInputPaths = undefined;
        }

        const result = {
          outputPaths: allOutputPaths,
          warnings: allWarnings.length > 0 ? Array.from(new Set(allWarnings)) : undefined,
        };

        completedCount += 1;
        reportItems.push({
          jobId,
          inputPath: item.inputPath,
          fileName,
          targetFormat: item.targetFormat,
          status: 'success',
          outputPaths: result.outputPaths,
          warnings: result.warnings,
          durationMs: Date.now() - t0,
        });
        emitProgress({
          jobId,
          fileName,
          status: 'success',
          percent: 100,
          outputPaths: result.outputPaths,
        });
      } catch (err) {
        completedCount += 1;
        const message = err instanceof Error ? err.message : String(err);
        const isCancelled = message === 'CANCELLED' || controller.signal.aborted;
        const status = isCancelled ? 'cancelled' : 'error';

        reportItems.push({
          jobId,
          inputPath: item.inputPath,
          fileName,
          targetFormat: item.targetFormat,
          status,
          outputPaths: [],
          errorMessage: isCancelled ? undefined : message,
          durationMs: Date.now() - t0,
        });
        emitProgress({
          jobId,
          fileName,
          status,
          percent: 0,
          errorMessage: isCancelled ? undefined : message,
        });
      }
    };

    try {
      const concurrency = this.deps.hardware.getEffectiveConcurrency(
        request.maxParallel,
        request.resourceMode ?? 'balanced'
      );

      // Run parallel light/medium queue with bounded worker pool. New jobs
      // are gated by the dynamic CPU-load limit; running jobs finish normally.
      let cursor = 0;
      let activeParallel = 0;
      const runNextParallel = async (): Promise<void> => {
        while (cursor < parallelQueue.length) {
          const entry = parallelQueue[cursor];
          cursor += 1;
          if (!entry) continue;
          while (
            !controller.signal.aborted &&
            activeParallel >=
              this.deps.hardware.getDynamicConcurrencyLimit(
                request.maxParallel,
                request.resourceMode ?? 'balanced',
                request.dynamicThrottling ?? true
              )
          ) {
            await new Promise((resolve) => setTimeout(resolve, 150));
          }
          activeParallel += 1;
          try {
            await executeOne(entry.jobId, entry.item);
          } finally {
            activeParallel -= 1;
          }
        }
      };

      const workers = Array.from({ length: Math.min(concurrency, parallelQueue.length) }, () =>
        runNextParallel()
      );
      await Promise.all(workers);

      // Run heavy queue strictly one at a time
      for (const heavyEntry of heavyQueue) {
        await executeOne(heavyEntry.jobId, heavyEntry.item);
      }
    } finally {
      this.activeBatches.delete(batchId);
    }

    const succeeded = reportItems.filter((i) => i.status === 'success').length;
    const failed = reportItems.filter((i) => i.status === 'error').length;
    const skipped = reportItems.filter((i) => i.status === 'skipped').length;
    const cancelled = reportItems.filter((i) => i.status === 'cancelled').length;

    return {
      batchId,
      startedAt,
      finishedAt: new Date().toISOString(),
      total,
      succeeded,
      failed,
      skipped,
      cancelled,
      outputDir: request.outputDir,
      items: reportItems,
    };
  }
}
