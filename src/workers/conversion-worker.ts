import { parentPort, workerData } from 'node:worker_threads';
import { converterRegistry } from '@converters/registry';
import sharp from 'sharp';
import type { OptionalComponentId } from '@shared/types';

try {
  sharp.concurrency(2);
} catch {
  // Ignore — converters using sharp will surface their own errors.
}

export interface WorkerJobPayload {
  converterId: string;
  inputPath: string;
  additionalInputPaths?: string[];
  outputDir: string;
  targetFormat: string;
  options: Record<string, string | number | boolean | undefined>;
  componentPaths: Partial<Record<OptionalComponentId, string>>;
}

async function runWorker(): Promise<void> {
  if (!parentPort) return;
  const payload = workerData as WorkerJobPayload;
  const controller = new AbortController();

  parentPort.on('message', (msg: { type?: string }) => {
    if (msg?.type === 'cancel') {
      controller.abort();
    }
  });

  try {
    const manifest = converterRegistry.getById(payload.converterId);
    if (!manifest) {
      throw new Error(`Unknown converter: ${payload.converterId}`);
    }

    const result = await manifest.convert({
      inputPath: payload.inputPath,
      additionalInputPaths: payload.additionalInputPaths,
      outputDir: payload.outputDir,
      targetFormat: payload.targetFormat,
      options: payload.options,
      signal: controller.signal,
      onProgress: (percent, detail) => {
        parentPort?.postMessage({ type: 'progress', percent, detail });
      },
      resolveComponentPath: (comp) => payload.componentPaths[comp] ?? null,
    });

    parentPort.postMessage({ type: 'done', result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    parentPort.postMessage({ type: 'error', message });
  }
}

void runWorker();
