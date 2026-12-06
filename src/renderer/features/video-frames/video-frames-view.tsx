import { useCallback, useEffect, useMemo, useState } from 'react';
import { Film, FolderPen, Play } from 'lucide-react';
import { estimateVideoFrames } from '@shared/frame-math';
import { formatBytes, renderNameTemplate, sanitizeWindowsName } from '@shared/format-utils';
import type { VideoInfo } from '@shared/types';
import { useI18n } from '../../i18n/use-i18n';
import { useAppStore } from '../../state/use-app-store';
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

export function VideoFramesView() {
  const { t } = useI18n();
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);
  const [videoPaths, setVideoPaths] = useState<string[]>([]);
  const [mode, setMode] = useState<'extract' | 'slideshow' | 'join'>('extract');
  const [imagePaths, setImagePaths] = useState<string[]>([]);
  const [slideFps, setSlideFps] = useState(30);
  const [secondsPerImage, setSecondsPerImage] = useState(1);
  const [videoFormat, setVideoFormat] = useState<'mp4' | 'webm'>('mp4');
  const [joinFormat, setJoinFormat] = useState<'mp4' | 'webm' | 'mkv' | 'mov'>('mp4');

  const slideOutputName = `${(imagePaths[0]?.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, '') ?? 'images')}_slideshow.${videoFormat}`;
  const slideTotalDuration = imagePaths.length * secondsPerImage;
  const [videoInfo, setVideoInfo] = useState<VideoInfo>({
    filePath: 'sample_clip.mp4',
    durationSec: 30,
    fps: 30,
    width: 1920,
    height: 1080,
    videoCodec: 'h264',
    sizeBytes: 42_000_000,
  });
  const [fpsPreset, setFpsPreset] = useState<'source' | '30' | '60' | '120' | 'custom'>('30');
  const [customFps, setCustomFps] = useState(24);
  const [format, setFormat] = useState<'png' | 'jpg' | 'webp'>('png');
  const [quality, setQuality] = useState(90);
  const [interpolate, setInterpolate] = useState(false);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [folderTemplate, setFolderTemplate] = useState('{video}_{fps}fps');
  const [fileTemplate, setFileTemplate] = useState('frame_{number}');
  const [customFolderName, setCustomFolderName] = useState('');
  const [lastOutputFolder, setLastOutputFolder] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveTargetFps =
    fpsPreset === 'source'
      ? videoInfo.fps
      : fpsPreset === 'custom'
        ? Math.max(1, customFps)
        : Number(fpsPreset);

  const estimate = useMemo(
    () =>
      estimateVideoFrames({
        video: videoInfo,
        targetFps: effectiveTargetFps,
        useSourceFps: fpsPreset === 'source',
        format,
        quality,
        startSec,
        endSec: endSec > startSec ? endSec : undefined,
      }),
    [videoInfo, effectiveTargetFps, fpsPreset, format, quality, startSec, endSec]
  );

  const previewFolderName = useMemo(() => {
    const rawName = (videoPaths[0] ?? videoInfo.filePath).split(/[\\/]/).pop() ?? 'video';
    const base = rawName.replace(/\.[^.]+$/, '');
    if (customFolderName.trim()) {
      return sanitizeWindowsName(customFolderName, base);
    }
    return renderNameTemplate(folderTemplate, {
      video: base,
      fps: Math.round(estimate.effectiveFps),
    });
  }, [videoPaths, videoInfo.filePath, customFolderName, folderTemplate, estimate.effectiveFps]);

  const previewFileName = useMemo(() => {
    const rendered = renderNameTemplate(fileTemplate, { number: '0001' }, 'frame_0001');
    return `${rendered}.${format}`;
  }, [fileTemplate, format]);

  const applyVideoPaths = useCallback(async (picked: string[]) => {
    if (picked.length === 0) return;
    setVideoPaths(picked);
    setError(null);
    const api = window.converterApi;
    if (!api) return;
    try {
      const info = await api.probeVideo(picked[0] ?? '');
      setVideoInfo(info);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handlePickVideos = async () => {
    const api = window.converterApi;
    if (!api) return;
    const picked = await api.pickPath({
      mode: 'files',
      multiple: true,
      filters: [{ name: 'Video', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm'] }],
    });
    await applyVideoPaths(picked);
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'frames') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    if (mode === 'slideshow') {
      const images = paths.filter((p) =>
        ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.heic', '.heif', '.tiff'].some(
          (ext) => p.toLowerCase().endsWith(ext)
        )
      );
      if (images.length > 0) {
        setImagePaths(images);
        setError(null);
        setMessage(null);
      }
      return;
    }
    const videos = paths.filter((p) =>
      ['.mp4', '.mkv', '.mov', '.avi', '.webm'].some((ext) => p.toLowerCase().endsWith(ext))
    );
    if (videos.length > 0) void applyVideoPaths(videos);
  }, [sectionDrop, clearSectionDrop, applyVideoPaths, mode]);

  const handlePickImages = async () => {
    const api = window.converterApi;
    if (!api) return;
    const picked = await api.pickPath({
      mode: 'files',
      multiple: true,
      filters: [
        {
          name: 'Images',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif', 'tiff'],
        },
      ],
    });
    if (picked.length > 0) {
      setImagePaths(picked);
      setError(null);
      setMessage(null);
    }
  };

  const handleMakeVideo = async () => {
    const api = window.converterApi;
    if (!api || imagePaths.length === 0) return;
    setError(null);
    setMessage(null);
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const outDir = dirs[0];
    if (!outDir) return;

    try {
      const report = await api.startBatch({
        items: [
          {
            inputPath: imagePaths[0] ?? '',
            additionalInputPaths: imagePaths.slice(1),
            targetFormat: videoFormat,
            converterId: 'images-to-video',
            options: { fps: slideFps, secondsPerImage, bitrateKbps: 8000 },
          },
        ],
        outputDir: outDir,
      });
      const first = report.items[0];
      if (first?.status === 'success' && first.outputPaths[0]) {
        setMessage(first.outputPaths[0]);
      } else if (first?.errorMessage) {
        setError(first.errorMessage);
      } else {
        setMessage(
          t('convert.batchSummary', {
            succeeded: report.succeeded,
            failed: report.failed,
            skipped: report.skipped,
          })
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleJoin = async () => {
    const api = window.converterApi;
    if (!api || videoPaths.length === 0) return;
    setError(null);
    setMessage(null);
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const outDir = dirs[0];
    if (!outDir) return;

    try {
      const report = await api.startBatch({
        items: [
          {
            inputPath: videoPaths[0] ?? '',
            additionalInputPaths: videoPaths.slice(1),
            targetFormat: joinFormat,
            converterId: 'videos-join',
            options: {},
          },
        ],
        outputDir: outDir,
      });
      const first = report.items[0];
      if (first?.status === 'success' && first.outputPaths[0]) {
        setMessage(first.outputPaths[0]);
      } else if (first?.errorMessage) {
        setError(first.errorMessage);
      } else {
        setMessage(
          t('convert.batchSummary', {
            succeeded: report.succeeded,
            failed: report.failed,
            skipped: report.skipped,
          })
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExtract = async () => {
    const api = window.converterApi;
    if (!api || videoPaths.length === 0) return;
    setError(null);
    setMessage(null);
    const dirs = await api.pickPath({ mode: 'save-dir', multiple: false });
    const outDir = dirs[0];
    if (!outDir) return;

    try {
      const report = await api.extractFrames({
        inputPaths: videoPaths,
        outputDir: outDir,
        targetFps: effectiveTargetFps,
        useSourceFps: fpsPreset === 'source',
        interpolate,
        format,
        quality,
        startSec: startSec > 0 ? startSec : undefined,
        endSec: endSec > startSec ? endSec : undefined,
        folderTemplate,
        fileTemplate,
        customFolderName: customFolderName.trim() || undefined,
      });
      const firstFolder = report.items[0]?.outputPaths[0] ?? null;
      setLastOutputFolder(firstFolder);
      setRenameValue(firstFolder?.split(/[\\/]/).pop() ?? '');
      setMessage(
        t('convert.batchSummary', {
          succeeded: report.succeeded,
          failed: report.failed,
          skipped: report.skipped,
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRenameAfter = async () => {
    const api = window.converterApi;
    if (!api || !lastOutputFolder || !renameValue.trim()) return;
    try {
      const res = await api.renameFolder(lastOutputFolder, renameValue.trim());
      setLastOutputFolder(res.newPath);
      setMessage(res.newPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--color-text)]">{t('frames.title')}</h2>
            <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">{t('frames.subtitle')}</p>
          </div>
          <Button
            variant="primary"
            onClick={() => void (mode === 'slideshow' ? handlePickImages() : handlePickVideos())}
          >
            <Film className="w-4 h-4" />
            <span>{t('actions.addFiles')}</span>
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant={mode === 'extract' ? 'primary' : 'secondary'}
            onClick={() => setMode('extract')}
          >
            <span>{t('frames.modeExtract')}</span>
          </Button>
          <Button
            size="sm"
            variant={mode === 'slideshow' ? 'primary' : 'secondary'}
            onClick={() => setMode('slideshow')}
          >
            <span>{t('frames.modeSlideshow')}</span>
          </Button>
          <Button
            size="sm"
            variant={mode === 'join' ? 'primary' : 'secondary'}
            onClick={() => setMode('join')}
          >
            <span>{t('frames.modeJoin')}</span>
          </Button>
        </div>

        {/* Video Metadata Strip */}
        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[var(--color-border)] text-[13px]">
          <div>
            <span className="text-[var(--color-text-secondary)] block text-[12px]">
              {mode === 'extract'
                ? t('frames.duration')
                : mode === 'slideshow'
                  ? t('frames.totalDuration')
                  : t('frames.filesCount')}
            </span>
            <span dir="ltr" className="inline-block font-semibold tabular-nums">
              {mode === 'extract'
                ? `${videoInfo.durationSec.toFixed(1)} s`
                : mode === 'slideshow'
                  ? `${slideTotalDuration.toFixed(1)} s`
                  : videoPaths.length}
            </span>
          </div>
          <div>
            <span className="text-[var(--color-text-secondary)] block text-[12px]">
              {mode === 'extract'
                ? t('frames.sourceFps')
                : mode === 'slideshow'
                  ? t('options.fps')
                  : t('convert.targetFormat')}
            </span>
            <span dir="ltr" className="inline-block font-semibold tabular-nums">
              {mode === 'extract'
                ? `${videoInfo.fps} fps`
                : mode === 'slideshow'
                  ? `${slideFps} fps`
                  : joinFormat.toUpperCase()}
            </span>
          </div>
          <div>
            <span className="text-[var(--color-text-secondary)] block text-[12px]">
              {mode === 'extract'
                ? t('frames.dimensions')
                : mode === 'slideshow'
                  ? t('frames.imagesCount')
                  : t('frames.totalDuration')}
            </span>
            <span dir="ltr" className="inline-block font-semibold tabular-nums">
              {mode === 'extract'
                ? `${videoInfo.width} × ${videoInfo.height}`
                : mode === 'slideshow'
                  ? imagePaths.length
                  : '—'}
            </span>
          </div>
        </div>
      </Panel>

      {mode === 'extract' ? (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-4 space-y-4">
          <div>
            <FieldLabel>{t('frames.targetFps')}</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {(['source', '30', '60', '120', 'custom'] as const).map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={fpsPreset === preset ? 'primary' : 'secondary'}
                  onClick={() => setFpsPreset(preset)}
                >
                  {preset === 'source'
                    ? t('frames.useSource')
                    : preset === 'custom'
                      ? t('frames.customFps')
                      : `${preset} FPS`}
                </Button>
              ))}
            </div>
          </div>

          {fpsPreset === 'custom' ? (
            <div>
              <FieldLabel htmlFor="frames-custom-fps">{t('frames.customFps')}</FieldLabel>
              <TextInput
                id="frames-custom-fps"
                type="number"
                min={1}
                max={240}
                value={customFps}
                onChange={(e) => setCustomFps(Number(e.target.value))}
              />
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel>{t('convert.targetFormat')}</FieldLabel>
              <SelectField
                ariaLabel={t('convert.targetFormat')}
                value={format}
                onValueChange={(v) => setFormat(v as 'png' | 'jpg' | 'webp')}
                options={[
                  { value: 'png', label: 'PNG' },
                  { value: 'jpg', label: 'JPG' },
                  { value: 'webp', label: 'WebP' },
                ]}
              />
            </div>
            <div>
              <SliderField
                label={t('options.quality')}
                value={quality}
                min={1}
                max={100}
                onChange={setQuality}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="frames-start">{t('options.trimStartSec')}</FieldLabel>
              <TextInput
                id="frames-start"
                type="number"
                min={0}
                step={0.5}
                value={startSec}
                onChange={(e) => setStartSec(Number(e.target.value))}
              />
            </div>
            <div>
              <FieldLabel htmlFor="frames-end">{t('options.trimEndSec')}</FieldLabel>
              <TextInput
                id="frames-end"
                type="number"
                min={0}
                step={0.5}
                value={endSec}
                onChange={(e) => setEndSec(Number(e.target.value))}
              />
            </div>
          </div>

          <SwitchField
            id="frames-interp"
            label={t('frames.interpolationToggle')}
            description={t('frames.interpolationWarn')}
            checked={interpolate}
            onCheckedChange={setInterpolate}
          />
        </Panel>

        <Panel className="p-4 space-y-4">
          <h3 className="text-[14px] font-semibold text-[var(--color-text)]">
            {t('frames.estimateTitle')}
          </h3>

          <div className="grid grid-cols-2 gap-3 p-3 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)]">
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('frames.expectedFrames')}
              </div>
              <div className="text-[20px] font-semibold tabular-nums text-[var(--color-text)]">
                {estimate.expectedFrames.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('frames.estimatedSize')}
              </div>
              <div dir="ltr" className="inline-block text-[20px] font-semibold tabular-nums text-[var(--color-text)]">
                {formatBytes(estimate.estimatedTotalBytes)}
              </div>
            </div>
          </div>

          {estimate.willDuplicateFrames && !interpolate ? (
            <StatusBanner tone="warning">{t('frames.duplicationWarn')}</StatusBanner>
          ) : null}

          <StatusBanner tone={estimate.diskSpaceSufficient ? 'info' : 'error'}>
            {estimate.diskSpaceSufficient ? t('frames.diskCheckOk') : t('frames.diskCheckLow')}
          </StatusBanner>

          <div className="space-y-3 pt-2 border-t border-[var(--color-border)]">
            <div>
              <FieldLabel htmlFor="frames-custom-folder">{t('frames.folderName')}</FieldLabel>
              <TextInput
                id="frames-custom-folder"
                dir="ltr"
                placeholder={previewFolderName}
                value={customFolderName}
                onChange={(e) => setCustomFolderName(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="frames-folder-tpl">{t('frames.folderTemplate')}</FieldLabel>
                <TextInput
                  id="frames-folder-tpl"
                  dir="ltr"
                  value={folderTemplate}
                  onChange={(e) => setFolderTemplate(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="frames-file-tpl">{t('frames.fileTemplate')}</FieldLabel>
                <TextInput
                  id="frames-file-tpl"
                  dir="ltr"
                  value={fileTemplate}
                  onChange={(e) => setFileTemplate(e.target.value)}
                />
              </div>
            </div>
            <div className="text-[12px] text-[var(--color-text-secondary)] flex items-center gap-1.5 flex-wrap">
              <span>{t('frames.previewName')}:</span>
              <span dir="ltr" className="font-mono text-[var(--color-text)]">
                {previewFolderName}/{previewFileName}
              </span>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" disabled={videoPaths.length === 0} onClick={handleExtract}>
              <Play className="w-4 h-4" />
              <span>{t('actions.startConversion')}</span>
            </Button>
          </div>
        </Panel>
      </div>
      ) : mode === 'slideshow' ? (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-4 space-y-4">
          <div>
            <FieldLabel htmlFor="slideshow-fps">{t('options.fps')}</FieldLabel>
            <TextInput
              id="slideshow-fps"
              type="number"
              min={1}
              max={240}
              value={slideFps}
              onChange={(e) => setSlideFps(Number(e.target.value))}
            />
          </div>
          <div>
            <FieldLabel htmlFor="slideshow-seconds">{t('options.secondsPerImage')}</FieldLabel>
            <TextInput
              id="slideshow-seconds"
              type="number"
              min={0.25}
              max={60}
              step={0.25}
              value={secondsPerImage}
              onChange={(e) => setSecondsPerImage(Number(e.target.value))}
            />
          </div>
          <div>
            <FieldLabel>{t('convert.targetFormat')}</FieldLabel>
            <SelectField
              ariaLabel={t('convert.targetFormat')}
              value={videoFormat}
              onValueChange={(v) => setVideoFormat(v as 'mp4' | 'webm')}
              options={[
                { value: 'mp4', label: 'MP4' },
                { value: 'webm', label: 'WebM' },
              ]}
            />
          </div>
        </Panel>

        <Panel className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)]">
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('frames.imagesCount')}
              </div>
              <div className="text-[20px] font-semibold tabular-nums text-[var(--color-text)]">
                {imagePaths.length}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('frames.totalDuration')}
              </div>
              <div
                dir="ltr"
                className="inline-block text-[20px] font-semibold tabular-nums text-[var(--color-text)]"
              >
                {slideTotalDuration.toFixed(1)} s
              </div>
            </div>
          </div>

          <div className="text-[12px] text-[var(--color-text-secondary)] flex items-center gap-1.5 flex-wrap">
            <span>{t('frames.previewName')}:</span>
            <span dir="ltr" className="font-mono text-[var(--color-text)]">
              {slideOutputName}
            </span>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" disabled={imagePaths.length === 0} onClick={handleMakeVideo}>
              <Play className="w-4 h-4" />
              <span>{t('actions.startConversion')}</span>
            </Button>
          </div>
        </Panel>
      </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="p-4 space-y-4">
          <div>
            <FieldLabel>{t('convert.targetFormat')}</FieldLabel>
            <SelectField
              ariaLabel={t('convert.targetFormat')}
              value={joinFormat}
              onValueChange={(v) => setJoinFormat(v as 'mp4' | 'webm' | 'mkv' | 'mov')}
              options={[
                { value: 'mp4', label: 'MP4' },
                { value: 'mkv', label: 'MKV' },
                { value: 'mov', label: 'MOV' },
                { value: 'webm', label: 'WebM' },
              ]}
            />
          </div>
          <p className="text-[12px] text-[var(--color-text-secondary)]">{t('frames.joinHint')}</p>
        </Panel>

        <Panel className="p-4 space-y-4">
          <div className="grid grid-cols-2 gap-3 p-3 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)]">
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('frames.filesCount')}
              </div>
              <div className="text-[20px] font-semibold tabular-nums text-[var(--color-text)]">
                {videoPaths.length}
              </div>
            </div>
            <div>
              <div className="text-[12px] text-[var(--color-text-secondary)]">
                {t('convert.targetFormat')}
              </div>
              <div className="text-[20px] font-semibold uppercase text-[var(--color-text)]">
                {joinFormat}
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <Button variant="primary" disabled={videoPaths.length === 0} onClick={handleJoin}>
              <Play className="w-4 h-4" />
              <span>{t('actions.startConversion')}</span>
            </Button>
          </div>
        </Panel>
      </div>
      )}

      {mode === 'extract' && lastOutputFolder ? (
        <Panel className="p-4 flex items-end gap-3 flex-wrap">
          <div className="flex-1 min-w-[240px]">
            <FieldLabel htmlFor="rename-after">{t('frames.renameAfter')}</FieldLabel>
            <TextInput
              id="rename-after"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={handleRenameAfter}>
            <FolderPen className="w-4 h-4" />
            <span>{t('actions.renameFolder')}</span>
          </Button>
        </Panel>
      ) : null}

      {message ? <StatusBanner tone="success">{message}</StatusBanner> : null}
      {error ? <StatusBanner tone="error">{error}</StatusBanner> : null}
    </div>
  );
}
