import { useEffect, useState } from 'react';
import { FolderOpen, Image as ImageIcon, Play } from 'lucide-react';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import { useImagePreview } from './use-image-preview';
import {
  Button,
  FieldLabel,
  Panel,
  ProgressBar,
  SelectField,
  SliderField,
  StatusBanner,
  TextInput,
} from '../../components/ui/primitives';

export function BackgroundView() {
  const { t } = useI18n();
  const components = useAppStore((s) => s.components);
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);

  const [inputPath, setInputPath] = useState<string>('');
  const [outputFormat, setOutputFormat] = useState<'png' | 'webp'>('png');
  const [bgMode, setBgMode] = useState<'transparent' | 'solid'>('transparent');
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [splitPercent, setSplitPercent] = useState(50);
  const [resultPath, setResultPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const modelStatus = components.find((c) => c.id === 'birefnet');
  const inputPreview = useImagePreview(inputPath || null);
  const resultPreview = useImagePreview(resultPath);

  const handlePickImage = async () => {
    const paths = await window.converterApi?.pickPath({
      mode: 'files',
      multiple: false,
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (paths?.[0]) {
      setInputPath(paths[0]);
      setResultPath(null);
      setError(null);
      setProgress(0);
    }
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'background') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    const image = paths.find((p) =>
      ['.png', '.jpg', '.jpeg', '.webp'].some((ext) => p.toLowerCase().endsWith(ext))
    );
    if (image) {
      setInputPath(image);
      setResultPath(null);
      setError(null);
    }
  }, [sectionDrop, clearSectionDrop]);

  const handleRun = async () => {
    const api = window.converterApi;
    if (!api || !inputPath) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    const unsubscribeProgress = api.onProgress((event) => {
      if (event.fileName === inputPath.split(/[\\/]/).pop()) {
        setProgress(event.percent);
      }
    });
    try {
      const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
      const outDir = dirs[0];
      if (!outDir) return;
      const report = await api.startBatch({
        items: [
          {
            inputPath,
            targetFormat: outputFormat,
            converterId: 'background-remove',
            options: { backgroundMode: bgMode, backgroundColor: bgColor },
          },
        ],
        outputDir: outDir,
      });
      const first = report.items[0];
      if (first?.status === 'success' && first.outputPaths[0]) {
        setResultPath(first.outputPaths[0]);
      } else if (first?.errorMessage) {
        setError(first.errorMessage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      unsubscribeProgress();
      setBusy(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--color-text)]">
              {t('background.title')}
            </h2>
            <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">
              {t('background.subtitle')}
            </p>
          </div>
          <Button variant="primary" onClick={handlePickImage}>
            <ImageIcon className="w-4 h-4" />
            <span>{t('actions.addFiles')}</span>
          </Button>
        </div>

      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel className="lg:col-span-2 p-4 space-y-3">
          <div className="flex items-center justify-between text-[13px]">
            <span className="font-semibold text-[var(--color-text)]">
              {t('background.beforeAfter')}
            </span>
            <span className="text-[var(--color-text-secondary)] tabular-nums">
              {t('background.before')} {splitPercent}% · {t('background.after')} {100 - splitPercent}%
            </span>
          </div>

          <div
            className="relative flex h-72 rounded-[var(--radius-control)] border border-[var(--color-border)] overflow-hidden bg-[var(--color-background)]"
            style={{
              backgroundImage:
                bgMode === 'transparent'
                  ? 'repeating-conic-gradient(var(--color-surface-subtle) 0% 25%, var(--color-surface) 0% 50%)'
                  : undefined,
              backgroundSize: bgMode === 'transparent' ? '16px 16px' : undefined,
              backgroundColor: bgMode === 'solid' ? bgColor : undefined,
            }}
          >
            <div
              className="relative h-full shrink-0 overflow-hidden border-e border-[var(--color-accent)] bg-[var(--color-surface-subtle)]"
              style={{ width: `${splitPercent}%` }}
            >
              {inputPreview ? (
                <img
                  src={inputPreview}
                  alt=""
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)] px-2">
                    {inputPath ? inputPath.split(/[\\/]/).pop() : t('background.before')}
                  </span>
                </div>
              )}
            </div>

            <div className="relative h-full flex-1 overflow-hidden">
              {resultPreview ? (
                <img
                  src={resultPreview}
                  alt=""
                  draggable={false}
                  className="absolute inset-0 h-full w-full object-contain"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-[12px] font-medium text-[var(--color-text-secondary)] px-2">
                    {resultPath ? resultPath.split(/[\\/]/).pop() : t('background.after')}
                  </span>
                </div>
              )}
            </div>
          </div>

          <SliderField
            label={t('background.beforeAfter')}
            value={splitPercent}
            min={5}
            max={95}
            unit="%"
            onChange={setSplitPercent}
          />
        </Panel>

        <Panel className="flex flex-col gap-4 p-4">
          <div>
            <FieldLabel>{t('background.outputFormat')}</FieldLabel>
            <SelectField
              ariaLabel={t('background.outputFormat')}
              value={outputFormat}
              onValueChange={(v) => setOutputFormat(v as 'png' | 'webp')}
              options={[
                { value: 'png', label: 'PNG' },
                { value: 'webp', label: 'WebP' },
              ]}
            />
          </div>

          <div>
            <FieldLabel>{t('background.bgMode')}</FieldLabel>
            <SelectField
              ariaLabel={t('background.bgMode')}
              value={bgMode}
              onValueChange={(v) => setBgMode(v as 'transparent' | 'solid')}
              options={[
                { value: 'transparent', label: t('background.transparent') },
                { value: 'solid', label: t('background.solidColor') },
              ]}
            />
          </div>

          {bgMode === 'solid' ? (
            <div>
              <FieldLabel htmlFor="bg-color-input">{t('options.bgColor')}</FieldLabel>
              <div className="flex items-center gap-2">
                <input
                  id="bg-color-input"
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="h-9 w-12 rounded-[var(--radius-control)] border border-[var(--color-border)] bg-transparent cursor-pointer"
                />
                <TextInput value={bgColor} onChange={(e) => setBgColor(e.target.value)} />
              </div>
            </div>
          ) : null}

          <div className="mt-auto space-y-2 pt-2">
            <ProgressBar percent={progress} />
            <Button
              variant="primary"
              className="w-full"
              disabled={!inputPath || busy || !modelStatus?.installed}
              onClick={handleRun}
            >
              <Play className="w-4 h-4" />
              <span>{t('actions.startConversion')}</span>
            </Button>

            {resultPath ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => void window.converterApi?.openPath(resultPath)}
              >
                <FolderOpen className="w-4 h-4" />
                <span>{t('actions.openFolder')}</span>
              </Button>
            ) : null}
          </div>

          {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
        </Panel>
      </div>
    </div>
  );
}
