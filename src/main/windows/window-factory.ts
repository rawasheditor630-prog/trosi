import fs from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, session } from 'electron';
import type { PdfPrintOptions } from '@shared/types';
import { toLongSafePath } from '@shared/path-utils';
import { resolvePreloadPath } from './preload-path';

const PRELOAD_PATH = resolvePreloadPath(__dirname);

function getRendererUrl(hashRoute?: string): string | null {
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!devUrl) return null;
  return hashRoute ? `${devUrl}#${hashRoute}` : devUrl;
}

function getRendererFile(): string {
  return path.join(__dirname, '../renderer/index.html');
}

function secureWebPreferences(): Electron.WebPreferences {
  return {
    preload: PRELOAD_PATH,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
  };
}

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Trosi',
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(),
  });

  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = getRendererUrl();
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(getRendererFile());
  }
  return win;
}

/**
 * Always-on-top compact floating drop zone that opens via tray or global shortcut,
 * does not steal focus when shown (showInactive), and stays hidden over fullscreen apps.
 */
export function createFloatingWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 340,
    height: 240,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    frame: false,
    show: false,
    hasShadow: false,
    title: 'Trosi Quick Drop',
    webPreferences: secureWebPreferences(),
  });

  win.setAlwaysOnTop(true, 'floating');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = getRendererUrl('/floating');
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(getRendererFile(), { hash: '/floating' });
  }
  return win;
}

/**
 * Compact progress window shown for Windows Explorer right-click conversions
 * so files convert quietly without launching the full main window.
 */
export function createMiniProgressWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 420,
    height: 190,
    resizable: false,
    minimizable: true,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    frame: false,
    show: false,
    hasShadow: false,
    title: 'Trosi Progress',
    webPreferences: secureWebPreferences(),
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const devUrl = getRendererUrl('/mini-progress');
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(getRendererFile(), { hash: '/mini-progress' });
  }
  return win;
}

/**
 * Renders sanitized offline HTML/Markdown to PDF inside a hidden window with
 * JavaScript disabled and ALL network requests blocked at the session level.
 */
export async function renderOfflineHtmlToPdf(
  html: string,
  outputPath: string,
  options?: PdfPrintOptions
): Promise<void> {
  const offlinePartition = 'offline-print-partition';
  const ses = session.fromPartition(offlinePartition);
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = details.url.startsWith('data:text/html');
    callback({ cancel: !allowed });
  });

  const hidden = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      partition: offlinePartition,
      javascript: false,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      images: false,
    },
  });

  try {
    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    await hidden.loadURL(dataUrl);
    const pdfBuffer = await hidden.webContents.printToPDF({
      pageSize: options?.pageSize ?? 'A4',
      landscape: Boolean(options?.landscape ?? false),
      printBackground: true,
    });
    await fs.writeFile(toLongSafePath(outputPath), pdfBuffer);
  } finally {
    hidden.destroy();
  }
}
