import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { FolderOpen, GripVertical, Play, FileText } from 'lucide-react';
import { formatBytes } from '@shared/format-utils';
import type { BatchReport } from '@shared/types';
import { useAppStore } from '../../state/use-app-store';
import { useI18n } from '../../i18n/use-i18n';
import {
  Button,
  EmptyState,
  FieldLabel,
  Panel,
  ProgressBar,
  SelectField,
  StatusBanner,
  SwitchField,
  TextInput,
} from '../../components/ui/primitives';

function SortableImageRow({ id, label }: { id: string; label: string }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center gap-2.5 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)] text-[13px]"
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={label}
        className="text-[var(--color-text-secondary)] cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      <span className="truncate text-[var(--color-text)]">{label}</span>
    </div>
  );
}

// Rendering a sortable row per image freezes the renderer on large folders
// (e.g. 1000+ screenshots). Only the first rows are interactive; the rest
// merge in scan order, as indicated by the folder.moreImages note.
const MAX_VISIBLE_MERGE_ROWS = 60;

export function FolderView() {
  const { t } = useI18n();
  const folderScan = useAppStore((s) => s.folderScan);
  const setFolderScan = useAppStore((s) => s.setFolderScan);
  const batchPercent = useAppStore((s) => s.batchPercent);
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);

  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [groupTargets, setGroupTargets] = useState<Record<string, string>>({});
  const [mergeImagesPdf, setMergeImagesPdf] = useState(false);
  const [pdfPageSize, setPdfPageSize] = useState<'A4' | 'Letter' | 'Fit'>('A4');
  const [pdfMarginMm, setPdfMarginMm] = useState(10);
  const [orderedImageIds, setOrderedImageIds] = useState<string[]>([]);
  const [report, setReport] = useState<BatchReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [mergePercent, setMergePercent] = useState<number | null>(null);
  const lastProgressRef = useRef(0);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const imageItems = useMemo(() => {
    if (!folderScan) return [];
    const imgs = folderScan.items.filter((i) => i.category === 'image');
    if (orderedImageIds.length === 0) return imgs;
    const byId = new Map(imgs.map((img) => [img.id, img]));
    return orderedImageIds
      .map((id) => byId.get(id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [folderScan, orderedImageIds]);

  const applyScannedPaths = useCallback(
    async (paths: string[]) => {
      const api = window.converterApi;
      if (!api || paths.length === 0) return;
      const summary = await api.scanPaths(paths, includeSubfolders);
      setFolderScan(summary);
      setReport(null);

      const defaults: Record<string, string> = {};
      for (const g of summary.groups) {
        defaults[g.format] = g.supportedTargets[0] ?? '__exclude__';
      }
      setGroupTargets(defaults);
      setOrderedImageIds(summary.items.filter((i) => i.category === 'image').map((i) => i.id));
    },
    [includeSubfolders, setFolderScan]
  );

  const handleChooseFolder = async () => {
    const api = window.converterApi;
    if (!api) return;
    const dirs = await api.pickPath({ mode: 'folder', multiple: false });
    if (dirs[0]) await applyScannedPaths(dirs);
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'folder') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    void applyScannedPaths(paths);
  }, [sectionDrop, clearSectionDrop, applyScannedPaths]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setOrderedImageIds((ids) => {
      const base = ids.length > 0 ? ids : imageItems.map((i) => i.id);
      const oldIdx = base.indexOf(String(active.id));
      const newIdx = base.indexOf(String(over.id));
      if (oldIdx === -1 || newIdx === -1) return base;
      return arrayMove(base, oldIdx, newIdx);
    });
  };

  const handleStartFolderConvert = async () => {
    const api = window.converterApi;
    if (!api || !folderScan) return;
    setBusy(true);
    lastProgressRef.current = 0;
    try {
      const outDir = `${folderScan.rootDir}_converted`;
      if (mergeImagesPdf && imageItems.length > 0) {
        setMergePercent(0);
        const unsubscribeMergeProgress = api.onMergeProgress((percent) =>
          setMergePercent(percent)
        );
        try {
          await api.mergeImagesPdf({
            imagePaths: imageItems.map((i) => i.filePath),
            outputDir: outDir,
            outputFileName: 'folder-images.pdf',
            mode: 'single-pdf',
            pageSize: pdfPageSize,
            marginMm: pdfMarginMm,
          });
        } finally {
          unsubscribeMergeProgress();
        }
        setMergePercent(null);
      }

      const batchItems = folderScan.items
        .filter((item) => {
          if (mergeImagesPdf && item.category === 'image') return false;
          const target = groupTargets[item.detectedFormat];
          return Boolean(target && target !== '__exclude__');
        })
        .map((item) => {
          const idx = item.relativePath.lastIndexOf('/');
          const winIdx = item.relativePath.lastIndexOf('\\');
          const splitAt = Math.max(idx, winIdx);
          return {
            inputPath: item.filePath,
            targetFormat: groupTargets[item.detectedFormat] ?? '',
            relativeSubdir: splitAt > 0 ? item.relativePath.slice(0, splitAt) : undefined,
          };
        });

      if (batchItems.length > 0) {
        const res = await api.startBatch({
          items: batchItems,
          outputDir: outDir,
          preserveStructure: true,
        });
        setReport(res);
      }
    } finally {
      setBusy(false);
    }
  };

  const visibleImageItems = imageItems.slice(0, MAX_VISIBLE_MERGE_ROWS);
  const liveProgress = mergePercent ?? (busy ? batchPercent : null);

  useEffect(() => {
    if (liveProgress !== null) {
      lastProgressRef.current = liveProgress;
    }
  }, [liveProgress]);

  const progressValue = liveProgress ?? lastProgressRef.current;

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-[16px] font-semibold text-[var(--color-text)]">{t('folder.title')}</h2>
            <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">{t('folder.subtitle')}</p>
          </div>
          <Button variant="primary" onClick={handleChooseFolder}>
            <FolderOpen className="w-4 h-4" />
            <span>{t('actions.chooseFolder')}</span>
          </Button>
        </div>

        <SwitchField
          id="folder-recursive"
          label={t('folder.includeSubfolders')}
          description={t('folder.outputSubfolderNote')}
          checked={includeSubfolders}
          onCheckedChange={setIncludeSubfolders}
        />
      </Panel>

      {report ? (
        <StatusBanner tone={report.failed > 0 ? 'warning' : 'success'}>
          {t('convert.batchSummary', {
            succeeded: report.succeeded,
            failed: report.failed,
            skipped: report.skipped,
          })}
        </StatusBanner>
      ) : null}

      {!folderScan ? (
        <Panel>
          <EmptyState
            icon={<FolderOpen className="w-5 h-5" />}
            title={t('folder.title')}
            subtitle={t('folder.outputSubfolderNote')}
            action={
              <Button variant="secondary" onClick={handleChooseFolder}>
                <FolderOpen className="w-4 h-4" />
                <span>{t('actions.chooseFolder')}</span>
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: t('folder.totalFiles'), value: String(folderScan.totalFiles) },
              { label: t('folder.supportedFiles'), value: String(folderScan.supportedFiles) },
              { label: t('folder.unsupportedFiles'), value: String(folderScan.unsupportedFiles) },
              { label: t('folder.totalSize'), value: formatBytes(folderScan.totalBytes) },
            ].map((stat) => (
              <Panel key={stat.label} className="p-3.5">
                <div className="text-[12px] text-[var(--color-text-secondary)]">{stat.label}</div>
                <div className="text-[20px] font-semibold text-[var(--color-text)] tabular-nums mt-1">
                  {stat.value}
                </div>
              </Panel>
            ))}
          </div>

          <Panel className="overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center justify-between">
              <span className="text-[14px] font-semibold text-[var(--color-text)]">
                {t('folder.groupFormat')}
              </span>
              <span className="text-[12px] text-[var(--color-text-secondary)]">
                {folderScan.rootDir}
              </span>
            </div>
            <div className="divide-y divide-[var(--color-border)]">
              {folderScan.groups.map((group) => (
                <div key={group.format} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <span className="text-[14px] font-medium uppercase text-[var(--color-text)]">
                      {group.format}
                    </span>
                    <span className="mx-2 text-[var(--color-text-secondary)]">·</span>
                    <span className="text-[13px] text-[var(--color-text-secondary)] tabular-nums">
                      {group.count} ({formatBytes(group.totalBytes)})
                    </span>
                  </div>
                  <div className="w-44 shrink-0">
                    {group.supportedTargets.length > 0 ? (
                      <SelectField
                        ariaLabel={group.format}
                        value={groupTargets[group.format] ?? '__exclude__'}
                        onValueChange={(val) =>
                          setGroupTargets((prev) => ({ ...prev, [group.format]: val }))
                        }
                        options={[
                          { value: '__exclude__', label: t('folder.excludeGroup') },
                          ...group.supportedTargets.map((fmt) => ({
                            value: fmt,
                            label: fmt.toUpperCase(),
                          })),
                        ]}
                      />
                    ) : (
                      <span className="text-[12px] text-[var(--color-status-error)]">
                        {t('states.unsupported')}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          {imageItems.length > 0 ? (
            <Panel className="p-4 space-y-4">
              <SwitchField
                id="folder-merge-pdf"
                label={t('folder.mergeImagesOption')}
                description={t('folder.reorderHint')}
                checked={mergeImagesPdf}
                onCheckedChange={setMergeImagesPdf}
              />

              {mergeImagesPdf ? (
                <div className="space-y-4 pt-2 border-t border-[var(--color-border)]">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <FieldLabel>{t('pdf.pageSize')}</FieldLabel>
                      <SelectField
                        ariaLabel={t('pdf.pageSize')}
                        value={pdfPageSize}
                        onValueChange={(v) => setPdfPageSize(v as 'A4' | 'Letter' | 'Fit')}
                        options={[
                          { value: 'A4', label: t('options.pageA4') },
                          { value: 'Letter', label: t('options.pageLetter') },
                          { value: 'Fit', label: t('options.pageFit') },
                        ]}
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="folder-pdf-margin">{t('pdf.marginMm')}</FieldLabel>
                      <TextInput
                        id="folder-pdf-margin"
                        type="number"
                        min={0}
                        max={50}
                        value={pdfMarginMm}
                        onChange={(e) => setPdfMarginMm(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={visibleImageItems.map((i) => i.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className="space-y-1.5 max-h-56 overflow-y-auto">
                        {visibleImageItems.map((img) => (
                          <SortableImageRow key={img.id} id={img.id} label={img.relativePath} />
                        ))}
                      </div>
                    </SortableContext>
                  </DndContext>

                  {imageItems.length > MAX_VISIBLE_MERGE_ROWS ? (
                    <p className="text-[12px] text-[var(--color-text-secondary)]">
                      {t('folder.moreImages', {
                        count: imageItems.length - MAX_VISIBLE_MERGE_ROWS,
                      })}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </Panel>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-[var(--color-text-secondary)]">
              {t('folder.quickConvertAll')}
            </span>
            {['webp', 'png', 'mp3', 'pdf'].map((fmt) => (
              <Button
                key={fmt}
                size="sm"
                variant="secondary"
                onClick={() =>
                  setGroupTargets((prev) => {
                    const next = { ...prev };
                    for (const group of folderScan.groups) {
                      if (group.supportedTargets.includes(fmt)) next[group.format] = fmt;
                    }
                    return next;
                  })
                }
              >
                <span className="uppercase">{fmt}</span>
              </Button>
            ))}
          </div>

          <div className="flex items-center gap-4">
            <div className="flex-1">
              <ProgressBar percent={progressValue} />
            </div>
            <Button variant="primary" disabled={busy} onClick={handleStartFolderConvert}>
              {mergeImagesPdf ? <FileText className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{t('actions.startConversion')}</span>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
