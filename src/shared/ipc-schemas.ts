import { z } from 'zod';

export const optionValueSchema = z.union([z.string(), z.number(), z.boolean()]);
export const optionsMapSchema = z.record(z.string(), optionValueSchema);

export const settingsPatchSchema = z.object({
  locale: z.enum(['ar', 'en']).optional(),
  theme: z.enum(['system', 'light', 'dark']).optional(),
  defaultOutputMode: z.enum(['same-folder', 'custom-folder']).optional(),
  defaultOutputDir: z.string().max(1024).optional(),
  maxParallelJobs: z.number().int().min(1).max(16).optional(),
  resourceMode: z.enum(['performance', 'balanced', 'economy']).optional(),
  autoCheckUpdates: z.boolean().optional(),
  floatingShortcut: z.string().min(3).max(64).optional(),
  floatingEnabled: z.boolean().optional(),
  suppressOverFullscreen: z.boolean().optional(),
  contextMenuRegistered: z.boolean().optional(),
  notifyOnBatchComplete: z.boolean().optional(),
  batchCompleteAction: z.enum(['none', 'open-output', 'sleep', 'shutdown', 'quit']).optional(),
  dynamicThrottling: z.boolean().optional(),
  textExtractorShortcut: z.string().min(3).max(64).optional(),
});

export const scanPathsSchema = z.object({
  paths: z.array(z.string().min(1).max(2048)).min(1).max(10_000),
  includeSubfolders: z.boolean().default(true),
});

export const startBatchSchema = z.object({
  items: z
    .array(
      z.object({
        inputPath: z.string().min(1).max(2048),
        additionalInputPaths: z.array(z.string().min(1).max(2048)).optional(),
        targetFormat: z.string().min(1).max(32),
        converterId: z.string().min(1).max(64).optional(),
        chainTargetFormats: z.array(z.string().min(1).max(32)).max(4).optional(),
        relativeSubdir: z.string().max(1024).optional(),
        options: optionsMapSchema.optional(),
      })
    )
    .min(1)
    .max(5000),
  outputDir: z.string().min(1).max(2048),
  preserveStructure: z.boolean().default(false),
});

export const cancelBatchSchema = z.object({
  batchId: z.string().min(1).max(128),
});

export const mergeImagesPdfSchema = z.object({
  imagePaths: z.array(z.string().min(1).max(2048)).min(1).max(2000),
  outputDir: z.string().min(1).max(2048),
  outputFileName: z.string().min(1).max(200).default('merged-images.pdf'),
  mode: z.enum(['single-pdf', 'one-per-image']).default('single-pdf'),
  pageSize: z.enum(['A4', 'Letter', 'Fit']).default('A4'),
  marginMm: z.number().min(0).max(50).default(10),
});

export const pdfToolSchema = z.object({
  operation: z.enum([
    'merge',
    'split',
    'split-pages',
    'split-size',
    'compress',
    'rotate',
    'reorder',
    'extract-images',
    'extract-text',
    'ocr',
  ]),
  inputPaths: z.array(z.string().min(1).max(2048)).min(1).max(500),
  outputDir: z.string().min(1).max(2048),
  pageOrder: z.array(z.number().int().min(1)).optional(),
  rotateDegrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
  splitRanges: z.string().max(256).optional(),
  maxPartMb: z.number().positive().max(1024).optional(),
  compressQuality: z.number().int().min(10).max(95).optional(),
  ocrLanguage: z.string().min(1).max(32).optional(),
  imageFormat: z.enum(['png', 'jpg']).optional(),
});

export const probeVideoSchema = z.object({
  filePath: z.string().min(1).max(2048),
});

export const extractFramesSchema = z.object({
  inputPaths: z.array(z.string().min(1).max(2048)).min(1).max(100),
  outputDir: z.string().min(1).max(2048),
  targetFps: z.number().positive().max(240),
  useSourceFps: z.boolean().default(false),
  interpolate: z.boolean().default(false),
  format: z.enum(['png', 'jpg', 'webp']).default('png'),
  quality: z.number().int().min(1).max(100).default(90),
  startSec: z.number().min(0).optional(),
  endSec: z.number().positive().optional(),
  folderTemplate: z.string().min(1).max(160).default('{video}_{fps}fps'),
  fileTemplate: z.string().min(1).max(160).default('frame_{number}'),
  customFolderName: z.string().max(160).optional(),
});

export const renameFolderSchema = z.object({
  currentPath: z.string().min(1).max(2048),
  newName: z.string().min(1).max(180),
});

export const presetCreateSchema = z.object({
  name: z.string().min(1).max(100),
  category: z.enum([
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
  ]),
  targetFormat: z.string().min(1).max(32),
  options: optionsMapSchema,
});

export const presetDeleteSchema = z.object({
  id: z.string().min(1).max(128),
});

export const watchRuleUpsertSchema = z.object({
  id: z.string().max(128).optional(),
  name: z.string().min(1).max(120),
  watchDir: z.string().min(1).max(2048),
  outputDir: z.string().min(1).max(2048),
  includeSubfolders: z.boolean().default(false),
  sourceFormats: z.array(z.string().min(1).max(16)).min(1),
  targetFormat: z.string().min(1).max(16),
  options: optionsMapSchema.default({}),
  enabled: z.boolean().default(true),
});

export const componentActionSchema = z.object({
  componentId: z.enum(['ffmpeg', 'birefnet', 'libreoffice', 'tesseract']),
  manualPath: z.string().min(1).max(2048).optional(),
});

export const filePathSchema = z.object({
  filePath: z.string().min(1).max(2048),
});

export const pickDialogSchema = z.object({
  mode: z.enum(['files', 'folder', 'save-dir']),
  multiple: z.boolean().default(true),
  filters: z
    .array(
      z.object({
        name: z.string().max(64),
        extensions: z.array(z.string().max(16)),
      })
    )
    .optional(),
});

export const openPathSchema = z.object({
  targetPath: z.string().min(1).max(2048),
});

export const inspectSpreadsheetSchema = z.object({
  filePath: z.string().min(1).max(2048),
});

export const readBinaryFileSchema = z.object({
  filePath: z.string().min(1).max(2048),
  maxBytes: z.number().int().min(1024).max(256 * 1024 * 1024).default(100 * 1024 * 1024),
});

export const writeTextFileSchema = z.object({
  dirPath: z.string().min(1).max(2048),
  fileName: z.string().min(1).max(180),
  content: z.string().max(5 * 1024 * 1024),
});

export const imagePreviewSchema = z.object({
  filePath: z.string().min(1).max(2048),
  maxDimension: z.number().int().min(64).max(2048).default(1024),
});

export const IPC_CHANNELS = {
  GET_CAPABILITIES: 'registry:get-capabilities',
  GET_HARDWARE: 'system:get-hardware',
  BENCHMARK_HARDWARE: 'system:benchmark-hardware',
  GET_FILE_DATE: 'fs:get-file-date',
  GET_SETTINGS: 'settings:get',
  UPDATE_SETTINGS: 'settings:update',
  GET_HISTORY: 'history:list',
  CLEAR_HISTORY: 'history:clear',
  PICK_PATH: 'dialog:pick-path',
  OPEN_PATH: 'system:open-path',
  SCAN_PATHS: 'scanner:scan-paths',
  READ_IMAGE_PREVIEW: 'preview:read-image',
  READ_VIDEO_PREVIEW: 'preview:read-video',
  READ_PDF_PREVIEW: 'preview:read-pdf',
  READ_BINARY_FILE: 'fs:read-binary',
  WRITE_TEXT_FILE: 'fs:write-text',
  FS_RENAME_FILE: 'fs:rename-file',
  INCOMING_CONTEXT: 'shell:incoming-context',
  START_BATCH: 'convert:start-batch',
  CANCEL_BATCH: 'convert:cancel-batch',
  CONVERSION_PROGRESS: 'convert:progress',
  MERGE_IMAGES_PDF: 'pdf:merge-images',
  PDF_MERGE_PROGRESS: 'pdf:merge-progress',
  RUN_PDF_TOOL: 'pdf:run-tool',
  PROBE_VIDEO: 'media:probe-video',
  EXTRACT_FRAMES: 'media:extract-frames',
  RENAME_FOLDER: 'fs:rename-folder',
  INSPECT_SPREADSHEET: 'spreadsheet:inspect',
  LIST_PRESETS: 'presets:list',
  SAVE_PRESET: 'presets:save',
  DELETE_PRESET: 'presets:delete',
  LIST_WATCH_RULES: 'watcher:list',
  UPSERT_WATCH_RULE: 'watcher:upsert',
  DELETE_WATCH_RULE: 'watcher:delete',
  LIST_COMPONENTS: 'components:list',
  DOWNLOAD_COMPONENT: 'components:download',
  IMPORT_COMPONENT: 'components:import',
  GET_UPDATE_STATE: 'updates:get-state',
  CHECK_UPDATES: 'updates:check',
  DOWNLOAD_UPDATE: 'updates:download',
  INSTALL_UPDATE: 'updates:install',
  UPDATE_EVENT: 'updates:event',
  TOGGLE_FLOATING: 'window:toggle-floating',
  SET_CONTEXT_MENU: 'shell:set-context-menu',
} as const;
