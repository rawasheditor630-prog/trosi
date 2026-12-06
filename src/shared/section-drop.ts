export interface SectionDrop<S extends string = string> {
  section: S;
  paths: string[];
  nonce: number;
}

/**
 * Pure state transitions for drag-and-drop routing: a dropped set of paths
 * is queued for one specific section with a monotonically increasing nonce
 * so the owning view can consume it exactly once. Kept free of DOM/Electron
 * references so it can be unit-tested in the node project.
 */
export function createSectionDrop<S extends string>(
  current: SectionDrop<S> | null,
  section: S,
  paths: string[]
): SectionDrop<S> {
  return { section, paths, nonce: (current?.nonce ?? 0) + 1 };
}

export function clearSectionDropState<S extends string>(
  current: SectionDrop<S> | null,
  nonce: number
): SectionDrop<S> | null {
  return current?.nonce === nonce ? null : current;
}
