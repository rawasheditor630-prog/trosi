import { create } from 'zustand';
import {
  clearSectionDropState,
  createSectionDrop,
  type SectionDrop,
} from '@shared/section-drop';
import type {
  AppSettings,
  BatchReport,
  ComponentStatus,
  ConversionProgress,
  ConverterCapability,
  FileScanItem,
  FolderScanSummary,
  HardwareProfile,
  HistoryEntry,
  OptionalComponentId,
  PresetItem,
  UpdateState,
  WatchFolderRule,
} from '@shared/types';

export type NavSection =
  | 'convert'
  | 'folder'
  | 'pdf'
  | 'frames'
  | 'background'
  | 'model3d'
  | 'watcher'
  | 'history'
  | 'settings';

export interface QueuedFile extends FileScanItem {
  targetFormat: string;
  chainTargetFormat?: string;
  status: 'queued' | 'running' | 'success' | 'error' | 'skipped' | 'cancelled';
  percent: number;
  outputPaths?: string[];
  errorMessage?: string;
}

// Static capability metadata mirroring registry strictly for non-Electron visual inspection;
// inside Electron, live capabilities are always fetched from main via IPC getCapabilities().
const PREVIEW_CAPABILITIES: ConverterCapability[] = [
  {
    id: 'image-raster',
    category: 'image',
    labelKey: 'converters.imageRaster',
    inputs: ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif', 'heic', 'heif', 'jfif'],
    outputs: ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif'],
    concurrencyClass: 'medium',
    options: [
      { key: 'quality', labelKey: 'options.quality', type: 'number', defaultValue: 85, min: 1, max: 100 },
      { key: 'width', labelKey: 'options.width', type: 'number', defaultValue: 0, min: 0, max: 16000 },
      { key: 'height', labelKey: 'options.height', type: 'number', defaultValue: 0, min: 0, max: 16000 },
      { key: 'stripMetadata', labelKey: 'options.stripMetadata', type: 'boolean', defaultValue: false },
      { key: 'lossless', labelKey: 'options.lossless', type: 'boolean', defaultValue: false },
      { key: 'rotateDeg', labelKey: 'options.rotateDeg', type: 'number', defaultValue: 0, min: 0, max: 270, step: 90 },
      { key: 'flipHorizontal', labelKey: 'options.flipHorizontal', type: 'boolean', defaultValue: false },
      { key: 'flipVertical', labelKey: 'options.flipVertical', type: 'boolean', defaultValue: false },
      { key: 'watermarkText', labelKey: 'options.watermarkText', type: 'text', defaultValue: '' },
      { key: 'watermarkLogoPath', labelKey: 'options.watermarkLogoPath', type: 'text', defaultValue: '' },
      { key: 'watermarkPosition', labelKey: 'options.watermarkPosition', type: 'select', defaultValue: 'southeast', choices: [{ value: 'southeast', labelKey: 'options.wmSoutheast' }, { value: 'southwest', labelKey: 'options.wmSouthwest' }, { value: 'northeast', labelKey: 'options.wmNortheast' }, { value: 'northwest', labelKey: 'options.wmNorthwest' }, { value: 'center', labelKey: 'options.wmCenter' }] },
      { key: 'watermarkOpacity', labelKey: 'options.watermarkOpacity', type: 'number', defaultValue: 75, min: 0, max: 100, step: 5 },
      { key: 'cropX', labelKey: 'options.cropX', type: 'number', defaultValue: 0, min: 0, max: 100000 },
      { key: 'cropY', labelKey: 'options.cropY', type: 'number', defaultValue: 0, min: 0, max: 100000 },
      { key: 'cropWidth', labelKey: 'options.cropWidth', type: 'number', defaultValue: 0, min: 0, max: 100000 },
      { key: 'cropHeight', labelKey: 'options.cropHeight', type: 'number', defaultValue: 0, min: 0, max: 100000 },
      { key: 'targetSizeKb', labelKey: 'options.targetSizeKb', type: 'number', defaultValue: 0, min: 0, max: 100000, step: 10 },
    ],
  },
  {
    id: 'image-netpbm',
    category: 'image',
    labelKey: 'converters.imageNetpbm',
    inputs: ['ppm', 'pgm', 'pbm', 'pnm', 'jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'gif'],
    outputs: ['ppm', 'pgm', 'pbm', 'png', 'jpg', 'webp'],
    concurrencyClass: 'light',
    options: [{ key: 'quality', labelKey: 'options.quality', type: 'number', defaultValue: 85, min: 1, max: 100 }],
  },
  {
    id: 'image-bmp',
    category: 'image',
    labelKey: 'converters.imageBmp',
    inputs: ['bmp'],
    outputs: ['png', 'jpg', 'webp'],
    concurrencyClass: 'medium',
    options: [{ key: 'quality', labelKey: 'options.quality', type: 'number', defaultValue: 90, min: 1, max: 100 }],
  },
  {
    id: 'image-ico',
    category: 'image',
    labelKey: 'converters.imageIco',
    inputs: ['png'],
    outputs: ['ico'],
    concurrencyClass: 'light',
    options: [
      {
        key: 'size',
        labelKey: 'options.iconSize',
        type: 'select',
        defaultValue: '256',
        choices: [
          { value: '64', labelKey: 'options.size64' },
          { value: '128', labelKey: 'options.size128' },
          { value: '256', labelKey: 'options.size256' },
        ],
      },
    ],
  },
  {
    id: 'vector-svg-to-image',
    category: 'vector',
    labelKey: 'converters.svgToImage',
    inputs: ['svg'],
    outputs: ['png', 'jpg', 'webp'],
    concurrencyClass: 'medium',
    options: [
      { key: 'width', labelKey: 'options.width', type: 'number', defaultValue: 1024, min: 16, max: 8192 },
      { key: 'density', labelKey: 'options.densityDpi', type: 'number', defaultValue: 300, min: 72, max: 600 },
    ],
  },
  {
    id: 'vector-image-to-svg',
    category: 'vector',
    labelKey: 'converters.imageToSvg',
    inputs: ['png', 'jpg'],
    outputs: ['svg'],
    concurrencyClass: 'heavy',
    options: [
      {
        key: 'colorMode',
        labelKey: 'options.colorMode',
        type: 'select',
        defaultValue: 'color',
        choices: [
          { value: 'color', labelKey: 'options.colorFull' },
          { value: 'binary', labelKey: 'options.colorBinary' },
        ],
      },
    ],
  },
  {
    id: 'pdf-from-images',
    category: 'pdf',
    labelKey: 'converters.imagesToPdf',
    inputs: ['jpg', 'png', 'webp', 'tiff', 'gif'],
    outputs: ['pdf'],
    concurrencyClass: 'medium',
    options: [
      {
        key: 'pageSize',
        labelKey: 'options.pageSize',
        type: 'select',
        defaultValue: 'A4',
        choices: [
          { value: 'A4', labelKey: 'options.pageA4' },
          { value: 'Letter', labelKey: 'options.pageLetter' },
          { value: 'Fit', labelKey: 'options.pageFit' },
        ],
      },
      { key: 'marginMm', labelKey: 'options.marginMm', type: 'number', defaultValue: 10, min: 0, max: 50 },
    ],
  },
  {
    id: 'media-ffmpeg',
    category: 'media',
    labelKey: 'converters.mediaFfmpeg',
    inputs: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'mp4', 'mkv', 'mov', 'avi', 'webm'],
    outputs: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'gif', 'srt', 'vtt', 'ass'],
    concurrencyClass: 'heavy',
    requiresComponent: 'ffmpeg',
    warningKey: 'warnings.codecPatents',
    options: [
      { key: 'bitrateKbps', labelKey: 'options.bitrateKbps', type: 'number', defaultValue: 192, min: 64, max: 25000 },
      { key: 'fps', labelKey: 'options.fps', type: 'number', defaultValue: 0, min: 0, max: 120 },
      { key: 'sampleRate', labelKey: 'options.sampleRate', type: 'number', defaultValue: 0, min: 0, max: 384000 },
      { key: 'channels', labelKey: 'options.channels', type: 'number', defaultValue: 0, min: 0, max: 2 },
      { key: 'title', labelKey: 'options.tagTitle', type: 'text', defaultValue: '' },
      { key: 'artist', labelKey: 'options.tagArtist', type: 'text', defaultValue: '' },
      { key: 'album', labelKey: 'options.tagAlbum', type: 'text', defaultValue: '' },
      { key: 'genre', labelKey: 'options.tagGenre', type: 'text', defaultValue: '' },
      { key: 'year', labelKey: 'options.tagYear', type: 'text', defaultValue: '' },
      { key: 'comment', labelKey: 'options.tagComment', type: 'text', defaultValue: '' },
      { key: 'coverPath', labelKey: 'options.coverPath', type: 'text', defaultValue: '' },
      { key: 'subtitlePath', labelKey: 'options.subtitlePath', type: 'text', defaultValue: '' },
      { key: 'twoPass', labelKey: 'options.twoPass', type: 'boolean', defaultValue: false },
      { key: 'videoTargetSizeKb', labelKey: 'options.videoTargetSizeKb', type: 'number', defaultValue: 0, min: 0, max: 10000000 },
      { key: 'createThumbnail', labelKey: 'options.createThumbnail', type: 'boolean', defaultValue: false },
    ],
  },
  {
    id: 'images-to-video',
    category: 'media',
    labelKey: 'converters.imagesToVideo',
    inputs: ['jpg', 'png', 'webp', 'avif', 'tiff', 'gif', 'heic', 'heif', 'bmp'],
    outputs: ['mp4', 'webm', 'mkv', 'mov'],
    concurrencyClass: 'heavy',
    requiresComponent: 'ffmpeg',
    warningKey: 'warnings.codecPatents',
    options: [
      { key: 'fps', labelKey: 'options.fps', type: 'number', defaultValue: 30, min: 1, max: 240 },
      {
        key: 'secondsPerImage',
        labelKey: 'options.secondsPerImage',
        type: 'number',
        defaultValue: 1,
        min: 0.25,
        max: 60,
        step: 0.25,
      },
      {
        key: 'bitrateKbps',
        labelKey: 'options.bitrateKbps',
        type: 'number',
        defaultValue: 8000,
        min: 500,
        max: 25000,
      },
    ],
  },
  {
    id: 'videos-join',
    category: 'media',
    labelKey: 'converters.videosJoin',
    inputs: ['mp4', 'mkv', 'mov', 'avi', 'webm'],
    outputs: ['mp4', 'mkv', 'mov', 'webm'],
    concurrencyClass: 'heavy',
    requiresComponent: 'ffmpeg',
    warningKey: 'warnings.codecPatents',
    options: [],
  },
  {
    id: 'audio-silence-split',
    category: 'media',
    labelKey: 'converters.silenceSplit',
    inputs: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'mp4', 'mkv', 'mov', 'avi', 'webm'],
    outputs: ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus'],
    concurrencyClass: 'heavy',
    requiresComponent: 'ffmpeg',
    warningKey: 'warnings.codecPatents',
    options: [
      { key: 'silenceThresholdDb', labelKey: 'options.silenceThreshold', type: 'number', defaultValue: -50, min: -90, max: 0 },
      { key: 'minSilenceSec', labelKey: 'options.minSilence', type: 'number', defaultValue: 0.5, min: 0, max: 30, step: 0.1 },
      { key: 'minSegmentSec', labelKey: 'options.minSegment', type: 'number', defaultValue: 1, min: 0, max: 120, step: 0.5 },
      { key: 'bitrateKbps', labelKey: 'options.bitrateKbps', type: 'number', defaultValue: 192, min: 64, max: 320 },
    ],
  },
  {
    id: 'spreadsheet-sheetjs',
    category: 'spreadsheet',
    labelKey: 'converters.spreadsheet',
    inputs: ['xlsx', 'xls', 'csv', 'ods', 'json'],
    outputs: ['xlsx', 'csv', 'ods', 'json', 'html'],
    concurrencyClass: 'light',
    options: [
      {
        key: 'sheetSelection',
        labelKey: 'options.sheetSelection',
        type: 'select',
        defaultValue: 'all',
        choices: [
          { value: 'all', labelKey: 'options.allSheets' },
          { value: 'first', labelKey: 'options.firstSheet' },
        ],
      },
    ],
  },
  {
    id: 'document-docx',
    category: 'document',
    labelKey: 'converters.docx',
    inputs: ['docx'],
    outputs: ['html', 'txt'],
    concurrencyClass: 'light',
    options: [],
  },
  {
    id: 'document-markdown',
    category: 'document',
    labelKey: 'converters.markdown',
    inputs: ['md'],
    outputs: ['html', 'pdf'],
    concurrencyClass: 'light',
    options: [],
  },
  {
    id: 'ocr-tesseract',
    category: 'document',
    labelKey: 'converters.ocr',
    inputs: ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff', 'bmp', 'gif'],
    outputs: ['txt', 'pdf'],
    concurrencyClass: 'heavy',
    requiresComponent: 'tesseract',
    options: [
      { key: 'ocrLanguage', labelKey: 'options.ocrLanguage', type: 'select', defaultValue: 'ara+eng', choices: [{ value: 'ara+eng', labelKey: 'options.langAraEng' }, { value: 'ara', labelKey: 'options.langAraOnly' }, { value: 'eng', labelKey: 'options.langEngOnly' }] },
      { key: 'psm', labelKey: 'options.ocrPsm', type: 'select', defaultValue: '3', choices: [{ value: '3', labelKey: 'options.psmAuto' }, { value: '6', labelKey: 'options.psmBlock' }, { value: '11', labelKey: 'options.psmSparse' }] },
    ],
  },
  {
    id: 'pdf-ocr',
    category: 'pdf',
    labelKey: 'converters.ocr',
    inputs: ['pdf'],
    outputs: ['txt', 'pdf'],
    concurrencyClass: 'heavy',
    requiresComponent: 'tesseract',
    options: [],
  },
  {
    id: 'archive-zip',
    category: 'archive',
    labelKey: 'converters.archiveZip',
    inputs: ['zip', 'any'],
    outputs: ['zip', 'extract'],
    concurrencyClass: 'medium',
    options: [],
  },
  {
    id: 'font-converter',
    category: 'font',
    labelKey: 'converters.fontConverter',
    inputs: ['ttf', 'otf', 'woff', 'woff2'],
    outputs: ['ttf', 'otf', 'woff', 'woff2'],
    concurrencyClass: 'light',
    options: [{ key: 'hinting', labelKey: 'options.fontHinting', type: 'boolean', defaultValue: true }],
  },
  {
    id: 'background-remove',
    category: 'background',
    labelKey: 'converters.backgroundRemove',
    inputs: ['png', 'jpg', 'webp'],
    outputs: ['png', 'webp'],
    concurrencyClass: 'heavy',
    requiresComponent: 'birefnet',
    options: [],
  },
  {
    id: 'model3d-assimp',
    category: 'model3d',
    labelKey: 'converters.model3d',
    inputs: ['fbx', 'obj', 'stl', 'ply', '3ds', 'dae', 'glb', 'gltf', '3mf'],
    outputs: ['glb', 'obj', 'stl', 'ply'],
    concurrencyClass: 'heavy',
    warningKey: 'warnings.model3dMaterials',
    options: [],
  },
];

const DEFAULT_SETTINGS: AppSettings = {
  locale: 'ar',
  theme: 'system',
  defaultOutputMode: 'same-folder',
  defaultOutputDir: '',
  maxParallelJobs: 4,
  resourceMode: 'balanced',
  autoCheckUpdates: false,
  floatingShortcut: 'CommandOrControl+Shift+K',
  floatingEnabled: true,
  suppressOverFullscreen: true,
  contextMenuRegistered: true,
  notifyOnBatchComplete: true,
  batchCompleteAction: 'none',
  dynamicThrottling: true,
  textExtractorShortcut: 'CommandOrControl+Shift+T',
};

interface AppStoreState {
  isDesktop: boolean;
  activeSection: NavSection;
  settings: AppSettings;
  capabilities: ConverterCapability[];
  hardware: HardwareProfile | null;
  queue: QueuedFile[];
  selectedFileId: string | null;
  activeOptions: Record<string, string | number | boolean>;
  outputDir: string;
  runningBatchId: string | null;
  batchPercent: number;
  lastReport: BatchReport | null;
  folderScan: FolderScanSummary | null;
  presets: PresetItem[];
  watchRules: WatchFolderRule[];
  components: ComponentStatus[];
  updateState: UpdateState;
  history: HistoryEntry[];
  setActiveSection: (section: NavSection) => void;
  sectionDrop: SectionDrop | null;
  queueSectionDrop: (section: NavSection, paths: string[]) => void;
  clearSectionDrop: (nonce: number) => void;
  bootstrap: () => Promise<void>;
  benchmarkHardware: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  addPathsToQueue: (paths: string[]) => Promise<void>;
  removeFile: (id: string) => void;
  clearQueue: () => void;
  renameQueuedFiles: (pattern: string) => Promise<void>;
  selectFile: (id: string | null) => void;
  setFileTargetFormat: (id: string, format: string) => void;
  setAllTargetFormat: (format: string) => void;
  setAllChainTargetFormat: (format: string) => void;
  setOptionValue: (key: string, value: string | number | boolean) => void;
  setOutputDir: (dir: string) => void;
  startQueueConversion: () => Promise<void>;
  cancelActiveBatch: () => Promise<void>;
  applyProgressEvent: (event: ConversionProgress) => void;
  setFolderScan: (scan: FolderScanSummary | null) => void;
  refreshAuxiliaryData: () => Promise<void>;
  saveCurrentPreset: (name: string) => Promise<void>;
  deletePreset: (id: string) => Promise<void>;
  upsertWatchRule: (rule: Omit<WatchFolderRule, 'id'> & { id?: string }) => Promise<void>;
  deleteWatchRule: (id: string) => Promise<void>;
  downloadComponent: (id: OptionalComponentId) => Promise<void>;
  importComponent: (id: OptionalComponentId, manualPath: string) => Promise<void>;
  checkUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  installUpdate: () => Promise<void>;
  clearHistory: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  isDesktop: typeof window !== 'undefined' && Boolean(window.converterApi),
  activeSection: 'convert',
  sectionDrop: null,
  settings: DEFAULT_SETTINGS,
  capabilities: PREVIEW_CAPABILITIES,
  hardware: {
    cpuCores: 8,
    totalMemoryGb: 16,
    freeMemoryGb: 9.4,
    recommendedConcurrency: 4,
    availableH264Encoders: [],
    platform: 'win32',
  },
  queue: [],
  selectedFileId: null,
  activeOptions: {},
  outputDir: '',
  runningBatchId: null,
  batchPercent: 0,
  lastReport: null,
  folderScan: null,
  presets: [],
  watchRules: [],
  components: [
    {
      id: 'ffmpeg',
      installed: false,
      license: 'LGPL-2.1 / LGPL-3.0',
      sizeMbEstimate: 95,
      sourceUrl: 'https://github.com/BtbN/FFmpeg-Builds',
      downloading: false,
    },
    {
      id: 'birefnet',
      installed: false,
      license: 'MIT (ZhengPeng7/BiRefNet_lite)',
      sizeMbEstimate: 175,
      sourceUrl: 'https://huggingface.co/onnx-community/BiRefNet_lite',
      downloading: false,
    },
    {
      id: 'libreoffice',
      installed: false,
      license: 'MPL-2.0',
      sizeMbEstimate: 350,
      sourceUrl: 'https://www.libreoffice.org/',
      downloading: false,
    },
  ],
  updateState: { status: 'idle', currentVersion: '1.0.0' },
  history: [],

  setActiveSection: (activeSection) => set({ activeSection }),

  queueSectionDrop: (section, paths) =>
    set((s) => ({ sectionDrop: createSectionDrop(s.sectionDrop, section, paths) })),

  clearSectionDrop: (nonce) =>
    set((s) => ({ sectionDrop: clearSectionDropState(s.sectionDrop, nonce) })),

  bootstrap: async () => {
    const api = window.converterApi;
    if (!api) return;
    set({ isDesktop: true });

    const [settings, capabilities, hardware, presets, watchRules, components, updateState, history] =
      await Promise.all([
        api.getSettings(),
        api.getCapabilities(),
        api.getHardware(),
        api.listPresets(),
        api.listWatchRules(),
        api.listComponents(),
        api.getUpdateState(),
        api.getHistory(),
      ]);

    set({
      settings,
      capabilities,
      hardware,
      presets,
      watchRules,
      components,
      updateState,
      history,
      outputDir: settings.defaultOutputDir,
    });

    api.onProgress((ev) => get().applyProgressEvent(ev));
    api.onUpdateEvent((state) => set({ updateState: state }));
  },

  updateSettings: async (patch) => {
    const api = window.converterApi;
    if (!api) {
      set((s) => ({ settings: { ...s.settings, ...patch } }));
      return;
    }
    const updated = await api.updateSettings(patch);
    set({ settings: updated });
  },

  benchmarkHardware: async () => {
    const api = window.converterApi;
    if (!api) return;
    const hardware = await api.benchmarkHardware();
    set({ hardware });
  },

  addPathsToQueue: async (paths) => {
    const api = window.converterApi;
    if (!api || paths.length === 0) return;
    const scan = await api.scanPaths(paths, false);
    const additions: QueuedFile[] = scan.items.map((item) => ({
      ...item,
      targetFormat: item.supportedTargets[0] ?? '',
      status: item.category === 'unsupported' ? 'skipped' : 'queued',
      percent: 0,
    }));

    set((s) => {
      const merged = [...s.queue, ...additions];
      return {
        queue: merged,
        selectedFileId: s.selectedFileId ?? additions[0]?.id ?? null,
        outputDir: s.outputDir || scan.rootDir,
      };
    });
  },

  removeFile: (id) =>
    set((s) => {
      const next = s.queue.filter((f) => f.id !== id);
      return {
        queue: next,
        selectedFileId: s.selectedFileId === id ? (next[0]?.id ?? null) : s.selectedFileId,
      };
    }),

  clearQueue: () => set({ queue: [], selectedFileId: null, lastReport: null, batchPercent: 0 }),

  renameQueuedFiles: async (pattern) => {
    const api = window.converterApi;
    if (!api || !pattern.trim()) return;
    const state = get();
    const updated: QueuedFile[] = [];
    for (let i = 0; i < state.queue.length; i += 1) {
      const item = state.queue[i];
      if (!item) continue;
      const base = item.filePath.split(/[\\/]/).pop() ?? item.fileName;
      const dotIdx = base.lastIndexOf('.');
      const nameNoExt = dotIdx > 0 ? base.slice(0, dotIdx) : base;
      const extNoDot = dotIdx > 0 ? base.slice(dotIdx + 1) : '';
      let dateValue = '';
      let timeValue = '';
      if (pattern.includes('{date}') || pattern.includes('{time}') || pattern.includes('{datetime}')) {
        try {
          const parts = await api.getFileDate({ filePath: item.filePath });
          dateValue = parts.date;
          timeValue = parts.time;
        } catch {
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, '0');
          dateValue = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
          timeValue = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        }
      }
      const rendered = pattern
        .replaceAll('{number}', String(i + 1).padStart(3, '0'))
        .replaceAll('{name}', nameNoExt)
        .replaceAll('{ext}', extNoDot)
        .replaceAll('{date}', dateValue)
        .replaceAll('{time}', timeValue)
        .replaceAll('{datetime}', `${dateValue}-${timeValue}`);
      try {
        const res = await api.renameFile({ currentPath: item.filePath, newName: rendered });
        updated.push({
          ...item,
          filePath: res.newPath,
          fileName: res.newPath.split(/[\\/]/).pop() ?? item.fileName,
        });
      } catch {
        updated.push(item);
      }
    }
    set({
      queue: updated,
      selectedFileId: updated.some((u) => u.id === state.selectedFileId)
        ? state.selectedFileId
        : (updated[0]?.id ?? null),
    });
  },

  selectFile: (selectedFileId) => set({ selectedFileId }),

  setFileTargetFormat: (id, targetFormat) =>
    set((s) => ({
      queue: s.queue.map((item) => (item.id === id ? { ...item, targetFormat } : item)),
    })),

  setAllTargetFormat: (targetFormat) =>
    set((s) => ({
      queue: s.queue.map((item) =>
        item.supportedTargets.includes(targetFormat) ? { ...item, targetFormat } : item
      ),
    })),

  setAllChainTargetFormat: (chainTargetFormat) =>
    set((s) => ({
      queue: s.queue.map((item) => ({
        ...item,
        chainTargetFormat: chainTargetFormat || undefined,
      })),
    })),

  setOptionValue: (key, value) =>
    set((s) => ({ activeOptions: { ...s.activeOptions, [key]: value } })),

  setOutputDir: (outputDir) => set({ outputDir }),

  startQueueConversion: async () => {
    const api = window.converterApi;
    const state = get();
    if (!api || state.queue.length === 0) return;

    const validItems = state.queue.filter(
      (f) => f.category !== 'unsupported' && f.targetFormat.length > 0
    );
    if (validItems.length === 0) return;

    const outDir = state.outputDir || state.settings.defaultOutputDir || '.';
    set({
      runningBatchId: 'pending',
      batchPercent: 0,
      lastReport: null,
      queue: state.queue.map((f) => ({ ...f, status: 'queued', percent: 0, errorMessage: undefined })),
    });

    const report = await api.startBatch({
      items: validItems.map((f) => ({
        inputPath: f.filePath,
        targetFormat: f.targetFormat,
        chainTargetFormats: f.chainTargetFormat ? [f.chainTargetFormat] : undefined,
        options: state.activeOptions,
      })),
      outputDir: outDir,
      preserveStructure: false,
    });

    const history = await api.getHistory();
    set({
      runningBatchId: null,
      batchPercent: 100,
      lastReport: report,
      history,
    });
  },

  cancelActiveBatch: async () => {
    const api = window.converterApi;
    const batchId = get().runningBatchId;
    if (!api || !batchId || batchId === 'pending') return;
    await api.cancelBatch(batchId);
  },

  applyProgressEvent: (event) =>
    set((s) => ({
      runningBatchId: event.batchPercent < 100 ? event.batchId : s.runningBatchId,
      batchPercent: event.batchPercent,
      queue: s.queue.map((item) =>
        item.fileName === event.fileName
          ? {
              ...item,
              status: event.status,
              percent: event.percent,
              outputPaths: event.outputPaths ?? item.outputPaths,
              errorMessage: event.errorMessage ?? item.errorMessage,
            }
          : item
      ),
    })),

  setFolderScan: (folderScan) => set({ folderScan }),

  refreshAuxiliaryData: async () => {
    const api = window.converterApi;
    if (!api) return;
    const [presets, watchRules, components, history] = await Promise.all([
      api.listPresets(),
      api.listWatchRules(),
      api.listComponents(),
      api.getHistory(),
    ]);
    set({ presets, watchRules, components, history });
  },

  saveCurrentPreset: async (name) => {
    const api = window.converterApi;
    const state = get();
    const selected = state.queue.find((f) => f.id === state.selectedFileId) ?? state.queue[0];
    const targetFormat = selected?.targetFormat || 'webp';
    const category = selected && selected.category !== 'unsupported' ? selected.category : 'image';

    if (!api) {
      const localItem: PresetItem = {
        id: `local-${Date.now()}`,
        name,
        category,
        targetFormat,
        options: { ...state.activeOptions },
        createdAt: new Date().toISOString(),
      };
      set({ presets: [localItem, ...state.presets] });
      return;
    }

    const presets = await api.savePreset({
      name,
      category,
      targetFormat,
      options: state.activeOptions,
    });
    set({ presets });
  },

  deletePreset: async (id) => {
    const api = window.converterApi;
    if (!api) {
      set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
      return;
    }
    const presets = await api.deletePreset(id);
    set({ presets });
  },

  upsertWatchRule: async (rule) => {
    const api = window.converterApi;
    if (!api) {
      const item: WatchFolderRule = { ...rule, id: rule.id ?? `rule-${Date.now()}` };
      set((s) => ({ watchRules: [item, ...s.watchRules.filter((r) => r.id !== item.id)] }));
      return;
    }
    const watchRules = await api.upsertWatchRule(rule);
    set({ watchRules });
  },

  deleteWatchRule: async (id) => {
    const api = window.converterApi;
    if (!api) {
      set((s) => ({ watchRules: s.watchRules.filter((r) => r.id !== id) }));
      return;
    }
    const watchRules = await api.deleteWatchRule(id);
    set({ watchRules });
  },

  downloadComponent: async (id) => {
    const api = window.converterApi;
    if (!api) return;
    await api.downloadComponent(id);
    const components = await api.listComponents();
    set({ components });
  },

  importComponent: async (id, manualPath) => {
    const api = window.converterApi;
    if (!api) return;
    await api.importComponent(id, manualPath);
    const components = await api.listComponents();
    set({ components });
  },

  checkUpdates: async () => {
    const api = window.converterApi;
    if (!api) {
      set((s) => ({ updateState: { ...s.updateState, status: 'not-available' } }));
      return;
    }
    const updateState = await api.checkUpdates();
    set({ updateState });
  },

  downloadUpdate: async () => {
    const api = window.converterApi;
    if (!api) return;
    const updateState = await api.downloadUpdate();
    set({ updateState });
  },

  installUpdate: async () => {
    const api = window.converterApi;
    if (!api) return;
    const updateState = await api.installUpdate();
    set({ updateState });
  },

  clearHistory: async () => {
    const api = window.converterApi;
    if (api) await api.clearHistory();
    set({ history: [] });
  },
}));
