import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  BookmarkPlus,
  FilePlus2,
  Download,
  FolderOpen,
  Upload,
  Trash2,
  X,
  Play,
  Square,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { formatBytes } from '@shared/format-utils';
import type { ConverterCategory } from '@shared/types';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import {
  useImagePreview,
  usePdfPreview,
  useVideoPreview,
} from '../background/use-image-preview';
import {
  Button,
  EmptyState,
  FieldLabel,
  Panel,
  ProgressBar,
  SelectField,
  SliderField,
  StatusBanner,
  SwitchField,
  TextInput,
} from '../../components/ui/primitives';

const BUILT_IN_PRESETS: Array<{
  id: string;
  labelKey: string;
  targetFormat: string;
  options: Record<string, string | number | boolean>;
}> = [
  { id: 'builtin-webp', labelKey: 'actions.presetWebImages', targetFormat: 'webp', options: { quality: 85 } },
  { id: 'builtin-png', labelKey: 'actions.presetPrintImages', targetFormat: 'png', options: {} },
  { id: 'builtin-ico', labelKey: 'actions.presetIcon', targetFormat: 'ico', options: {} },
  { id: 'builtin-mp3', labelKey: 'actions.presetAudioMp3', targetFormat: 'mp3', options: { bitrateKbps: 192 } },
  { id: 'builtin-mp4', labelKey: 'actions.presetVideoMp4', targetFormat: 'mp4', options: {} },
  { id: 'builtin-social-post', labelKey: 'actions.presetSocialPost', targetFormat: 'jpg', options: { width: 1080, height: 1080 } },
  { id: 'builtin-social-story', labelKey: 'actions.presetSocialStory', targetFormat: 'jpg', options: { width: 1080, height: 1920 } },
  { id: 'builtin-social-cover', labelKey: 'actions.presetSocialCover', targetFormat: 'jpg', options: { width: 851, height: 315 } },
  { id: 'builtin-youtube-thumb', labelKey: 'actions.presetYoutubeThumb', targetFormat: 'jpg', options: { width: 1280, height: 720 } },
  { id: 'builtin-podcast', labelKey: 'actions.presetPodcast', targetFormat: 'mp3', options: { bitrateKbps: 96, sampleRate: 44100, channels: 1 } },
  { id: 'builtin-ringtone', labelKey: 'actions.presetRingtone', targetFormat: 'mp3', options: { bitrateKbps: 192, sampleRate: 44100, channels: 2 } },
];

function QueueThumbnail({
  filePath,
  category,
}: {
  filePath: string;
  category: string;
}) {
  const imagePreview = useImagePreview(category === 'image' ? filePath : null, 160);
  const videoPreview = useVideoPreview(category === 'media' ? filePath : null, 160);
  const pdfPreview = usePdfPreview(category === 'pdf' ? filePath : null, 160);
  const preview = imagePreview ?? videoPreview ?? pdfPreview;
  if (!preview) {
    return (
      <div className="h-10 w-10 shrink-0 rounded-[var(--radius-control)] bg-[var(--color-surface-subtle)]" />
    );
  }
  return (
    <img
      src={preview}
      alt=""
      draggable={false}
      className="h-10 w-10 shrink-0 rounded-[var(--radius-control)] object-cover"
    />
  );
}

export function ConvertView() {
  const { t } = useI18n();
  const queue = useAppStore((s) => s.queue);
  const selectedFileId = useAppStore((s) => s.selectedFileId);
  const capabilities = useAppStore((s) => s.capabilities);
  const activeOptions = useAppStore((s) => s.activeOptions);
  const outputDir = useAppStore((s) => s.outputDir);
  const runningBatchId = useAppStore((s) => s.runningBatchId);
  const batchPercent = useAppStore((s) => s.batchPercent);
  const lastReport = useAppStore((s) => s.lastReport);
  const presets = useAppStore((s) => s.presets);

  const addPathsToQueue = useAppStore((s) => s.addPathsToQueue);
  const removeFile = useAppStore((s) => s.removeFile);
  const clearQueue = useAppStore((s) => s.clearQueue);
  const selectFile = useAppStore((s) => s.selectFile);
  const setFileTargetFormat = useAppStore((s) => s.setFileTargetFormat);
  const setAllTargetFormat = useAppStore((s) => s.setAllTargetFormat);
  const setAllChainTargetFormat = useAppStore((s) => s.setAllChainTargetFormat);
  const renameQueuedFiles = useAppStore((s) => s.renameQueuedFiles);
  const refreshAuxiliaryData = useAppStore((s) => s.refreshAuxiliaryData);
  const setOptionValue = useAppStore((s) => s.setOptionValue);
  const setOutputDir = useAppStore((s) => s.setOutputDir);
  const startQueueConversion = useAppStore((s) => s.startQueueConversion);
  const cancelActiveBatch = useAppStore((s) => s.cancelActiveBatch);
  const saveCurrentPreset = useAppStore((s) => s.saveCurrentPreset);
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);

  const [presetName, setPresetName] = useState('');
  const [renamePattern, setRenamePattern] = useState('');
  const listParentRef = useRef<HTMLDivElement | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: queue.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => 56,
    overscan: 8,
  });

  const selectedFile = useMemo(
    () => queue.find((f) => f.id === selectedFileId) ?? queue[0] ?? null,
    [queue, selectedFileId]
  );

  // Dynamically resolve active converter capability strictly from registry metadata
  const activeCapability = useMemo(() => {
    if (!selectedFile) return null;
    return (
      capabilities.find(
        (cap) =>
          (cap.inputs.includes(selectedFile.detectedFormat) || cap.inputs.includes('any')) &&
          cap.outputs.includes(selectedFile.targetFormat)
      ) ?? null
    );
  }, [capabilities, selectedFile]);

  const handlePickFiles = async () => {
    const paths = await window.converterApi?.pickPath({ mode: 'files', multiple: true });
    if (paths && paths.length > 0) await addPathsToQueue(paths);
  };

  const handlePickOutput = async () => {
    const dirs = await window.converterApi?.pickPath({ mode: 'save-dir', multiple: false });
    if (dirs?.[0]) setOutputDir(dirs[0]);
  };

  const handleExportPresets = async () => {
    const api = window.converterApi;
    if (!api) return;
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const dir = dirs[0];
    if (!dir) return;
    await api.writeTextFile({
      dirPath: dir,
      fileName: 'trosi-presets.json',
      content: JSON.stringify(
        presets.map((p) => ({ name: p.name, targetFormat: p.targetFormat, options: p.options })),
        null,
        2
      ),
    });
  };

  const handleImportPresets = async () => {
    const api = window.converterApi;
    if (!api) return;
    const picked = await api.pickPath({
      mode: 'files',
      multiple: false,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    const filePath = picked[0];
    if (!filePath) return;
    try {
      const { base64 } = await api.readBinaryFile({ filePath });
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (!Array.isArray(parsed)) return;
      const allowedCategories = new Set<ConverterCategory>([
        'image',
        'vector',
        'pdf',
        'media',
        'frames',
        'spreadsheet',
        'document',
        'archive',
        'font',
        'background',
        'model3d',
      ]);
      for (const item of parsed.slice(0, 100)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.name !== 'string' || typeof rec.targetFormat !== 'string') continue;
        const options =
          rec.options && typeof rec.options === 'object'
            ? (rec.options as Record<string, string | number | boolean>)
            : {};
        const category: ConverterCategory =
          typeof rec.category === 'string' &&
          allowedCategories.has(rec.category as ConverterCategory)
            ? (rec.category as ConverterCategory)
            : 'image';
        await api.savePreset({
          name: rec.name,
          category,
          targetFormat: rec.targetFormat,
          options,
        });
      }
      await refreshAuxiliaryData();
    } catch {
      // Invalid preset file — list stays unchanged.
    }
  };

  const handleSavePreset = async () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    await saveCurrentPreset(trimmed);
    setPresetName('');
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'convert') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    void addPathsToQueue(paths);
  }, [sectionDrop, addPathsToQueue, clearSectionDrop]);

  const isRunning = Boolean(runningBatchId);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex-1 min-h-0 flex gap-4 p-4 overflow-hidden">
        {/* Center Queue & Drop Workspace */}
        <Panel className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--color-border)]">
            <div className="flex items-center gap-3 min-w-0">
              <h2 className="text-[15px] font-semibold text-[var(--color-text)] truncate">
                {t('convert.title')}
              </h2>
              <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                {t('convert.filesCount', { count: queue.length })}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button size="sm" variant="secondary" onClick={handlePickFiles} disabled={isRunning}>
                <FilePlus2 className="w-4 h-4" />
                <span>{t('actions.addFiles')}</span>
              </Button>
              {queue.length > 0 ? (
                <Button size="sm" variant="ghost" onClick={clearQueue} disabled={isRunning}>
                  <Trash2 className="w-4 h-4" />
                  <span>{t('actions.clearList')}</span>
                </Button>
              ) : null}
            </div>
          </div>

          {lastReport ? (
            <div className="px-4 pt-3">
              <StatusBanner tone={lastReport.failed > 0 ? 'warning' : 'success'}>
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <span>
                    {lastReport.failed > 0 ? t('states.partial') : t('states.success')} —{' '}
                    {t('convert.batchSummary', {
                      succeeded: lastReport.succeeded,
                      failed: lastReport.failed,
                      skipped: lastReport.skipped,
                    })}
                  </span>
                  <span className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void window.converterApi?.openPath(lastReport.outputDir)}
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{t('actions.openFolder')}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void navigator.clipboard?.writeText(lastReport.outputDir).catch(() => undefined)
                      }
                    >
                      <span>{t('actions.copyPath')}</span>
                    </Button>
                  </span>
                </div>
              </StatusBanner>
            </div>
          ) : null}

          {queue.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center overflow-y-auto px-4">
              <EmptyState
                icon={<FilePlus2 className="w-5 h-5" />}
                title={t('states.emptyTitle')}
                subtitle={t('states.emptySubtitle')}
                action={
                  <Button variant="primary" onClick={handlePickFiles}>
                    <FilePlus2 className="w-4 h-4" />
                    <span>{t('actions.addFiles')}</span>
                  </Button>
                }
              />
              <div className="w-full max-w-2xl border-t border-[var(--color-border)] pt-4 pb-6 px-2">
                <p className="text-[12px] font-medium text-[var(--color-text-secondary)] mb-3">
                  {t('convert.supportedFormatsTitle')}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 text-[12px] text-[var(--color-text-secondary)]">
                  {capabilities.map((cap) => (
                    <div
                      key={cap.id}
                      className="flex items-baseline justify-between gap-3 py-0.5 border-b border-[var(--color-border)]/50"
                    >
                      <span className="font-medium text-[var(--color-text)] truncate">
                        {t(cap.labelKey)}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono text-[11px] uppercase text-[var(--color-text-secondary)] shrink-0"
                      >
                        {cap.outputs.slice(0, 4).join(', ')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div ref={listParentRef} className="flex-1 overflow-y-auto px-2 py-2">
              <div
                style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const item = queue[vRow.index];
                  if (!item) return null;
                  const isSelected = item.id === selectedFile?.id;
                  return (
                    <div
                      key={item.id}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        height: `${vRow.size}px`,
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      className="px-2 py-1"
                    >
                      <div
                        onClick={() => selectFile(item.id)}
                        className={`h-full px-3 rounded-[var(--radius-control)] border flex items-center justify-between gap-3 cursor-pointer transition-colors duration-150 ${
                          isSelected
                            ? 'bg-[var(--color-accent-subtle)] border-[var(--color-accent)]'
                            : 'bg-[var(--color-background)] border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <QueueThumbnail filePath={item.filePath} category={item.category} />
                            <span className="text-[13px] font-medium text-[var(--color-text)] truncate">
                              {item.fileName}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                            <span className="uppercase">{item.detectedFormat}</span>
                            <span>·</span>
                            <span>{formatBytes(item.sizeBytes)}</span>
                            {item.errorMessage ? (
                              <>
                                <span>·</span>
                                <span className="text-[var(--color-status-error)] truncate">
                                  {item.errorMessage}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {item.supportedTargets.length > 0 ? (
                            <div className="w-28">
                              <SelectField
                                ariaLabel={t('convert.targetFormat')}
                                value={item.targetFormat}
                                onValueChange={(fmt) => setFileTargetFormat(item.id, fmt)}
                                options={item.supportedTargets.map((fmt) => ({
                                  value: fmt,
                                  label: fmt.toUpperCase(),
                                }))}
                              />
                            </div>
                          ) : (
                            <span className="text-[12px] text-[var(--color-status-error)]">
                              {t('states.unsupported')}
                            </span>
                          )}

                          {item.status === 'running' ? (
                            <Loader2 className="w-4 h-4 animate-spin text-[var(--color-accent)]" />
                          ) : item.status === 'success' ? (
                            <CheckCircle2 className="w-4 h-4 text-[var(--color-status-success)]" />
                          ) : item.status === 'error' ? (
                            <AlertCircle className="w-4 h-4 text-[var(--color-status-error)]" />
                          ) : null}

                          <button
                            type="button"
                            aria-label={`${t('actions.remove')} ${item.fileName}`}
                            onClick={() => removeFile(item.id)}
                            disabled={isRunning}
                            className="p-1.5 rounded-[var(--radius-control)] text-[var(--color-text-secondary)] hover:bg-[var(--color-surface)] hover:text-[var(--color-text)] cursor-pointer disabled:opacity-40"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Panel>

        {/* Side Settings Panel driven purely by ConverterRegistry metadata */}
        <Panel className="w-[var(--inspector-width)] shrink-0 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--color-border)]">
            <h3 className="text-[14px] font-semibold text-[var(--color-text)]">
              {t('convert.settingsPanel')}
            </h3>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div>
              <FieldLabel>{t('convert.outputFolder')}</FieldLabel>
              <div className="flex items-center gap-2">
                <TextInput
                  readOnly
                  value={outputDir || t('convert.sameAsSource')}
                  aria-label={t('convert.outputFolder')}
                />
                <Button size="sm" variant="secondary" onClick={handlePickOutput}>
                  <FolderOpen className="w-4 h-4" />
                </Button>
              </div>
            </div>

            <div>
              <FieldLabel>{t('actions.applyPreset')}</FieldLabel>
              <SelectField
                ariaLabel={t('actions.applyPreset')}
                value=""
                placeholder={t('actions.applyPreset')}
                onValueChange={(id) => {
                  const builtin = BUILT_IN_PRESETS.find((p) => p.id === id);
                  if (builtin) {
                    setAllTargetFormat(builtin.targetFormat);
                    for (const [k, v] of Object.entries(builtin.options)) {
                      setOptionValue(k, v);
                    }
                    return;
                  }
                  const preset = presets.find((p) => p.id === id);
                  if (!preset) return;
                  setAllTargetFormat(preset.targetFormat);
                  for (const [k, v] of Object.entries(preset.options)) {
                    setOptionValue(k, v);
                  }
                }}
                options={[
                  ...BUILT_IN_PRESETS.map((p) => ({
                    value: p.id,
                    label: t(p.labelKey),
                  })),
                  ...presets.map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.targetFormat.toUpperCase()})`,
                  })),
                ]}
              />
            </div>

            <div>
              <FieldLabel>{t('actions.chainNextFormat')}</FieldLabel>
              <SelectField
                ariaLabel={t('actions.chainNextFormat')}
                value={queue[0]?.chainTargetFormat ?? ''}
                onValueChange={(fmt) => setAllChainTargetFormat(fmt)}
                options={[
                  { value: '', label: t('actions.chainNone') },
                  ...Array.from(new Set(capabilities.flatMap((c) => c.outputs)))
                    .sort()
                    .map((fmt) => ({ value: fmt, label: fmt.toUpperCase() })),
                ]}
              />
            </div>

            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => void handleExportPresets()}>
                <Download className="w-4 h-4" />
                <span>{t('actions.exportPresets')}</span>
              </Button>
              <Button size="sm" variant="secondary" onClick={() => void handleImportPresets()}>
                <Upload className="w-4 h-4" />
                <span>{t('actions.importPresets')}</span>
              </Button>
            </div>

            <div>
              <FieldLabel>{t('actions.renamePattern')}</FieldLabel>
              <div className="flex items-center gap-2">
                <TextInput
                  dir="ltr"
                  value={renamePattern}
                  onChange={(e) => setRenamePattern(e.target.value)}
                  placeholder="{name}_{number}"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!renamePattern.trim() || queue.length === 0}
                  onClick={() => void renameQueuedFiles(renamePattern)}
                >
                  {t('actions.renameFiles')}
                </Button>
              </div>
            </div>

            {!activeCapability ? (
              <p className="text-[13px] text-[var(--color-text-secondary)] leading-relaxed">
                {t('convert.selectFileHint')}
              </p>
            ) : (
              <div className="space-y-4 pt-2 border-t border-[var(--color-border)]">
                <div className="text-[13px] font-medium text-[var(--color-text)]">
                  {t(activeCapability.labelKey)}
                </div>

                {activeCapability.warningKey ? (
                  <StatusBanner tone="warning">{t(activeCapability.warningKey)}</StatusBanner>
                ) : null}

                {activeCapability.options.map((opt) => {
                  const val = activeOptions[opt.key] ?? opt.defaultValue;
                  if (opt.type === 'boolean') {
                    return (
                      <SwitchField
                        key={opt.key}
                        id={`opt-${opt.key}`}
                        label={t(opt.labelKey)}
                        description={opt.descriptionKey ? t(opt.descriptionKey) : undefined}
                        checked={Boolean(val)}
                        onCheckedChange={(checked) => setOptionValue(opt.key, checked)}
                      />
                    );
                  }
                  if (opt.type === 'select' && opt.choices) {
                    return (
                      <div key={opt.key}>
                        <FieldLabel>{t(opt.labelKey)}</FieldLabel>
                        <SelectField
                          ariaLabel={t(opt.labelKey)}
                          value={String(val)}
                          onValueChange={(next) => setOptionValue(opt.key, next)}
                          options={opt.choices.map((c) => ({
                            value: c.value,
                            label: t(c.labelKey),
                          }))}
                        />
                      </div>
                    );
                  }
                  if (opt.type === 'number' && opt.max && opt.max <= 100 && opt.min !== undefined) {
                    return (
                      <SliderField
                        key={opt.key}
                        label={t(opt.labelKey)}
                        value={Number(val)}
                        min={opt.min}
                        max={opt.max}
                        step={opt.step ?? 1}
                        onChange={(next) => setOptionValue(opt.key, next)}
                      />
                    );
                  }
                  return (
                    <div key={opt.key}>
                      <FieldLabel htmlFor={`opt-${opt.key}`}>{t(opt.labelKey)}</FieldLabel>
                      <TextInput
                        id={`opt-${opt.key}`}
                        type={opt.type === 'number' ? 'number' : opt.type === 'color' ? 'color' : 'text'}
                        value={String(val)}
                        min={opt.min}
                        max={opt.max}
                        step={opt.step}
                        onChange={(e) =>
                          setOptionValue(
                            opt.key,
                            opt.type === 'number' ? Number(e.target.value) : e.target.value
                          )
                        }
                      />
                    </div>
                  );
                })}

                <div className="pt-3 border-t border-[var(--color-border)] space-y-2">
                  <TextInput
                    placeholder={t('convert.presetNamePlaceholder')}
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    disabled={!presetName.trim()}
                    onClick={handleSavePreset}
                  >
                    <BookmarkPlus className="w-4 h-4" />
                    <span>{t('actions.savePreset')}</span>
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Bottom Progress & Start Bar */}
      <footer className="h-[var(--bottombar-height)] shrink-0 px-4 bg-[var(--color-surface)] border-t border-[var(--color-border)] flex items-center justify-between gap-4">
        <div className="flex-1 max-w-md space-y-1">
          <div className="flex items-center justify-between text-[12px] text-[var(--color-text-secondary)]">
            <span>
              {isRunning
                ? t('states.running')
                : `${t('convert.filesCount', { count: queue.length })} · ${
                    outputDir || t('convert.sameAsSource')
                  }`}
            </span>
            {isRunning ? <span className="tabular-nums">{batchPercent}%</span> : null}
          </div>
          <ProgressBar percent={batchPercent} />
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {isRunning ? (
            <Button variant="danger" onClick={cancelActiveBatch}>
              <Square className="w-4 h-4" />
              <span>{t('actions.cancel')}</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={queue.length === 0}
              onClick={startQueueConversion}
            >
              <Play className="w-4 h-4" />
              <span>{t('actions.startConversion')}</span>
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
