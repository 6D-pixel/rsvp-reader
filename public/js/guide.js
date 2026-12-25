/* The two guide pages: the theme control, and the reading time calculator on
   the one that has it. */
import { wireTheme } from './theme.js';

const $ = (id) => document.getElementById(id);
wireTheme($('themeToggle'));

/** A bare number is a word count; anything else is text to be counted. */
export function countWords(value) {
  const v = value.trim();
  if (/^\d[\d,. ]*$/.test(v)) return parseInt(v.replace(/\D/g, ''), 10);
  return v ? v.split(/\s+/).length : 0;
}

export function formatTime(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
  const m = Math.round(s / 60);
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

const form = $('calc');
if (form) {
  const update = () => {
    const words = countWords($('calcText').value);
    const wpm = Number($('calcWpm').value);
    $('calcWpmOut').textContent = `${wpm} words per minute`;
    $('calcTime').textContent = formatTime((words / wpm) * 60);
    $('calcWords').textContent = `for ${words.toLocaleString('en')} word${words === 1 ? '' : 's'}`;
  };
  form.addEventListener('input', update);
  form.addEventListener('submit', (e) => e.preventDefault());
  update();
}
