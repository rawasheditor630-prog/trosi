import { useEffect, useState } from 'react';
import { FilePlus2, FileText, Play } from 'lucide-react';
import { useI18n } from '../../i18n/use-i18n';
import { useAppStore } from '../../state/use-app-store';
import {
  Button,
  FieldLabel,
  Panel,
  SelectField,
  StatusBanner,
  TextInput,
} from '../../components/ui/primitives';

type PdfMode =
  | 'images'
  | 'merge'
  | 'split'
  | 'rotate'
  | 'reorder'
  | 'extract'
  | 'extract-images'
  | 'compress'
  | 'ocr';

export function PdfView() {
  const { t } = useI18n();
  const sectionDrop = useAppStore((s) => s.sectionDrop);
  const clearSectionDrop = useAppStore((s) => s.clearSectionDrop);
  const [mode, setMode] = useState<PdfMode>('images');
  const [files, setFiles] = useState<string[]>([]);
  const [imagePdfMode, setImagePdfMode] = useState<'single-pdf' | 'one-per-image'>('single-pdf');
  const [pageSize, setPageSize] = useState<'A4' | 'Letter' | 'Fit'>('A4');
  const [marginMm, setMarginMm] = useState(10);
  const [splitRanges, setSplitRanges] = useState('1-2');
  const [splitMethod, setSplitMethod] = useState<'ranges' | 'pages' | 'size'>('ranges');
  const [splitSizeMb, setSplitSizeMb] = useState(10);
  const [compressQuality, setCompressQuality] = useState('60');
  const [ocrLanguage, setOcrLanguage] = useState('ara+eng');
  const [rotateAngle, setRotateAngle] = useState<'90' | '180' | '270'>('90');
  const [pageOrder, setPageOrder] = useState('1, 2');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const modes: Array<{ id: PdfMode; label: string }> = [
    { id: 'images', label: t('pdf.modeImages') },
    { id: 'merge', label: t('pdf.modeMerge') },
    { id: 'split', label: t('pdf.modeSplit') },
    { id: 'rotate', label: t('pdf.modeRotate') },
    { id: 'reorder', label: t('pdf.modeReorder') },
    { id: 'extract', label: t('pdf.modeExtract') },
    { id: 'extract-images', label: t('pdf.modeExtractImages') },
    { id: 'compress', label: t('pdf.modeCompress') },
    { id: 'ocr', label: t('pdf.modeOcr') },
  ];

  const handlePick = async () => {
    const api = window.converterApi;
    if (!api) return;
    const picked = await api.pickPath({
      mode: 'files',
      multiple: mode === 'images' || mode === 'merge',
      filters:
        mode === 'images'
          ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'tiff'] }]
          : [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (picked.length > 0) {
      setFiles(picked);
      setStatusMsg(null);
      setErrorMsg(null);
    }
  };

  useEffect(() => {
    if (!sectionDrop || sectionDrop.section !== 'pdf') return;
    const paths = sectionDrop.paths;
    clearSectionDrop(sectionDrop.nonce);
    const extensions =
      mode === 'images' ? ['.png', '.jpg', '.jpeg', '.webp', '.tiff'] : ['.pdf'];
    const filtered = paths.filter((p) =>
      extensions.some((ext) => p.toLowerCase().endsWith(ext))
    );
    if (filtered.length > 0) {
      setFiles(filtered);
      setStatusMsg(null);
      setErrorMsg(null);
    }
  }, [sectionDrop, clearSectionDrop, mode]);

  const handleRun = async () => {
    const api = window.converterApi;
    if (!api || files.length === 0) return;
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const outDirs = await api.pickPath({ mode: 'save-dir', multiple: false });
      const outDir = outDirs[0];
      if (!outDir) return;

      if (mode === 'images') {
        const res = await api.mergeImagesPdf({
          imagePaths: files,
          outputDir: outDir,
          mode: imagePdfMode,
          pageSize,
          marginMm,
        });
        setStatusMsg(res.outputPaths.join(', '));
      } else {
        const op =
          mode === 'split' && splitMethod === 'pages'
            ? 'split-pages'
            : mode === 'split' && splitMethod === 'size'
              ? 'split-size'
              : mode === 'extract'
                ? 'extract-text'
                : mode;
        const parsedOrder = pageOrder
          .split(',')
          .map((n) => Number(n.trim()))
          .filter((n) => Number.isInteger(n) && n > 0);

        const res = await api.runPdfTool({
          operation: op,
          inputPaths: files,
          outputDir: outDir,
          splitRanges,
          maxPartMb: splitSizeMb,
          compressQuality: Number(compressQuality),
          ocrLanguage,
          rotateDegrees: Number(rotateAngle) as 90 | 180 | 270,
          pageOrder: parsedOrder,
        });
        setStatusMsg(res.outputPaths.join(', '));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 space-y-4">
      <Panel className="p-4 space-y-4">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--color-text)]">{t('pdf.title')}</h2>
          <p className="text-[13px] text-[var(--color-text-secondary)] mt-0.5">{t('pdf.subtitle')}</p>
        </div>

        <div className="flex flex-wrap gap-1.5 p-1 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)]">
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setMode(m.id);
                setFiles([]);
                setStatusMsg(null);
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 text-[13px] font-medium rounded-[var(--radius-control)] whitespace-nowrap transition-colors duration-150 cursor-pointer ${
                mode === m.id
                  ? 'bg-[var(--color-surface)] text-[var(--color-text)] border border-[var(--color-border)]'
                  : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text)]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          {mode === 'images' ? (
            <>
              <div>
                <FieldLabel>{t('pdf.modeImages')}</FieldLabel>
                <SelectField
                  ariaLabel={t('pdf.modeImages')}
                  value={imagePdfMode}
                  onValueChange={(v) => setImagePdfMode(v as 'single-pdf' | 'one-per-image')}
                  options={[
                    { value: 'single-pdf', label: t('pdf.singlePdf') },
                    { value: 'one-per-image', label: t('pdf.onePerImage') },
                  ]}
                />
              </div>
              <div>
                <FieldLabel>{t('pdf.pageSize')}</FieldLabel>
                <SelectField
                  ariaLabel={t('pdf.pageSize')}
                  value={pageSize}
                  onValueChange={(v) => setPageSize(v as 'A4' | 'Letter' | 'Fit')}
                  options={[
                    { value: 'A4', label: t('options.pageA4') },
                    { value: 'Letter', label: t('options.pageLetter') },
                    { value: 'Fit', label: t('options.pageFit') },
                  ]}
                />
              </div>
              <div>
                <FieldLabel htmlFor="pdf-margin">{t('pdf.marginMm')}</FieldLabel>
                <TextInput
                  id="pdf-margin"
                  type="number"
                  min={0}
                  max={50}
                  value={marginMm}
                  onChange={(e) => setMarginMm(Number(e.target.value))}
                />
              </div>
            </>
          ) : null}

          {mode === 'split' ? (
            <div className="space-y-3">
              <div>
                <FieldLabel>{t('pdf.splitMethod')}</FieldLabel>
                <SelectField
                  ariaLabel={t('pdf.splitMethod')}
                  value={splitMethod}
                  onValueChange={(v) => setSplitMethod(v as 'ranges' | 'pages' | 'size')}
                  options={[
                    { value: 'ranges', label: t('pdf.splitByRanges') },
                    { value: 'pages', label: t('pdf.splitByPages') },
                    { value: 'size', label: t('pdf.splitBySize') },
                  ]}
                />
              </div>
              {splitMethod === 'ranges' ? (
                <div>
                  <FieldLabel htmlFor="pdf-split">{t('pdf.splitRanges')}</FieldLabel>
                  <TextInput
                    id="pdf-split"
                    value={splitRanges}
                    onChange={(e) => setSplitRanges(e.target.value)}
                  />
                </div>
              ) : null}
              {splitMethod === 'size' ? (
                <div>
                  <FieldLabel htmlFor="pdf-split-size">{t('pdf.splitSizeMb')}</FieldLabel>
                  <TextInput
                    id="pdf-split-size"
                    type="number"
                    min={0.1}
                    max={1024}
                    step={0.5}
                    value={splitSizeMb}
                    onChange={(e) => setSplitSizeMb(Number(e.target.value))}
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {mode === 'compress' ? (
            <div>
              <FieldLabel>{t('pdf.compressQuality')}</FieldLabel>
              <SelectField
                ariaLabel={t('pdf.compressQuality')}
                value={compressQuality}
                onValueChange={setCompressQuality}
                options={[
                  { value: '85', label: t('pdf.compressReading') },
                  { value: '60', label: t('pdf.compressBalanced') },
                  { value: '35', label: t('pdf.compressMaximum') },
                ]}
              />
            </div>
          ) : null}

          {mode === 'ocr' ? (
            <div>
              <FieldLabel>{t('options.ocrLanguage')}</FieldLabel>
              <SelectField
                ariaLabel={t('options.ocrLanguage')}
                value={ocrLanguage}
                onValueChange={setOcrLanguage}
                options={[
                  { value: 'ara+eng', label: t('options.langAraEng') },
                  { value: 'ara', label: t('options.langAraOnly') },
                  { value: 'eng', label: t('options.langEngOnly') },
                ]}
              />
            </div>
          ) : null}

          {mode === 'rotate' ? (
            <div>
              <FieldLabel>{t('pdf.rotateAngle')}</FieldLabel>
              <SelectField
                ariaLabel={t('pdf.rotateAngle')}
                value={rotateAngle}
                onValueChange={(v) => setRotateAngle(v as '90' | '180' | '270')}
                options={[
                  { value: '90', label: '90°' },
                  { value: '180', label: '180°' },
                  { value: '270', label: '270°' },
                ]}
              />
            </div>
          ) : null}

          {mode === 'reorder' ? (
            <div>
              <FieldLabel htmlFor="pdf-order">{t('pdf.pageOrder')}</FieldLabel>
              <TextInput
                id="pdf-order"
                value={pageOrder}
                onChange={(e) => setPageOrder(e.target.value)}
              />
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-[var(--color-border)]">
          <Button variant="secondary" onClick={handlePick}>
            <FilePlus2 className="w-4 h-4" />
            <span>{t('actions.addFiles')}</span>
          </Button>
          <Button variant="primary" disabled={files.length === 0} onClick={handleRun}>
            <Play className="w-4 h-4" />
            <span>{t('actions.runTool')}</span>
          </Button>
        </div>

        {files.length > 0 ? (
          <div className="space-y-1.5 pt-2">
            {files.map((f) => (
              <div
                key={f}
                className="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--color-background)] border border-[var(--color-border)] text-[13px]"
              >
                <FileText className="w-4 h-4 text-[var(--color-text-secondary)] shrink-0" />
                <span className="truncate">{f}</span>
              </div>
            ))}
          </div>
        ) : null}

        {statusMsg ? <StatusBanner tone="success">{statusMsg}</StatusBanner> : null}
        {errorMsg ? <StatusBanner tone="error">{errorMsg}</StatusBanner> : null}
      </Panel>
    </div>
  );
}
