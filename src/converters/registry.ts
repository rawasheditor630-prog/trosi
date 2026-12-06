import type { ConverterCapability, ConverterCategory, ConverterManifest } from '@shared/types';
import { rasterImageConverter } from './image/raster-converter';
import { netpbmImageConverter } from './image/netpbm-converter';
import { bmpImageConverter } from './image/bmp-converter';
import { pngToIcoConverter } from './image/ico-converter';
import { svgToImageConverter } from './vector/svg-to-image';
import { imageToSvgConverter } from './vector/image-to-svg';
import { imagesToPdfConverter } from './pdf/images-to-pdf';
import { pdfExtractConverter } from './pdf/pdf-operations';
import { mediaConverter } from './media/media-converter';
import { imagesToVideoConverter } from './media/images-to-video-converter';
import { videosJoinConverter } from './media/videos-join-converter';
import { silenceSplitConverter } from './media/silence-split-converter';
import { videoFramesConverter } from './frames/video-frames-converter';
import { spreadsheetConverter } from './spreadsheet/spreadsheet-converter';
import { docxConverter } from './document/docx-converter';
import { markdownConverter } from './document/markdown-converter';
import { officePdfConverter } from './document/office-pdf-converter';
import { ocrConverter, pdfOcrConverter } from './document/ocr-converter';
import { zipConverter } from './archive/zip-converter';
import { fontConverter } from './font/font-converter';
import { backgroundRemoveConverter } from './background/bg-remove-converter';
import { model3dConverter } from './model3d/model3d-converter';

class ConverterRegistry {
  private readonly manifests = new Map<string, ConverterManifest>();

  register(manifest: ConverterManifest): void {
    if (this.manifests.has(manifest.id)) {
      throw new Error(`Duplicate converter id: ${manifest.id}`);
    }
    this.manifests.set(manifest.id, manifest);
  }

  getById(id: string): ConverterManifest | undefined {
    return this.manifests.get(id);
  }

  listAll(): ConverterManifest[] {
    return Array.from(this.manifests.values());
  }

  listCapabilities(): ConverterCapability[] {
    return this.listAll().map((m) => ({
      id: m.id,
      category: m.category,
      labelKey: m.labelKey,
      inputs: [...m.inputs],
      outputs: [...m.outputs],
      options: m.options.map((opt) => ({ ...opt })),
      concurrencyClass: m.concurrencyClass,
      requiresComponent: m.requiresComponent,
      warningKey: m.warningKey,
    }));
  }

  findConverter(
    inputFormat: string,
    targetFormat: string,
    preferredConverterId?: string
  ): ConverterManifest | undefined {
    const src = inputFormat.toLowerCase();
    const dst = targetFormat.toLowerCase();

    if (preferredConverterId) {
      const explicit = this.manifests.get(preferredConverterId);
      if (
        explicit &&
        (explicit.inputs.includes(src) || explicit.inputs.includes('any')) &&
        explicit.outputs.includes(dst)
      ) {
        return explicit;
      }
    }

    for (const manifest of this.manifests.values()) {
      if (manifest.inputs.includes(src) && manifest.outputs.includes(dst)) {
        return manifest;
      }
    }

    for (const manifest of this.manifests.values()) {
      if (manifest.inputs.includes('any') && manifest.outputs.includes(dst)) {
        return manifest;
      }
    }

    return undefined;
  }

  getSupportedTargetsForFormat(inputFormat: string): string[] {
    const src = inputFormat.toLowerCase();
    const targets = new Set<string>();
    for (const manifest of this.manifests.values()) {
      if (manifest.inputs.includes(src) || manifest.inputs.includes('any')) {
        for (const out of manifest.outputs) {
          if (out === 'extract' && src !== 'zip') continue;
          if (out !== src || manifest.category === 'image' || manifest.category === 'media') {
            targets.add(out);
          }
        }
      }
    }
    return Array.from(targets);
  }

  getCategoryForFormat(inputFormat: string): ConverterCategory | 'unsupported' {
    const src = inputFormat.toLowerCase();
    for (const manifest of this.manifests.values()) {
      if (manifest.inputs.includes(src)) {
        return manifest.category;
      }
    }
    return 'unsupported';
  }
}

export const converterRegistry = new ConverterRegistry();

// Single-line registration for every independent converter module
converterRegistry.register(rasterImageConverter);
converterRegistry.register(bmpImageConverter);
converterRegistry.register(netpbmImageConverter);
converterRegistry.register(pngToIcoConverter);
converterRegistry.register(svgToImageConverter);
converterRegistry.register(imageToSvgConverter);
converterRegistry.register(imagesToPdfConverter);
converterRegistry.register(pdfExtractConverter);
converterRegistry.register(mediaConverter);
converterRegistry.register(imagesToVideoConverter);
converterRegistry.register(videosJoinConverter);
converterRegistry.register(silenceSplitConverter);
converterRegistry.register(videoFramesConverter);
converterRegistry.register(spreadsheetConverter);
converterRegistry.register(docxConverter);
converterRegistry.register(markdownConverter);
converterRegistry.register(officePdfConverter);
converterRegistry.register(ocrConverter);
converterRegistry.register(pdfOcrConverter);
converterRegistry.register(zipConverter);
converterRegistry.register(fontConverter);
converterRegistry.register(backgroundRemoveConverter);
converterRegistry.register(model3dConverter);
