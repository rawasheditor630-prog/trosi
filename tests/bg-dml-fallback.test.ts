import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  createCalls: [] as string[][],
  tensorCount: 0,
  dmlRunShouldFail: true,
}));

vi.mock('onnxruntime-node', () => ({
  InferenceSession: {
    create: vi.fn(async (_path: string, opts?: { executionProviders?: string[] }) => {
      const provider = opts?.executionProviders?.[0] ?? 'cpu';
      mockState.createCalls.push(opts?.executionProviders ?? []);
      return {
        inputNames: ['input_image'],
        outputNames: ['output'],
        run: vi.fn(async () => {
          if (provider === 'dml' && mockState.dmlRunShouldFail) {
            throw new Error('8007000E Not enough memory resources are available');
          }
          return { output: { data: new Float32Array([0.5]) } };
        }),
        release: vi.fn(async () => {}),
      };
    }),
  },
  Tensor: class {
    type: string;
    data: Float32Array;
    dims: number[];
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
      mockState.tensorCount += 1;
    }
  },
}));

describe('BiRefNet DirectML runtime fallback', () => {
  beforeEach(() => {
    vi.resetModules();
    mockState.createCalls.length = 0;
    mockState.tensorCount = 0;
    mockState.dmlRunShouldFail = true;
  });

  it('retries once on CPU when the DML session.run fails with OOM', async () => {
    const { runBiRefNetInference } = await import(
      '../src/converters/background/bg-remove-converter'
    );
    const result = await runBiRefNetInference('model.onnx', new Float32Array(12));
    expect(result.provider).toBe('cpu');
    expect(mockState.createCalls).toEqual([['dml'], ['cpu']]);
    // A fresh input tensor must be built for the CPU retry.
    expect(mockState.tensorCount).toBe(2);
    expect(result.outputs.output).toBeDefined();
  });

  it('uses DML directly when the run succeeds', async () => {
    mockState.dmlRunShouldFail = false;
    const { runBiRefNetInference } = await import(
      '../src/converters/background/bg-remove-converter'
    );
    const result = await runBiRefNetInference('model.onnx', new Float32Array(12));
    expect(result.provider).toBe('dml');
    expect(mockState.createCalls).toEqual([['dml']]);
  });
});
