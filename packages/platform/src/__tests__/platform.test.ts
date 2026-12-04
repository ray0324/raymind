import { describe, expect, it } from 'vitest';
import { createWebPlatformHost } from '../index';

describe('@mindmap/platform', () => {
  it('createWebPlatformHost exposes web capabilities, preferences, and clipboard fallback', async () => {
    const host = createWebPlatformHost();
    expect(host.capabilities.kind).toBe('web');
    expect(host.capabilities.supportsNativeFileSave).toBe(false);
    expect(host.capabilities.hasNativeMenuBar).toBe(false);
    expect(host.capabilities.titleBarInsetLeft).toBe(0);

    host.setPreference('test-theme', 'minimal-elegant');
    expect(host.getPreference('test-theme')).toBe('minimal-elegant');

    await host.clipboard.writeText('- Root\n  - Child');
    expect(await host.clipboard.readText()).toBe('- Root\n  - Child');
  });
});
