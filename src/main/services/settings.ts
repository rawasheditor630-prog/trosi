import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AppSettings, HistoryEntry, PresetItem, WatchFolderRule } from '@shared/types';

const DEFAULT_SETTINGS: AppSettings = {
  locale: 'ar',
  theme: 'system',
  defaultOutputMode: 'same-folder',
  defaultOutputDir: '',
  maxParallelJobs: Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2))),
  resourceMode: 'balanced',
  autoCheckUpdates: false,
  floatingShortcut: 'CommandOrControl+Shift+K',
  floatingEnabled: true,
  suppressOverFullscreen: true,
  contextMenuRegistered: true,
  notifyOnBatchComplete: true,
  batchCompleteAction: 'none',
  dynamicThrottling: true,
  textExtractorShortcut: 'CommandOrControl+Shift+T',
};

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tempPath, filePath);
}

/**
 * Stores settings, history, presets, and watch rules inside app userData
 * so user state persists across NSIS application updates.
 */
export class SettingsService {
  private readonly baseDir: string;

  constructor(userDataDir: string) {
    this.baseDir = userDataDir;
  }

  private file(name: string): string {
    return path.join(this.baseDir, name);
  }

  async getSettings(): Promise<AppSettings> {
    const stored = await readJsonFile<Partial<AppSettings>>(this.file('settings.json'), {});
    return { ...DEFAULT_SETTINGS, ...stored };
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.getSettings();
    const next: AppSettings = { ...current, ...patch };
    await writeJsonFile(this.file('settings.json'), next);
    return next;
  }

  async getHistory(): Promise<HistoryEntry[]> {
    return readJsonFile<HistoryEntry[]>(this.file('history.json'), []);
  }

  async appendHistory(entry: HistoryEntry): Promise<HistoryEntry[]> {
    const items = await this.getHistory();
    const updated = [entry, ...items].slice(0, 200);
    await writeJsonFile(this.file('history.json'), updated);
    return updated;
  }

  async clearHistory(): Promise<void> {
    await writeJsonFile(this.file('history.json'), []);
  }

  async listPresets(): Promise<PresetItem[]> {
    return readJsonFile<PresetItem[]>(this.file('presets.json'), []);
  }

  async savePreset(preset: PresetItem): Promise<PresetItem[]> {
    const list = await this.listPresets();
    const next = [preset, ...list.filter((p) => p.id !== preset.id)];
    await writeJsonFile(this.file('presets.json'), next);
    return next;
  }

  async deletePreset(id: string): Promise<PresetItem[]> {
    const list = await this.listPresets();
    const next = list.filter((p) => p.id !== id);
    await writeJsonFile(this.file('presets.json'), next);
    return next;
  }

  async listWatchRules(): Promise<WatchFolderRule[]> {
    return readJsonFile<WatchFolderRule[]>(this.file('watch-rules.json'), []);
  }

  async upsertWatchRule(rule: WatchFolderRule): Promise<WatchFolderRule[]> {
    const list = await this.listWatchRules();
    const exists = list.some((r) => r.id === rule.id);
    const next = exists ? list.map((r) => (r.id === rule.id ? rule : r)) : [rule, ...list];
    await writeJsonFile(this.file('watch-rules.json'), next);
    return next;
  }

  async deleteWatchRule(id: string): Promise<WatchFolderRule[]> {
    const list = await this.listWatchRules();
    const next = list.filter((r) => r.id !== id);
    await writeJsonFile(this.file('watch-rules.json'), next);
    return next;
  }
}
