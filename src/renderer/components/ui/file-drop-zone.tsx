import { useState, type DragEvent, type ReactNode } from 'react';
import { Upload } from 'lucide-react';

export function extractDroppedPaths(event: DragEvent): string[] {
  const files = Array.from(event.dataTransfer?.files ?? []);
  const api = window.converterApi;
  const paths: string[] = [];
  for (const file of files) {
    if (api) {
      const p = api.getPathForFile(file);
      if (p) paths.push(p);
    } else if (file.name) {
      paths.push(file.name);
    }
  }
  return paths;
}

export function WindowDropOverlay({
  onDropPaths,
  label,
  children,
}: {
  onDropPaths: (paths: string[]) => void;
  label: string;
  children: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    if (!dragging) setDragging(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const paths = extractDroppedPaths(e);
    if (paths.length > 0) {
      onDropPaths(paths);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full w-full"
    >
      {children}
      {dragging ? (
        <div
          aria-live="polite"
          className="fixed inset-4 z-50 rounded-[var(--radius-panel)] border-2 border-dashed border-[var(--color-accent)] bg-[var(--color-surface)] flex flex-col items-center justify-center gap-3 pointer-events-none"
        >
          <Upload className="w-7 h-7 text-[var(--color-accent)]" />
          <p className="text-[16px] font-semibold text-[var(--color-text)]">{label}</p>
        </div>
      ) : null}
    </div>
  );
}
