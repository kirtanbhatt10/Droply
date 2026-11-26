import { beforeEach, describe, expect, it } from 'vitest';
import { applyTheme, resolveTheme } from '../hooks/useTheme';
import { DEFAULT_SETTINGS, SETTINGS_STORAGE_KEY, parseSettings, useSettings } from './settings';

describe('settings', () => {
  beforeEach(() => useSettings.getState().reset());

  it('persists updates to localStorage', () => {
    useSettings.getState().update({ theme: 'dark', accent: 'plum' });
    expect(JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY)!)).toMatchObject({
      theme: 'dark',
      accent: 'plum',
    });
    expect(useSettings.getState().theme).toBe('dark');
  });

  it('rejects tampered or out-of-range stored values', () => {
    const parsed = parseSettings({
      theme: 'neon',
      accent: '<script>',
      roomTtlSeconds: 5,
      maxParticipants: 999,
      chunkKiB: 1e9,
      deviceLabel: 'x'.repeat(500),
      historyEnabled: 'yes',
    });
    expect(parsed.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(parsed.accent).toBe(DEFAULT_SETTINGS.accent);
    expect(parsed.roomTtlSeconds).toBe(60);
    expect(parsed.maxParticipants).toBe(10);
    expect(parsed.chunkKiB).toBe(256);
    expect(parsed.deviceLabel).toHaveLength(48);
    expect(parsed.historyEnabled).toBe(true);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('theme', () => {
  it('resolves the system preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('applies the theme class and accent attribute to <html>', () => {
    applyTheme('dark', 'lagoon');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.accent).toBe('lagoon');
    applyTheme('light', 'ultramarine');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });
});
