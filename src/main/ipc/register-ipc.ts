import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  Notification,
  app,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
  type BrowserWindow,
} from 'electron';
import {
  IPC_CHANNELS,
  cancelBatchSchema,
  componentActionSchema,
  extractFramesSchema,
  filePathSchema,
  imagePreviewSchema,
  readBinaryFileSchema,
  writeTextFileSchema,
  inspectSpreadsheetSchema,
  mergeImagesPdfSchema,
  openPathSchema,
  pdfToolSchema,
  pickDialogSchema,
  presetCreateSchema,
  presetDeleteSchema,
  probeVideoSchema,
  renameFolderSchema,
  scanPathsSchema,
  settingsPatchSchema,
  startBatchSchema,
  watchRuleUpsertSchema,
} from '@shared/ipc-schemas';
import {
  resolveUniqueFilePath,
  sanitizeWindowsName,
  toLongSafePath,
} from '@shared/path-utils';
import { probeVideoInfo, resolveSiblingFfprobe } from '@shared/ffmpeg-process';
import { converterRegistry } from '@converters/registry';
import { mergeImagesToPdf } from '@converters/pdf/images-to-pdf';
import {
  compressPdf,
  extractPdfText,
  mergePdfs,
  reorderPdf,
  rotatePdf,
  splitPdf,
  splitPdfBySize,
} from '@converters/pdf/pdf-operations';
import { inspectSpreadsheetSheets } from '@converters/spreadsheet/spreadsheet-converter';
import type { SettingsService } from '../services/settings';
import type { HardwareService } from '../services/hardware';
import type { ComponentManagerService } from '../services/component-manager';
import type { JobQueueService } from '../services/job-queue';
import type { WatchFolderService } from '../services/watcher';
import type { UpdaterService } from '../services/updater';
import { scanInputPaths } from '../services/scanner';
import { readImagePreview } from '../services/image-preview';
import { readBinaryFile } from '../services/file-binary';
import { getFileDateParts } from '../services/file-date';
import { readVideoPreview } from '../services/video-preview';
import { readPdfPreview } from '../services/pdf-preview';
import { executeBatchCompleteAction, shouldNotifyBatch } from '../services/post-batch';
import { extractPdfImages } from '@converters/pdf/extract-images';
import { ocrPdfFiles } from '@converters/document/ocr-converter';
import {
  buildExtensionTargets,
  syncWindowsContextMenus,
} from '../services/shell-integration';

export interface IpcContext {
  getMainWindow: () => BrowserWindow | null;
  toggleFloatingWindow: () => void;
  updateFloatingShortcut: (shortcut: string, enabled: boolean) => void;
  updateTextExtractorShortcut?: (shortcut: string) => void;
  requestQuit?: () => void;
  settings: SettingsService;
  hardware: HardwareService;
  components: ComponentManagerService;
  jobQueue: JobQueueService;
  watcher: WatchFolderService;
  updater: UpdaterService;
}

export function registerIpcHandlers(ctx: IpcContext): void {
  ipcMain.handle(IPC_CHANNELS.GET_CAPABILITIES, () => converterRegistry.listCapabilities());

  ipcMain.handle(IPC_CHANNELS.GET_HARDWARE, async () => {
    const ffmpegPath = ctx.components.resolveComponentPath('ffmpeg');
    return ctx.hardware.getProfile(ffmpegPath);
  });

  ipcMain.handle(IPC_CHANNELS.BENCHMARK_HARDWARE, async () => {
    const ffmpegPath = ctx.components.resolveComponentPath('ffmpeg');
    const profile = await ctx.hardware.getProfile(ffmpegPath);
    profile.benchmarkMs = await ctx.hardware.benchmarkSharpImageOps();
    return profile;
  });

  ipcMain.handle(IPC_CHANNELS.GET_FILE_DATE, async (_event, raw) => {
    const { filePath } = filePathSchema.parse(raw);
    return getFileDateParts(filePath);
  });

  ipcMain.handle(IPC_CHANNELS.GET_SETTINGS, () => ctx.settings.getSettings());

  ipcMain.handle(IPC_CHANNELS.UPDATE_SETTINGS, async (_event, raw) => {
    const patch = settingsPatchSchema.parse(raw);
    const updated = await ctx.settings.updateSettings(patch);
    if (patch.theme) {
      nativeTheme.themeSource = patch.theme;
    }
    if (patch.floatingShortcut !== undefined || patch.floatingEnabled !== undefined) {
      ctx.updateFloatingShortcut(updated.floatingShortcut, updated.floatingEnabled);
    }
    if (patch.textExtractorShortcut !== undefined) {
      ctx.updateTextExtractorShortcut?.(updated.textExtractorShortcut);
    }
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.GET_HISTORY, () => ctx.settings.getHistory());
  ipcMain.handle(IPC_CHANNELS.CLEAR_HISTORY, () => ctx.settings.clearHistory());

  ipcMain.handle(IPC_CHANNELS.PICK_PATH, async (_event, raw) => {
    const req = pickDialogSchema.parse(raw);
    const parent = ctx.getMainWindow() ?? undefined;
    const properties: Array<'openFile' | 'openDirectory' | 'multiSelections' | 'createDirectory'> =
      req.mode === 'files'
        ? req.multiple
          ? ['openFile', 'multiSelections']
          : ['openFile']
        : req.mode === 'folder'
          ? ['openDirectory']
          : ['openDirectory', 'createDirectory'];

    const dialogOptions: Electron.OpenDialogOptions = {
      properties,
      filters: req.filters,
    };

    const result = parent
      ? await dialog.showOpenDialog(parent, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);

    return result.canceled ? [] : result.filePaths;
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_PATH, async (_event, raw) => {
    const { targetPath } = openPathSchema.parse(raw);
    await shell.openPath(targetPath);
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.SCAN_PATHS, async (_event, raw) => {
    const req = scanPathsSchema.parse(raw);
    return scanInputPaths(req.paths, req.includeSubfolders);
  });

  ipcMain.handle(IPC_CHANNELS.READ_IMAGE_PREVIEW, async (_event, raw) => {
    const req = imagePreviewSchema.parse(raw);
    return readImagePreview(req.filePath, req.maxDimension);
  });

  ipcMain.handle(IPC_CHANNELS.READ_VIDEO_PREVIEW, async (_event, raw) => {
    const req = imagePreviewSchema.parse(raw);
    const ffmpegPath = ctx.components.resolveComponentPath('ffmpeg');
    if (!ffmpegPath) throw new Error('COMPONENT_MISSING:ffmpeg');
    return readVideoPreview(req.filePath, ffmpegPath, req.maxDimension);
  });

  ipcMain.handle(IPC_CHANNELS.READ_PDF_PREVIEW, async (_event, raw) => {
    const req = imagePreviewSchema.parse(raw);
    return readPdfPreview(req.filePath, req.maxDimension);
  });

  ipcMain.handle(IPC_CHANNELS.READ_BINARY_FILE, async (_event, raw) => {
    const req = readBinaryFileSchema.parse(raw);
    return readBinaryFile(req.filePath, req.maxBytes);
  });

  ipcMain.handle(IPC_CHANNELS.WRITE_TEXT_FILE, async (_event, raw) => {
    const req = writeTextFileSchema.parse(raw);
    await fs.mkdir(toLongSafePath(req.dirPath), { recursive: true });
    const outputPath = await resolveUniqueFilePath(
      req.dirPath,
      path.parse(req.fileName).name,
      path.extname(req.fileName).replace(/^\./, '').toLowerCase()
    );
    await fs.writeFile(toLongSafePath(outputPath), req.content, 'utf8');
    return { filePath: outputPath };
  });

  ipcMain.handle(IPC_CHANNELS.START_BATCH, async (_event, raw) => {
    const req = startBatchSchema.parse(raw);
    const settings = await ctx.settings.getSettings();
    const report = await ctx.jobQueue.runBatch({
      items: req.items,
      outputDir: req.outputDir,
      preserveStructure: req.preserveStructure,
      maxParallel: settings.maxParallelJobs,
      resourceMode: settings.resourceMode,
      dynamicThrottling: settings.dynamicThrottling,
    });
    const formats = Array.from(new Set(req.items.map((i) => i.targetFormat.toUpperCase())));
    await ctx.settings.appendHistory({
      id: report.batchId,
      timestamp: report.finishedAt,
      total: report.total,
      succeeded: report.succeeded,
      failed: report.failed,
      skipped: report.skipped,
      outputDir: report.outputDir,
      formats,
    });
    if (shouldNotifyBatch(settings, report) && Notification.isSupported()) {
      const notification = new Notification({
        title: 'Trosi',
        body: `${report.succeeded}/${report.total} files converted`,
      });
      notification.on('click', () => {
        void shell.openPath(report.outputDir);
      });
      notification.show();
    }
    await executeBatchCompleteAction(
      settings,
      report,
      {
        openPath: (targetPath) => shell.openPath(targetPath),
        quit: () => (ctx.requestQuit ? ctx.requestQuit() : app.quit()),
      },
      ctx.jobQueue.hasActiveJobs()
    );
    return report;
  });

  ipcMain.handle(IPC_CHANNELS.CANCEL_BATCH, (_event, raw) => {
    const { batchId } = cancelBatchSchema.parse(raw);
    return ctx.jobQueue.cancelBatch(batchId);
  });

  ipcMain.handle(IPC_CHANNELS.MERGE_IMAGES_PDF, async (event, raw) => {
    const req = mergeImagesPdfSchema.parse(raw);
    const outputs = await mergeImagesToPdf({
      imagePaths: req.imagePaths,
      outputDir: req.outputDir,
      outputFileName: req.outputFileName,
      mode: req.mode,
      pageSize: req.pageSize,
      marginMm: req.marginMm,
      preserveProvidedOrder: true,
      onProgress: (percent) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send(IPC_CHANNELS.PDF_MERGE_PROGRESS, percent);
        }
      },
    });
    return { outputPaths: outputs };
  });

  ipcMain.handle(IPC_CHANNELS.RUN_PDF_TOOL, async (_event, raw) => {
    const req = pdfToolSchema.parse(raw);
    const first = req.inputPaths[0] ?? '';
    switch (req.operation) {
      case 'merge':
        return { outputPaths: await mergePdfs(req.inputPaths, req.outputDir) };
      case 'split':
        return { outputPaths: await splitPdf(first, req.outputDir, req.splitRanges) };
      case 'split-pages':
        return { outputPaths: await splitPdf(first, req.outputDir) };
      case 'split-size':
        return {
          outputPaths: await splitPdfBySize(
            first,
            req.outputDir,
            Math.round((req.maxPartMb ?? 10) * 1024 * 1024)
          ),
        };
      case 'compress':
        return { outputPaths: await compressPdf(first, req.outputDir, req.compressQuality ?? 60) };
      case 'rotate':
        return { outputPaths: await rotatePdf(first, req.outputDir, req.rotateDegrees ?? 90) };
      case 'reorder':
        return { outputPaths: await reorderPdf(first, req.outputDir, req.pageOrder ?? [1]) };
      case 'extract-text':
        return { outputPaths: await extractPdfText(first, req.outputDir) };
      case 'extract-images':
        return { outputPaths: await extractPdfImages(req.inputPaths, req.outputDir) };
      case 'ocr': {
        const tesseractPath = ctx.components.resolveComponentPath('tesseract');
        if (!tesseractPath) throw new Error('COMPONENT_MISSING:tesseract');
        return {
          outputPaths: await ocrPdfFiles(
            req.inputPaths,
            req.outputDir,
            tesseractPath,
            req.ocrLanguage ?? 'ara+eng',
            '3'
          ),
        };
      }
    }
  });

  ipcMain.handle(IPC_CHANNELS.PROBE_VIDEO, async (_event, raw) => {
    const { filePath } = probeVideoSchema.parse(raw);
    const ffmpegPath = ctx.components.resolveComponentPath('ffmpeg');
    if (!ffmpegPath) throw new Error('COMPONENT_MISSING:ffmpeg');
    return probeVideoInfo(resolveSiblingFfprobe(ffmpegPath), filePath);
  });

  ipcMain.handle(IPC_CHANNELS.EXTRACT_FRAMES, async (_event, raw) => {
    const req = extractFramesSchema.parse(raw);
    const settings = await ctx.settings.getSettings();
    return ctx.jobQueue.runBatch({
      items: req.inputPaths.map((inputPath) => ({
        inputPath,
        targetFormat: req.format,
        converterId: 'video-to-frames',
        options: {
          targetFps: req.targetFps,
          useSourceFps: req.useSourceFps,
          interpolate: req.interpolate,
          quality: req.quality,
          startSec: req.startSec ?? 0,
          endSec: req.endSec ?? 0,
          folderTemplate: req.folderTemplate,
          fileTemplate: req.fileTemplate,
          customFolderName: req.inputPaths.length === 1 ? (req.customFolderName ?? '') : '',
        },
      })),
      outputDir: req.outputDir,
      preserveStructure: false,
      maxParallel: settings.maxParallelJobs,
      resourceMode: settings.resourceMode,
      dynamicThrottling: settings.dynamicThrottling,
    });
  });

  ipcMain.handle(IPC_CHANNELS.RENAME_FOLDER, async (_event, raw) => {
    const req = renameFolderSchema.parse(raw);
    const parent = path.dirname(req.currentPath);
    const safeName = sanitizeWindowsName(req.newName, 'frames');
    const nextPath = path.join(parent, safeName);
    await fs.rename(toLongSafePath(req.currentPath), toLongSafePath(nextPath));
    return { newPath: nextPath };
  });

  ipcMain.handle(IPC_CHANNELS.FS_RENAME_FILE, async (_event, raw) => {
    const req = renameFolderSchema.parse(raw);
    const dir = path.dirname(req.currentPath);
    const ext = path.extname(req.currentPath).replace(/^\./, '').toLowerCase();
    const safeBase = sanitizeWindowsName(path.parse(req.newName).name, 'file');
    const desired = path.join(dir, ext ? `${safeBase}.${ext}` : safeBase);
    if (desired.toLowerCase() === path.resolve(req.currentPath).toLowerCase()) {
      return { newPath: req.currentPath };
    }
    const outputPath = await resolveUniqueFilePath(dir, safeBase, ext);
    await fs.rename(toLongSafePath(req.currentPath), toLongSafePath(outputPath));
    return { newPath: outputPath };
  });

  ipcMain.handle(IPC_CHANNELS.INSPECT_SPREADSHEET, async (_event, raw) => {
    const { filePath } = inspectSpreadsheetSchema.parse(raw);
    return { sheets: await inspectSpreadsheetSheets(filePath) };
  });

  ipcMain.handle(IPC_CHANNELS.LIST_PRESETS, () => ctx.settings.listPresets());

  ipcMain.handle(IPC_CHANNELS.SAVE_PRESET, (_event, raw) => {
    const req = presetCreateSchema.parse(raw);
    return ctx.settings.savePreset({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ...req,
    });
  });

  ipcMain.handle(IPC_CHANNELS.DELETE_PRESET, (_event, raw) => {
    const { id } = presetDeleteSchema.parse(raw);
    return ctx.settings.deletePreset(id);
  });

  ipcMain.handle(IPC_CHANNELS.LIST_WATCH_RULES, () => ctx.settings.listWatchRules());

  ipcMain.handle(IPC_CHANNELS.UPSERT_WATCH_RULE, async (_event, raw) => {
    const req = watchRuleUpsertSchema.parse(raw);
    const next = await ctx.settings.upsertWatchRule({
      ...req,
      id: req.id && req.id.length > 0 ? req.id : crypto.randomUUID(),
    });
    ctx.watcher.syncRules(next);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.DELETE_WATCH_RULE, async (_event, raw) => {
    const { id } = presetDeleteSchema.parse(raw);
    const next = await ctx.settings.deleteWatchRule(id);
    ctx.watcher.syncRules(next);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.LIST_COMPONENTS, () => ctx.components.listStatuses());

  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_COMPONENT, async (_event, raw) => {
    const { componentId } = componentActionSchema.parse(raw);
    const result = await ctx.components.downloadComponent(componentId);
    if (componentId === 'ffmpeg') ctx.hardware.resetEncoderCache();
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.IMPORT_COMPONENT, async (_event, raw) => {
    const { componentId, manualPath } = componentActionSchema.parse(raw);
    if (!manualPath) throw new Error('Manual path is required.');
    const result = await ctx.components.importManualComponent(componentId, manualPath);
    if (componentId === 'ffmpeg') ctx.hardware.resetEncoderCache();
    return result;
  });

  ipcMain.handle(IPC_CHANNELS.GET_UPDATE_STATE, () => ctx.updater.getState());
  ipcMain.handle(IPC_CHANNELS.CHECK_UPDATES, () => ctx.updater.checkForUpdates());
  ipcMain.handle(IPC_CHANNELS.DOWNLOAD_UPDATE, () => ctx.updater.downloadUpdate());
  ipcMain.handle(IPC_CHANNELS.INSTALL_UPDATE, () => ctx.updater.installDownloadedUpdate());

  ipcMain.handle(IPC_CHANNELS.TOGGLE_FLOATING, () => {
    ctx.toggleFloatingWindow();
    return true;
  });

  ipcMain.handle(IPC_CHANNELS.SET_CONTEXT_MENU, async (_event, enabled: unknown) => {
    const flag = Boolean(enabled);
    const extTargets = buildExtensionTargets(
      converterRegistry.listCapabilities(),
      (format) => converterRegistry.getSupportedTargetsForFormat(format)
    );
    const ok = await syncWindowsContextMenus(flag, app.getPath('exe'), extTargets);
    await ctx.settings.updateSettings({ contextMenuRegistered: flag });
    return ok;
  });
}
