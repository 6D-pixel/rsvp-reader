/* The WordGlide page: the theme control, and the controls around the shared
   demonstration. The demo itself lives in glide-demo.js, which the home page
   mounts too — one implementation, so the front page and the product page can
   never disagree about how the product behaves. */

import { wireTheme } from './theme.js';
import { mountGlide, WPM_MIN, WPM_MAX, WPM_STEP, WPM_DEFAULT } from './glide-demo.js';

const $ = (id) => document.getElementById(id);

wireTheme($('themeToggle'));

const page = $('glidePage');
const root = $('glide');

if (page && root) {
  const status = $('glideStatus');
  const glyph = $('glidePlayGlyph');
  const play = $('glidePlay');
  const value = $('glideWpmValue');
  const down = $('glideWpmDown');
  const up = $('glideWpmUp');

  const demo = mountGlide(page, {
    wpm: WPM_DEFAULT,
    // The extension's dot runs 1-30px (core.ts clamps it there when the shape
    // is a dot) against article text at 16px or so. This demo sets its prose
    // at --t-lg to be readable across a room, so the dot is sized to the words
    // it is under rather than to the default the popup happens to open on.
    cursorSize: 14,
    onWord(i, total) {
      if (status) status.textContent = `word ${i + 1} / ${total}`;
    },
    onPlaying(playing) {
      root.dataset.playing = String(playing);
      if (glyph) glyph.textContent = playing ? '❚❚' : '▶';
      if (play) {
        play.setAttribute('aria-label',
          playing ? 'Pause the demonstration' : 'Play the demonstration');
      }
    },
  });

  if (demo) {
    const showWpm = (wpm) => {
      if (value) {
        value.textContent = `${wpm} `;
        const unit = document.createElement('span');
        unit.className = 'stepper__unit';
        unit.textContent = 'wpm';
        value.append(unit);
      }
      if (down) down.disabled = wpm <= WPM_MIN;
      if (up) up.disabled = wpm >= WPM_MAX;
    };
    showWpm(demo.wpm);

    play?.addEventListener('click', () => demo.toggle());
    down?.addEventListener('click', () => showWpm(demo.setWpm(demo.wpm - WPM_STEP)));
    up?.addEventListener('click', () => showWpm(demo.setWpm(demo.wpm + WPM_STEP)));

    root.querySelectorAll('input[name="glideMode"]').forEach((input) => {
      input.addEventListener('change', () => { if (input.checked) demo.setMode(input.value); });
    });

    // Click a word to read from there — the extension's "set start word", and
    // the interaction that only exists because the page is still the page.
    page.addEventListener('click', (e) => {
      const word = e.target.closest?.('.gw');
      if (word) {
        demo.goTo(demo.wordAt(word));
        demo.play();
      } else {
        demo.toggle();
      }
    });

    // Scoped to the demo, so space still scrolls the document everywhere else.
    page.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        demo.toggle();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        demo.step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        demo.step(-1);
      }
    });
  }
}
