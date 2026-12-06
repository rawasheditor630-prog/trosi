export type ConverterCategory =
  | 'image'
  | 'vector'
  | 'pdf'
  | 'media'
  | 'frames'
  | 'spreadsheet'
  | 'document'
  | 'archive'
  | 'font'
  | 'background'
  | 'model3d';

export type ConcurrencyClass = 'light' | 'medium' | 'heavy';

export type OptionalComponentId = 'ffmpeg' | 'birefnet' | 'libreoffice' | 'tesseract';

export type BatchCompleteAction = 'none' | 'open-output' | 'sleep' | 'shutdown' | 'quit';

export type OptionFieldType = 'number' | 'select' | 'boolean' | 'text' | 'color';

export interface ConverterOptionDef {
  key: string;
  labelKey: string;
  type: OptionFieldType;
  defaultValue: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  choices?: Array<{ value: string; labelKey: string }>;
  descriptionKey?: string;
}

export interface ConverterCapability {
  id: string;
  category: ConverterCategory;
  labelKey: string;
  inputs: string[];
  outputs: string[];
  options: ConverterOptionDef[];
  concurrencyClass: ConcurrencyClass;
  requiresComponent?: OptionalComponentId;
  warningKey?: string;
}

export interface ConvertContext {
  inputPath: string;
  additionalInputPaths?: string[];
  outputDir: string;
  targetFormat: string;
  options: Record<string, string | number | boolean | undefined>;
  signal?: AbortSignal;
  onProgress?: (percent: number, detail?: string) => void;
  resolveComponentPath?: (component: OptionalComponentId) => string | null;
  renderHtmlToPdf?: (html: string, outputPath: string, options?: PdfPrintOptions) => Promise<void>;
}

export interface PdfPrintOptions {
  pageSize?: 'A4' | 'Letter' | 'Legal';
  landscape?: boolean;
  marginsMm?: number;
}

export interface ConvertResult {
  outputPaths: string[];
  warnings?: string[];
  metadata?: Record<string, string | number | boolean>;
}

export interface ConverterManifest extends ConverterCapability {
  convert: (ctx: ConvertContext) => Promise<ConvertResult>;
}

export interface FileScanItem {
  id: string;
  filePath: string;
  fileName: string;
  relativePath: string;
  extension: string;
  detectedFormat: string;
  category: ConverterCategory | 'unsupported';
  sizeBytes: number;
  supportedTargets: string[];
}

export interface FolderGroupSummary {
  format: string;
  category: ConverterCategory | 'unsupported';
  count: number;
  totalBytes: number;
  supportedTargets: string[];
}

export interface FolderScanSummary {
  rootDir: string;
  includeSubfolders: boolean;
  totalFiles: number;
  supportedFiles: number;
  unsupportedFiles: number;
  totalBytes: number;
  groups: FolderGroupSummary[];
  items: FileScanItem[];
}

export type JobItemStatus = 'queued' | 'running' | 'success' | 'error' | 'skipped' | 'cancelled';

export interface ConversionProgress {
  batchId: string;
  jobId: string;
  fileName: string;
  status: JobItemStatus;
  percent: number;
  batchPercent: number;
  detail?: string;
  outputPaths?: string[];
  errorMessage?: string;
}

export interface BatchReportItem {
  jobId: string;
  inputPath: string;
  fileName: string;
  targetFormat: string;
  status: JobItemStatus;
  outputPaths: string[];
  errorMessage?: string;
  warnings?: string[];
  durationMs: number;
}

export interface BatchReport {
  batchId: string;
  startedAt: string;
  finishedAt: string;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  cancelled: number;
  outputDir: string;
  items: BatchReportItem[];
}

export interface VideoInfo {
  filePath: string;
  durationSec: number;
  fps: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec?: string;
  bitrateKbps?: number;
  sizeBytes: number;
}

export interface FrameEstimate {
  expectedFrames: number;
  estimatedTotalBytes: number;
  estimatedPerFrameBytes: number;
  effectiveFps: number;
  willDuplicateFrames: boolean;
  availableDiskBytes?: number;
  diskSpaceSufficient: boolean;
}

export interface PresetItem {
  id: string;
  name: string;
  category: ConverterCategory;
  targetFormat: string;
  options: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface WatchFolderRule {
  id: string;
  name: string;
  watchDir: string;
  outputDir: string;
  includeSubfolders: boolean;
  sourceFormats: string[];
  targetFormat: string;
  options: Record<string, string | number | boolean>;
  enabled: boolean;
}

export interface ComponentStatus {
  id: OptionalComponentId;
  installed: boolean;
  version?: string;
  path?: string;
  license: string;
  sizeMbEstimate: number;
  sourceUrl: string;
  downloading: boolean;
  progressPercent?: number;
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  currentVersion: string;
  availableVersion?: string;
  progressPercent?: number;
  releaseNotes?: string;
  errorMessage?: string;
  blockedByActiveJob?: boolean;
}

export interface HardwareProfile {
  cpuCores: number;
  totalMemoryGb: number;
  freeMemoryGb: number;
  recommendedConcurrency: number;
  availableH264Encoders: string[];
  platform: string;
  cpuLoadPercent?: number;
  benchmarkMs?: number;
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  outputDir: string;
  formats: string[];
}

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResourceMode = 'performance' | 'balanced' | 'economy';
export type LocaleCode = 'ar' | 'en';

export interface AppSettings {
  locale: LocaleCode;
  theme: ThemeMode;
  defaultOutputMode: 'same-folder' | 'custom-folder';
  defaultOutputDir: string;
  maxParallelJobs: number;
  resourceMode: ResourceMode;
  autoCheckUpdates: boolean;
  floatingShortcut: string;
  floatingEnabled: boolean;
  suppressOverFullscreen: boolean;
  contextMenuRegistered: boolean;
  notifyOnBatchComplete: boolean;
  batchCompleteAction: BatchCompleteAction;
  dynamicThrottling: boolean;
  textExtractorShortcut: string;
}
