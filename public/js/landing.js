/* The home page: the theme control, and the two demonstrations running side
   by side. It has no state machine and no engine of its own — both demos are
   the shared modules, so the front page cannot drift from the products it is
   advertising. */

import { wireTheme } from './theme.js';
import { mountFlash } from './flash-demo.js';
import { mountGlide } from './glide-demo.js';

/* The reader used to live here, so /?url=… is still out there in bookmarklets
   people dragged to their bar months ago and in links they sent each other.
   vercel.json redirects those server-side; this is the belt to that braces,
   and it costs three lines. */
const params = new URLSearchParams(location.search);
if (params.has('url')) {
  location.replace('/read' + location.search + location.hash);
} else {
  wireTheme(document.getElementById('themeToggle'));

  const flashStage = document.getElementById('flashStage');
  if (flashStage) {
    mountFlash(flashStage, {
      text: 'One column held still while the whole article moves past it.',
      chunk: 2,
      wpm: 350,
    });
  }

  const glideStage = document.getElementById('glideStage');
  if (glideStage) mountGlide(glideStage, { wpm: 250, cursorSize: 20 });
}
