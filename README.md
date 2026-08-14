# RSVP Reader

A speed reader that takes a **URL** and shows **several words per flash**.

Existing tools do one or the other: paste-only readers chunk properly, while
URL-capable ones flash a single word at a time. This does both.

## Running it

    npm install
    npx vercel dev

Then open http://localhost:3000.

## How it works

- `api/extract.js` — serverless function. Fetches the URL server-side (which
  sidesteps CORS), runs Mozilla Readability over it, and returns clean prose.
- `public/` — static frontend. Tokenises the text, groups it into chunks, and
  flashes them on a timer.

## Reading features

| Feature | Notes |
|---|---|
| Words per flash | 1–6, adjustable mid-read without losing your place |
| Speed | 100–1000 wpm |
| Focus letter | Optimal-recognition-point highlight, anchored on the longest word in the chunk |
| Punctuation pauses | Sentence ends get ~1.9×, commas ~1.35× |
| Long-word scaling | Words over 8 characters get proportionally more time |
| Resume | Position is stored per article and restored on reload |
| Deep links | `/?url=https://…` loads straight into the reader |

Keyboard: space play/pause, ← → step, ↑ ↓ speed, R restart.

## Security

`api/extract.js` fetches arbitrary user-supplied URLs, so it is an SSRF surface.
It rejects non-http(s) schemes, loopback, link-local (including cloud metadata at
`169.254.169.254`), private ranges, and `.internal`/`.local` hostnames before
making a request. Responses are capped at 5 MB and time out after 12s.

Run `node test/smoke.mjs` to verify those guards still hold.
