import { Download, RefreshCw } from 'lucide-react';
import type { BatchCompleteAction, LocaleCode, ResourceMode, ThemeMode } from '@shared/types';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import {
  Button,
  FieldLabel,
  Panel,
  SelectField,
  SliderField,
  StatusBanner,
  SwitchField,
  TextInput,
} from '../../components/ui/primitives';

export function SettingsView() {
  const { t } = useI18n();
  const settings = useAppStore((s) => s.settings);
  const hardware = useAppStore((s) => s.hardware);
  const updateState = useAppStore((s) => s.updateState);

  const updateSettings = useAppStore((s) => s.updateSettings);
  const benchmarkHardware = useAppStore((s) => s.benchmarkHardware);
  const checkUpdates = useAppStore((s) => s.checkUpdates);
  const downloadUpdate = useAppStore((s) => s.downloadUpdate);
  const installUpdate = useAppStore((s) => s.installUpdate);

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-4 space-y-4">
          <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
            {t('settings.appearance')}
          </h2>

          <div>
            <FieldLabel>{t('settings.language')}</FieldLabel>
            <SelectField
              ariaLabel={t('settings.language')}
              value={settings.locale}
              onValueChange={(val) => void updateSettings({ locale: val as LocaleCode })}
              options={[
                { value: 'ar', label: t('settings.langAr') },
                { value: 'en', label: t('settings.langEn') },
              ]}
            />
          </div>

          <div>
            <FieldLabel>{t('settings.theme')}</FieldLabel>
            <SelectField
              ariaLabel={t('settings.theme')}
              value={settings.theme}
              onValueChange={(val) => void updateSettings({ theme: val as ThemeMode })}
              options={[
                { value: 'system', label: t('settings.themeSystem') },
                { value: 'light', label: t('settings.themeLight') },
                { value: 'dark', label: t('settings.themeDark') },
              ]}
            />
          </div>
        </Panel>

        <Panel className="p-4 space-y-4">
          <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
            {t('settings.performance')}
          </h2>

          {hardware ? (
            <div className="space-y-1 text-[13px] text-[var(--color-text-secondary)] tabular-nums">
              <div>
                {t('settings.hardwareInfo', {
                  cores: hardware.cpuCores,
                  ram: hardware.totalMemoryGb,
                  rec: hardware.recommendedConcurrency,
                })}
              </div>
              <div>
                {t('settings.h264Encoders')}:{' '}
                <span className="text-[var(--color-text)] font-medium">
                  {hardware.availableH264Encoders.length > 0
                    ? hardware.availableH264Encoders.join(', ')
                    : t('settings.noneDetected')}
                </span>
              </div>
            </div>
          ) : null}

          <div>
            <FieldLabel>{t('settings.resourceMode')}</FieldLabel>
            <SelectField
              ariaLabel={t('settings.resourceMode')}
              value={settings.resourceMode}
              onValueChange={(val) => void updateSettings({ resourceMode: val as ResourceMode })}
              options={[
                { value: 'performance', label: t('settings.resourcePerformance') },
                { value: 'balanced', label: t('settings.resourceBalanced') },
                { value: 'economy', label: t('settings.resourceEconomy') },
              ]}
            />
          </div>

          <SliderField
            label={t('settings.parallelJobs')}
            value={settings.maxParallelJobs}
            min={1}
            max={Math.max(4, hardware?.cpuCores ?? 8)}
            onChange={(val) => void updateSettings({ maxParallelJobs: val })}
          />

          <SwitchField
            id="set-dynamic-throttling"
            label={t('settings.dynamicThrottling')}
            checked={settings.dynamicThrottling}
            onCheckedChange={(checked) => void updateSettings({ dynamicThrottling: checked })}
          />

          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void benchmarkHardware()}>
              <span>{t('settings.benchmark')}</span>
            </Button>
            {hardware?.benchmarkMs ? (
              <span className="text-[12px] text-[var(--color-text-secondary)] tabular-nums">
                {hardware.benchmarkMs} ms/op
              </span>
            ) : null}
          </div>

          <SwitchField
            id="set-notify-batch"
            label={t('settings.notifyOnBatchComplete')}
            checked={settings.notifyOnBatchComplete}
            onCheckedChange={(checked) => void updateSettings({ notifyOnBatchComplete: checked })}
          />

          <div>
            <FieldLabel>{t('settings.batchCompleteAction')}</FieldLabel>
            <SelectField
              ariaLabel={t('settings.batchCompleteAction')}
              value={settings.batchCompleteAction}
              onValueChange={(val) =>
                void updateSettings({ batchCompleteAction: val as BatchCompleteAction })
              }
              options={[
                { value: 'none', label: t('settings.actionNone') },
                { value: 'open-output', label: t('settings.actionOpenOutput') },
                { value: 'sleep', label: t('settings.actionSleep') },
                { value: 'shutdown', label: t('settings.actionShutdown') },
                { value: 'quit', label: t('settings.actionQuit') },
              ]}
            />
          </div>

          <div className="max-w-sm">
            <FieldLabel htmlFor="set-text-extractor">{t('settings.textExtractorShortcut')}</FieldLabel>
            <TextInput
              id="set-text-extractor"
              dir="ltr"
              value={settings.textExtractorShortcut}
              onChange={(e) => void updateSettings({ textExtractorShortcut: e.target.value })}
            />
          </div>
        </Panel>
      </div>

      <Panel className="p-4 space-y-4">
        <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
          {t('settings.windowsIntegration')}
        </h2>

        <SwitchField
          id="set-context-menu"
          label={t('settings.contextMenu')}
          checked={settings.contextMenuRegistered}
          onCheckedChange={(checked) => {
            void updateSettings({ contextMenuRegistered: checked });
            void window.converterApi?.setContextMenu(checked);
          }}
        />

        <SwitchField
          id="set-floating"
          label={t('settings.floatingWindow')}
          checked={settings.floatingEnabled}
          onCheckedChange={(checked) => void updateSettings({ floatingEnabled: checked })}
        />

        <SwitchField
          id="set-fullscreen"
          label={t('settings.suppressFullscreen')}
          checked={settings.suppressOverFullscreen}
          onCheckedChange={(checked) => void updateSettings({ suppressOverFullscreen: checked })}
        />

        <div className="max-w-sm">
          <FieldLabel htmlFor="set-shortcut">{t('settings.floatingShortcut')}</FieldLabel>
          <TextInput
            id="set-shortcut"
            dir="ltr"
            value={settings.floatingShortcut}
            onChange={(e) => void updateSettings({ floatingShortcut: e.target.value })}
          />
        </div>
      </Panel>

      <Panel className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-text)]">
              {t('settings.updates')}
            </h2>
            <p className="text-[12px] text-[var(--color-text-secondary)] tabular-nums mt-0.5">
              {t('settings.currentVersion')}: v{updateState.currentVersion}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => void checkUpdates()}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t('actions.checkUpdates')}</span>
            </Button>
            {updateState.status === 'available' ? (
              <Button size="sm" variant="primary" onClick={() => void downloadUpdate()}>
                <Download className="w-3.5 h-3.5" />
                <span>{t('actions.downloadUpdate')}</span>
              </Button>
            ) : null}
            {updateState.status === 'downloaded' ? (
              <Button size="sm" variant="primary" onClick={() => void installUpdate()}>
                <span>{t('actions.installUpdate')}</span>
              </Button>
            ) : null}
          </div>
        </div>

        <SwitchField
          id="set-auto-updates"
          label={t('settings.autoCheckUpdates')}
          checked={settings.autoCheckUpdates}
          onCheckedChange={(checked) => void updateSettings({ autoCheckUpdates: checked })}
        />

        {updateState.blockedByActiveJob ? (
          <StatusBanner tone="warning">{t('settings.updateBlocked')}</StatusBanner>
        ) : null}
        {updateState.status === 'available' && updateState.availableVersion ? (
          <StatusBanner tone="info">
            {t('settings.updateAvailable', { version: updateState.availableVersion })}
          </StatusBanner>
        ) : null}
        {updateState.status === 'not-available' ? (
          <StatusBanner tone="success">{t('settings.updateUpToDate')}</StatusBanner>
        ) : null}
        {updateState.status === 'error' && updateState.errorMessage ? (
          <StatusBanner tone="error">
            {updateState.errorMessage === 'UPDATER_UNAVAILABLE'
              ? t('settings.updateUnavailableDev')
              : updateState.errorMessage === 'UPDATER_NOT_CONFIGURED'
                ? t('settings.updateNotConfigured')
                : updateState.errorMessage}
          </StatusBanner>
        ) : null}
      </Panel>

      </div>

      <div className="shrink-0 space-y-1 border-t border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-center">
        <p className="text-[12px] text-[var(--color-text-secondary)]">
          {t('settings.developer')}
        </p>
        <p dir="ltr" className="text-[13px] font-medium text-[var(--color-text)]">
          {t('settings.developerName')}
        </p>
        <p className="text-[12px] text-[var(--color-text-secondary)]">
          {t('settings.projectLicenseNote')}
        </p>
      </div>
    </div>
  );
}
