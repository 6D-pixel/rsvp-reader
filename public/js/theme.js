/* The session theme control, shared by every page that is not the reader.

   app.js owns 'rsvp:prefs' and keeps wpm, chunk and theme in it. These pages
   read it, change the one field and write it back: replacing the object would
   silently reset the speed the reader was left on, which is a bug you would
   only notice two pages later. */

const PREFS_KEY = 'rsvp:prefs';

export function readPrefs() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PREFS_KEY) || '');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function prefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function applyTheme(theme, toggle) {
  document.documentElement.dataset.theme = theme || '';
  const dark = theme ? theme === 'dark' : prefersDark();
  if (toggle) toggle.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}

export function wireTheme(toggle) {
  applyTheme(readPrefs().theme, toggle);
  if (!toggle) return;
  toggle.addEventListener('click', () => {
    const prefs = readPrefs();
    const dark = prefs.theme ? prefs.theme === 'dark' : prefersDark();
    prefs.theme = dark ? 'light' : 'dark';
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      /* quota, private mode, disabled storage — never fatal */
    }
    applyTheme(prefs.theme, toggle);
  });
}
