import { execFile } from 'node:child_process';
import type { AppSettings, BatchReport } from '@shared/types';

export interface PowerCommand {
  file: string;
  args: string[];
}

/** Builds the OS power command for a post-batch action, or null when none. */
export function buildPowerCommand(action: AppSettings['batchCompleteAction']): PowerCommand | null {
  switch (action) {
    case 'sleep':
      return { file: 'rundll32.exe', args: ['powrprof.dll,SetSuspendState', '0', '1', '0'] };
    case 'shutdown':
      return { file: 'shutdown.exe', args: ['/s', '/t', '0'] };
    default:
      return null;
  }
}

/** Long batches notify by default; short ones stay quiet unless forced. */
export function shouldNotifyBatch(
  settings: Pick<AppSettings, 'notifyOnBatchComplete'>,
  report: Pick<BatchReport, 'startedAt' | 'finishedAt' | 'total' | 'succeeded'>,
  minDurationMs = 10_000
): boolean {
  if (!settings.notifyOnBatchComplete || report.total === 0 || report.succeeded === 0) return false;
  const duration = new Date(report.finishedAt).getTime() - new Date(report.startedAt).getTime();
  return Number.isFinite(duration) && duration >= minDurationMs;
}

export function shouldRunBatchAction(
  settings: Pick<AppSettings, 'batchCompleteAction'>,
  report: Pick<BatchReport, 'succeeded' | 'cancelled'>,
  hasActiveJobs: boolean
): boolean {
  if (settings.batchCompleteAction === 'none' || hasActiveJobs) return false;
  return report.succeeded > 0 && report.cancelled === 0;
}

export interface PostBatchDeps {
  openPath: (targetPath: string) => Promise<unknown> | unknown;
  quit: () => void;
  runCommand?: (cmd: PowerCommand) => Promise<void>;
}

function runPowerCommand(cmd: PowerCommand): Promise<void> {
  return new Promise((resolve) => {
    execFile(cmd.file, cmd.args, { windowsHide: true }, () => resolve());
  });
}

/**
 * Executes the configured post-batch action exactly once per completed
 * batch: open output, sleep/shutdown via OS, or quit the app.
 */
export async function executeBatchCompleteAction(
  settings: AppSettings,
  report: BatchReport,
  deps: PostBatchDeps,
  hasActiveJobs = false
): Promise<boolean> {
  if (!shouldRunBatchAction(settings, report, hasActiveJobs)) return false;
  const action = settings.batchCompleteAction;
  if (action === 'open-output') {
    await deps.openPath(report.outputDir);
    return true;
  }
  if (action === 'quit') {
    deps.quit();
    return true;
  }
  const cmd = buildPowerCommand(action);
  if (!cmd) return false;
  await (deps.runCommand ?? runPowerCommand)(cmd);
  return true;
}
