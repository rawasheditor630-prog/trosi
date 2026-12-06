import { useEffect, useState } from 'react';
import { FolderSync, Plus, Trash2 } from 'lucide-react';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import {
  Button,
  FieldLabel,
  Panel,
  SwitchField,
  TextInput,
} from '../../components/ui/primitives';

export function WatcherView() {
  const { t } = useI18n();
  const watchRules = useAppStore((s) => s.watchRules);
  const presets = useAppStore((s) => s.presets);
  const upsertWatchRule = useAppStore((s) => s.upsertWatchRule);
  const deleteWatchRule = useAppStore((s) => s.deleteWatchRule);
  const deletePreset = useAppStore((s) => s.deletePreset);
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);

  const [name, setName] = useState('');
  const [watchDir, setWatchDir] = useState('');
  const [outputDir, setOutputDir] = useState('');
  const [sourceFormats, setSourceFormats] = useState('png,jpg');
  const [targetFormat, setTargetFormat] = useState('webp');

  const handleAddRule = async () => {
    if (!name.trim() || !watchDir.trim() || !outputDir.trim()) return;
    await upsertWatchRule({
      name: name.trim(),
      watchDir: watchDir.trim(),
      outputDir: outputDir.trim(),
      includeSubfolders: false,
      sourceFormats: sourceFormats
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
      targetFormat: targetFormat.trim().toLowerCase(),
      options: {},
      enabled: true,
    });
    setName('');
    setWatchDir('');
    setOutputDir('');
  };

  const handleSmartTemplates = async () => {
    if (!watchDir.trim() || !outputDir.trim()) return;
    const base = name.trim() || t('watcher.smartBase');
    const templates = [
      { suffix: t('watcher.templateImages'), sourceFormats: ['png', 'jpg', 'jpeg', 'webp', 'heic', 'bmp'], targetFormat: 'webp' },
      { suffix: t('watcher.templateAudio'), sourceFormats: ['mp3', 'wav', 'flac', 'm4a', 'ogg'], targetFormat: 'mp3' },
      { suffix: t('watcher.templateDocuments'), sourceFormats: ['docx', 'xlsx', 'pptx', 'odt', 'ods'], targetFormat: 'pdf' },
    ];
    for (const template of templates) {
      await upsertWatchRule({
        name: `${base} — ${template.suffix}`,
        watchDir: watchDir.trim(),
        outputDir: outputDir.trim(),
        includeSubfolders: false,
        sourceFormats: template.sourceFormats,
        targetFormat: template.targetFormat,
        options: {},
        enabled: true,
      });
    }
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'watcher') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    const folder = paths.find((p) => {
      const base = p.split(/[\\/]/).pop() ?? p;
      return !base.includes('.');
    });
    if (folder) setWatchDir(folder);
  }, [sectionDrop, clearSectionDrop]);

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-4">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--color-text)]">
            {t('watcher.watchSection')}
          </h2>
          <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">
            {t('watcher.watchSubtitle')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <FieldLabel htmlFor="watch-name">{t('watcher.ruleName')}</FieldLabel>
            <TextInput id="watch-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <FieldLabel htmlFor="watch-dir">{t('watcher.watchDir')}</FieldLabel>
            <TextInput
              id="watch-dir"
              value={watchDir}
              onChange={(e) => setWatchDir(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="watch-out">{t('watcher.outputDir')}</FieldLabel>
            <TextInput
              id="watch-out"
              value={outputDir}
              onChange={(e) => setOutputDir(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="watch-src">{t('watcher.sourceFormats')}</FieldLabel>
            <TextInput
              id="watch-src"
              value={sourceFormats}
              onChange={(e) => setSourceFormats(e.target.value)}
            />
          </div>
          <div>
            <FieldLabel htmlFor="watch-dst">{t('watcher.targetFormat')}</FieldLabel>
            <TextInput
              id="watch-dst"
              value={targetFormat}
              onChange={(e) => setTargetFormat(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <Button
              variant="primary"
              className="w-full"
              disabled={!name.trim() || !watchDir.trim() || !outputDir.trim()}
              onClick={handleAddRule}
            >
              <Plus className="w-4 h-4" />
              <span>{t('actions.addRule')}</span>
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!watchDir.trim() || !outputDir.trim()}
            onClick={() => void handleSmartTemplates()}
          >
            <FolderSync className="w-4 h-4" />
            <span>{t('watcher.smartTemplates')}</span>
          </Button>
        </div>

        <div className="divide-y divide-[var(--color-border)] border-t border-[var(--color-border)] pt-2">
          {watchRules.length === 0 ? (
            <p className="text-[13px] text-[var(--color-text-secondary)] py-3">
              {t('watcher.noRules')}
            </p>
          ) : (
            watchRules.map((rule) => (
              <div key={rule.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FolderSync className="w-4 h-4 text-[var(--color-accent)] shrink-0" />
                    <span className="font-medium text-[var(--color-text)] truncate">
                      {rule.name}
                    </span>
                  </div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] mt-0.5 truncate">
                    {rule.watchDir} → {rule.outputDir} · {rule.sourceFormats.join(', ').toUpperCase()} →{' '}
                    {rule.targetFormat.toUpperCase()}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <SwitchField
                    id={`rule-${rule.id}`}
                    label=""
                    checked={rule.enabled}
                    onCheckedChange={(enabled) => void upsertWatchRule({ ...rule, enabled })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`${t('actions.delete')} ${rule.name}`}
                    onClick={() => void deleteWatchRule(rule.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Panel>

      <Panel className="p-4 space-y-3">
        <h3 className="text-[15px] font-semibold text-[var(--color-text)]">
          {t('watcher.presetsSection')}
        </h3>
        {presets.length === 0 ? (
          <p className="text-[13px] text-[var(--color-text-secondary)]">{t('watcher.noPresets')}</p>
        ) : (
          <div className="divide-y divide-[var(--color-border)]">
            {presets.map((p) => (
              <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[14px] font-medium text-[var(--color-text)]">{p.name}</div>
                  <div className="text-[12px] text-[var(--color-text-secondary)] uppercase">
                    {p.category} · {p.targetFormat}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${t('actions.delete')} ${p.name}`}
                  onClick={() => void deletePreset(p.id)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
