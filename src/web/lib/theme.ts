import type { Theme } from '../../shared/schemas.ts';

/** Applies a theme now and remembers it for `theme.js`, which runs before the next page draws. */
export function applyTheme(theme: Theme): void {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('theme', theme);
  } catch {
    // Private windows can refuse storage. The theme still applies until the page closes.
  }
}
