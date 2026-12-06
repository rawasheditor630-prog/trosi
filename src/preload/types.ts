import type {
  AppSettings,
  BatchReport,
  ComponentStatus,
  ConversionProgress,
  ConverterCapability,
  FolderScanSummary,
  HardwareProfile,
  HistoryEntry,
  OptionalComponentId,
  PresetItem,
  UpdateState,
  VideoInfo,
  WatchFolderRule,
} from '@shared/types';

export interface StartBatchInput {
  items: Array<{
    inputPath: string;
    additionalInputPaths?: string[];
    targetFormat: string;
    converterId?: string;
    chainTargetFormats?: string[];
    relativeSubdir?: string;
    options?: Record<string, string | number | boolean>;
  }>;
  outputDir: string;
  preserveStructure?: boolean;
}

export interface ImagePreviewResult {
  dataUrl: string;
  width: number;
  height: number;
  format: string;
}

export interface BinaryFileResult {
  base64: string;
  size: number;
}

export interface IncomingContextPayload {
  action: string;
  scan: FolderScanSummary;
}

export interface ConverterApi {
  getPathForFile: (file: File) => string;
  getCapabilities: () => Promise<ConverterCapability[]>;
  getHardware: () => Promise<HardwareProfile>;
  benchmarkHardware: () => Promise<HardwareProfile>;
  getFileDate: (req: { filePath: string }) => Promise<{ date: string; time: string }>;
  readVideoPreview: (req: {
    filePath: string;
    maxDimension?: number;
  }) => Promise<ImagePreviewResult>;
  readPdfPreview: (req: {
    filePath: string;
    maxDimension?: number;
  }) => Promise<ImagePreviewResult>;
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  getHistory: () => Promise<HistoryEntry[]>;
  clearHistory: () => Promise<void>;
  pickPath: (req: {
    mode: 'files' | 'folder' | 'save-dir';
    multiple?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<string[]>;
  openPath: (targetPath: string) => Promise<boolean>;
  scanPaths: (paths: string[], includeSubfolders: boolean) => Promise<FolderScanSummary>;
  readImagePreview: (req: {
    filePath: string;
    maxDimension?: number;
  }) => Promise<ImagePreviewResult>;
  readBinaryFile: (req: {
    filePath: string;
    maxBytes?: number;
  }) => Promise<BinaryFileResult>;
  writeTextFile: (req: {
    dirPath: string;
    fileName: string;
    content: string;
  }) => Promise<{ filePath: string }>;
  renameFile: (req: { currentPath: string; newName: string }) => Promise<{ newPath: string }>;
  startBatch: (input: StartBatchInput) => Promise<BatchReport>;
  cancelBatch: (batchId: string) => Promise<boolean>;
  onProgress: (listener: (event: ConversionProgress) => void) => () => void;
  onMergeProgress: (listener: (percent: number) => void) => () => void;
  onIncomingContext: (listener: (payload: IncomingContextPayload) => void) => () => void;
  mergeImagesPdf: (req: {
    imagePaths: string[];
    outputDir: string;
    outputFileName?: string;
    mode?: 'single-pdf' | 'one-per-image';
    pageSize?: 'A4' | 'Letter' | 'Fit';
    marginMm?: number;
  }) => Promise<{ outputPaths: string[] }>;
  runPdfTool: (req: {
    operation:
      | 'merge'
      | 'split'
      | 'split-pages'
      | 'split-size'
      | 'compress'
      | 'rotate'
      | 'reorder'
      | 'extract-images'
      | 'extract-text'
      | 'ocr';
    inputPaths: string[];
    outputDir: string;
    pageOrder?: number[];
    rotateDegrees?: 90 | 180 | 270;
    splitRanges?: string;
    maxPartMb?: number;
    compressQuality?: number;
    ocrLanguage?: string;
    imageFormat?: 'png' | 'jpg';
  }) => Promise<{ outputPaths: string[] }>;
  probeVideo: (filePath: string) => Promise<VideoInfo>;
  extractFrames: (req: {
    inputPaths: string[];
    outputDir: string;
    targetFps: number;
    useSourceFps: boolean;
    interpolate: boolean;
    format: 'png' | 'jpg' | 'webp';
    quality: number;
    startSec?: number;
    endSec?: number;
    folderTemplate: string;
    fileTemplate: string;
    customFolderName?: string;
  }) => Promise<BatchReport>;
  renameFolder: (currentPath: string, newName: string) => Promise<{ newPath: string }>;
  inspectSpreadsheet: (filePath: string) => Promise<{ sheets: string[] }>;
  listPresets: () => Promise<PresetItem[]>;
  savePreset: (preset: Omit<PresetItem, 'id' | 'createdAt'>) => Promise<PresetItem[]>;
  deletePreset: (id: string) => Promise<PresetItem[]>;
  listWatchRules: () => Promise<WatchFolderRule[]>;
  upsertWatchRule: (rule: Omit<WatchFolderRule, 'id'> & { id?: string }) => Promise<WatchFolderRule[]>;
  deleteWatchRule: (id: string) => Promise<WatchFolderRule[]>;
  listComponents: () => Promise<ComponentStatus[]>;
  downloadComponent: (componentId: OptionalComponentId) => Promise<ComponentStatus>;
  importComponent: (componentId: OptionalComponentId, manualPath: string) => Promise<ComponentStatus>;
  getUpdateState: () => Promise<UpdateState>;
  checkUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdate: () => Promise<UpdateState>;
  onUpdateEvent: (listener: (state: UpdateState) => void) => () => void;
  toggleFloating: () => Promise<boolean>;
  setContextMenu: (enabled: boolean) => Promise<boolean>;
}

declare global {
  interface Window {
    converterApi?: ConverterApi;
  }
}
