import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PlaywrightSessionManager } from './session-manager.js';
import { PROVIDER_CONFIGS } from './providers.js';

describe('PROVIDER_CONFIGS', () => {
  it('có đủ 3 provider', () => {
    expect(Object.keys(PROVIDER_CONFIGS).sort()).toEqual(['elevenlabs', 'google', 'kling']);
  });

  it('mỗi provider có loginUrl https', () => {
    for (const cfg of Object.values(PROVIDER_CONFIGS)) {
      expect(cfg.loginUrl.startsWith('https://')).toBe(true);
    }
  });
});

describe('PlaywrightSessionManager (offline checks, không launch browser)', () => {
  it('getProfilePath trả đường dẫn theo provider', () => {
    const base = mkdtempSync(join(tmpdir(), 'tv-test-'));
    const sm = new PlaywrightSessionManager({ profileBasePath: base });
    expect(sm.getProfilePath('google')).toBe(join(base, 'google'));
    expect(sm.getProfilePath('kling')).toBe(join(base, 'kling'));
    expect(sm.getProfilePath('elevenlabs')).toBe(join(base, 'elevenlabs'));
  });

  it('isLoggedIn trả false khi profile dir chưa tồn tại', async () => {
    const base = mkdtempSync(join(tmpdir(), 'tv-test-'));
    const sm = new PlaywrightSessionManager({ profileBasePath: base });
    // Provider chưa từng login → false
    expect(await sm.isLoggedIn('google')).toBe(false);
  });
});
