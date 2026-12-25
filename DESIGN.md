# RSVP Reader — Design Specification (v2)

Status: **§11 is the current visual direction** and replaces the palette, type and front page
described before it. The behaviour rules in §1 to §10 (one paint per flash, chrome that leaves,
the session gutter) still hold. The original status line follows.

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

## 9. Cool slate — the pass that fixed the gate

> **Superseded by §10 for colour.** The shape this pass settled — flat ground, alternating bands,
> demonstration first on both pages, 17px body — is still the design. Only the hues moved, and
> §10 says where to. §9.1 is kept in full because it is the record of a live product bug and the
> recipe for catching it again.

Replaces the Blueprint pass, which replaced the warm-paper original. Specified with the client
before any code this time, which is why the shape stuck.

| | |
|---|---|
| Palette | Cool slate — a hint of blue in the greys, no warmth |
| Ground | **Flat.** No texture, no gradient, no grid. Structure comes from alternating bands. |
| Default theme | Follows the system; both themes get equal care |
| Both pages | The live demonstration first and at full width, then the words, then the action |
| Type | `--t-md` 17px and the whole scale with it |

### 9.1 The bug this pass was really about

The client could not tell whether the gate was working: *"lines above and below, words appearing
in middle of it, but the words are not really in the center part."*

Measured in a browser rather than reasoned about — the anchor rails sat at x=633.1 and the pivot
glyph at x=766.2. **133px apart**, with the flash box 158px tall instead of ~53.

`.flash` is `white-space: pre`, and both `.flash` elements carried a newline plus twelve spaces of
indentation before `<span class="pivot">`. Under `pre`, that whitespace *renders*: the newlines
became blank lines and the indent became spaces that shoved the pivot off the anchor. So the
product's central claim — one letter pinned to the column the hairlines mark — was false in the
shipped reader, not just in the demo. It had been true since the gate was built.

Both elements are now whitespace-free with a comment on each saying why, because it is invisible
in the source and the next person to tidy the indentation will reintroduce it. Any line break
inside a `.flash` must fall *within a tag*.

**Verify it numerically, never by eye.** `test`-adjacent check, run against a deployment:

```js
Math.abs(pivotGlyphRect.left - railRect.left)  // must be < 3; was 133.1
flashRect.height                                // ~53 at 48px type; was 158
```

### 9.2 Colour — superseded, see §10.2

Four theme blocks, as always. `--paper-alt` is new and carries the second band. The values below
are the slate set; §10.2 has the green one that replaced it.

| Token | Light | Dark | On `--paper` |
|---|---|---|---|
| `--paper` | `#FAFBFC` | `#0D1117` | the ground |
| `--paper-alt` | `#EFF2F6` | `#161B22` | the band |
| `--panel` | `#FFFFFF` | `#1C232C` | input, demo surface |
| `--ink` | `#1C2430` | `#E6EDF3` | 14.1:1 |
| `--ink-soft` | `#5A6675` | `#8B98A8` | 5.7:1 |
| `--accent` | `#2563EB` | `#6BA6FF` | 5.0:1 |
| `--signal` | `#B45309` | `#FBBF24` | 5.4:1 |
| `--glide` | `#15803D` | `#4ADE80` | 5.1:1 |

The accent is `#2563EB`, not the `#2F6FEB` it was chosen as: that measured **4.43:1**, under the
line for body text. Worth stating because the difference is invisible and the failure is not.

`--signal` is the only warm value in the set and exists for a single glyph. That is the whole
reason the rest runs cool — §1's rule survives every redesign: *when you see warm, you are looking
at the anchor.*

### 9.3 The ground, and the band

Flat in every theme and every state. `--grid`, `--paper-size` and both grid grounds are gone;
`body::before` paints `--paper` and nothing else.

Structure is `.band`, which puts a section on `--paper-alt`:

```css
.band {
  background: var(--paper-alt);
  box-shadow: 0 0 0 100vmax var(--paper-alt);
  clip-path: inset(0 -100vmax);
}
```

The shadow paints the tint out to the window on both sides without the element leaving its
container, so sections keep their max-width and gutter; the clip trims the overhang, which is what
stops it producing a horizontal scrollbar. **Nothing is ever drawn behind running text** — that was
the failure of the grid, and it is the rule this replaces it with.

No reading-state override is needed: `#idleView` is `[hidden]` while reading.

### 9.4 Both pages lead with the demonstration

The gate is 14rem and spans the sheet; `/wordglide` stacks rather than splitting so its demo is
full size too. Two columns would have put each demo in whichever track it was given, and the demo
is the argument both pages make.

**The gate carries a caption**: *"A live demonstration — the article is running past one fixed
point at 350 words per minute."* Nothing on the page had ever said the moving words were
deliberate, which is how the product's signature behaviour came to read as a fault. A sentence
fixes what more drawing could not.

The nav wordmark is a `<p>`, so each page's one `<h1>` is its claim.

### 9.5 What was removed, and why

The Blueprint dimension line and callout annotated the home gate with `38%` and a leader. They
went. Drawing *more* lines beside a gate somebody already found confusing was the opposite of what
it needed.

The figure on `/wordglide` survives, because it does something prose cannot: it shows the sweep,
the line-return and the 120 ms settle at once, with the diagonal the guide does not take drawn
faint, directly beside the live demo they can be checked against.

### 9.6 Things measured, not assumed

Every one of these was found by screenshotting and measuring a real deployment, and none would
have been caught by reading the CSS:

- `.pre` / `.post` inherit `--signal` from `.pivot`, so the whole flash took the anchor colour.
- The whitespace bug above.
- `.dim` measured 38% of the stage while `--anchor` resolves against `.gate`, which is capped and
  centred — the line pointed at blank paper.
- `em` resolves against the element's *own* font size: the same offset meant 68px on `.dim` (which
  inherits the gate's 48px) and 15px on `.callout` (11px mono), so one annotation clipped out of
  the box and the other landed on the word it labelled.
- `.topbar` still carried `max-width: 46rem` from the original design, so the full-bleed nav
  painted a 736px panel floating in the middle of the window.

### 9.7 Accessibility

- Contrast verified per table above; every value past 4.5:1 on the ground it sits on.
- The demo prose on `/wordglide` is content and is never `aria-hidden`; only the guide layer is.
- Exactly one `<h1>` per page, and one `aria-current="page"` in the nav.
- `#glideStatus` is a plain readout, deliberately not a live region — it changes up to sixteen
  times a second.
- The nav fits at 360px with 8px clear of the session disc, measured.


## 10. The extension's green — the current direction

The client asked for the site to be themed in the colours the extension actually uses, for the
demonstration to run the red dot instead of the hand, for the *Get it* section to be fixed, and for
the reader's page to stop explaining itself at length and do something enjoyable instead.

None of the colours below were picked to look like the extension. They are read out of
`wordglide/src` and pasted:

| From | Value | Where it lands here |
|---|---|---|
| `core.ts` `palette.green` | `#386c46` | `--accent`, `--glide` (light) |
| `theme.ts` dark-surface guide | `#b7f58b` | `--accent`, `--glide` (dark) |
| `guide.ts` `.fragment` fill | `#edc961` | `--signal` (dark), `--glide-fill` |
| `guide.ts` cursor fill | `#fffdf5` | `--panel` (light) |
| `core.ts` `palette.red` | `#dc2626` | `--dot` |

### 10.1 Why green is the instrument and amber is the destination

The extension draws a green guide and lights the word under it in amber. That is a complete
argument about attention — *this is the thing moving, that is the thing to look at* — and it is
the same argument the reader makes with a still amber pivot in a cool frame. One palette says both,
so one palette is what both pages get. §1's rule is unchanged and is now true of two products:
**when you see warm, you are looking at the thing your eye is being sent to.**

The green is the reader's accent too, so the two products stopped being colour-coded. The nav and
the `.versus` table still name which is which, and the demonstration's red dot is the only mark on
either page that is neither green nor amber — which is the point of it.

### 10.2 Colour

| Token | Light | Dark | On `--paper` (light / dark) |
|---|---|---|---|
| `--paper` | `#F7F9F4` | `#0E1310` | the ground |
| `--paper-alt` | `#EAEEE4` | `#151B16` | the band |
| `--panel` | `#FFFDF5` | `#1A221B` | input, demo surface, the one card |
| `--ink` | `#18251B` | `#E7EFE4` | 15.0 / 16.0 |
| `--ink-soft` | `#4F5C50` | `#98A796` | 6.7 / 7.4 |
| `--accent` | `#386C46` | `#B7F58B` | 5.8 / 14.7 |
| `--signal` | `#9A5B06` | `#EDC961` | 5.1 / 11.7 |
| `--glide` | `#386C46` | `#B7F58B` | 5.8 / 14.7 |
| `--dot` | `#DC2626` | `#DC2626` | 4.7 / 3.4 on `--panel` |
| `--gate` | `#7B8C7C` | `#7E8F7D` | 3.4 / 5.5 — a graphic, 3:1 floor |

`--dot` is the one value that does not adapt, and deliberately: `theme.ts` only re-picks the guide
colour in `auto` mode, and red is an explicit choice, so the extension paints `#dc2626` on a dark
article too. 3.4:1 on the dark panel clears the 3:1 floor for a non-text graphic. Flattering it
would be the demo lying about the product.

Dark is not the light set dimmed. `theme.ts` reads the surface it is about to draw on and swaps
the guide to `#b7f58b` the moment that surface goes dark; the stylesheet does the same thing at
the same value, so the site and the extension change colour together and for the same reason.

### 10.3 The demonstration runs the dot, and the dot leaves a trail

`cursorIcon('dot')` is one circle filling a 32-unit viewBox, and `sweep()` anchors it by its
horizontal centre and its **top** edge, so it hangs one pixel under the word rather than sitting on
the baseline. The hand is the extension's default shape; the dot is the one worth showing, because
it is the only shape that leaves a trail — and the trail is the thing the client actually asked
about when they said *"see how it is animated."*

The trail is `guide.ts`'s, arithmetic included:

| | |
|---|---|
| Mark diameter | cursor size × 12/32 |
| Fade | 30% → 0, 180ms, linear, `forwards` |
| Alive at once | 16 maximum |
| Dropped when | same line (within 4px), moving right, step under 80px |
| Cleared on | a line return, a pause, a mode change, a jump to another word |

Two things differ from the extension and both are stated where they are set: the colour comes from
CSS rather than an inline style, so the dot and its trail follow the theme together; and the demo
runs a 14px dot rather than the popup's 24px default, because its prose is set at `--t-lg` to be
read across a room. 14 is inside the 1–30 range `core.ts` clamps a dot to, so it is a setting,
not a liberty.

### 10.4 *Get it* — a grid container ate the sentences

The client's screenshot showed `github.com/6D-pixel/wordglide` overprinting the word *then*,
`chrome://extensions` overprinting *or*, and `npm install && npm run build` broken one word per
line, all inside a column about 24px wide.

`.steps li` was `display: grid` with `grid-template-columns: 1.5rem 1fr`. **A grid container makes
a grid item of every child**, and the children of a step are the `<a>`, the `<code>` and the
`<strong>` inside its sentence — each one was promoted out of the text, dropped into the next free
track, and overflowed straight across the words beside it. Contiguous runs of text became anonymous
grid items and landed in the other track. The ordinal is positioned out of flow now and the
sentence stays a sentence.

The second half of *"this section does not look good"* was a 600px void: two equal columns, one
holding a button and two lines, the other holding five steps. They were never equal. The store
button leads in a card at full width and the steps follow underneath, and the card wraps on its own
where the sentence and the button stop fitting side by side rather than at a guessed breakpoint.

### 10.5 The reader's page says less, and does more

*"We don't need to write a big explanation for what this is."* `.about` went from seven headed
sections and roughly 640 words to three paragraphs and about 240: what it is, what the hairlines
are for, where the data goes. Enough real markup that a single-page app is still indexable, which
is the only reason the section exists. `.about h3` went with it — chapter headings over one
paragraph each.

In its place, `js/cursor.js`: the front page replaces the mouse cursor with the extension's dot and
its trail. It is the honest version of the joke, because both products are the same idea — something
small and moving that your eye can follow — and the cursor can say so without another paragraph.
Over anything clickable the dot opens into the extension's **outline** mode: same colour, hollow,
big enough to ring what it is pointing at.

Four refusals, all measured:

- no fine pointer, no cursor — a touch screen has none to replace.
- `prefers-reduced-motion` mounts nothing at all; the native arrow is back.
- it lives in the idle states only. Load a document and the native cursor returns, because from
  that point the page is an instrument. §6 already hides the cursor over the stage while words
  are flashing and that rule has to keep winning.
- text fields keep the I-beam. Specificity does it — `body.has-pointer *` is (0,1,1) and beats
  every single-class `cursor:` in the sheet, and the input rule is the same weight and comes
  after. No `!important` anywhere.

Both pages load it. Inside `/wordglide`'s demonstration panel it hands the cursor straight back to
the browser — that box already has a red dot sweeping it, and *the guide is the only thing moving*
is the claim the whole page makes, so a second identical dot roaming the same box would be arguing
against it. The cede is in two places and needs both: `data-shape="cede"` hides the drawn dot, and
`body.has-pointer .glide__page` at (0,2,0) restores the native one. Either alone leaves half a
cursor behind.

### 10.6 The footer

Three links on one line is a colophon, not a footer. The end of either page is the one place where
the *other* product is the most useful thing on the screen, so that is what most of it is now: the
page's own mark and a sentence, the other product as a named link with a sentence, and a fine line
carrying both sources and the privacy claim.

The one piece of decoration is the divider. It is `.rule-lit-before` — §3's lit rule, which is
brightest at `--anchor` and fades to nothing at both ends — with the guide's dot resting on that
same column. Everything on this site happens at 38%: the pivot is pinned there, every rule is
brightest there, and now the page closes there. On `/wordglide` the same mark reads as the guide
having finished the last line. `left: var(--anchor)`, never a number of its own; the test fails if
that is ever hard-coded.

The cross-link's underline is the WordGlide wordmark's green, and it turns `--dot` red on hover —
the guide arriving. That is the only hover effect on either page, and it is spent here.

`.sitefoot__fine` uses `justify-content: space-between`, not `margin-left: auto` on the second
item: auto-margin holds its indent when the row wraps, so on a phone the privacy line arrived
pushed halfway across the screen. `space-between` puts a wrapped line's only item back at the left,
with no breakpoint to get wrong.

### 10.7 Measured, not assumed

- Pivot against the anchor rail: **0.0px** at 1512, 390 and 360px; flash box one line tall.
- Horizontal overflow 0px on both pages, both themes, at 1440 and 390.
- Trail alive: 11–12 marks steadily, dropping to 1 at a line return and refilling — which is the
  clear-on-line-return rule, observed rather than asserted.
- The pointer: 14 behavioural checks, including reduced motion and a touch context mounting
  nothing, and the native cursor returning the moment `data-state` leaves idle.
- The footer dot: 0.0px off the anchor column and 0.5px off the 1px rule's centre — i.e. on it —
  on both pages, both themes, at 1280 and 390.
- No console errors on either page in either theme.

---

## 11. The pile

An article is a pile of words. The front page heaps the unread ones on the right, holds each group
still in the middle long enough to be read, and drops it on the read pile on the left. It replaces
the Doppler pass (circular wavefronts and a squeezed line), which the client found cool but did not
like; its palette, type and page structure were kept.

- **Colour is position.** `--past` coral has been read, `--ahead` marigold has not (and `--accent`, the
  same marigold, is every button that takes you there), `--signal` pink is the letter on the anchor and the
  post between the piles. The progress bar, library rows, contents and speed slider use the same
  split. Coral is only ever large text or a fill.
- **The physics is real** (`js/physics.js`): an impulse solver for boxes with friction and spin, 120
  steps a second. Words can be picked up and thrown; a click or tap elsewhere knocks the pile.
- **Nothing crosses the reading line.** Words arrive from under it and leave from under it.
- **It stops at the front door.** While reading there is only the line. The pile returns on the
  finish screen, made of the words you just read.
- Reduced motion shows one settled frame. The front page has a pause button.

**One axis.** `--anchor` is 50%, and the pivot is the letter nearest the middle of the group rather
than the classic recognition point, so groups sit centred on it. Headings and controls are centred;
running text stays ranged left in a centred column. The wordmark and theme control share `--edge`
with the page's container, so nothing has an inset of its own.

Type: Google Sans Flex for the interface and the line, Literata for sustained prose. Both OFL,
self-hosted, 172 KB together.

**One palette, two grounds.** A games table: green felt with the words as painted tiles. Marigold
`#FFC933` is unread and every button, coral `#FF7350` is read, pink is the anchored letter. The
piles sit on felt in both themes (`.felt`). Dark pages are the felt (`#0B2A22`); light pages are a pale
tint of it (`#F1F8F2`), where tracks and stream words use darker marigold and coral, and links are
green. Earlier red-and-blue versions were turned down: the client did not want a blue theme. Copy
names the piles by side, never by colour.
