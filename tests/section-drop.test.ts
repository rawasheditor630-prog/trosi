import { describe, expect, it } from 'vitest';
import {
  clearSectionDropState,
  createSectionDrop,
  type SectionDrop,
} from '../src/shared/section-drop';

type TestSection = 'convert' | 'background' | 'folder' | 'pdf';

describe('section drop routing transitions', () => {
  it('queues a drop for one section with nonce starting at 1', () => {
    const drop = createSectionDrop<TestSection>(null, 'background', ['C:\\imgs\\a.png']);
    expect(drop.section).toBe('background');
    expect(drop.paths).toEqual(['C:\\imgs\\a.png']);
    expect(drop.nonce).toBe(1);
  });

  it('increments the nonce so each drop is consumed exactly once', () => {
    const first: SectionDrop<TestSection> = createSectionDrop(null, 'folder', ['a']);
    const second = createSectionDrop(first, 'pdf', ['b']);
    expect(second.nonce).toBe(first.nonce + 1);

    // A stale clear from the first drop must not erase the newer one.
    expect(clearSectionDropState(second, first.nonce)).toEqual(second);
    expect(clearSectionDropState(second, second.nonce)).toBeNull();
  });
});
