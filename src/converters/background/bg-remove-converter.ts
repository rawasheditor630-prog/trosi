import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import type { ConverterManifest } from '@shared/types';
import { resolveUniqueFilePath, toLongSafePath } from '@shared/path-utils';

const MODEL_INPUT_SIZE = 1024;
const MEAN = [0.485, 0.456, 0.406] as const;
const STD = [0.229, 0.224, 0.225] as const;

let cachedSession: { modelPath: string; provider: 'dml' | 'cpu'; session: ort.InferenceSession } | null = null;

/**
 * Attempts GPU inference via DirectML on Windows, automatically falling back
 * to CPU without crashing when DirectML or GPU drivers are unavailable.
 */
export async function createBiRefNetSession(
  modelPath: string
): Promise<{ session: ort.InferenceSession; provider: 'dml' | 'cpu' }> {
  if (cachedSession && cachedSession.modelPath === modelPath) {
    return { session: cachedSession.session, provider: cachedSession.provider };
  }

  if (process.platform === 'win32') {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ['dml'],
        graphOptimizationLevel: 'all',
      });
      cachedSession = { modelPath, provider: 'dml', session };
      return { session, provider: 'dml' };
    } catch {
      // Fall back cleanly to CPU when DirectML initialization fails
    }
  }

  const cpuSession = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
  });
  cachedSession = { modelPath, provider: 'cpu', session: cpuSession };
  return { session: cpuSession, provider: 'cpu' };
}

export async function runBiRefNetInference(
  modelPath: string,
  tensorData: Float32Array
): Promise<{
  outputs: Record<string, ort.Tensor>;
  provider: 'dml' | 'cpu';
  outputName: string;
}> {
  let { session, provider } = await createBiRefNetSession(modelPath);
  // A fresh Tensor per attempt: reusing the OrtTensor consumed by a failed
  // DirectML run feeds zeroed input to the CPU retry (empty mask output).
  const runOnce = (sess: ort.InferenceSession) =>
    sess.run({
      [sess.inputNames[0] ?? 'input_image']: new ort.Tensor('float32', tensorData.slice(), [
        1,
        3,
        MODEL_INPUT_SIZE,
        MODEL_INPUT_SIZE,
      ]),
    });

  const pickOutputName = (sess: ort.InferenceSession) =>
    sess.outputNames[sess.outputNames.length - 1] ?? sess.outputNames[0] ?? '';

  try {
    return { outputs: await runOnce(session), provider, outputName: pickOutputName(session) };
  } catch (err) {
    if (provider !== 'dml') throw err;
    // DirectML can fail at runtime (e.g. 8007000E out of GPU memory) even when
    // session creation succeeded — release it and retry once on CPU.
    try {
      await (session as unknown as { release?: () => Promise<void> }).release?.();
    } catch {
      // Best-effort GPU resource release before the CPU fallback.
    }
    if (cachedSession?.session === session) cachedSession = null;
    session = await ort.InferenceSession.create(modelPath, {
      executionProviders: ['cpu'],
      graphOptimizationLevel: 'all',
    });
    provider = 'cpu';
    cachedSession = { modelPath, provider: 'cpu', session };
    return { outputs: await runOnce(session), provider, outputName: pickOutputName(session) };
  }
}

function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return { r: 255, g: 255, b: 255 };
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

export const backgroundRemoveConverter: ConverterManifest = {
  id: 'background-remove',
  category: 'background',
  labelKey: 'converters.backgroundRemove',
  inputs: ['png', 'jpg', 'webp'],
  outputs: ['png', 'webp'],
  concurrencyClass: 'heavy',
  requiresComponent: 'birefnet',
  options: [
    {
      key: 'backgroundMode',
      labelKey: 'options.bgMode',
      type: 'select',
      defaultValue: 'transparent',
      choices: [
        { value: 'transparent', labelKey: 'options.bgTransparent' },
        { value: 'solid', labelKey: 'options.bgSolid' },
      ],
    },
    {
      key: 'backgroundColor',
      labelKey: 'options.bgColor',
      type: 'color',
      defaultValue: '#FFFFFF',
    },
    {
      key: 'quality',
      labelKey: 'options.quality',
      type: 'number',
      defaultValue: 92,
      min: 1,
      max: 100,
      step: 1,
    },
  ],
  async convert(ctx) {
    if (ctx.signal?.aborted) throw new Error('CANCELLED');
    const modelPath = ctx.resolveComponentPath?.('birefnet');
    if (!modelPath) {
      throw new Error('COMPONENT_MISSING:birefnet');
    }

    ctx.onProgress?.(10);
    await fs.mkdir(toLongSafePath(ctx.outputDir), { recursive: true });
    const inputBuffer = await fs.readFile(toLongSafePath(ctx.inputPath));

    const origMeta = await sharp(inputBuffer).metadata();
    const origW = origMeta.width ?? MODEL_INPUT_SIZE;
    const origH = origMeta.height ?? MODEL_INPUT_SIZE;

    const resizedRgb = await sharp(inputBuffer)
      .removeAlpha()
      .resize(MODEL_INPUT_SIZE, MODEL_INPUT_SIZE, { fit: 'fill' })
      .raw()
      .toBuffer();

    const tensorData = new Float32Array(3 * MODEL_INPUT_SIZE * MODEL_INPUT_SIZE);
    const area = MODEL_INPUT_SIZE * MODEL_INPUT_SIZE;
    for (let i = 0; i < area; i += 1) {
      const r = (resizedRgb[i * 3] ?? 0) / 255;
      const g = (resizedRgb[i * 3 + 1] ?? 0) / 255;
      const b = (resizedRgb[i * 3 + 2] ?? 0) / 255;
      tensorData[i] = (r - MEAN[0]) / STD[0];
      tensorData[area + i] = (g - MEAN[1]) / STD[1];
      tensorData[area * 2 + i] = (b - MEAN[2]) / STD[2];
    }

    ctx.onProgress?.(35);
    const { outputs, provider, outputName } = await runBiRefNetInference(modelPath, tensorData);
    const maskTensor = outputs[outputName];
    if (!maskTensor) {
      throw new Error('BiRefNet inference returned empty mask output.');
    }

    ctx.onProgress?.(70);
    const maskFloats = maskTensor.data as Float32Array;
    const maskBytes = Buffer.allocUnsafe(area);
    for (let i = 0; i < area; i += 1) {
      const rawVal = maskFloats[i] ?? 0;
      const prob = rawVal >= 0 && rawVal <= 1 ? rawVal : sigmoid(rawVal);
      maskBytes[i] = Math.max(0, Math.min(255, Math.round(prob * 255)));
    }

    const resizedMask = await sharp(maskBytes, {
      raw: { width: MODEL_INPUT_SIZE, height: MODEL_INPUT_SIZE, channels: 1 },
    })
      .resize(origW, origH, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const origRgb = await sharp(inputBuffer)
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true });
    const bgMode = String(ctx.options.backgroundMode ?? 'transparent');
    const solidColor = parseHexColor(String(ctx.options.backgroundColor ?? '#FFFFFF'));
    const outRgba = Buffer.allocUnsafe(origW * origH * 4);

    for (let i = 0; i < origW * origH; i += 1) {
      const r = origRgb.data[i * origRgb.info.channels] ?? 0;
      const g = origRgb.data[i * origRgb.info.channels + 1] ?? 0;
      const b = origRgb.data[i * origRgb.info.channels + 2] ?? 0;
      const a = resizedMask.data[i * resizedMask.info.channels] ?? 0;

      if (bgMode === 'solid') {
        const alpha = a / 255;
        outRgba[i * 4] = Math.round(r * alpha + solidColor.r * (1 - alpha));
        outRgba[i * 4 + 1] = Math.round(g * alpha + solidColor.g * (1 - alpha));
        outRgba[i * 4 + 2] = Math.round(b * alpha + solidColor.b * (1 - alpha));
        outRgba[i * 4 + 3] = 255;
      } else {
        outRgba[i * 4] = r;
        outRgba[i * 4 + 1] = g;
        outRgba[i * 4 + 2] = b;
        outRgba[i * 4 + 3] = a;
      }
    }

    const target = ctx.targetFormat.toLowerCase() === 'webp' ? 'webp' : 'png';
    const quality = Math.min(100, Math.max(1, Number(ctx.options.quality ?? 92)));
    let outPipe = sharp(outRgba, { raw: { width: origW, height: origH, channels: 4 } });
    outPipe = target === 'webp' ? outPipe.webp({ quality }) : outPipe.png({ compressionLevel: 9 });

    const baseName = `${path.parse(ctx.inputPath).name}_nobg`;
    const outputPath = await resolveUniqueFilePath(ctx.outputDir, baseName, target);
    await fs.writeFile(toLongSafePath(outputPath), await outPipe.toBuffer());

    ctx.onProgress?.(100);
    return {
      outputPaths: [outputPath],
      metadata: { executionProvider: provider },
    };
  },
};
