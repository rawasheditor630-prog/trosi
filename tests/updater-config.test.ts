import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isGithubUpdateConfigured, loadUpdateConfig } from '../src/main/services/updater';

describe('update source configuration', () => {
  it('treats the YOUR_GITHUB_USERNAME placeholder as not configured', () => {
    expect(
      isGithubUpdateConfigured({ provider: 'github', owner: 'YOUR_GITHUB_USERNAME', repo: 'trosi' })
    ).toBe(false);
    expect(
      isGithubUpdateConfigured({ provider: 'github', owner: 'someone', repo: 'trosi' })
    ).toBe(true);
    expect(isGithubUpdateConfigured({ provider: 'github', owner: 'someone', repo: '' })).toBe(
      false
    );
  });

  it('falls back to the trosi placeholders when the config file is missing', () => {
    const cfg = loadUpdateConfig(path.join(import.meta.dirname, 'does-not-exist.json'));
    expect(cfg.repo).toBe('trosi');
    expect(isGithubUpdateConfigured(cfg)).toBe(false);
  });
});
