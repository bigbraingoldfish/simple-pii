// Theme preference: light, dark, or match the computer. No side effects at import time.
export const THEME_KEY = 'simple-pii:theme';

let currentPreference = 'system';

export function readThemePreference() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === 'light' || v === 'dark' || v === 'system' ? v : null;
  } catch {
    return null;
  }
}

export function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  try {
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function getThemePreference() {
  return currentPreference;
}

export function applyThemePreference() {
  const stored = readThemePreference();
  currentPreference = stored || 'system';
  document.documentElement.dataset.theme = resolveTheme(currentPreference);
  return currentPreference;
}

export function setThemePreference(pref) {
  if (pref !== 'light' && pref !== 'dark' && pref !== 'system') return;
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* storage unavailable: choice still applies to this tab */
  }
  currentPreference = pref;
  document.documentElement.dataset.theme = resolveTheme(pref);
}

export function initTheme() {
  applyThemePreference();
  try {
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (currentPreference === 'system') {
        document.documentElement.dataset.theme = resolveTheme('system');
      }
    });
  } catch {
    /* matchMedia unavailable: fixed theme */
  }
}
