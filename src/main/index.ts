import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  Tray,
  screen,
} from 'electron';
import { runTextCommand } from '@shared/ffmpeg-process';
import { IPC_CHANNELS } from '@shared/ipc-schemas';
import type { ConversionProgress, UpdateState } from '@shared/types';
import { SettingsService } from './services/settings';
import { HardwareService } from './services/hardware';
import {
  ComponentManagerService,
  resolveBundledComponentsDir,
} from './services/component-manager';
import { JobQueueService } from './services/job-queue';
import { WatchFolderService } from './services/watcher';
import { UpdaterService } from './services/updater';
import {
  buildExtensionTargets,
  ContextMenuBatchAggregator,
  imageSizeWidth,
  isAnotherAppFullscreen,
  parseContextMenuArgs,
  syncWindowsContextMenus,
  type ContextMenuInvocation,
} from './services/shell-integration';
import { scanInputPaths } from './services/scanner';
import { converterRegistry } from '@converters/registry';
import {
  createFloatingWindow,
  createMainWindow,
  createMiniProgressWindow,
  renderOfflineHtmlToPdf,
} from './windows/window-factory';
import { registerIpcHandlers } from './ipc/register-ipc';

function configureWindowsFontconfig(): void {
  if (process.platform !== 'win32' || process.env['FONTCONFIG_PATH']) return;
  const packagedFontsDir = path.join(process.resourcesPath, 'fonts');
  process.env['FONTCONFIG_PATH'] = packagedFontsDir;
}

configureWindowsFontconfig();

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let floatingWindow: BrowserWindow | null = null;
let miniProgressWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let fullscreenTimer: NodeJS.Timeout | null = null;

function broadcastToWindows(channel: string, payload: unknown): void {
  for (const win of [mainWindow, floatingWindow, miniProgressWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const settingsService = new SettingsService(userDataDir);
  const hardwareService = new HardwareService();
  const componentManager = new ComponentManagerService(
    userDataDir,
    resolveBundledComponentsDir()
  );
  await componentManager.load();

  const jobQueue = new JobQueueService({
    hardware: hardwareService,
    resolveComponentPath: (id) => componentManager.resolveComponentPath(id),
    renderHtmlToPdf: renderOfflineHtmlToPdf,
    onProgress: (event: ConversionProgress) => {
      broadcastToWindows(IPC_CHANNELS.CONVERSION_PROGRESS, event);
    },
  });

  const watcherService = new WatchFolderService(jobQueue);
  const updaterService = new UpdaterService({
    currentVersion: app.getVersion(),
    configPath: UpdaterService.resolveConfigPath(process.resourcesPath),
    jobQueue,
    onStateChange: (state: UpdateState) => {
      broadcastToWindows(IPC_CHANNELS.UPDATE_EVENT, state);
    },
  });

  const initialSettings = await settingsService.getSettings();
  nativeTheme.themeSource = initialSettings.theme;

  if (app.isPackaged && initialSettings.contextMenuRegistered) {
    const extTargets = buildExtensionTargets(
      converterRegistry.listCapabilities(),
      (format) => converterRegistry.getSupportedTargetsForFormat(format)
    );
    void syncWindowsContextMenus(true, app.getPath('exe'), extTargets);
  }

  const ensureMainWindow = (): BrowserWindow => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      return mainWindow;
    }
    mainWindow = createMainWindow();
    mainWindow.on('closed', () => {
      mainWindow = null;
    });
    return mainWindow;
  };

  const toggleFloatingWindow = async (): Promise<void> => {
    const current = await settingsService.getSettings();
    if (!current.floatingEnabled) return;

    if (!floatingWindow || floatingWindow.isDestroyed()) {
      floatingWindow = createFloatingWindow();
      floatingWindow.on('closed', () => {
        floatingWindow = null;
      });
    }

    if (floatingWindow.isVisible()) {
      floatingWindow.hide();
      return;
    }

    if (current.suppressOverFullscreen && (await isAnotherAppFullscreen())) {
      return;
    }
    // showInactive avoids stealing focus from the user's active application
    floatingWindow.showInactive();
  };

  const runTextExtractor = async (): Promise<void> => {
    const tesseractPath = componentManager.resolveComponentPath('tesseract');
    if (!tesseractPath) {
      if (Notification.isSupported()) {
        new Notification({ title: 'Trosi', body: 'OCR component is missing.' }).show();
      }
      return;
    }
    const display = screen.getPrimaryDisplay();
    const scale = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: {
        width: Math.floor(display.size.width * scale),
        height: Math.floor(display.size.height * scale),
      },
      fetchWindowIcons: false,
    });
    const source = sources.find((s) => s.display_id === String(display.id)) ?? sources[0];
    if (!source) return;
    const tempPath = path.join(os.tmpdir(), `trosi-screen-ocr-${Date.now()}.png`);
    try {
      await fs.writeFile(tempPath, source.thumbnail.toPNG());
      const text = await runTextCommand(
        tesseractPath,
        [tempPath, 'stdout', '-l', 'ara+eng', '--psm', '6'],
        300_000
      );
      const cleaned = text.replace(/\r\n/g, '\n').trim();
      if (cleaned) {
        clipboard.writeText(cleaned);
        if (Notification.isSupported()) {
          new Notification({
            title: 'Trosi',
            body: cleaned.split('\n')[0]?.slice(0, 120) ?? 'Text copied',
          }).show();
        }
      }
    } catch {
      if (Notification.isSupported()) {
        new Notification({ title: 'Trosi', body: 'Screen text extraction failed.' }).show();
      }
    } finally {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
    }
  };

  let floatingShortcutCurrent = '';
  let textExtractorShortcutCurrent = '';
  const updateFloatingShortcut = (shortcut: string, enabled: boolean): void => {
    if (floatingShortcutCurrent) {
      try {
        globalShortcut.unregister(floatingShortcutCurrent);
      } catch {
        // Already unregistered.
      }
      floatingShortcutCurrent = '';
    }
    if (!enabled || !shortcut) return;
    try {
      if (globalShortcut.register(shortcut, () => void toggleFloatingWindow())) {
        floatingShortcutCurrent = shortcut;
      }
    } catch {
      // Ignore shortcut collision cleanly
    }
  };

  const updateTextExtractorShortcut = (shortcut: string): void => {
    if (textExtractorShortcutCurrent) {
      try {
        globalShortcut.unregister(textExtractorShortcutCurrent);
      } catch {
        // Already unregistered.
      }
      textExtractorShortcutCurrent = '';
    }
    if (!shortcut) return;
    try {
      if (globalShortcut.register(shortcut, () => void runTextExtractor())) {
        textExtractorShortcutCurrent = shortcut;
      }
    } catch {
      // Ignore shortcut collision cleanly
    }
  };

  // Periodically suppress floating window when another app enters fullscreen
  fullscreenTimer = setInterval(async () => {
    if (!floatingWindow || floatingWindow.isDestroyed() || !floatingWindow.isVisible()) return;
    const current = await settingsService.getSettings();
    if (current.suppressOverFullscreen && (await isAnotherAppFullscreen())) {
      floatingWindow.hide();
    }
  }, 2500);

  const handleContextBatch = async (invocation: ContextMenuInvocation): Promise<void> => {
    if (
      invocation.action === 'image-size' &&
      invocation.targetFormat &&
      invocation.targetFormat.toLowerCase() !== 'custom'
    ) {
      const width = imageSizeWidth(invocation.targetFormat);
      if (width) {
        if (!miniProgressWindow || miniProgressWindow.isDestroyed()) {
          miniProgressWindow = createMiniProgressWindow();
        }
        miniProgressWindow.showInactive();
        const settings = await settingsService.getSettings();
        const scan = await scanInputPaths(invocation.filePaths, false);
        const items = scan.items
          .filter((item) => item.category === 'image')
          .map((item) => {
            const detected = item.detectedFormat.toLowerCase();
            const mapped =
              detected === 'jpeg' || detected === 'jfif'
                ? 'jpg'
                : detected === 'tif'
                  ? 'tiff'
                  : detected === 'heic' || detected === 'heif'
                    ? 'png'
                    : detected;
            const targetFormat = item.supportedTargets.includes(mapped)
              ? mapped
              : item.supportedTargets.includes('png')
                ? 'png'
                : (item.supportedTargets[0] ?? 'png');
            return {
              inputPath: item.filePath,
              targetFormat,
              options: { width, height: 0 },
            };
          });
        if (items.length > 0) {
          const firstFile = items[0]?.inputPath ?? '';
          const report = await jobQueue.runBatch({
            items,
            outputDir: path.dirname(firstFile),
            preserveStructure: false,
            maxParallel: settings.maxParallelJobs,
            resourceMode: settings.resourceMode,
            dynamicThrottling: settings.dynamicThrottling,
          });
          if (Notification.isSupported()) {
            new Notification({
              title: 'Trosi',
              body: `${report.succeeded}/${report.total} files converted`,
            }).show();
          }
        }
        setTimeout(() => {
          if (miniProgressWindow && !miniProgressWindow.isDestroyed()) {
            miniProgressWindow.hide();
          }
        }, 2200);
        return;
      }
    }

    if (invocation.action === 'convert' && invocation.targetFormat) {
      if (!miniProgressWindow || miniProgressWindow.isDestroyed()) {
        miniProgressWindow = createMiniProgressWindow();
      }
      miniProgressWindow.showInactive();
      const firstFile = invocation.filePaths[0] ?? '';
      const outDir = path.dirname(firstFile);
      const settings = await settingsService.getSettings();
      const report = await jobQueue.runBatch({
        items: invocation.filePaths.map((filePath) => ({
          inputPath: filePath,
          targetFormat: invocation.targetFormat ?? 'png',
        })),
        outputDir: outDir,
        preserveStructure: false,
        maxParallel: settings.maxParallelJobs,
      });

      if (Notification.isSupported()) {
        new Notification({
          title: 'Trosi',
          body: `${report.succeeded}/${report.total} files converted`,
        }).show();
      }
      setTimeout(() => {
        if (miniProgressWindow && !miniProgressWindow.isDestroyed()) {
          miniProgressWindow.hide();
        }
      }, 2200);
      return;
    }

    const win = ensureMainWindow();
    const scan = await scanInputPaths(invocation.filePaths, true);
    win.webContents.once('did-finish-load', () => {
      win.webContents.send(IPC_CHANNELS.INCOMING_CONTEXT, { action: invocation.action, scan });
    });
    win.webContents.send(IPC_CHANNELS.INCOMING_CONTEXT, { action: invocation.action, scan });
  };

  const contextAggregator = new ContextMenuBatchAggregator((batch) => {
    void handleContextBatch(batch);
  });

  app.on('second-instance', (_event, argv) => {
    const contextReq = parseContextMenuArgs(argv);
    if (contextReq) {
      contextAggregator.enqueue(contextReq);
      return;
    }
    ensureMainWindow();
  });

  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    toggleFloatingWindow: () => void toggleFloatingWindow(),
    updateFloatingShortcut,
    updateTextExtractorShortcut,
    requestQuit: () => app.quit(),
    settings: settingsService,
    hardware: hardwareService,
    components: componentManager,
    jobQueue,
    watcher: watcherService,
    updater: updaterService,
  });

  updateFloatingShortcut(initialSettings.floatingShortcut, initialSettings.floatingEnabled);
  updateTextExtractorShortcut(initialSettings.textExtractorShortcut);

  const watchRules = await settingsService.listWatchRules();
  watcherService.syncRules(watchRules);

  // Create system tray icon for quick access to floating drop zone & main window
  const trayIcon = nativeImage.createEmpty();
  tray = new Tray(trayIcon);
  tray.setToolTip('Trosi');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'فتح Trosi', click: () => ensureMainWindow() },
      { label: 'النافذة العائمة', click: () => void toggleFloatingWindow() },
      { type: 'separator' },
      { label: 'إغلاق', click: () => app.quit() },
    ])
  );
  tray.on('click', () => void toggleFloatingWindow());

  const initialContext = parseContextMenuArgs(process.argv);
  if (initialContext) {
    contextAggregator.enqueue(initialContext);
  } else {
    ensureMainWindow();
  }

  if (initialSettings.autoCheckUpdates) {
    void updaterService.checkForUpdates();
  }

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (fullscreenTimer) clearInterval(fullscreenTimer);
    void watcherService.stopAll();
  });
}

void app.whenReady().then(bootstrap);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
