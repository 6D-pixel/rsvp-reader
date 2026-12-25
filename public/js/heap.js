/* Words as blocks with weight, drawn on a canvas. js/physics.js moves them;
   this file gives them walls, a face and something to be thrown by.

   The front page has two heaps with the reading point between them, and the
   finish screen has one. Neither knows about the other: a heap is told to
   drop a word, lift one out or let everything go. */

import { World, Body, STEP, GRAVITY } from './physics.js';

const WALL = 120;
const PAD = 0.42;             // side padding of a block, in ems
const TALL = 1.5;             // height of a block, in ems
const FACE = '"Flex", sans-serif';

export class Heap {
  constructor(canvas, { still = false, post = false, onDraw = null } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext ? canvas.getContext('2d') : null;
    Object.assign(this, { still, post, onDraw });
    this.world = new World();
    this.size = 22;
    this.w = 0; this.h = 0;
    this.raf = 0; this.last = 0; this.debt = 0;
    this.grab = null;
    this.colours = { past: '#ff0000', ahead: '#0000ff', signal: '#ff00ff', block: '#ffffff', ink: '#000000' };
    if (this.ctx) this.listen();
  }

  recolour(c) { Object.assign(this.colours, c); this.draw(); }

  resize() {
    if (!this.ctx) return false;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return false;
    const dx = (w - this.w) / 2, dy = h - this.h;
    const changed = w !== this.w || h !== this.h;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.w = w; this.h = h;
    // Boxes, not lines: something moving fast has to land in a wall, not past it.
    const wall = (x, y, ww, hh) => this.world.add(new Body(x, y, ww, hh, { fixed: true }));
    this.world.walls = [];
    wall(w / 2, h + WALL / 2, w + WALL * 2, WALL);
    wall(-WALL / 2, h / 2 - 1000, WALL, h + 2400);
    wall(w + WALL / 2, h / 2 - 1000, WALL, h + 2400);
    // The post, and above it a wall nobody sees: the piles never mix.
    if (this.post) wall(w / 2, h / 2 - 1000, 8, h + 2000).inner = true;
    if (changed) for (const b of this.world.bodies) { b.x += dx; b.y += dy; }
    this.wake();
    return changed;
  }

  get postHeight() { return this.h * 0.44; }

  measure(word) {
    this.ctx.font = `600 ${this.size}px ${FACE}`;
    return this.ctx.measureText(word).width + this.size * PAD * 2;
  }

  /** Type size at which these words, heaped, cover `share` of `area` px². */
  fit(words, area, share, lo, hi) {
    if (!this.ctx) return;
    this.size = 20;
    const at20 = words.reduce((n, w) => n + this.measure(w), 0) * 20 * TALL;
    this.size = Math.max(lo, Math.min(hi, 20 * Math.sqrt((area * share) / (at20 || 1))));
  }

  drop(word, x, y, { read = false, vx = 0, vy = 0, va = 0, angle = 0 } = {}) {
    if (!this.ctx) return null;
    const b = new Body(x, y, this.measure(word), this.size * TALL, { angle });
    Object.assign(b, { word, read, vx, vy, va });
    // Let go in the middle, it has to clear the post before it can touch anything.
    b.ghost = this.post && read && x + b.ex > this.w / 2 - 4;
    this.world.add(b);
    this.wake();
    return b;
  }

  /** Sideways speed that brings a word let go at (x, y) down at `toX`. */
  aim(x, y, vy, toX) {
    const drop = Math.max(40, this.h - this.size * 2 - y);
    return (toX - x) / ((-vy + Math.sqrt(vy * vy + 2 * GRAVITY * drop)) / GRAVITY);
  }

  lift(b) { if (this.grab && this.grab.b === b) this.grab = null; this.world.remove(b); }
  release() { for (const b of this.world.bodies) b.falling = true; this.wake(); }
  clear() { this.world.clear(); this.grab = null; this.wake(); }
  jolt(x, y, power = 900) { this.world.blast(x, y, power, Math.max(180, this.h * 0.55)); this.wake(); }

  /* ── clock ───────────────────────────────────────────────────────────── */

  /** Run physics without showing it: how a still page gets a settled heap. */
  settle(seconds = 4) {
    for (let t = 0; t < seconds; t += STEP) this.world.step();
    this.draw();
  }

  wake() {
    if (this.raf || this.still || this.asleep || !this.ctx) return;
    this.last = 0;
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }
  sleep(v) {
    this.asleep = v;
    if (v) { cancelAnimationFrame(this.raf); this.raf = 0; } else this.wake();
  }

  tick(now) {
    this.raf = 0;
    // A dropped frame is caught up; a long stall is not replayed.
    this.debt = Math.min(0.05, this.debt + (this.last ? (now - this.last) / 1000 : STEP * 2));
    this.last = now;
    while (this.debt >= STEP) {
      this.debt -= STEP;
      if (this.grab) this.haul();
      this.world.step();
      for (const b of this.world.bodies) if (b.ghost && b.x + b.ex < this.w / 2 - 4) b.ghost = false;
    }
    for (const b of this.world.bodies) if (b.y > this.h + 300) this.world.remove(b);
    const busy = this.draw(now);
    this.quiet = busy || this.grab || this.world.motion > 12 ? 0 : (this.quiet || 0) + 1;
    if (this.quiet < 60) this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  /* ── hands ───────────────────────────────────────────────────────────── */

  listen() {
    const at = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const under = (x, y) => this.world.bodies.findLast((b) => !b.falling && b.contains(x, y));
    this.canvas.addEventListener('pointerdown', (e) => {
      const [x, y] = at(e);
      const b = under(x, y);
      // A finger has to be able to scroll past, so touch flicks and a mouse drags.
      if (b && e.pointerType === 'mouse') {
        this.grab = { b, x, y, u: (x - b.x) * b.c + (y - b.y) * b.s, v: (y - b.y) * b.c - (x - b.x) * b.s };
        this.canvas.setPointerCapture(e.pointerId);
      } else this.jolt(x, y);
      this.canvas.dataset.grab = this.grab ? 'held' : '';
      if (this.onHand) this.onHand();
      this.wake();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const [x, y] = at(e);
      if (this.grab) { this.grab.x = x; this.grab.y = y; this.wake(); }
      else if (e.pointerType === 'mouse') this.canvas.dataset.grab = under(x, y) ? 'near' : '';
    });
    for (const t of ['pointerup', 'pointercancel']) {
      this.canvas.addEventListener(t, () => { this.grab = null; this.canvas.dataset.grab = ''; });
    }
  }

  /* Pull the point that was picked up towards the hand. It swings, because the
     pull is applied where the word is held and not at its middle. */
  haul() {
    const { b, x, y, u, v } = this.grab;
    const rx = u * b.c - v * b.s, ry = u * b.s + v * b.c;
    const want = [(x - b.x - rx) * 16, (y - b.y - ry) * 16];
    const ex = want[0] - (b.vx - b.va * ry), ey = want[1] - (b.vy + b.va * rx);
    b.vx += ex * 0.5; b.vy += ey * 0.5;
    b.va = (b.va + (rx * ey - ry * ex) / (b.hw * b.hw + b.hh * b.hh) * 0.35) * 0.97;
  }

  /* ── drawing ─────────────────────────────────────────────────────────── */

  block(word, x, y, angle, colour, alpha = 1) {
    const { ctx, dpr, size } = this;
    const w = this.measure(word), h = size * TALL;
    const c = Math.cos(angle) * dpr, s = Math.sin(angle) * dpr;
    ctx.setTransform(c, s, -s, c, x * dpr, y * dpr);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = colour;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 4); else ctx.rect(-w / 2, -h / 2, w, h);
    ctx.fill();
    ctx.fillStyle = this.colours.block;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(word, 0, size * 0.34);      // measure() has just set the font
    ctx.globalAlpha = 1;
  }

  draw(now = performance.now()) {
    const { ctx, w, h, dpr } = this;
    if (!ctx || !w) return false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.post) {
      ctx.fillStyle = this.colours.signal;
      ctx.fillRect(Math.round((w / 2 - 2) * dpr), Math.round((h - this.postHeight) * dpr), Math.round(4 * dpr), Math.round(this.postHeight * dpr));
    }
    for (const b of this.world.bodies) {
      this.block(b.word, b.x, b.y, b.a, b.read ? this.colours.past : this.colours.ahead);
    }
    return this.onDraw ? this.onDraw(now) : false;
  }
}
