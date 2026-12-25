# RSVP Reader

Give it a link and it fetches the article. Give it text and it reads that. Either way the words
come to you one flash at a time, at **one column that never moves**.

Live: <https://speedreader-app.vercel.app>

Most speed readers make you choose. Paste-only tools chunk properly; URL-capable ones flash a single
word at a time. This does both — and then fixes the thing that actually makes people quit RSVP:
blink once and the thread is gone, with no cheap way back.

---

## What it does

**A fixed anchor.** The letter nearest the middle of each group is held at the centre of the gate and
**does not move between flashes**. `.pre` and `.post` are absolutely positioned against the pivot
glyph, so the pivot's box is a function of `--anchor` and the font metrics only. Two hairlines mark
the column, at the same `left` as the flash, so they cannot disagree with it.

**Peek — `↓`, or long-press.** Pause and see the current paragraph as ordinary prose with the words
you are on highlighted in the anchor colour. Press again and you carry on from the same word. This
is the reversibility the format normally lacks.

**Stream, Flash or text.** Stream (the default) keeps the line attached to the fixed letter: read
words trail off to the left in one colour, unread ones wait on the right in another. Flash shows only the current
words. `m` switches. Under reduced motion Flash is the default and Stream jumps instead of sliding.

**Files.** Open or drop an EPUB, text, Markdown or HTML file. It is parsed in the browser
(`public/js/files.js`, no library) and never uploaded. PDFs are not supported.

**Saved lines.** `s` keeps the current sentence. Saved lines are listed under Contents and on the
finish screen, and copy out as Markdown.

**Speed test.** Starts at 200 wpm and climbs 25 every four seconds until you stop it, then sets your
speed to 85% of where you stopped. **Ease in** opens at 60% of your speed and reaches it over 30s.

**Structure survives.** The extractor walks Readability's cleaned DOM instead of flattening it, so
headings, list items, quotes and code blocks come through as typed blocks. Headings are displayed
*statically* for 900ms and never flashed. **Code blocks are never flashed at all** — they appear as
a `code block · 14 lines` card you can peek at, and they are listed under "Skipped" at the end.
Sections drive the segmented progress rail and the recap.

**A finished state.** Elapsed time, effective wpm, and an *extractive* recap — the first sentence of
each section, verbatim. No model, no network.

**A library.** Everything you start shows up on the idle screen with the section you reached and how
much is left. Position is per-canonical-URL, restored on reload, and survives a resize.
The documents themselves are kept in IndexedDB (the 40 most recent), so a book or pasted text
reopens without the file.

### Reading behaviour

| | |
|---|---|
| Words per flash | 1–4, default 2. A *target*: the chunker will close short at a sentence end and pull one word extra rather than strand "the" alone. |
| Speed | 100–1000 wpm, in steps of 25 |
| Chunking | Clause-aware. Never spans a sentence, paragraph or heading. Prefers to close at `, ; : —`. Hard cap on rendered **character width**, so 360px never scrolls sideways. |
| Timing | Sentence ends ×2.0, clause marks ×1.4, long words scale up, 0.9× wind-down over the last tenth of a section, a silent extra breath every 90s |
| Between flashes | No blank frame inside a sentence. A 250ms blank and a faint `·` at paragraph boundaries only. |
| Rewind on resume | Back 5 words after a 3s pause, back to the start of the sentence after 60s |
| Chrome | Everything except the flash, the hairlines and the progress rail fades out 1.5s into playback, and returns instantly on any input |

### Keyboard

| Key | |
|---|---|
| `space` | play / pause |
| `↓` | peek (again to resume) |
| `←` `→` | ∓ 1 sentence (`shift` for paragraphs) |
| `↑` / `shift`+`↓` | wpm ± 25 |
| `[` `]` | words per flash − / + |
| `m` | Flash / Stream |
| `s` | save the sentence |
| `c` | contents and saved lines |
| `?` | all keys |
| `Esc` | back to the library |

`?url=…` loads straight into the reader, and the bookmarklet on the idle screen sends you the page
you are on. Tap anywhere on the stage to play/pause; long-press to peek; swipe for ± a sentence.
`Read as text` renders the whole document as semantic HTML — that is the accessible rendering, not a
fallback. Playback auto-pauses when the tab is hidden.

---

## Two pages, one nav

    /            the reader
    /wordglide   the extension's product page

A sticky bar switches between them, and it carries `.topbar` as well as `.nav`
deliberately: §4 of the stylesheet already hides `.topbar` in every reading state, and the bar has
to obey that. The reader's whole direction is that the chrome leaves once words are moving — a nav
that stayed would be the one thing on screen contradicting it. `test/wordglide.mjs` asserts the bar
is present on both pages, marks exactly one as current, and keeps that class.

`/wordglide` does not reimplement the demonstration: `glide-demo.js` runs on the extension's own
numbers, read out of `core.ts` and `guide.ts`, and `theme.js` is the session control it shares with
the reader. `/read` existed for a day while the home page was briefly a two-product chooser; it
redirects to `/`, and the test fails if that redirect is removed.

## WordGlide — `/wordglide`

The site hosts a second product: [WordGlide](https://github.com/6D-pixel/wordglide), a browser
extension that solves the same problem from the opposite end.

RSVP Reader takes the article **out** of its page and holds it at one column that never moves.
WordGlide leaves the page completely alone and moves a guide — a cursor, a highlight or an
outline — through the words where they already sit. One keeps your eye still and moves the words;
the other keeps the words still and moves your eye. The page's job is to make that distinction
obvious and then say which one you want:

|  | RSVP Reader | WordGlide |
|---|---|---|
| Where you read | here | the page you are already on |
| What moves | the words | your eye |
| The page | extracted — nav, ads, images stripped | untouched |
| Speed | 100–1000 wpm | 60–1000 wpm |
| Best for | a long document you only want to read | a page you also need to *use* |

Its page is a product page, not an essay: the name, the sentence and the button, with the live
demo beside them; the detail is a grid of eight short features, and the Chrome Web Store
button links to the published listing. Both copies of that button must agree; the test fails if
only one of them is a real link.

It is a static document, not a second app: no state machine, no router, a small module for the
theme control and one for the demonstration. The demonstration is the reader's hero turned inside out —
same serif, same real words-per-minute clock, opposite motion — and it is driven by the
extension's own numbers, read out of `wordglide/src/core.ts` and `src/guide.ts` rather than
invented for the web page. If those ever drift, `public/js/wordglide.js` is the copy that is wrong.

The site has its own palette (DESIGN.md §11). The extension's green appears only where the extension
itself is being shown: `--glide` and `--glide-fill` are copies of the values in `core.ts`, `theme.ts`
and `guide.ts`. `test/wordglide.mjs` fails if the guide is ever painted in `--signal`.

The demonstration runs the extension's **dot** rather than its default hand, in `palette.red`, with
the fading trail from `guide.ts` behind it — 12/32 of the cursor size, 30% opacity, 180ms, sixteen
alive at most, cleared at a line return. The hand is what the extension opens on; the dot is the
shape that shows the motion.

---

## Layout

    api/extract.js       serverless function: fetch → Readability → typed blocks
    public/index.html    /            the reader: markup for all six states
    public/wordglide.html  /wordglide   the extension's product page
    public/style.css     tokens, the gate, the anchor, both themes, §12 nav + product page
    public/js/main.js    entry point for the reader
    public/app.js        state machine, engine, render, storage
    public/js/tokenize.js  blocks + clause-aware chunker — DOM-free, so it is testable
    public/js/wordglide.js  controls around the guide demonstration
    public/js/glide-demo.js the guide itself, on the extension's own timings
    public/js/theme.js      the session theme control, shared by both pages
    public/js/cursor.js     both pages' pointer: the guide dot, borrowed for the mouse
    test/                tokenize · boot · wordglide (offline) · pinning · smoke (network)

Zero framework, no build step, no bundler: native ES modules served as static files, plus one
serverless function. Vercel zero-config — `public/` is static, `api/` is functions. **The page makes
no external network requests at runtime** — no CDN, no analytics; the only fetch is to our own
`/api/extract`. IBM Plex is self-hosted from `public/fonts/` (latin subsets, four files, 103 KB), so
the type is a real choice rather than whatever the platform happens to ship, without giving a font
CDN a request log. That needs `font-src 'self'` in the CSP: `default-src 'none'` blocks a
same-origin font too.

## Running it

    npm install
    npm run dev          # vercel dev, http://localhost:3000
    npm run dev:local    # the same without a Vercel login, http://localhost:4174
    npm test             # every suite (smoke needs a connection)
    npm run test:offline # tokenize + boot only

- `test/tokenize.mjs` — chunker invariants over three fixture shapes × 4 targets × 5 width budgets:
  word sequence rejoins exactly, `startWord` is monotonic, no chunk exceeds its width budget or
  `CHUNK_MAX`, no chunk spans a sentence boundary.
- `test/files.mjs` — EPUB, Markdown, HTML and hard-wrapped text into blocks, and the error copy.
- `test/seo.mjs` — titles, canonicals, sitemap, robots, structured data, links, and the depth guard.
- `test/physics.mjs` — the rigid-body engine: blocks settle, stack, stay in the room and do not sink.
- `test/boot.mjs` — loads the real `index.html` into a linkedom DOM and drives app.js through every
  state: load, play, pause, peek and back, seek, read-as-text, finish, read again, escape to idle.
- `test/wordglide.mjs` — the product page and the nav on both pages, plus the three invariants the
  product page lives or dies by: the demo never writes into its own prose; the Chrome Web Store
  button is never a link that goes nowhere, and its two copies must agree; and the theme control
  edits one field of the shared `rsvp:prefs` rather than replacing the object and wiping your
  speed. It also holds the bar's hiding rule and the `/read` redirect.
- `test/smoke.mjs` — the extractor and every SSRF guard below.

## Security

`api/extract.js` fetches arbitrary user-supplied URLs, so it is an SSRF surface. Four things have
to hold. `test/smoke.mjs` and `test/pinning.mjs` assert all four.

1. **The submitted host** must not name a loopback, link-local, private or reserved address — *in
   any form a resolver accepts*. Dotted quad, but also decimal (`2130706433`), octal
   (`0177.0.0.1`), hex (`0x7f000001`), the 1/2/3-part shorthands, and IPv6 including `::1`,
   `fe80::/10`, `fc00::/7`, IPv4-mapped `::ffff:169.254.169.254`, NAT64 `64:ff9b::/96` and 6to4
   `2002::/16` — the last two embed an IPv4 address in their low bits. A host that is numeric but
   not a valid address is rejected as invalid rather than waved through.
2. **The resolved address** must not be private either. Every address `dns.lookup` returns is
   checked — a name answering with both a public and a private address is an attack, not a
   multi-homed host.
3. **The address we validated is the address we dial.** This is the load-bearing one. Validating a
   hostname and then handing that *hostname* to an HTTP client is a time-of-check/time-of-use hole:
   the client resolves it a second time, and an attacker-controlled zone with a low TTL can answer
   differently on the second lookup. So we resolve once, check what came back, and connect to that
   IP literal — carrying the original `Host` header and TLS SNI, so certificate validation is
   unaffected. There is no second resolution to race.

   This also removes any dependence on our IPv4 parser agreeing with the platform resolver, and it
   did not always agree: glibc reads `010.0.0.1` as octal `8.0.0.1`, macOS reads it as decimal
   `10.0.0.1` — an RFC1918 address. Now that we dial what we parsed, a disagreement can only ever
   be more conservative, never a bypass.
4. **Every redirect hop** must satisfy 1–3 again. Redirects are followed by hand, max 5 — letting
   the client follow them would put a single `302 → 169.254.169.254` straight through a guard that
   only ever looked at the URL you typed.

Non-http(s) schemes are rejected. Responses are capped at 5 MB, DOM depth at 400, and the whole
request at 8s — under the platform's 10s function ceiling, so a timeout produces our own 502 rather
than a platform kill. DNS sits inside that budget (`dns.lookup` is a threadpool call and ignores
`AbortSignal`, so it is raced explicitly). Declared charsets are honoured when Node can decode them.

The depth cap is what stops a CPU-exhaustion DoS: a 0.6 MB body of 60k nested `<div>`s — a ninth of
the size cap — costs roughly 38 seconds in the parser, enough to pin a single-concurrency
deployment. Depth is checked against the raw string first, which costs milliseconds.

Rate limiting is a per-IP sliding window, 20 requests per minute, in the function itself.

**Known limitations:**

- **The rate limit is per instance.** Serverless instances are ephemeral and scale out, so a
  distributed attacker gets one window per live instance. It stops casual abuse and scripted
  hammering, not a botnet. A WAF rule or an external counter is the real fix.
- **The endpoint is still an unauthenticated proxy.** Anyone can drive outbound fetches from the
  deployment's IP, within the rate limit. `s-maxage` does *not* help: Vercel overrides it with
  `public, max-age=0, must-revalidate`, so these responses are never CDN-cached.
- **The User-Agent identifies this tool and its repository**, so targets can recognise and block it.
  No credentials or cookies are ever sent.
- **Security headers cover the static app** via `vercel.json`, not the API response. Article text
  reaches the DOM only through `textContent`/`createTextNode`; the headers are defence-in-depth
  against a future regression, not the primary control.

## Being found

- `robots.txt` blocks nobody, AI crawlers included. `llms.txt` tells programs how to use the site.
- `/?url=<article>` opens an article and `/#text=<passage>` opens a passage; the text stays in the browser.
- `GET /api/extract?url=<article>` returns clean text as JSON. It is rate-limited and marked `noindex`.
- `/rsvp-reading` and `/reading-time` are the two guide pages (`guide.css`, `js/guide.js`).
- After a deploy that changes content: update `lastmod` in `sitemap.xml`, then `npm run indexnow`.
  Google does not take part in IndexNow; submit the sitemap in Search Console.

## Licence

The code is [MIT](LICENSE). The fonts in `public/fonts` are under the SIL Open Font License (see the
`OFL-*.txt` files beside them). The texts in `public/shelf` are in the public domain in the US.
