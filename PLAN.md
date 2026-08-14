# RSVP Reader — Product & Architecture Plan (v2)

Status: plan of record. Supersedes ad-hoc decisions in v1.
Audience: one designer, one implementer. Each should be able to work from this without asking questions.

---

## 0. The thesis

v1 shipped the two things accelareader lacks — URL input and multi-word flashes. Those get us
considered. They do not get us used daily.

The reason people try RSVP and quit is not that flashing is bad. It is that **RSVP is
unforgiving**. You blink, you lose the thread, and there is no cheap way back — so you restart, or
you close the tab. Every existing tool treats the flash box as the whole product and leaves the
recovery, the long document, and the aftermath entirely unsolved.

So v2 is built on three pillars, in priority order:

| # | Pillar | One-line test |
|---|--------|---------------|
| 1 | **A fixed anchor** | The eye never moves. The pivot letter sits at one immovable x-coordinate for the entire session. |
| 2 | **Reversibility** | Losing the thread costs 2 seconds, not a restart. One key drops you into the surrounding paragraph as normal text, at the exact word. |
| 3 | **Structure survives** | A 9,000-word BIP arrives as sections, sentences and paragraphs — not as one undifferentiated word stream. It is readable across five sittings. |

Everything below serves one of those three. If a proposed feature serves none of them, it is cut.

**Target user (concrete):** someone reading BIPs, Rust RFCs, protocol specs and long-form technical
posts. 3,000–10,000 words. Dense. Cannot be finished in one sitting. Must be *retained*, not just
passed over. If the product is excellent for that person it is more than good enough for someone
skimming a news article.

---

## 1. The reading experience

### 1.1 What is on screen while playing

Exactly four things:

1. **The flash line.** One chunk of 1–4 words, vertically centred, with the pivot letter at a fixed
   x-position (see §1.3).
2. **Two hairlines**, one directly above and one directly below the pivot letter, 10px tall, at
   `--rule` colour. They mark the anchor column. *They must be at the pivot's actual x, not at 50%.*
3. **A progress rail**, 3px, flush to the bottom edge of the viewport, segmented by section.
4. **Nothing else.**

### 1.2 What is deliberately absent while playing

All of this is present when paused and **fades to `opacity: 0` over 400ms after 1.5s of
uninterrupted playback**:

- the article title and byline
- the word counter and "minutes left"
- the wpm readout and every slider
- all transport buttons
- the top bar and wordmark

Rationale: every visible element is a saccade target competing with the anchor. In RSVP, chrome is
not neutral — it actively costs comprehension. v1 shows all of it, all the time
(`public/index.html:54-83`), which is the second-biggest defect in the reading surface after the
anchor.

Chrome returns instantly (no fade-in delay) on: pointer move, any keypress, touch, or pause.

### 1.3 The fixed anchor — the load-bearing detail

**This is the single most important change in the plan. Implementer: read this twice.**

v1 centres the whole chunk (`public/style.css:180-183` `place-items: center`, and
`public/style.css:201` `white-space: pre`). The consequence is that the highlighted letter lands at a
different x-position on every single flash. The two `.rail` hairlines are pinned at `left: 50%`
(`public/style.css:188`) and therefore point at a spot the pivot almost never occupies. **The rails
currently lie.** The entire premise of ORP — that the eye can hold one fixation because the
recognition point never moves — is not delivered by v1.

Fix — DOM shape:

```html
<div class="stage">
  <span class="rail rail-top"></span>
  <div class="flash">
    <span class="pivot">o<span class="pre">The qu</span><span class="post">ck brown</span></span>
  </div>
  <span class="rail rail-bottom"></span>
</div>
```

`.pre` and `.post` are children of `.pivot` and absolutely positioned against it:

```css
.stage  { position: relative; }
.flash  { position: absolute; left: 38%; top: 50%; transform: translateY(-50%); }
.pivot  { position: relative; display: inline-block; color: var(--focus); }
.pre    { position: absolute; right: 100%; top: 0; white-space: pre; text-align: right; }
.post   { position: absolute; left:  100%; top: 0; white-space: pre; text-align: left;  }
.rail   { position: absolute; left: 38%; width: 1px; height: 10px; background: var(--rule); }
```

Because `.pre`/`.post` are out of flow, the pivot glyph's box never moves regardless of what
surrounds it. The rails share the same `left: 38%`, so they are correct by construction.

- **38%, not 50%.** The natural landing position of a fixation is left of centre. 38% also leaves
  more room on the right, where the tail of a chunk is longer than its head.
- **Long chunks are masked, never shifted.** If `.pre` overflows the left edge, apply
  `mask-image: linear-gradient(to right, transparent, black 2rem)` on the stage. The anchor holds;
  the edges soften. Never re-centre.
- **Pivot selection is per-chunk, not per-word.** v1 anchors on the longest word in the chunk
  (`public/app.js:143-147`), which makes the anchor hop unpredictably between flashes — the exact
  failure the anchor exists to prevent. v2: find the character midpoint of the joined chunk string,
  take the word containing it, and apply the ORP rule inside that word. The pivot then always sits
  near the visual middle of the string, so `.pre` and `.post` stay roughly balanced flash to flash.
- **ORP rule within the chosen word** (keep v1's ladder from `public/app.js:128-134`, it is sound):
  len ≤1 → index 0; ≤5 → 1; ≤9 → 2; else 3.

### 1.4 What happens between flashes

- **Between chunks inside a sentence: nothing.** No blank frame, no fade, no transform. Chunk N is
  replaced by chunk N+1 in a single paint. A blank inter-stimulus interval forces the eye to
  re-acquire the target and is a net comprehension loss. v1 gets this right by accident; keep it.
- **At a sentence boundary:** the punctuation pause (§1.6) only. Still no blank.
- **At a paragraph boundary: a deliberate 250ms blank frame with a single faint `·` at the anchor
  column.** This is the reader's breath. It is also the only structural signal RSVP can carry, and
  it is worth the cost. Paragraph boundaries only — never mid-paragraph.
- **At a section heading:** the heading is displayed *statically*, not flashed, for 900ms, in
  `--ink-soft`, at 0.6× the flash size, wrapped and centred (headings are the one thing you should
  read normally). Then the blank, then the body.

### 1.5 Peek — the reversibility mechanism

Press `↓` (or long-press / tap-and-hold on touch):

- playback pauses
- the flash is replaced in-place by the **current paragraph as ordinary wrapped prose**, 1rem,
  left-aligned, max 34em, with the current chunk's words in `--focus`
- the surrounding paragraph fits without scrolling in the common case; if it doesn't, it scrolls
  with the current word held at 40% viewport height

Press `↓` again, or `space`, or release the long-press: return to the flash **at the same word**,
with the rewind-on-resume rule applied (§3.2).

This one interaction is the difference between "I tried a speed reader once" and "I use this every
day". It converts the fatal failure mode into a two-second recovery. No competitor has it. It is
the highest-value item in this plan and must not be cut for scope.

### 1.6 Timing

Per-chunk duration:

```
base   = (60000 / wpm) * chunk.words.length          // wpm stays honest at any chunk size
long   = longestWordLen > 8 ? 1 + min((len-8)*0.04, 0.40) : 1
punct  = sentence-final     ? 2.00
       : , ; : — final      ? 1.40
       : 1.00
ms     = base * long * punct
```

`base` and `long` are lifted unchanged from `public/app.js:109-114` — that arithmetic is correct
and keeps "wpm" meaning the same thing at 1 word per flash and at 4. Punctuation multipliers are
raised slightly from v1's 1.9/1.35. Punctuation pausing is **always on** (see §2, cut list).

Plus, outside the multiplier chain:
- paragraph boundary: `+250ms` blank
- section heading: `900ms` static display
- micro-break (§3.6): `+700ms` at the next paragraph boundary after 90s of continuous play

### 1.7 Chunking

Fixed-modulus slicing (`public/app.js:90-96`) is wrong and must be replaced. It cuts across sentence
boundaries, orphans a lone word after a full stop, and produces chunks of wildly different visual
width.

**Clause-aware chunker, in priority order:**

1. Never span a sentence boundary. A sentence ending mid-chunk closes the chunk.
2. Never span a paragraph or heading boundary.
3. Prefer to close a chunk at `,` `;` `:` `—` if the chunk already holds ≥2 words.
4. Never leave a chunk of 1 word when the previous chunk has room *unless* rule 1 or 2 forced it.
5. Keep a leading function word (`the a an of to in for and or but as at by on with from that`)
   attached to the word that follows it — never flash "the" alone.
6. Hard cap on **rendered character width**, not just word count (§1.8).

"Words per flash" is now a **target**, honoured where rules 1–6 allow. A chunk may be 1 word at the
end of a sentence even when the target is 3. This is correct and should not be surfaced as an error.

**Consequence for the implementer:** `wordOffset()` (`public/app.js:98-100`) and `chunkAtWord()`
(`public/app.js:102-104`) both assume `chunkIndex * chunkSize`. Both are wrong the moment chunking
is variable-width. Delete them. Each chunk carries `startWord` and `endWord` explicitly; position is
always read from `chunks[i].startWord` and restored by binary search over that field.

### 1.8 Width safety (360px is a hard constraint)

At 360px with `font-size: clamp(1.5rem, 6vw, 2.6rem)` (`public/style.css:198`) and
`white-space: pre` (`public/style.css:201`), six words of average length overflow the viewport
horizontally. v1 is broken at 360px at chunk sizes 5–6.

v2:
- measure once on load and on resize: `charBudget = floor(stageWidth * 0.92 / (fontSize * 0.52))`
- the chunker closes a chunk when adding the next word would exceed `charBudget`
- max words per flash is **4**, not 6 (§2)
- the fade mask (§1.3) is the safety net, not the primary mechanism

### 1.9 Touch

- **Tap anywhere on the stage = play/pause.** The whole stage is the button. Non-negotiable on mobile.
- **Long-press = peek**, released to resume.
- **Horizontal swipe on the stage = ±1 sentence.**
- The progress rail is 3px tall visually but has a **44px tall transparent hit area**. v1's 6px rail
  (`public/style.css:208`) is an unusable target and additionally carries `role="slider"` with
  `tabindex="0"` (`public/index.html:49-50`) and **no keyboard handler at all** — a broken ARIA
  contract. Fix or drop the role; do not ship it half-done.

---

## 2. Feature triage

### Keep as-is

| Feature | Why |
|---|---|
| URL input | The reason the product exists. |
| Paste fallback | Paywalls, PDFs pasted by hand, email. Non-negotiable escape hatch. |
| 100–1000 wpm range | Correct range. Default 350 (was 400 — too fast for a cold start). |
| Long-word time scaling | `public/app.js:113-114`. Sound, keep the formula. |
| `?url=` deep link | Cheap, enables the bookmarklet. |
| Light/dark themes | Keep both. Reading mode dims further (§5). |
| SSRF guards | Hard constraint. Strengthened, never weakened (§5.1). |

### Change

| Feature | v1 | v2 | Why |
|---|---|---|---|
| Words per flash | 1–6, default 3 | **1–4, default 2** | Above 4 words the string exceeds a single fixation at any legible size — you are forcing the saccade RSVP exists to remove. 5–6 also overflows 360px (§1.8). The cap is a quality decision, not a limitation. |
| Speed control | range slider | **stepper: `−` `350 wpm` `+`, 25-step, plus ↑↓** | A range input is fiddly on touch and imprecise; speed is a value you nudge, not scrub. Large tabular readout. |
| Chunking | fixed modulus | clause-aware (§1.7) | Correctness. |
| Progress bar | flat, chunk-index based | **section-segmented rail**, word-based | "62%" is not information. "§4 of 9, Rationale" is. |
| Back / forward | ±1 chunk (`public/app.js:214`) | **±1 sentence** (`←`/`→`), **±1 paragraph** (`shift+←/→`) | Stepping back one chunk is useless when you have lost the thread; the sentence is the unit of recovery. |
| Transport buttons | always visible | **visible only when paused** | §1.2. |
| Position key | hash of text (`public/app.js:255`) | **canonical URL** for URL loads, content hash for pastes | Keying on text means a republished or lightly-edited article silently loses your place mid-BIP. |
| Timer | recursive `setTimeout` (`public/app.js:183`) | **rAF scheduler against `performance.now()`** | §5.2. |

### Cut

Cutting is the cheapest way to make this feel better than accelareader. Every one of these removes a
decision from the user without removing capability.

| Cut | Location | Argument |
|---|---|---|
| **"Focus letter" checkbox** | `public/index.html:74-76` | ORP either is the product or it isn't. Nobody makes an informed choice to turn off the thing that makes the reader work. Always on. |
| **"Pause at punctuation" checkbox** | `public/index.html:78-80` | Same. Turning it off makes reading measurably worse. It is not a preference, it is a bug switch. Always on. |
| **The `<details> or paste text` disclosure** | `public/index.html:31-35` | Replaced by **one input that accepts either**. If the value parses as an `http(s)` URL, fetch it; otherwise treat it as prose. The first screen should ask zero questions. |
| **`R` = restart key + `⏮` button** | `public/app.js:311`, `public/app.js:350`, `public/index.html:57` | Restarting a 9,000-word document is not an action worth a dedicated key on the primary surface. It lives in the paused menu. Frees `R` (unused thereafter). |
| **The always-on settings grid** | `public/index.html:64-81` | Collapses to two controls (speed, words-per-flash) shown only when paused. |
| **The keyboard hint line** | `public/index.html:83` | Shown once on the first session, then never again. Permanent chrome for a thing you learn in 10 seconds. |
| **`el.pasteWrap` reference** | `public/app.js:6` | Dead — assigned, never read. |
| **The "Resumed where you stopped. Press ⏮ to start over." status** | `public/app.js:272` | Resuming is the expected behaviour, not an event worth a message. Replaced by the library card showing progress before you even open it. |

Net: the reading surface goes from ~14 interactive elements to **zero while playing** and **six when
paused** (speed −/+, words/flash −/+, restart, library).

---

## 3. What is missing that matters

Ordered by value. Items 1–4 are the release; 5–7 are the polish that makes it stick.

### 3.1 Peek — see §1.5

The headline feature. Solves "losing the thread". Ship it first.

### 3.2 Rewind-on-resume

If a pause lasted longer than 3 seconds, resuming backs up **5 words** (rounded to the start of the
containing chunk) before playing. If the pause was longer than 60 seconds, back up to the **start of
the current sentence**.

Audiobook players have done this for fifteen years for exactly this reason. No RSVP reader does it.
It costs about twelve lines of code and it removes the small dread of pausing.

### 3.3 Structure-aware extraction (server) and sections (client)

`api/extract.js:140-147` flattens `article.textContent` into one string, discarding every heading,
list, blockquote and code block. For a BIP or an RFC that is the difference between a readable
document and a wall. `article.content` (HTML) is already available on the Readability result and is
currently thrown away.

**New response shape:**

```json
{
  "title": "BIP 341: Taproot",
  "byline": null,
  "siteName": "github.com",
  "url": "https://…",
  "words": 6120,
  "blocks": [
    { "type": "h2",    "text": "Rationale" },
    { "type": "p",     "text": "…" },
    { "type": "li",    "text": "…" },
    { "type": "quote", "text": "…" },
    { "type": "code",  "text": "…", "lines": 14 }
  ]
}
```

Rules:
- `h1`–`h3` → section boundaries. Displayed statically (§1.4), never flashed.
- `li` → flashed as a paragraph, prefixed with a `·` on the first chunk.
- `quote` → flashed in italic.
- `code` with `lines > 1` → **not flashed**. Shown as a static card: *"code block, 14 lines — press
  ↓ to read"*, then skipped after 1200ms. Flashing code word-by-word is worse than useless, and
  technical articles are full of it. This alone makes the product usable on a BIP.
- `table`, `figure` → same treatment as a code card.
- Keep `text` (the flattened string) in the response for one release as a compatibility field, then
  drop it.

### 3.4 A library, not a hidden blob

`savePosition()` (`public/app.js:68-79`) already stores `{ word, title, at }` for the last 40
articles — and **`title` is never read back anywhere in the codebase**. The data for the feature
exists; the screen does not.

The idle screen shows a list of in-progress reads:

```
BIP 341: Taproot                          §Rationale · 43% · ~22 min left
What does it take to ship Rust…           §Testing   · 71% · ~6 min left
```

Tap to resume exactly where you were. Swipe / `×` to forget. This is what turns the tool into a
habit — the thing you open, not the thing you paste into.

### 3.5 A finished state that earns its place

v1 has **no finished state at all**. `tick()` calls `stop()` (`public/app.js:184-187`), the last
chunk stays frozen on screen, the button says "Play", and pressing it silently restarts the whole
article from zero (`public/app.js:196`). After 25 minutes on a BIP, that is the entire payoff.

v2 finished screen:

- Title, word count, **actual elapsed reading time**, **effective wpm achieved**
- **Recap:** the first sentence of each section, listed under its heading. Extracted verbatim from
  the document — no generation, no network call, no LLM. It is a skimmable spine of what you just
  read, and it is honest.
- Actions: **Read again at +50 wpm** · **Back to library**
- If any sections were skipped (peek-jumped past, or code cards), list them.

This addresses "the moment after reading when you have retained nothing" without pretending to
understand the text.

### 3.6 Fatigue

Sustained RSVP is genuinely tiring in a way scrolling is not — you cannot blink on your own schedule.

- **Micro-break:** after 90s of continuous playback, the next paragraph boundary gets `+700ms`
  instead of `+250ms`. Silent, no UI, just a blink window. Timer resets on any pause.
- **Section wind-down:** the final 10% of each section runs at 0.9× the set wpm. Endings are where
  conclusions live.
- `prefers-reduced-motion` (already handled at `public/style.css:265-267` for transitions) also
  doubles the paragraph blank to 500ms and disables the mask fade.

### 3.7 Onboarding: one sentence, zero modals

On first load the idle screen's headline area **flashes a sample sentence at 350 wpm, on loop, at
the real anchor position**. A first-time visitor sees what the product is before typing anything.
No tour, no modal, no dismissable banner. It stops on first input focus and never runs again once a
document has been read.

### 3.8 Bookmarklet

One line on the idle screen footer: a draggable `javascript:` bookmarklet that opens the current
page in the reader via `?url=`. Zero backend work, and it is how the habit forms.

### Explicitly not now

- PDF extraction (real demand for arXiv/papers — revisit after v2 ships; needs a parser dep and a
  larger function budget)
- Accounts / cross-device sync (localStorage only; the constraint is a feature)
- Any LLM summarisation (§3.5 is deliberately extractive)
- Highlights/notes export
- Browser extension

---

## 4. Information architecture

### 4.1 States

Six. One is not a screen.

| State | Surface | Enter | Exit |
|---|---|---|---|
| `idle` | Full screen: one input, demo flash, library list | app load; `New`; `Esc` from paused | submit → `loading`; tap library row → `reading` |
| `loading` | **Inline on idle.** Not a screen. Input stays visible and editable; submit button becomes a cancellable spinner; library stays interactive | submit | success → `reading`; failure → `idle` + inline error |
| `reading` | Full-bleed. Chrome faded out (§1.2) | play | pause/tap → `paused`; end → `finished`; `↓` → `peek` |
| `paused` | Same layout, chrome faded in, current sentence shown below the flash in 0.9rem `--ink-soft` | tap stage, `space`, tab blur, any seek | `space`/tap → `reading`; `Esc` → `idle`; `↓` → `peek` |
| `peek` | Overlay: current paragraph as prose, current words in `--focus` | `↓`, long-press | `↓`/`space`/release → `reading` (with rewind rule §3.2) |
| `finished` | Recap screen (§3.5) | last chunk consumed | `Read again` → `reading`; `Library` → `idle` |

`error` is **not a state**. Errors render inline on `idle`, the entered URL is preserved in the
input, and the message ends with an actionable next step ("…paste the text instead" focuses the same
input and switches it to multiline). v1 already writes good error copy in `api/extract.js:69,74,88,
95-96,130,135` — keep that copy verbatim, it is one of the best things about v1.

### 4.2 Transitions

```
                     ┌──────────── Esc ────────────┐
                     ▼                             │
  ┌────────┐  submit  ┌─────────┐  ok   ┌─────────┐│  space/tap  ┌──────────┐
  │  idle  ├─────────►│ loading ├──────►│ reading │◄─────────────┤  paused  │
  │+library│◄─────────┤ (inline)│       │         ├─────────────►│          │
  └────┬───┘   error  └─────────┘       └────┬────┘   space/tap  └────┬─────┘
       │                                  │  │ ▲                      │
       │ tap library row ─────────────────┘  │ │ ↓ / long-press       │ ↓
       │                                     │ │                      │
       │                              end    │ └──────┬───────────────┘
       │                                     ▼        ▼
       │                              ┌──────────┐ ┌──────┐
       └──────────── Library ─────────┤ finished │ │ peek │
                                      └──────────┘ └──────┘
```

Auto-transitions:
- `document.visibilitychange` → hidden: `reading` → `paused`. (Also fixes the background-throttle
  bug, §5.2.)
- Window blur: no transition. Reading through a notification is fine.

### 4.3 URL & persistence model

| Thing | Where | Key |
|---|---|---|
| `?url=` | address bar | loads that article |
| `?url=…&w=1234` | address bar | loads and seeks to word 1234 — shareable "start here" |
| Preferences (wpm, words/flash, theme) | `localStorage` `rsvp:prefs` | unchanged from `public/app.js:16` |
| Positions + library | `localStorage` `rsvp:lib` | **new key.** docId → `{ word, title, sectionTitle, words, at, doneAt }`. Cap 40, LRU (v1's trim at `public/app.js:74-77` is correct — reuse it) |
| docId | derived | canonical URL (origin+pathname, query and hash stripped) for URL loads; `hash(text)` for pastes |

The address bar is updated with `history.replaceState` to carry the current word offset while
reading, throttled to once per 5s, so a browser refresh never loses more than 5 seconds.

### 4.4 Keyboard map (final)

| Key | Action |
|---|---|
| `space` | play / pause |
| `↓` | peek (hold or toggle) |
| `←` `→` | ± 1 sentence |
| `shift` + `←` `→` | ± 1 paragraph |
| `↑` | wpm + 25 |
| `shift` + `↑` `↓` | wpm ± 25 (alias, so `↓` stays peek) |
| `[` `]` | words per flash − / + |
| `Esc` | back to idle/library |
| `Enter` (on idle) | load |

Note `↓` is reassigned from "slower" (`public/app.js:349`) to peek. Speed-down moves to `shift+↓`.
Peek is used constantly; speed-down is used twice a session.

---

## 5. Defects in the current build

Cited by `file:line`. Ordered by severity.

### 5.1 Security

**S1 — `api/extract.js:59` `redirect: 'follow'` defeats the SSRF guard.**
`validate()` (`api/extract.js:37-51`) checks the hostname *before* the fetch, then `fetch` follows
redirects with no further checking. `https://attacker.com/x` responding `302 →
http://169.254.169.254/latest/meta-data/` reaches cloud metadata. The guard is bypassed by one
redirect.
Fix: `redirect: 'manual'`, follow hops in our own loop (max 5), run `validate()` on every hop's
`Location`. All 8 existing cases in `test/smoke.mjs` still pass — the two 200 cases just need their
redirects followed manually. Add a 9th case: a public redirector pointing at `169.254.169.254`
must return 400.

**S2 — `api/extract.js:25-34` only recognises dotted-quad IPv4.**
`http://2130706433/` (decimal), `http://0177.0.0.1/` (octal), `http://0x7f.1/` (hex) and
`http://[::ffff:127.0.0.1]/` (IPv4-mapped v6) all fail the regex at `api/extract.js:25` and fall
through to `return false` — allowed. All of them resolve to loopback.
Fix: normalise the hostname through a proper parser before the range checks; reject any host that is
numeric-but-not-dotted-quad; explicitly handle `::ffff:` mapping.

**S3 — `api/extract.js:47` validates the hostname string, never the resolved IP.**
DNS rebinding: `evil.example.com` with an `A` record of `127.0.0.1` passes every check.
Fix: `dns.promises.lookup(hostname, { all: true })`, run every returned address through
`isPrivateAddress()`, and fetch by IP with an explicit `Host` header (or accept the small TOCTOU
window and at minimum reject on lookup, which closes the trivially-exploitable case).

**S4 — `api/extract.js:102` is an unauthenticated open proxy.**
Anyone can drive arbitrary outbound fetches from our Vercel IP. `s-maxage=3600`
(`api/extract.js:151`) limits repeat cost but not first-hit abuse.
Fix: per-IP rate limit (30/hour is generous for real use) via the Vercel WAF rate-limiting rule —
no code, no dependency, no state store.

**S5 — `api/extract.js:28` `.some(n => n > 255) → return true`** marks `999.1.1.1` as *private*
rather than *invalid*. Harmless outcome, wrong reasoning; it will mislead the next reader of this
code. Return an explicit invalid-address error.

### 5.2 Correctness

**C1 — `public/app.js:196` + `public/app.js:219`: stepping forward onto the last chunk while
playing jumps you to the start of the article.**
`step()` captures `wasPlaying`, calls `stop()`, clamps `state.index` to `chunks.length - 1`, then
calls `play()` — and `play()` opens with
`if (state.index >= state.chunks.length - 1) state.index = 0;`. Same path via
`seekToFraction(1)` (`public/app.js:222-228`). Reproduce: play, hold `→` to the end. You are back at
word 0 with no warning.
Root cause: `play()` overloads "restart" onto "play". v2's explicit `finished` state removes the
overload entirely.

**C2 — `public/app.js:183-191`: recursive `setTimeout` drifts and is throttled in background tabs.**
Each cycle costs `delayFor()` *plus* render time, compounding over thousands of chunks. Worse,
Chrome clamps background `setTimeout` to ≥1000ms, so a backgrounded tab silently crawls and your
saved position becomes a lie.
Fix: rAF loop against a `performance.now()` deadline, plus `visibilitychange` → auto-pause (§4.2).

**C3 — `api/extract.js:93` `buf.toString('utf8')` ignores the declared charset.**
Any `windows-1252` / `ISO-8859-1` / Shift-JIS page arrives as mojibake. Common on older spec pages
and mailing-list archives — precisely this product's content.
Fix: read `charset` from the `content-type` header, fall back to a `<meta charset>` sniff of the
first 1KB, decode with `TextDecoder`.

**C4 — `public/app.js:322` `rechunk()` does not cancel the in-flight timer.**
Changing words-per-flash while playing recomputes `state.index`, but the pending `setTimeout` from
`tick()` still fires and increments the *new* index — you skip a chunk. Same class of bug at
`public/app.js:321` for wpm, where the change only takes effect on the following chunk.
Fix: any state mutation cancels and reschedules the engine.

**C5 — `public/app.js:168` "minutes left" ignores punctuation multipliers.**
`mins = left / wpm` under-reports by roughly 15–20% on normal prose, and the error grows with
sentence density. On a BIP it is meaningfully wrong.
Fix: estimate from the sum of remaining chunk durations, sampled.

**C6 — `public/app.js:354` `beforeunload` is unreliable for persistence.**
Mobile Safari and bfcache often skip it, so mobile users lose their position.
Fix: persist on `visibilitychange → hidden` and `pagehide`, plus a 5s throttled autosave.

### 5.3 Reading surface

**R1 — the anchor is not fixed** (`public/style.css:180-183`, `public/style.css:201`). See §1.3.
This is the defect that most undermines the product's core claim.

**R2 — the rails point at the wrong place** (`public/style.css:187-195`, `left: 50%`). They are
documented in the source comment as marking "where the focus letter sits". They do not. Either fix
per §1.3 or remove them — a wrong anchor is worse than none.

**R3 — the pivot hops between flashes** (`public/app.js:143-147`, anchoring on the longest word).
Even with R1 fixed, anchoring on "longest" moves the reference point unpredictably. See §1.3.

**R4 — 360px horizontal overflow at chunk sizes 5–6** (`public/style.css:198` +
`public/style.css:201`). Violates a hard constraint. Fixed by the character budget (§1.8) and the
cap at 4 words (§2).

**R5 — chrome is never hidden** (`public/index.html:54-83`). Fourteen elements competing with the
anchor for the whole session. See §1.2.

### 5.4 Accessibility

**A1 — `public/index.html:49-50`: `role="slider"` + `tabindex="0"` with no keyboard handler.**
`public/app.js:326-329` binds click only. A focused slider that ignores arrow keys is a broken ARIA
contract — worse than a plain `div`.

**A2 — `public/index.html:43-47`: the flash is not announced.**
The stage has an `aria-label` but the flash has no live region, so a screen reader gets nothing.
RSVP is inherently unsuited to screen readers; the honest fix is the peek/prose view (§1.5) exposed
as the accessible rendering of the document, with the stage marked `aria-hidden="true"` and a
persistent "Read as text" control.

**A3 — progress rail hit area is 6px** (`public/style.css:208`). Below every touch-target guideline.
See §1.9.

### 5.5 Dead code / hygiene

- `public/app.js:6` — `pasteWrap` assigned, never used.
- `public/app.js:73` — `title` stored in the position record, never read. §3.4 is the missing half.
- `public/app.js:9` — `el.progress` used for both a click-seek and an ARIA slider role that is not
  honoured.
- `README.md:29` — documents "anchored on the longest word in the chunk" as a feature. It is R3.

---

## 6. Architecture

Constraints hold: zero framework, no build step, static `public/` + one function in `api/`, no
runtime network beyond `/api/extract`.

`public/app.js` is 364 lines and already doing five jobs. Split into ES modules loaded with
`<script type="module">` — native, no bundler, works on Vercel zero-config:

```
public/
  index.html
  style.css
  js/
    main.js       state machine, wiring, keyboard/touch     ~180 lines
    tokenize.js   blocks → sentences → chunks (pure)        ~140
    engine.js     rAF scheduler, timing, pause/resume       ~110
    render.js     stage, anchor positioning, peek, chrome   ~150
    store.js      prefs, positions, library (localStorage)  ~ 80
    api.js        /api/extract client + error mapping       ~ 40
api/
  extract.js      + charset, + blocks, + hardened SSRF      ~260
test/
  smoke.mjs       UNCHANGED + 1 new redirect-SSRF case
  tokenize.mjs    NEW — pure, no network, chunker invariants
```

`tokenize.js` must be importable by Node with no DOM so `test/tokenize.mjs` can assert the chunker
invariants (never spans a sentence, never exceeds `charBudget`, `startWord` is monotonic, joining
all chunks reproduces the source word sequence exactly).

### Build order

1. **Server: blocks + charset + SSRF hardening.** Everything downstream depends on the block shape.
   `test/smoke.mjs` must stay green throughout.
2. **`tokenize.js` + `test/tokenize.mjs`.** Pure, testable, no UI.
3. **The anchor** (§1.3). The rest of the UI is worth nothing until this is right.
4. **`engine.js`** — rAF scheduler, fixes C1/C2/C4.
5. **Peek** (§1.5). The differentiator.
6. **State machine + chrome auto-hide** (§4).
7. **Library + finished screen** (§3.4, §3.5).
8. **Fatigue, wind-down, micro-break, onboarding demo, bookmarklet** (§3.6–3.8).

---

## 7. Definition of excellent

Ship gates, checkable by the implementer without a designer present:

1. Screenshot two consecutive flashes and overlay them: **the pivot glyph's bounding box is
   pixel-identical.**
2. At 360px wide, at every words-per-flash setting 1–4, on a 12,000-word document:
   **no horizontal scrollbar, ever.**
3. `node test/smoke.mjs` — **9/9 pass**, including the new redirect case.
4. `node test/tokenize.mjs` — all chunker invariants hold on three real fixtures (a BIP, a Wikipedia
   article, a blog post).
5. Load a 9,000-word BIP, read 3 minutes, close the tab, reopen tomorrow: the library shows the
   right section and percentage, and resuming lands within 5 words of where you stopped.
6. While playing, a screen recording shows **exactly four elements** on screen (§1.1).
7. Peek round-trip — `↓`, read the paragraph, `↓` — returns to within one sentence, in under 400ms,
   with no layout shift of the anchor.
8. Background the tab for 60 seconds: playback is paused, position is unchanged, and the estimate
   on return is still correct.
