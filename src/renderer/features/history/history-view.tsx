import { useMemo, useState } from 'react';
import { Clock, Download, FolderOpen, Search, Trash2 } from 'lucide-react';
import type { HistoryEntry } from '@shared/types';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import { Button, EmptyState, Panel, TextInput } from '../../components/ui/primitives';

function buildHistoryCsv(entries: HistoryEntry[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const header = 'timestamp,outputDir,formats,succeeded,failed,skipped';
  const rows = entries.map((e) =>
    [
      new Date(e.timestamp).toISOString(),
      e.outputDir,
      e.formats.join('|'),
      String(e.succeeded),
      String(e.failed),
      String(e.skipped),
    ]
      .map(esc)
      .join(',')
  );
  return String.fromCharCode(0xfeff) + [header, ...rows].join(String.fromCharCode(13, 10));
}

export function HistoryView() {
  const { t } = useI18n();
  const history = useAppStore((s) => s.history);
  const clearHistory = useAppStore((s) => s.clearHistory);

  const [query, setQuery] = useState('');
  const [exportPath, setExportPath] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return history;
    return history.filter((e) =>
      `${e.outputDir} ${e.formats.join(' ')} ${new Date(e.timestamp).toLocaleString()}`
        .toLowerCase()
        .includes(q)
    );
  }, [history, query]);

  const handleExportCsv = async () => {
    const api = window.converterApi;
    if (!api) return;
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const dir = dirs[0];
    if (!dir) return;
    const result = await api.writeTextFile({
      dirPath: dir,
      fileName: 'trosi-history.csv',
      content: buildHistoryCsv(filtered),
    });
    setExportPath(result.filePath);
  };

  const handleExportJson = async () => {
    const api = window.converterApi;
    if (!api) return;
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const dir = dirs[0];
    if (!dir) return;
    const result = await api.writeTextFile({
      dirPath: dir,
      fileName: 'trosi-history.json',
      content: JSON.stringify(filtered, null, 2),
    });
    setExportPath(result.filePath);
  };

  return (
    <div className="h-full overflow-y-auto p-4">
      <Panel className="overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
            {t('history.title')}
          </h2>
          <div className="flex items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--color-text-secondary)]" />
              <TextInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('history.searchPlaceholder')}
                aria-label={t('history.searchPlaceholder')}
                className="ps-8"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={filtered.length === 0}
              onClick={() => void handleExportCsv()}
            >
              <Download className="w-4 h-4" />
              <span>{t('history.exportCsv')}</span>
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={filtered.length === 0}
              onClick={() => void handleExportJson()}
            >
              <Download className="w-4 h-4" />
              <span>{t('history.exportJson')}</span>
            </Button>
            {history.length > 0 ? (
              <Button size="sm" variant="ghost" onClick={() => void clearHistory()}>
                <Trash2 className="w-4 h-4" />
                <span>{t('history.clear')}</span>
              </Button>
            ) : null}
          </div>
        </div>

        {exportPath ? (
          <p className="truncate border-b border-[var(--color-border)] px-4 py-2 text-[12px] text-[var(--color-status-success)]">
            {t('history.exported')} — {exportPath}
          </p>
        ) : null}

        {history.length === 0 ? (
          <EmptyState icon={<Clock className="w-5 h-5" />} title={t('history.empty')} />
        ) : (
          <div className="divide-y divide-[var(--color-border)]">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3 flex items-center justify-between gap-4 text-[13px]"
              >
                <div className="min-w-0">
                  <div className="font-medium text-[var(--color-text)] tabular-nums">
                    {t('convert.batchSummary', {
                      succeeded: entry.succeeded,
                      failed: entry.failed,
                      skipped: entry.skipped,
                    })}
                  </div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] mt-0.5 truncate tabular-nums">
                    {new Date(entry.timestamp).toLocaleString()} · {entry.formats.join(', ')} ·{' '}
                    {entry.outputDir}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void window.converterApi?.openPath(entry.outputDir)}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>{t('actions.openFolder')}</span>
                </Button>
              </div>
            ))}
            {filtered.length === 0 ? (
              <p className="px-4 py-6 text-center text-[13px] text-[var(--color-text-secondary)]">
                {t('history.noResults')}
              </p>
            ) : null}
          </div>
        )}
      </Panel>
    </div>
  );
}
