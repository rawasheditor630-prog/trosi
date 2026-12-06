import { useState, type DragEvent } from 'react';
import { Square, Upload, X } from 'lucide-react';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import { extractDroppedPaths } from '../../components/ui/file-drop-zone';
import { Button, ProgressBar, SelectField } from '../../components/ui/primitives';

export function FloatingDropView() {
  const { t } = useI18n();
  const [target, setTarget] = useState('webp');
  const [status, setStatus] = useState(t('floating.dropHint'));

  const handleDrop = async (e: DragEvent) => {
    e.preventDefault();
    const paths = extractDroppedPaths(e);
    const api = window.converterApi;
    if (!api || paths.length === 0) return;

    setStatus(t('states.running'));
    const first = paths[0] ?? '';
    const outDir = first.slice(0, Math.max(first.lastIndexOf('/'), first.lastIndexOf('\\'))) || '.';
    const report = await api.startBatch({
      items: paths.map((inputPath) => ({ inputPath, targetFormat: target })),
      outputDir: outDir,
    });
    setStatus(
      t('convert.batchSummary', {
        succeeded: report.succeeded,
        failed: report.failed,
        skipped: report.skipped,
      })
    );
  };

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDrop(e)}
      className="h-full w-full bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-panel)] flex flex-col p-3 gap-3"
    >
      <div className="flex items-center justify-between app-drag-region">
        <span className="text-[13px] font-semibold text-[var(--color-text)]">
          {t('floating.title')}
        </span>
        <button
          type="button"
          aria-label={t('actions.cancel')}
          onClick={() => void window.converterApi?.toggleFloating()}
          className="app-no-drag p-1 rounded-[var(--radius-control)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface-subtle)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 rounded-[var(--radius-control)] border border-dashed border-[var(--color-border)] bg-[var(--color-background)] flex flex-col items-center justify-center gap-2 px-3 text-center">
        <Upload className="w-5 h-5 text-[var(--color-accent)]" />
        <span className="text-[12px] text-[var(--color-text-secondary)]">{status}</span>
      </div>

      <div className="app-no-drag">
        <SelectField
          ariaLabel={t('convert.targetFormat')}
          value={target}
          onValueChange={setTarget}
          options={[
            { value: 'webp', label: 'WebP' },
            { value: 'png', label: 'PNG' },
            { value: 'jpg', label: 'JPG' },
            { value: 'pdf', label: 'PDF' },
            { value: 'mp3', label: 'MP3' },
            { value: 'mp4', label: 'MP4' },
            { value: 'zip', label: 'ZIP' },
          ]}
        />
      </div>
    </div>
  );
}

export function MiniProgressView() {
  const { t } = useI18n();
  const batchPercent = useAppStore((s) => s.batchPercent);
  const cancelActiveBatch = useAppStore((s) => s.cancelActiveBatch);

  return (
    <div className="h-full w-full bg-[var(--color-surface)] border border-[var(--color-border)] rounded-[var(--radius-panel)] p-4 flex flex-col justify-between">
      <div className="flex items-center justify-between app-drag-region">
        <span className="text-[14px] font-semibold text-[var(--color-text)]">
          {t('floating.progressTitle')}
        </span>
        <span className="text-[13px] font-medium tabular-nums text-[var(--color-text-secondary)]">
          {batchPercent}%
        </span>
      </div>

      <ProgressBar percent={batchPercent} />

      <div className="flex justify-end app-no-drag">
        <Button size="sm" variant="danger" onClick={() => void cancelActiveBatch()}>
          <Square className="w-3.5 h-3.5" />
          <span>{t('actions.cancel')}</span>
        </Button>
      </div>
    </div>
  );
}
