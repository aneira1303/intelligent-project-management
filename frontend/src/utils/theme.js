/** Light, dark, or the same as the computer. The choice stays in this browser. */
const KEY = 'ipm-theme';
const system = window.matchMedia?.('(prefers-color-scheme: dark)');
export const getTheme = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
export function applyTheme(choice = getTheme()) {
  document.documentElement.dataset.theme = choice === 'auto' ? (system?.matches ? 'dark' : 'light') : choice;
}
export function setTheme(choice) {
  try { localStorage.setItem(KEY, choice); } catch { /* Storage is off, so the choice lasts until the page closes. */ }
  applyTheme(choice);
}
system?.addEventListener('change', () => applyTheme());
