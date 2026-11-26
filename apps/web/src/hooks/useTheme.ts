import { useEffect } from 'react';
import { useSettings, type ThemePreference } from '../stores/settings';

export function resolveTheme(preference: ThemePreference, prefersDark: boolean): 'light' | 'dark' {
  return preference === 'system' ? (prefersDark ? 'dark' : 'light') : preference;
}

export function applyTheme(theme: 'light' | 'dark', accent: string): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  if (accent === 'ultramarine') delete root.dataset.accent;
  else root.dataset.accent = accent;
  const meta = document.querySelector('meta[name="theme-color"]:not([media])') ?? createThemeMeta();
  meta.setAttribute('content', theme === 'dark' ? '#0D1430' : '#F3F5FB');
}

function createThemeMeta(): Element {
  const meta = document.createElement('meta');
  meta.setAttribute('name', 'theme-color');
  document.head.appendChild(meta);
  return meta;
}

/** Keeps the <html> theme class in sync with settings and the OS preference. */
export function useTheme(): void {
  const theme = useSettings((s) => s.theme);
  const accent = useSettings((s) => s.accent);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => applyTheme(resolveTheme(theme, media?.matches ?? false), accent);
    apply();
    media?.addEventListener?.('change', apply);
    return () => media?.removeEventListener?.('change', apply);
  }, [theme, accent]);
}
