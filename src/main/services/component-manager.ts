import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import type { ComponentStatus, OptionalComponentId } from '@shared/types';
import { verifyFfmpegLgpl } from '@shared/ffmpeg-process';

interface ComponentCatalogEntry {
  id: OptionalComponentId;
  license: string;
  sizeMbEstimate: number;
  sourceUrl: string;
  downloadUrl: string;
  expectedFileName: string;
}

const COMPONENT_CATALOG: Record<OptionalComponentId, ComponentCatalogEntry> = {
  ffmpeg: {
    id: 'ffmpeg',
    license: 'LGPL-2.1 / LGPL-3.0 (no GPL, no nonfree)',
    sizeMbEstimate: 95,
    sourceUrl: 'https://github.com/BtbN/FFmpeg-Builds',
    downloadUrl:
      'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip',
    expectedFileName: process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
  },
  birefnet: {
    id: 'birefnet',
    license: 'MIT (ZhengPeng7/BiRefNet_lite)',
    sizeMbEstimate: 175,
    sourceUrl: 'https://huggingface.co/onnx-community/BiRefNet_lite',
    downloadUrl:
      'https://huggingface.co/onnx-community/BiRefNet_lite/resolve/main/onnx/model.onnx',
    expectedFileName: 'birefnet-lite.onnx',
  },
  libreoffice: {
    id: 'libreoffice',
    license: 'MPL-2.0 (External optional installation)',
    sizeMbEstimate: 350,
    sourceUrl: 'https://www.libreoffice.org/',
    downloadUrl: '',
    expectedFileName: process.platform === 'win32' ? 'soffice.exe' : 'soffice',
  },
  tesseract: {
    id: 'tesseract',
    license: 'Apache-2.0 (UB-Mannheim Windows build)',
    sizeMbEstimate: 175,
    sourceUrl: 'https://github.com/UB-Mannheim/tesseract',
    downloadUrl: '',
    expectedFileName: process.platform === 'win32' ? 'tesseract.exe' : 'tesseract',
  },
};

export function resolveBundledComponentsDir(): string {
  if (app?.isPackaged) {
    return path.join(process.resourcesPath, 'components');
  }
  if (typeof app?.getAppPath === 'function') {
    return path.join(app.getAppPath(), 'resources', 'components');
  }
  return path.join(process.cwd(), 'resources', 'components');
}

export class ComponentManagerService {
  private readonly componentsDir: string;
  private readonly bundledDir: string;
  private readonly customPaths = new Map<OptionalComponentId, string>();
  private readonly activeDownloads = new Map<OptionalComponentId, number>();

  constructor(
    userDataDir: string,
    bundledDir: string = resolveBundledComponentsDir()
  ) {
    this.componentsDir = path.join(userDataDir, 'components');
    this.bundledDir = bundledDir;
  }

  private getRegistryFile(): string {
    return path.join(this.componentsDir, 'components-manifest.json');
  }

  async load(): Promise<void> {
    try {
      const raw = await fsp.readFile(this.getRegistryFile(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<Record<OptionalComponentId, string>>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v) this.customPaths.set(k as OptionalComponentId, v);
      }
    } catch {
      // Fresh installation
    }
  }

  private async persist(): Promise<void> {
    await fsp.mkdir(this.componentsDir, { recursive: true });
    const obj: Record<string, string> = {};
    for (const [k, v] of this.customPaths.entries()) {
      obj[k] = v;
    }
    await fsp.writeFile(this.getRegistryFile(), JSON.stringify(obj, null, 2), 'utf8');
  }

  private detectSystemBinary(id: OptionalComponentId): string | null {
    const candidates: string[] = [];
    // Bundled inside the installer (resources/components) takes precedence
    // so the app works fully offline without any runtime download.
    if (id === 'ffmpeg') {
      candidates.push(
        path.join(this.bundledDir, 'ffmpeg', COMPONENT_CATALOG.ffmpeg.expectedFileName)
      );
    } else if (id === 'birefnet') {
      candidates.push(
        path.join(this.bundledDir, 'birefnet', COMPONENT_CATALOG.birefnet.expectedFileName)
      );
    } else if (id === 'tesseract') {
      candidates.push(path.join(this.bundledDir, 'tesseract', COMPONENT_CATALOG.tesseract.expectedFileName));
    } else if (id === 'libreoffice' && process.platform === 'win32') {
      candidates.push(path.join(this.bundledDir, 'libreoffice', 'program', 'soffice.exe'));
    } else if (id === 'libreoffice') {
      candidates.push(path.join(this.bundledDir, 'libreoffice', 'program', 'soffice'));
    }
    if (id === 'libreoffice') {
      if (process.platform === 'win32') {
        candidates.push(
          'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
          'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
        );
      } else {
        candidates.push('/usr/bin/soffice', '/usr/bin/libreoffice');
      }
    } else if (id === 'ffmpeg') {
      const localBin = path.join(this.componentsDir, 'ffmpeg', COMPONENT_CATALOG.ffmpeg.expectedFileName);
      candidates.push(localBin);
    } else if (id === 'birefnet') {
      candidates.push(path.join(this.componentsDir, 'birefnet', COMPONENT_CATALOG.birefnet.expectedFileName));
    } else if (id === 'tesseract') {
      candidates.push(
        'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
        path.join(this.componentsDir, 'tesseract', COMPONENT_CATALOG.tesseract.expectedFileName)
      );
    }

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  resolveComponentPath(id: OptionalComponentId): string | null {
    const custom = this.customPaths.get(id);
    if (custom && fs.existsSync(custom)) return custom;
    return this.detectSystemBinary(id);
  }

  async listStatuses(): Promise<ComponentStatus[]> {
    return (Object.keys(COMPONENT_CATALOG) as OptionalComponentId[]).map((id) => {
      const entry = COMPONENT_CATALOG[id];
      const resolved = this.resolveComponentPath(id);
      const progress = this.activeDownloads.get(id);
      return {
        id,
        installed: Boolean(resolved),
        path: resolved ?? undefined,
        license: entry.license,
        sizeMbEstimate: entry.sizeMbEstimate,
        sourceUrl: entry.sourceUrl,
        downloading: progress !== undefined,
        progressPercent: progress,
      };
    });
  }

  /**
   * Allows importing an offline local binary or ONNX model file manually,
   * validating LGPL compliance for FFmpeg before accepting it.
   */
  async importManualComponent(id: OptionalComponentId, manualPath: string): Promise<ComponentStatus> {
    if (!fs.existsSync(manualPath)) {
      throw new Error(`Selected component file does not exist: ${manualPath}`);
    }

    if (id === 'ffmpeg') {
      const check = await verifyFfmpegLgpl(manualPath);
      if (!check.ok) {
        throw new Error('FFMPEG_LICENSE_VIOLATION: Only LGPL-only FFmpeg builds are permitted.');
      }
    }

    if (id === 'birefnet' && !manualPath.toLowerCase().endsWith('.onnx')) {
      throw new Error('Expected a valid BiRefNet lite .onnx model file.');
    }

    this.customPaths.set(id, manualPath);
    await this.persist();
    const statuses = await this.listStatuses();
    const match = statuses.find((s) => s.id === id);
    if (!match) throw new Error(`Unknown component: ${id}`);
    return match;
  }

  /**
   * Downloads an optional heavy component ONLY when explicitly requested by the user.
   */
  async downloadComponent(
    id: OptionalComponentId,
    onProgress?: (percent: number) => void
  ): Promise<ComponentStatus> {
    const entry = COMPONENT_CATALOG[id];
    if (!entry.downloadUrl) {
      throw new Error(`Component ${id} must be installed manually or located on disk.`);
    }

    const targetDir = path.join(this.componentsDir, id);
    await fsp.mkdir(targetDir, { recursive: true });
    const downloadFile = path.join(
      targetDir,
      id === 'ffmpeg' ? 'ffmpeg-lgpl.zip' : entry.expectedFileName
    );
    const tempFile = `${downloadFile}.download`;

    this.activeDownloads.set(id, 0);
    try {
      const response = await fetch(entry.downloadUrl);
      if (!response.ok || !response.body) {
        throw new Error(`Download failed with status ${response.status}`);
      }

      const totalBytes = Number(response.headers.get('content-length') ?? 0);
      let received = 0;
      const hash = crypto.createHash('sha256');
      const out = fs.createWriteStream(tempFile);
      const reader = response.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          hash.update(value);
          out.write(Buffer.from(value));
          if (totalBytes > 0) {
            const pct = Math.min(99, Math.round((received / totalBytes) * 100));
            this.activeDownloads.set(id, pct);
            onProgress?.(pct);
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        out.on('finish', resolve);
        out.on('error', reject);
        out.end();
      });

      await fsp.rename(tempFile, downloadFile);
      const sha256 = hash.digest('hex');
      await fsp.writeFile(
        path.join(targetDir, 'LICENSE_AND_SOURCE.txt'),
        `Component: ${id}\nLicense: ${entry.license}\nSource: ${entry.sourceUrl}\nDownload: ${entry.downloadUrl}\nSHA-256: ${sha256}\n`,
        'utf8'
      );

      if (id === 'birefnet') {
        this.customPaths.set('birefnet', downloadFile);
        await this.persist();
      }
      this.activeDownloads.set(id, 100);
      onProgress?.(100);
    } catch (err) {
      await fsp.rm(tempFile, { force: true });
      throw err;
    } finally {
      this.activeDownloads.delete(id);
    }

    const statuses = await this.listStatuses();
    const match = statuses.find((s) => s.id === id);
    if (!match) throw new Error(`Unknown component: ${id}`);
    return match;
  }
}
