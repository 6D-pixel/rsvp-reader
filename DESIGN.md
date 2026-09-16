# RSVP Reader — Design Specification (v2)

Status: design of record. Pairs with `PLAN.md`. The implementer builds `public/js/*` against the
markup in `public/index.html` and the finished CSS in `public/style.css`; both are complete and
final in this repo. Nothing here requires inventing a value.

---

## 1. Design direction

**The projector gate.** An RSVP reader is not a page — it is an aperture that a document is pulled
through, one frame at a time, while the eye stays perfectly still. So the interface is built as an
instrument, not a document: a cool, low-noise, blue-slate ground that reads as unlit space, and
exactly one warm point of light — the pivot letter, amber, sitting at a column that never moves for
the entire session. Every other element is deliberately cooler and quieter than that one letter, so
the anchor wins the eye by default rather than by effort. The two hairlines above and below the
pivot are drawn as tapered gradients rather than tick marks: they read as the top and bottom edge of
an aperture, which is what they are. While playing there are four things on screen and the cursor is
hidden; the moment you touch anything, the instrument's panel returns instantly, without a fade,
because a control that fades in is a control you have to wait for. The typographic inversion is the
other load-bearing decision: the **sans is the display face** (it flashes) and the **serif is the
body face** (peek prose, recap, library). That is backwards from convention and correct here — the
flash is signal and needs open apertures and unambiguous letterforms at 3rem; peek and the recap are
the only places you do real, sustained reading, and they should feel like a page, not a HUD. The
result should feel closer to a light meter or an oscilloscope than to a web app: precise, cool,
unfussy, and utterly still where it matters.

*The one risk:* the entire palette is cool-neutral except a single warm hue that appears on **one
glyph at a time and nowhere else** in the reading surface. The signal colour is not used for
buttons, links, progress, or emphasis anywhere in `reading`, `paused` or `peek`. It means the amber
is never ambient — when you see warm, you are looking at the anchor. That discipline has to be held
in implementation or the whole direction collapses.

---

## 2. Tokens

All tokens are declared on `:root`, redefined under `@media (prefers-color-scheme: dark)`, then
again under `:root[data-theme="dark"]` and `:root[data-theme="light"]` so the in-page toggle wins in
both directions. **Components are styled through the tokens only** — never inside the media query.

### 2.1 Colour — light

| Token | Hex | Role |
|---|---|---|
| `--paper` | `#EDEFF4` | Ground. Cool blue-grey, not white — a white ground makes a 3rem flash glare on a long session. |
| `--panel` | `#F7F8FC` | Raised surfaces: input, library cards, code cards, peek sheet. |
| `--ink` | `#161A26` | Primary text and the non-pivot glyphs of the flash. Blue-biased near-black, not `#111`. |
| `--ink-soft` | `#545B70` | Secondary: meta, counters, headings shown statically, sentence line. |
| `--rule` | `#CFD5E2` | Dividers, input borders, unfilled progress segments. Non-semantic hairlines only. |
| `--gate` | `#7C87A0` | **The two anchor hairlines.** Deliberately stronger than `--rule` — the anchor marks must be visible at a glance (3.13:1) or they do not do their job. |
| `--accent` | `#3B45A8` | Every interactive affordance: primary button, focus ring, progress fill, links. Indigo. |
| `--accent-ink` | `#FFFFFF` | Text on `--accent`. |
| `--signal` | `#9C5200` | **The pivot letter, and nothing else while reading.** Dark amber. |
| `--danger` | `#B3261E` | Inline error text on idle. |

### 2.2 Colour — dark

| Token | Hex |
|---|---|
| `--paper` | `#0F1219` |
| `--panel` | `#171B25` |
| `--ink` | `#E4E7F0` |
| `--ink-soft` | `#99A0B5` |
| `--rule` | `#262C3A` |
| `--gate` | `#6E7A96` |
| `--accent` | `#8A93FF` |
| `--accent-ink` | `#0F1219` |
| `--signal` | `#F5B23C` |
| `--danger` | `#F08A85` |

The neutrals are not mid-greys. Every one carries a blue bias toward the indigo accent (`--ink`
`#161A26` is 22/26/38 — measurably cooler on blue), which is what makes the single warm `--signal`
read as an event rather than as another colour in the set.

**Reading dim.** In `reading` and `paused`, `body` gets `--paper` shifted one step darker/softer via
`--paper-read` (`#E7EAF1` light / `#0B0E14` dark). Applied on the reader surface only; the idle
screen keeps full `--paper`. This is the "reading mode dims further" line in `PLAN.md §2`.

### 2.3 Type scale

| Token | Value | Use |
|---|---|---|
| `--t-flash` | `clamp(1.75rem, 7.4vw, 3rem)` | The flash line. 25.9px at 360px, 48px at ≥648px. |
| `--t-xxl` | `2.125rem` | Finished-screen title, idle headline. |
| `--t-xl` | `1.5rem` | Section headings on idle/finished. |
| `--t-lg` | `1.125rem` | Peek prose, text-view body, library row title. |
| `--t-md` | `1rem` | Default body, form input. |
| `--t-sm` | `0.875rem` | Sentence line, secondary controls, library meta. |
| `--t-xs` | `0.75rem` | Data readouts, counters, section label. |
| `--t-2xs` | `0.6875rem` | Eyebrows and uppercase labels (with `0.12em` tracking). |

### 2.4 Spacing (4px base)

`--s1 .25rem` · `--s2 .5rem` · `--s3 .75rem` · `--s4 1rem` · `--s5 1.5rem` · `--s6 2rem`
· `--s7 3rem` · `--s8 4.5rem`

Layout is always flex/grid + `gap`. No per-element margins for sibling rhythm.

### 2.5 Radii

`--r1 4px` (inputs, small buttons) · `--r2 8px` (cards, panel) · `--r3 14px` (peek sheet, library
row) · `--r-pill 999px` (transport buttons, steppers).

The stage itself has **no radius and no border** — it is the whole viewport, not a card. v1's boxed
stage (`style.css:174-183`) put a rounded rectangle around the anchor; the frame is a second thing
to look at.

### 2.6 Motion

| Token | Value | Use |
|---|---|---|
| `--d-fast` | `120ms` | Hover, button press, stepper feedback. |
| `--d-med` | `180ms` | Peek open/close, view swaps. |
| `--d-chrome` | `400ms` | Chrome fade-**out** only. |
| `--delay-chrome` | `1500ms` | Idle time before chrome starts fading. |
| `--ease` | `cubic-bezier(.2,.6,.2,1)` | Everything. |

Chrome fade-in has **no duration and no delay** — it snaps. Implemented as a cascade fact, not a JS
timer: the transition lives only on the faded-out rule, so removing that rule restores opacity
instantly.

### 2.7 Geometry

`--anchor: 38%` — the single number the whole reading surface is built on. Both hairlines and the
flash's `left` read from it. Changing it in one place moves the anchor correctly by construction.
`--mask-fade: 2.5rem` — the edge softening on long chunks.

---

## 3. Typography

No webfont CDN, no `@font-face` network fetch, no silent fallback: every family named below is a
real, present face on its platform and every stack ends in a correct generic.

**Flash / UI — `--face-flash`**
`"SF Pro Display", -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif`

The reading surface is a recognition task, not a reading task: at 350–600 wpm you are matching word
shapes in ~150ms. That wants open apertures, a tall x-height, and unambiguous `1 l I` / `0 O` —
which is exactly what the platform UI display faces were optimised for. Set at **weight 500**,
`letter-spacing: -0.005em`, `font-variant-numeric: tabular-nums`, `font-kerning: normal`.
Deliberately *not* a geometric or a "personality" face: the flash must not have a voice, because at
that size and cadence any voice becomes noise.

**Prose — `--face-prose`**
`Charter, "Bitstream Charter", "Iowan Old Style", "Source Serif 4", "Source Serif Pro", Georgia, "Times New Roman", serif`

Used for: peek prose, the read-as-text view, the finished recap, library row titles, and the idle
headline. These are the only places where sustained normal reading happens, and giving them a serif
does two jobs: it makes peek feel like *falling back to the page* (which is the emotional point of
peek), and it makes the flash and the prose unmistakably different modes. Charter and Iowan ship on
macOS/iOS; Georgia is universal on Windows; the generic catches Linux.

**Data — `--face-data`**
`ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace`

wpm readout, words-per-flash, percentages, time-left, word counter, section label
(`§4 · Rationale`), the code-card line count, and the bookmarklet. Always
`font-variant-numeric: tabular-nums` so a stepping number never shifts its neighbours. Uppercase
labels get `letter-spacing: .12em`.

**Line lengths.** Peek prose and text view: `max-width: 34em` (`PLAN.md §1.5`). Idle intro and
recap: `max-width: 60ch`. Headings get `text-wrap: balance`.

---

## 4. Layout, by state

`body[data-state]` carries the state: `idle | loading | reading | paused | peek | finished`.
`loading` is *not* a separate view — it is `idle` with the submit button in a busy state.
`error` is not a state at all; it renders inline on idle.

### 4.1 `idle` (+ library)

```
mobile 360                          desktop ≥720
┌──────────────────────────┐        ┌──────────────────────────────────────────┐
│ RSVP·READER        ☾     │        │ RSVP·READER                        ☾     │
├──────────────────────────┤        ├──────────────────────────────────────────┤
│      │                   │        │            │                             │
│   ce│ntred demo flash    │        │       demo │flash, live at 350 wpm       │
│      │  (anchor live)    │        │            │                             │
│                          │        │                                          │
│ ┌──────────────────────┐ │        │ ┌────────────────────────────┐ ┌───────┐ │
│ │ Paste a link or text │ │        │ │ Paste a link or the text…  │ │ Read  │ │
│ └──────────────────────┘ │        │ └────────────────────────────┘ └───────┘ │
│ [        Read          ] │        │  inline error, url preserved             │
│                          │        │                                          │
│ CONTINUE READING         │        │ CONTINUE READING                         │
│ ┌──────────────────────┐ │        │ ┌──────────────────┐ ┌─────────────────┐ │
│ │ BIP 341: Taproot   × │ │        │ │ BIP 341        × │ │ Rust RFC 2094 × │ │
│ │ §Rationale·43%·22min │ │        │ │ §Rationale…      │ │ §Testing…       │ │
│ └──────────────────────┘ │        │ └──────────────────┘ └─────────────────┘ │
│  drag to bookmarks bar   │        │  drag to bookmarks bar                   │
└──────────────────────────┘        └──────────────────────────────────────────┘
```

- **Hero = the demo flash** (`PLAN.md §3.7`), not a headline. It is the most characteristic thing in
  this product's world, running at the real anchor at 350 wpm. It uses the identical
  `.stage/.gate/.flash/.pivot` machinery as the reader, so if the anchor is wrong you see it before
  you type anything. Stops on first focus of the input; never runs once a document has been read
  (`body.first-run` gates it).
- **One input, accepting either** (`PLAN.md §2` cut list). A `<textarea rows="1">` that auto-grows,
  not an `<input type="url">` — because the same field must take 4,000 words of pasted prose. On
  mobile the submit button is full width below the field; on desktop it sits beside it. `Enter`
  submits, `Shift+Enter` newlines.
- **Error inline**, directly under the field, `--danger`, `role="alert"`, with the value preserved.
  v1's copy from `api/extract.js` is kept verbatim.
- **Library** is a single column on mobile, `repeat(auto-fill, minmax(15rem, 1fr))` above 640px.
  Each row: serif title, mono meta line `§Rationale · 43% · ~22 min left`, and a `×` forget button
  that is `opacity:0` until row hover/focus but always present for keyboard and always ≥32px.
- **Bookmarklet** is one line of `--t-xs` mono in the footer. No card, no illustration.

### 4.2 `loading`

Identical layout. `#loadBtn` gets `aria-busy="true"`, its label swaps to `Loading…`, a 2px
indeterminate bar animates along its bottom edge, and `#cancelBtn` appears beside it. The input
stays enabled and editable; the library stays clickable. Nothing is replaced by a spinner screen.

### 4.3 `reading`

```
┌────────────────────────────────────────┐
│                                        │  ← chrome faded to 0
│              ▏                         │     (title, meta, transport,
│         The qu│ick brown fox            │      steppers, counters)
│              ▕                         │
│                                        │
│▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▂▂▂▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁│  ← rail, 3px, flush bottom
└────────────────────────────────────────┘
```

Full-bleed fixed surface. Four elements exactly (`PLAN.md §1.1`): flash line, two hairlines,
progress rail, nothing else. Cursor hidden over the stage. Tap anywhere on the stage = play/pause.

### 4.4 `paused`

Same geometry — **the flash does not move**. Chrome fades in instantly around it:

- **Top left:** article title (serif, `--t-sm`, truncated to one line) and, under it, `site · 6,120
  words` in mono `--t-xs` `--ink-soft`.
- **Top right:** `Read as text` and `Library` — text buttons, never icons; both leave the stage.
- **Below the flash, ~4.5rem down:** the current sentence, `--t-sm`, `--ink-soft`, `max-width: 34em`,
  centred, 2 lines max with ellipsis. This is the cheap version of peek and it is free.
- **Bottom cluster**, above the rail, centred, max-width `26rem`:
  row 1 — `◀ sentence` `▶ PLAY` `sentence ▶` (56px play, 44px others, pill).
  row 2 — two steppers side by side: `−  350 wpm  +` and `−  2 words  +`. Mono tabular readouts.
  row 3 — `Restart` and `New` as `--t-xs` ghost text buttons.
- **Bottom right, above the rail:** `§4 · Rationale` and `12% · ~19 min left`, mono `--t-xs`.

On mobile (<560px) the two steppers stack, and row 3 sits inline with the section label.

Six interactive elements while paused, as specified: speed −/+, words/flash −/+, restart, library.
(Transport and `New` are the transport, not settings; they are counted in the "zero while playing"
gate because they are not rendered at all while playing.)

### 4.5 `peek`

Not a modal, not a route — an in-place sheet. `#peek` covers the stage with `--paper-read` at full
opacity (no translucency: text over blurred text is unreadable), `--r3` top corners on mobile where
it rises from the bottom, full-viewport on desktop with the prose block held at 40% viewport height.

- Serif, `--t-lg`, `line-height: 1.65`, `max-width: 34em`, left-aligned, `--ink`.
- The current chunk's words are `--signal` + `font-weight: 600`. **This is the one place outside the
  pivot that `--signal` appears** — justified, because peek's entire job is "where was I", and the
  answer must be the same colour as the anchor you just left.
- Enters with `opacity 0→1` and `translateY(8px→0)` over `--d-med`. Nothing else moves.
- One line at the bottom in `--t-xs` `--ink-soft`: `↓ or space to resume`.

### 4.6 `finished`

```
┌──────────────────────────────────────┐
│ BIP 341: Taproot                     │   serif, --t-xxl
│                                      │
│ 24:18      412 wpm      6,120 words  │   mono, --t-xl, three columns,
│ ELAPSED    EFFECTIVE    LENGTH       │   labels --t-2xs uppercase
│ ──────────────────────────────────── │
│ THE SPINE                            │
│ Rationale                            │   serif heading --t-sm
│   Taproot improves privacy by…       │   serif --t-md --ink-soft
│ Specification                        │
│   Each output is a 32-byte…          │
│ ──────────────────────────────────── │
│ SKIPPED   3 code blocks · §Test Vec. │
│                                      │
│ [ Read again at 400 wpm ]  Library   │
└──────────────────────────────────────┘
```

Scrollable, `max-width: 40rem`, centred. The stats row uses `grid-template-columns: repeat(3, 1fr)`
on desktop and stacks to a 3-row list on mobile. The recap is extractive, verbatim, no generation.
The primary action carries the *actual* number it will use (`+50 wpm` resolved to `400 wpm`) — a
button says what happens.

### 4.7 Progress rail (all reading states)

3px tall, flush to the bottom edge, wrapped in a **44px transparent hit area** (`#progress`).
One `.seg` per section, flexed with `flex: var(--seg-w)` proportional to section word count, 2px
gaps. Unfilled `--rule`, filled `--accent`. The **current** section's segment is 5px instead of 3px
— state encoded in form, not only colour, and readable at a glance without a label.

---

## 5. The reading surface

This is the product. Specified to the pixel.

### 5.1 The anchor

```
.stage  { position: relative; }                    /* full viewport */
.gate   { position: absolute; inset: 0; font-size: var(--t-flash); }
.flash  { position: absolute; left: var(--anchor); top: 50%;
          transform: translateY(-50%); white-space: pre; }
.pivot  { position: relative; display: inline-block; color: var(--signal); }
.pre    { position: absolute; right: 100%; top: 0; text-align: right; }
.post   { position: absolute; left:  100%; top: 0; text-align: left;  }
```

`.pre` and `.post` are out of flow, so the pivot glyph's border box is a function of `--anchor` and
the font metrics alone. It cannot move when the surrounding text changes length. Ship gate §7.1
(overlay two consecutive flashes; the pivot's bounding box is pixel-identical) is satisfied by
construction, not by tuning.

`--anchor: 38%`, not 50%: the natural landing point of a fixation is left of centre, and chunk tails
run longer than chunk heads.

**Never re-centre.** When `.pre` runs past the left edge, the `.gate` mask softens it:
`mask-image: linear-gradient(to right, transparent 0, #000 var(--mask-fade), #000 calc(100% - var(--mask-fade)), transparent 100%)`.
Under `prefers-reduced-motion: reduce` the gradient is replaced by `overflow: hidden` — a hard clip,
no soft edge (`PLAN.md §3.6`).

### 5.2 The hairlines

1px wide, 10px tall, at `left: var(--anchor)` — the same declaration the flash uses, so they cannot
drift out of agreement. Positioned at `top: calc(50% - .92em - 10px)` and `top: calc(50% + .92em)`
against the gate's own `font-size`, so the aperture scales with the flash instead of being a fixed
gap that looks tight at 360px and loose at 1440px.

They are **tapered**, not solid: `linear-gradient(to bottom, transparent, var(--gate))` on top and
the reverse below. Solid ticks read as two dots of visual noise; a taper reads as the edge of an
opening, points inward, and puts its darkest pixel closest to the letter — where the eye should be.
This is the signature element.

`--gate` is a deliberately stronger neutral than `--rule` (3.13:1 light, 4.4:1 dark). A hairline you
have to hunt for is not an anchor.

### 5.3 The space around the word

Nothing. No box, no border, no card, no vignette, no background change from the surrounding page.
The stage is the viewport and the viewport is one flat field of `--paper-read`. Anything with an
edge is a saccade target, and a saccade target next to the anchor is the defect this whole design
exists to remove.

The one exception is horizontal: at ≥1100px the gate is capped at `max-width: 64rem` and centred, so
`.post` on a very long chunk cannot trail 40cm across a wide monitor.

### 5.4 Between flashes

| Boundary | Treatment |
|---|---|
| Chunk → chunk, mid-sentence | **Nothing.** No blank, no fade, no transform. One paint. Any transition on `.flash` is a defect. |
| Sentence end | The 2.0× punctuation pause only. Still no blank. |
| Paragraph end | 250ms blank (500ms under reduced motion) with `#paraDot` — a single `·` in `--ink-soft` at 0.5 opacity, **at the anchor column**, so the eye has something to hold during the blank. |
| Section heading | `#heading`: static, 900ms, `0.6 × --t-flash`, `--ink-soft`, centred, wrapped, `max-width: 22ch`. Not flashed. |
| Code / table / figure | `#card`: `--panel`, `--r2`, 1px `--rule`, mono `--t-xs` uppercase label `CODE BLOCK · 14 LINES`, and `--t-sm` `press ↓ to read`. 1200ms, then skipped. |

### 5.5 Sizing and width safety

`--t-flash: clamp(1.75rem, 7.4vw, 3rem)`. At 360px that is 26.6px; the character budget
`floor(stageWidth * 0.92 / (fontSize * 0.52))` gives ≈ 24 characters, which comfortably holds 4
average words. Combined with the 4-word cap and the mask, ship gate §7.2 (no horizontal scrollbar at
360px, any setting, any document) holds. `body { overflow-x: hidden }` is *not* used as a crutch —
`.gate` clips, the body never needs to.

---

## 6. Interaction and motion

**Animates**
- Chrome opacity `1 → 0` over `--d-chrome` after `--delay-chrome` of uninterrupted playback. Out
  only. In is instantaneous, by construction: the transition is declared on the faded rule, so
  removing that rule restores opacity with no transition to run.
- Peek: `opacity` + 8px `translateY` over `--d-med`.
- Buttons: `background-color` / `border-color` over `--d-fast`; `transform: scale(.97)` on
  `:active`.
- Progress fill: `width` over 90ms linear — on the fill only, never on segment height.
- Loading bar on `#loadBtn`: a 1.2s indeterminate sweep.
- The idle demo flash, which is the product demonstrating itself.

**Must never animate** — each of these is a defect if it moves:
- `.flash`, `.pivot`, `.pre`, `.post` — no `transition`, no `animation`, no `will-change`, no
  opacity ramp. Chunk N is replaced by chunk N+1 in a single paint.
- The two hairlines. They are the fixed reference; a pulsing anchor is not an anchor.
- The stage background, the mask geometry, and `--anchor`.
- Anything at all while `body[data-state="reading"]`, other than the progress fill.

**`prefers-reduced-motion: reduce`**
- All transition/animation durations collapse to `0.001ms`; chrome hides and shows instantly.
- The gate mask becomes a hard `overflow: hidden` clip (no gradient edge).
- The paragraph blank doubles to 500ms — the one case where reduced motion means *more* time, not
  less, because the blank is a rest, not an effect.
- The idle demo flash does not auto-run; `#demoStage` shows one static sample chunk with the anchor
  visible, and the reader itself is unchanged (RSVP is the product; the user asked for it).

**Touch**
Tap the stage = play/pause. Long-press (500ms) = peek, released to resume. Horizontal swipe on the
stage = ±1 sentence. All transport buttons ≥44px; the rail has a 44px hit area.

---

## 7. Accessibility

### 7.1 Contrast (WCAG 2.1, computed against the surface each token sits on)

| Pair | Light | Dark | Requirement |
|---|---|---|---|
| `--ink` on `--paper` | 14.5:1 | 13.9:1 | 4.5 |
| `--ink-soft` on `--paper` | 5.95:1 | 7.2:1 | 4.5 |
| `--accent` on `--paper` | 6.97:1 | 6.9:1 | 4.5 |
| `--accent-ink` on `--accent` | 8.0:1 | 6.9:1 | 4.5 |
| `--signal` (pivot) on `--paper-read` | 5.03:1 | 10.2:1 | 3.0 (large) — exceeds the 4.5 body threshold anyway |
| `--gate` hairlines on `--paper-read` | 3.13:1 | 4.4:1 | 3.0 (non-text) |
| `--danger` on `--paper` | 5.6:1 | 8.1:1 | 4.5 |

The pivot passes at body-text contrast even though it is always ≥28px, so the anchor never depends
on size to be legible. `--rule` is under 3:1 by design and is therefore used **only** for decorative
dividers and unfilled progress track — never to carry meaning alone.

### 7.2 Focus

`:focus-visible` gets `outline: 2px solid var(--accent); outline-offset: 2px` with a matching
`--r1` radius, on a `--paper`-coloured `box-shadow` spacer so the ring is visible over `--panel` and
over `--accent` buttons alike. The stage itself is focusable (`tabindex="0"`) and shows an inset
2px `--accent` ring so keyboard users can tell they are driving the reader. Focus is never removed,
never `outline: none`. Focus order on `paused`: title/meta are not focusable; order is transport →
steppers → restart/new → read-as-text → library → rail.

### 7.3 Keyboard map (from `PLAN.md §4.4`, final)

| Key | Action |
|---|---|
| `space` | play / pause |
| `↓` | peek (toggle, or hold) |
| `←` `→` | ∓ 1 sentence |
| `shift` + `←` `→` | ∓ 1 paragraph |
| `↑` | wpm + 25 |
| `shift` + `↑` `↓` | wpm ± 25 |
| `[` `]` | words per flash − / + |
| `Esc` | back to idle / library |
| `Enter` (idle input) | load |
| `shift` + `Enter` (idle input) | newline |

`#progress` is a real `role="slider"` **with** `aria-valuemin/max/now/valuetext` *and* a keyboard
handler on `←/→/Home/End` — or it is a plain `div`. It must not ship as v1 does
(`index.html:49-50` + `app.js:326`), which is a broken ARIA contract. The markup here ships the
role; the implementer owes it the handler.

### 7.4 Screen readers

A surface that repaints five to fifteen times a second is unusable as a live region and must never
be announced. Therefore:

- `#stage` and everything inside it (`#gate`, `#flash`, `#railTop`, `#railBottom`, `#paraDot`,
  `#heading`, `#card`) is `aria-hidden="true"`. Permanently. Not toggled.
- `#readAsTextBtn` — **"Read as text"** — is a persistent, always-reachable control in the paused
  chrome. It reveals `#textView`: the whole document rendered as semantic `<h2>/<p>/<ul>/
  <blockquote>/<pre>`, serif, 34em. **This is the accessible rendering of the document**
  (`PLAN.md §5.4 A2`), not a fallback and not a lesser view. It is also just useful.
- `#peek` is `role="region"` `aria-label="Current paragraph"` and receives focus on open.
- `#srStatus` is the only live region: `role="status" aria-live="polite" aria-atomic="true"`,
  visually hidden, and updated at **state boundaries only** — "Loaded, 6,120 words", "Paused",
  "Playing", "Section 4, Rationale", "Finished". Never per chunk. Never per word.
- Every icon-only control carries an `aria-label` naming the action in the words a reader would use
  ("Back one sentence"), and the `▶/⏸` glyph inside is `aria-hidden`.
- `#libraryList` is a `<ul>`; each row's primary action is a `<button>` wrapping the title, and the
  forget control is a separate `<button aria-label="Forget BIP 341: Taproot">`.

---

## 8. Handoff — what `app.js` binds to

See the returned inventory. Two invariants the implementer must not break:

1. `--anchor` is read from CSS by JS if needed (`getComputedStyle`), never hard-coded to `38%` in
   two places.
2. `--signal` appears on `.pivot` and on `.peek-current`. If it shows up anywhere else in the
   reading surface, the direction is broken.

---

## 9. `/wordglide`, and the nav that reaches it

Added after v2 shipped, when the site gained a second product. `public/wordglide.html` is a static
document served by the same stylesheet and the same session control. It is not a seventh state: no
`data-state` transitions, no router, no engine. `body` carries `data-state="idle"` only so the
shared base rules pick the full `--paper` ground rather than the reading dim, plus `.product` so
§12's rules cannot reach the reader.

**The home page is the reader.** It was briefly a two-product chooser; that was the wrong shape —
the front door of a reading tool should be the thing you read with, not a menu standing in front of
it. `/read` existed for a day and now redirects to `/`, and `test/wordglide.mjs` fails if that
redirect is removed. `/?url=…` is native again, so the bookmarklet writes `/?url=` as it always did.

### 9.1 The nav

One sticky bar, on both pages: wordmark, `Reader`, `WordGlide`. It is the whole switching
mechanism — the products are named and reachable, and nothing else on either page has to carry
that job.

It carries **`.topbar` as well as `.nav`, deliberately.** §4 already hides `.topbar` in every
reading state, and the bar has to obey that: the reader's entire direction is that the chrome
leaves once words are moving, and a nav that stayed would be the one element on screen
contradicting it. The test asserts the class is still there, because a rename would silently
resurrect the bar mid-read.

Three smaller decisions:

- **Text, not pills.** Two destinations do not need two buttons. The current one is marked by
  weight *and* a 2px underline in `--accent`, so it still reads with colour unavailable.
- **The bar's own underline is the lit rule** — brightest at `--anchor`, fading to nothing at both
  ends — so even the nav is off-centre in the way the reading surface is.
- **It sits at `z-index: 39`, one below `.session`.** The gutter keeps them from overlapping at
  all, but if that ever slips, the theme disc stays on top and stays clickable rather than being
  swallowed by the bar — which is the exact defect §11 was rebuilt to fix once already.

The ground under the page is a fixed gradient layer, so a flat fill on the bar would show a seam.
It uses a `color-mix` tint plus a backdrop blur, with opaque `--paper` declared first as the
fallback.

### 9.2 What the page has to argue

Two products on one site is a liability unless the difference is stated in one breath. The page is
built around one sentence:

> RSVP Reader lifts the article **out** of its page and holds it at a column that never moves.
> WordGlide leaves the page alone and moves a guide **through** it.

Every design decision on it is the opposite of the corresponding one on the reader:

| | Reader (`/`) | `/wordglide` |
|---|---|---|
| Hero | the gate, centred on `--anchor`, sans, one flash at a time | a paragraph, left-aligned, serif, all of it visible at once |
| What moves in the hero | the words | the guide |
| Reading face | `--face-flash` (sans is the display face) | `--face-prose` — the thing demonstrated *is* page prose |
| Signal | `--signal`, amber, one glyph | `--glide`, green, one guide |

It is a product page, not an essay: the pitch, the live demo and the button are in the first frame,
the detail is eight short features on a hairline each, and the comparison is five rows. Roughly
twelve hundred words of prose became four hundred without dropping anything true.

### 9.3 The design pass, and what it removed

A later review against a list of generated-design tells found four of them on this page, all
introduced with it rather than inherited from the reader:

- a tracked-out eyebrow label above the `<h1>`, naming what the heading already named;
- a circular badge beside the heading;
- meta strings joined with middle dots (`space play · ← → word · click a word`);
- an arrow appended to link text (`Open RSVP Reader →`);
- a dashed, tracked-out *COMING SOON* pill doing the one job that needed plain words.

All five are gone. Each was chrome that would have fitted any subject, which is the definition of
the problem — none of them said anything about *this* product.

What stayed, deliberately: the mono uppercase subheads on `.feature h3` and `.install__col h3`.
They are the same idiom as the reader's own `.about h3`, which §3 chose on purpose ("subheads are
the utility face: they label sections of a document the way the readouts label the instrument"),
and diverging here would have made the two pages read as two sites. The project's existing system
outranks a general rule about capitals.

What replaced the badge is the page's one flourish, and it comes from the subject rather than from
a kit: **the wordmark is read by the product**. `WordGlide` sits on a 2px `--glide` underline the
width of the word, with the extension's own hand — same path, same geometry as `guide.ts` — resting
at the end of it, exactly where the cursor would be a moment after setting off. The mark is
absolutely positioned out of flow, so it can sit precisely where the guide would without any chance
of disturbing the heading, and it is `aria-hidden`, so the accessible name is `WordGlide`.

It does not move. A heading that animates while you are trying to read it is an effect; a guide
resting where it would have got to is an argument.

Everything else on the page got quieter to pay for it. That is the whole budget: one bold element,
the demonstration beside it, and nothing else asking for attention.

### 9.4 Two signals, each confined to its product

`--glide` is the extension's real guide colour, not a re-tint: `#386c46` on light grounds and
`#B7F58B` on dark, which is exactly what `wordglide/src/theme.ts` picks when it composites the
surface behind the text. 5.2:1 and 14.8:1 against `--paper`. Declared in all four theme blocks like
every other token, so the in-page toggle wins in both directions.

`--glide-fill` (`#edc96155`) is the highlight wash and is deliberately **not** theme-aware, because
the extension does not make it theme-aware either — `guide.ts` paints `.fragment` that exact value
on every ground. Copied literally rather than harmonised, on the principle that a demo which
prettifies the product is lying about it.

**§8.2's rule is unchanged.** `--signal` still means "the anchor, and nothing else" on a reading
surface. On `/wordglide` each product's colour appears in exactly two places: the demonstration and a 7px
`.kind-dot` before the eyebrow, plus the `Extension` tag in the nav. `--accent` stays the only interactive
colour on both pages, so a tinted button never competes with a demonstration for the eye — spend
the boldness in one place and keep everything around it quiet.

### 9.5 The demonstration

The page reimplements nothing. `glide-demo.js` runs on the extension's own numbers, so the
demonstration and the product cannot disagree about how the product behaves.

`.glide__page` holds real, selectable, screen-reader-readable prose. Each word is a bare
`<span class="gw">`; the whitespace between spans is ordinary text, so the paragraph copies,
reflows and reads exactly as written and degrades to plain prose with scripting off.

The guide is drawn in `#glideLayer`, an `inset: 0` overlay **above** the prose (`z-index: 2`) and
`pointer-events: none` throughout — the same relationship the extension's shadow-root overlay has
to the article it is reading. **The demo must never write into the prose.** That is the product
claim the page is making, so a demo that restyled its own words would be arguing against itself;
`test/wordglide.mjs` snapshots the paragraphs and fails on any change, or on any `class` or `style`
appearing on a `.gw`.

Timing and geometry are the extension's, taken from its source rather than eyeballed:

| | Value | From |
|---|---|---|
| Base | `60000 / wpm`, default 250, range 60–1000 | `core.ts` `durationFor`, `sanitizeSettings` |
| Clause `, ; :` | ×1.25 | `core.ts` |
| Sentence `. ! ?` | ×1.5, abbreviations excluded | `core.ts` |
| Paragraph end | ×1.8 | `core.ts` |
| Cursor sweep | linear across the whole word, leading edge → next word's leading edge | `guide.ts` `sweep` |
| Line return | no travel, and a 120 ms settle held before the guide moves on | `ARCHITECTURE.md` |
| Box travel | `min(130ms, duration × 0.3)`, `cubic-bezier(.22,.7,.24,1)`, 0 across a line | `guide.ts` `move` |
| Hand anchor | `x .394`, `y (1.94 − stroke × .485) / 32`, tip 1px under the text | `guide.ts` `sweep` |
| Fragment box | `+2px` each side, `+1px` above | `guide.ts` `move` |

The cursor carries no CSS transition: the sweep is driven frame by frame off the reading clock, the
way `guide.ts` drives it. A transition there would be a second, slower clock fighting the first.

### 9.6 The store button

The Chrome Web Store listing does not exist yet. The button is styled as the primary action —
because that is what it will be — but ships as a `<span role="link" aria-disabled="true">` with a
visible *Coming soon* badge and a working alternative beside it, never an `<a>`: a primary call to
action that goes nowhere is worse than one that says so.

There are two copies of it, in the hero and in the install section. `test/wordglide.mjs` asserts
that every one is *either* a real `<a href>` *or* plainly marked pending, and that they all agree
with each other — flipping one at launch and forgetting the other is exactly how a dead CTA
survives a release.

### 9.7 Motion, and when it does not run

The demo starts itself once, when it first scrolls into view, and never again. Leaving the
viewport pauses it; returning does **not** resume it. The extension refuses to resume itself after
an interruption on purpose, and a demo that contradicted that would misrepresent it. Hiding the tab pauses it.

Under `prefers-reduced-motion: reduce` it does not auto-run and does not interpolate: the guide
renders on the opening word, the box transition is removed, and every control — play, mode, speed, the arrow keys, click-a-word — still works. Reduced
motion means no unrequested animation, not no product.

### 9.8 Structure and restraint

Borders, fills, radii and shadows are spent by role, not stamped on everything. The only filled surfaces on the page are the demonstration panel — which stands for a page being
read — and the `glance` band, which is a readout rather than prose. The eight features are separated by a
hairline above each and nothing else; eight bordered rounded boxes would give the eye eight equal
edges and flatten the hierarchy. The install steps are numbered because they are a sequence that
must be followed in order; nothing else on either page is numbered.

`.versus` is a real `<table>` with real headers, because it is data read down whichever column the
visitor cares about. Below 560px the table stops
being a table and becomes two labelled readings per row — three columns at 360px is four words a
line.

### 9.9 Accessibility

- The demo prose is the content, not a decoration: it is never `aria-hidden`, unlike the reader's
  stage. Only `#glideLayer` is.
- The nav marks the current page with `aria-current="page"`, and exactly one link carries it.
- `.glide__page` is `role="group"`, `tabindex="0"`, labelled and described by its own key hints.
  `space` and the arrow keys bind **to that element**, not the document, so space still scrolls the
  page everywhere else.
- Mode is a real `radiogroup` of three `<input type="radio">` styled as a segmented control. Three
  buttons and a class would have been a lie about exclusivity.
- `#glideStatus` is a plain readout, deliberately **not** a live region: it changes up to sixteen
  times a second and would be unusable as one — the same reason `#stage` is never announced.
- The mark before the `<h1>` is `aria-hidden`, so the accessible name is `WordGlide`.
- The `versus` table names the column it argues for (`WordGlide`) in text, so the green heading is
  not carrying that meaning alone.
