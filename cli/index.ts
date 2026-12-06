import os from 'node:os';
import path from 'node:path';
import { converterRegistry } from '@converters/registry';
import { scanInputPaths } from '../src/main/services/scanner';
import { HardwareService } from '../src/main/services/hardware';
import { ComponentManagerService } from '../src/main/services/component-manager';
import { JobQueueService } from '../src/main/services/job-queue';

export interface ParsedCliArgs {
  list: boolean;
  help: boolean;
  inputs: string[];
  targetFormat?: string;
  outputDir?: string;
  recursive: boolean;
  quality?: number;
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  const result: ParsedCliArgs = {
    list: false,
    help: false,
    inputs: [],
    recursive: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--list' || token === '-l') {
      result.list = true;
    } else if (token === '--help' || token === '-h') {
      result.help = true;
    } else if (token === '--recursive' || token === '-r') {
      result.recursive = true;
    } else if ((token === '--input' || token === '-i') && argv[i + 1]) {
      result.inputs.push(argv[i + 1] ?? '');
      i += 1;
    } else if ((token === '--to' || token === '-t') && argv[i + 1]) {
      result.targetFormat = (argv[i + 1] ?? '').toLowerCase();
      i += 1;
    } else if ((token === '--out' || token === '-o') && argv[i + 1]) {
      result.outputDir = argv[i + 1];
      i += 1;
    } else if ((token === '--quality' || token === '-q') && argv[i + 1]) {
      result.quality = Number(argv[i + 1]);
      i += 1;
    }
  }
  return result;
}

export async function runCli(argv: string[]): Promise<number> {
  const args = parseCliArgs(argv);

  if (args.help) {
    console.log(
      'Trosi CLI\nUsage: trosi-cli --input <file|dir> --to <format> [--out <dir>] [--recursive] [--quality 1-100] [--list]'
    );
    return 0;
  }

  if (args.list) {
    for (const cap of converterRegistry.listCapabilities()) {
      console.log(`${cap.id}: [${cap.inputs.join(', ')}] -> [${cap.outputs.join(', ')}]`);
    }
    return 0;
  }

  if (args.inputs.length === 0 || !args.targetFormat) {
    console.error('Missing required arguments: --input <path> and --to <format>.');
    return 2;
  }

  const scan = await scanInputPaths(args.inputs, args.recursive);
  if (scan.items.length === 0) {
    console.error('No files found at the provided input path.');
    return 1;
  }

  const outputDir = args.outputDir
    ? path.resolve(args.outputDir)
    : path.join(scan.rootDir, 'converted');

  const userDataDir = path.join(os.homedir(), '.converter-desktop');
  const components = new ComponentManagerService(userDataDir);
  await components.load();
  const hardware = new HardwareService();

  const queue = new JobQueueService({
    hardware,
    resolveComponentPath: (id) => components.resolveComponentPath(id),
    onProgress: (ev) => {
      if (ev.status === 'success') {
        console.log(`[OK] ${ev.fileName} -> ${ev.outputPaths?.join(', ') ?? ''}`);
      } else if (ev.status === 'error') {
        console.error(`[FAIL] ${ev.fileName}: ${ev.errorMessage ?? 'unknown error'}`);
      }
    },
  });

  const cliOptions: Record<string, string | number | boolean> =
    args.quality !== undefined ? { quality: args.quality } : {};

  const report = await queue.runBatch({
    items: scan.items.map((item) => ({
      inputPath: item.filePath,
      targetFormat: args.targetFormat ?? '',
      relativeSubdir: path.dirname(item.relativePath) === '.' ? undefined : path.dirname(item.relativePath),
      options: cliOptions,
    })),
    outputDir,
    preserveStructure: args.recursive,
    maxParallel: hardware.getRecommendedConcurrency(),
  });

  console.log(
    `Summary: ${report.succeeded} succeeded, ${report.failed} failed, ${report.skipped} skipped -> ${report.outputDir}`
  );
  return report.failed > 0 ? 1 : 0;
}

const isDirectRun =
  process.argv[1]?.endsWith('cli/index.ts') || process.argv[1]?.endsWith('cli\\index.ts');

if (isDirectRun) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
