import fs from 'node:fs';
import path from 'node:path';
import type { AppUpdater } from 'electron-updater';
import type { UpdateState } from '@shared/types';
import type { JobQueueService } from './job-queue';

export interface UpdateProviderConfig {
  provider: 'github' | 'generic';
  owner?: string;
  repo?: string;
  channel?: string;
  genericUrl?: string;
  publicSigningKeyPem?: string;
}

/**
 * Loads update feed settings from a single external JSON config file
 * without embedding any private keys, secrets, or access tokens.
 */
export function loadUpdateConfig(configPath: string): UpdateProviderConfig {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(raw) as UpdateProviderConfig;
  } catch {
    return {
      provider: 'github',
      owner: 'YOUR_GITHUB_USERNAME',
      repo: 'trosi',
      channel: 'latest',
    };
  }
}

export function isGithubUpdateConfigured(cfg: UpdateProviderConfig): boolean {
  return Boolean(cfg.owner && cfg.repo && !cfg.owner.includes('YOUR_'));
}

export class UpdaterService {
  private state: UpdateState;
  private readonly configPath: string;
  private readonly jobQueue: JobQueueService;
  private readonly onStateChange?: (state: UpdateState) => void;
  private initialized = false;
  private configMissing = false;

  constructor(params: {
    currentVersion: string;
    configPath: string;
    jobQueue: JobQueueService;
    onStateChange?: (state: UpdateState) => void;
  }) {
    this.configPath = params.configPath;
    this.jobQueue = params.jobQueue;
    this.onStateChange = params.onStateChange;
    this.state = {
      status: 'idle',
      currentVersion: params.currentVersion,
    };
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): UpdateState {
    this.state = { ...this.state, ...patch };
    this.onStateChange?.(this.getState());
    return this.getState();
  }

  private async getAutoUpdater(): Promise<AppUpdater> {
    const mod = (await import('electron-updater')) as unknown as {
      autoUpdater?: AppUpdater;
      default?: { autoUpdater?: AppUpdater };
    };
    const updater = mod.autoUpdater ?? mod.default?.autoUpdater;
    if (!updater) {
      throw new Error('UPDATER_UNAVAILABLE');
    }
    if (typeof updater.isUpdaterActive === 'function' && !updater.isUpdaterActive()) {
      throw new Error('UPDATER_UNAVAILABLE');
    }
    if (!this.initialized) {
      this.initialized = true;
      // Never download or install automatically without explicit user approval
      updater.autoDownload = false;
      updater.autoInstallOnAppQuit = false;

      const cfg = loadUpdateConfig(this.configPath);
      this.configMissing =
        cfg.provider === 'generic' ? !cfg.genericUrl : !isGithubUpdateConfigured(cfg);
      if (cfg.provider === 'generic' && cfg.genericUrl) {
        updater.setFeedURL({ provider: 'generic', url: cfg.genericUrl });
      } else if (cfg.owner && cfg.repo) {
        updater.setFeedURL({
          provider: 'github',
          owner: cfg.owner,
          repo: cfg.repo,
          releaseType: 'release',
        });
      }

      updater.on('checking-for-update', () => {
        this.setState({ status: 'checking', errorMessage: undefined });
      });
      updater.on('update-available', (info) => {
        this.setState({
          status: 'available',
          availableVersion: info.version,
          releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : undefined,
        });
      });
      updater.on('update-not-available', () => {
        this.setState({ status: 'not-available', availableVersion: undefined });
      });
      updater.on('download-progress', (progress) => {
        this.setState({
          status: 'downloading',
          progressPercent: Math.round(progress.percent),
        });
      });
      updater.on('update-downloaded', (info) => {
        this.setState({
          status: 'downloaded',
          availableVersion: info.version,
          progressPercent: 100,
        });
      });
      updater.on('error', (err) => {
        this.setState({
          status: 'error',
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      });
    }
    return updater;
  }

  async checkForUpdates(): Promise<UpdateState> {
    try {
      const updater = await this.getAutoUpdater();
      if (this.configMissing) {
        this.setState({ status: 'error', errorMessage: 'UPDATER_NOT_CONFIGURED' });
        return this.getState();
      }
      await updater.checkForUpdates();
    } catch (err) {
      this.setState({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    return this.getState();
  }

  async downloadUpdate(): Promise<UpdateState> {
    try {
      const updater = await this.getAutoUpdater();
      if (this.configMissing) {
        this.setState({ status: 'error', errorMessage: 'UPDATER_NOT_CONFIGURED' });
        return this.getState();
      }
      await updater.downloadUpdate();
    } catch (err) {
      this.setState({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
    return this.getState();
  }

  /**
   * Refuses installation while any conversion batch is running so no work is interrupted.
   */
  async installDownloadedUpdate(): Promise<UpdateState> {
    if (this.jobQueue.hasActiveJobs()) {
      return this.setState({ blockedByActiveJob: true });
    }
    if (this.state.status !== 'downloaded') {
      return this.getState();
    }
    const updater = await this.getAutoUpdater();
    updater.quitAndInstall(false, true);
    return this.getState();
  }

  static resolveConfigPath(resourcesPath: string): string {
    const packagedPath = path.join(resourcesPath, 'update-config.json');
    if (fs.existsSync(packagedPath)) return packagedPath;
    return path.resolve(process.cwd(), 'build', 'update-config.json');
  }
}
