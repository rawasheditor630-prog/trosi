import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { WatchFolderRule } from '@shared/types';
import { detectFileFormat } from '@shared/file-signatures';
import type { JobQueueService } from './job-queue';

/**
 * Watches configured folders and auto-converts incoming matching files
 * while tracking generated outputs so converted files are NEVER re-converted.
 */
export class WatchFolderService {
  private readonly watchers = new Map<string, FSWatcher>();
  private readonly ignoredOutputs = new Set<string>();
  private readonly jobQueue: JobQueueService;

  constructor(jobQueue: JobQueueService) {
    this.jobQueue = jobQueue;
  }

  private normalize(filePath: string): string {
    return path.resolve(filePath).toLowerCase();
  }

  syncRules(rules: WatchFolderRule[]): void {
    const activeIds = new Set(rules.filter((r) => r.enabled).map((r) => r.id));

    for (const [id, watcher] of this.watchers.entries()) {
      if (!activeIds.has(id)) {
        void watcher.close();
        this.watchers.delete(id);
      }
    }

    for (const rule of rules) {
      if (!rule.enabled) continue;
      if (this.watchers.has(rule.id)) {
        void this.watchers.get(rule.id)?.close();
        this.watchers.delete(rule.id);
      }
      this.startRule(rule);
    }
  }

  private startRule(rule: WatchFolderRule): void {
    const outputRootNorm = this.normalize(rule.outputDir);
    const watchRootNorm = this.normalize(rule.watchDir);

    const watcher = chokidar.watch(rule.watchDir, {
      ignoreInitial: true,
      depth: rule.includeSubfolders ? undefined : 0,
      awaitWriteFinish: {
        stabilityThreshold: 700,
        pollInterval: 150,
      },
    });

    watcher.on('add', (filePath: string) => {
      void this.handleNewFile(rule, filePath, watchRootNorm, outputRootNorm);
    });

    this.watchers.set(rule.id, watcher);
  }

  private async handleNewFile(
    rule: WatchFolderRule,
    filePath: string,
    watchRootNorm: string,
    outputRootNorm: string
  ): Promise<void> {
    const normPath = this.normalize(filePath);
    if (this.ignoredOutputs.has(normPath)) {
      return;
    }

    // Prevent infinite loops when outputDir sits inside watchDir
    if (
      outputRootNorm !== watchRootNorm &&
      outputRootNorm.startsWith(watchRootNorm) &&
      normPath.startsWith(outputRootNorm)
    ) {
      return;
    }

    let format = 'unknown';
    try {
      format = await detectFileFormat(filePath);
    } catch {
      return;
    }

    const allowed = rule.sourceFormats.map((f) => f.toLowerCase());
    if (!allowed.includes(format) && !allowed.includes('*')) {
      return;
    }

    // Also skip files already matching the target format when outputDir === watchDir
    if (outputRootNorm === watchRootNorm && format === rule.targetFormat.toLowerCase()) {
      return;
    }

    const report = await this.jobQueue.runBatch({
      items: [
        {
          inputPath: filePath,
          targetFormat: rule.targetFormat,
          options: rule.options,
        },
      ],
      outputDir: rule.outputDir,
      preserveStructure: false,
      maxParallel: 1,
    });

    for (const item of report.items) {
      for (const outPath of item.outputPaths) {
        this.ignoredOutputs.add(this.normalize(outPath));
      }
    }
  }

  async stopAll(): Promise<void> {
    const closing = Array.from(this.watchers.values()).map((w) => w.close());
    this.watchers.clear();
    await Promise.all(closing);
  }
}
