import { useEffect, useState } from 'react';
import type { ImagePreviewResult } from '../../../preload/types';

const previewCache = new Map<string, string>();

type PreviewLoader = (req: {
  filePath: string;
  maxDimension?: number;
}) => Promise<ImagePreviewResult>;

function useRemotePreview(
  kind: 'image' | 'video' | 'pdf',
  filePath: string | null | undefined,
  maxDimension: number
): string | null {
  const cacheKey = filePath ? `${kind}:${maxDimension}:${filePath}` : null;
  const [dataUrl, setDataUrl] = useState<string | null>(() =>
    cacheKey ? (previewCache.get(cacheKey) ?? null) : null
  );

  useEffect(() => {
    if (!filePath) return;
    const key = `${kind}:${maxDimension}:${filePath}`;
    const cached = previewCache.get(key);
    if (cached) {
      setDataUrl(cached);
      return;
    }

    const api = window.converterApi;
    const loader: PreviewLoader | undefined =
      kind === 'image'
        ? api?.readImagePreview
        : kind === 'video'
          ? api?.readVideoPreview
          : api?.readPdfPreview;
    if (!loader) return;

    let cancelled = false;
    setDataUrl(null);
    loader({ filePath, maxDimension })
      .then((preview) => {
        if (cancelled) return;
        previewCache.set(key, preview.dataUrl);
        setDataUrl(preview.dataUrl);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [kind, filePath, maxDimension]);

  return dataUrl;
}

/**
 * Loads a resized data-URL preview for a local image through the main
 * process (see `readImagePreview`). Results are cached per path+size for
 * the session so virtualized lists do not re-request the same thumbnail.
 */
export function useImagePreview(
  filePath: string | null | undefined,
  maxDimension = 1024
): string | null {
  return useRemotePreview('image', filePath, maxDimension);
}

/** Midpoint-frame thumbnail for a local video file. */
export function useVideoPreview(
  filePath: string | null | undefined,
  maxDimension = 320
): string | null {
  return useRemotePreview('video', filePath, maxDimension);
}

/** First embedded-image preview for a PDF file. */
export function usePdfPreview(
  filePath: string | null | undefined,
  maxDimension = 320
): string | null {
  return useRemotePreview('pdf', filePath, maxDimension);
}
