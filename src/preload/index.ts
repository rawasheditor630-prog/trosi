import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-schemas';
import type { ConversionProgress, UpdateState } from '@shared/types';
import type { ConverterApi, IncomingContextPayload } from './types';

const api: ConverterApi = {
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  getCapabilities: () => ipcRenderer.invoke(IPC_CHANNELS.GET_CAPABILITIES),
  getHardware: () => ipcRenderer.invoke(IPC_CHANNELS.GET_HARDWARE),
  benchmarkHardware: () => ipcRenderer.invoke(IPC_CHANNELS.BENCHMARK_HARDWARE),
  getFileDate: (req) => ipcRenderer.invoke(IPC_CHANNELS.GET_FILE_DATE, req),
  readVideoPreview: (req) => ipcRenderer.invoke(IPC_CHANNELS.READ_VIDEO_PREVIEW, req),
  readPdfPreview: (req) => ipcRenderer.invoke(IPC_CHANNELS.READ_PDF_PREVIEW, req),
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.GET_SETTINGS),
  updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SETTINGS, patch),
  getHistory: () => ipcRenderer.invoke(IPC_CHANNELS.GET_HISTORY),
  clearHistory: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_HISTORY),
  pickPath: (req) => ipcRenderer.invoke(IPC_CHANNELS.PICK_PATH, req),
  openPath: (targetPath) => ipcRenderer.invoke(IPC_CHANNELS.OPEN_PATH, { targetPath }),
  scanPaths: (paths, includeSubfolders) =>
    ipcRenderer.invoke(IPC_CHANNELS.SCAN_PATHS, { paths, includeSubfolders }),
  readImagePreview: (req) => ipcRenderer.invoke(IPC_CHANNELS.READ_IMAGE_PREVIEW, req),
  startBatch: (input) => ipcRenderer.invoke(IPC_CHANNELS.START_BATCH, input),
  cancelBatch: (batchId) => ipcRenderer.invoke(IPC_CHANNELS.CANCEL_BATCH, { batchId }),
  onProgress: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ConversionProgress) => listener(data);
    ipcRenderer.on(IPC_CHANNELS.CONVERSION_PROGRESS, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.CONVERSION_PROGRESS, handler);
  },
  mergeImagesPdf: (req) => ipcRenderer.invoke(IPC_CHANNELS.MERGE_IMAGES_PDF, req),
  readBinaryFile: (req) => ipcRenderer.invoke(IPC_CHANNELS.READ_BINARY_FILE, req),
  writeTextFile: (req) => ipcRenderer.invoke(IPC_CHANNELS.WRITE_TEXT_FILE, req),
  renameFile: (req) => ipcRenderer.invoke(IPC_CHANNELS.FS_RENAME_FILE, req),
  onIncomingContext: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: IncomingContextPayload) =>
      listener(data);
    ipcRenderer.on(IPC_CHANNELS.INCOMING_CONTEXT, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.INCOMING_CONTEXT, handler);
  },
  onMergeProgress: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, percent: number) => listener(percent);
    ipcRenderer.on(IPC_CHANNELS.PDF_MERGE_PROGRESS, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.PDF_MERGE_PROGRESS, handler);
  },
  runPdfTool: (req) => ipcRenderer.invoke(IPC_CHANNELS.RUN_PDF_TOOL, req),
  probeVideo: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.PROBE_VIDEO, { filePath }),
  extractFrames: (req) => ipcRenderer.invoke(IPC_CHANNELS.EXTRACT_FRAMES, req),
  renameFolder: (currentPath, newName) =>
    ipcRenderer.invoke(IPC_CHANNELS.RENAME_FOLDER, { currentPath, newName }),
  inspectSpreadsheet: (filePath) =>
    ipcRenderer.invoke(IPC_CHANNELS.INSPECT_SPREADSHEET, { filePath }),
  listPresets: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_PRESETS),
  savePreset: (preset) => ipcRenderer.invoke(IPC_CHANNELS.SAVE_PRESET, preset),
  deletePreset: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_PRESET, { id }),
  listWatchRules: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_WATCH_RULES),
  upsertWatchRule: (rule) => ipcRenderer.invoke(IPC_CHANNELS.UPSERT_WATCH_RULE, rule),
  deleteWatchRule: (id) => ipcRenderer.invoke(IPC_CHANNELS.DELETE_WATCH_RULE, { id }),
  listComponents: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_COMPONENTS),
  downloadComponent: (componentId) =>
    ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_COMPONENT, { componentId }),
  importComponent: (componentId, manualPath) =>
    ipcRenderer.invoke(IPC_CHANNELS.IMPORT_COMPONENT, { componentId, manualPath }),
  getUpdateState: () => ipcRenderer.invoke(IPC_CHANNELS.GET_UPDATE_STATE),
  checkUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.CHECK_UPDATES),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.DOWNLOAD_UPDATE),
  installUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.INSTALL_UPDATE),
  onUpdateEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, state: UpdateState) => listener(state);
    ipcRenderer.on(IPC_CHANNELS.UPDATE_EVENT, handler);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.UPDATE_EVENT, handler);
  },
  toggleFloating: () => ipcRenderer.invoke(IPC_CHANNELS.TOGGLE_FLOATING),
  setContextMenu: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.SET_CONTEXT_MENU, enabled),
};

contextBridge.exposeInMainWorld('converterApi', api);
