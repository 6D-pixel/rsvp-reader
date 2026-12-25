/* The Stream view: one line of the whole article with the current words in the
   middle of it. Read words trail off to the left, unread ones wait on the
   right, all at their ordinary width.

   The line is a mass on a critically damped spring. Each step adds distance
   and keeps whatever speed it already had, so at pace it flows and at rest it
   stops dead, without overshooting: overshoot would move the letter your eye
   is holding. */

export class Line {
  constructor(canvas, { weight = 500, anchor = 0.5, still = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext ? canvas.getContext('2d') : null;
    Object.assign(this, { weight, anchor, still });
    this.size = 48;
    this.words = []; this.widths = new Map();
    this.from = 0; this.to = 0; this.pivot = 0; this.at = 0;
    this.x = 0; this.v = 0; this.stiff = 34; this.t0 = 0; this.raf = 0;
    this.colours = { ink: '#000000', past: '#ff0000', aheadText: '#0000ff', signal: '#ff00ff' };
  }

  recolour(c) { Object.assign(this.colours, c); this.request(); }
  refont() { this.widths.clear(); this.settle(); this.request(); }
  setWords(words) { this.words = words; this.from = this.to = 0; this.x = this.v = 0; this.settle(); this.request(); }

  resize(size = this.size) {
    if (!this.ctx) return;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (size !== this.size) this.widths.clear();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    Object.assign(this, { size, w, h });
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.settle(); this.request();
  }

  width(text) {
    let n = this.widths.get(text);
    if (n === undefined) {
      this.ctx.font = `${this.weight} ${this.size}px "Flex", sans-serif`;
      n = this.ctx.measureText(text).width;
      if (this.widths.size > 6000) this.widths.clear();
      this.widths.set(text, n);
    }
    return n;
  }
  get space() { return this.size * 0.27; }

  /* Distance from the first current word to the centre of the pivot letter. */
  settle() {
    this.at = 0;
    if (!this.ctx || !this.words.length) return;
    let left = this.pivot, at = 0;
    for (let i = this.from; i < this.to; i++) {
      const w = this.words[i];
      if (left < w.length) { this.at = at + (this.width(w.slice(0, left)) + this.width(w.slice(0, left + 1))) / 2; return; }
      left -= w.length + 1;
      at += this.width(w) + this.space;
    }
  }

  moveTo(from, to, pivot, ms = 140) {
    if (!this.ctx) return;
    const was = this.from, wasAt = this.at;
    this.advance(performance.now());
    this.from = from; this.to = Math.min(to, this.words.length); this.pivot = pivot;
    this.settle();
    const lo = Math.min(was, from), hi = Math.max(was, from);
    // A long seek is a jump: nobody can follow forty words going past at once.
    if (this.still || !ms || !this.w || hi - lo > 24) { this.x = this.v = 0; this.request(); return; }
    let d = 0;
    for (let i = lo; i < hi; i++) d += this.width(this.words[i]) + this.space;
    this.x += (from < was ? -d : d) + this.at - wasAt;
    this.stiff = 5200 / ms;
    this.request();
  }

  /* Exact solution of the spring, so it lands the same at any frame rate. */
  advance(now) {
    const t = Math.min(0.1, Math.max(0, (now - (this.t0 || now)) / 1000));
    this.t0 = now;
    if (!this.x && !this.v) return;
    const k = this.stiff, b = this.v + k * this.x, e = Math.exp(-k * t);
    this.v = (b - k * (this.x + b * t)) * e;
    this.x = (this.x + b * t) * e;
    if (Math.abs(this.x) < 0.2 && Math.abs(this.v) < 5) this.x = this.v = 0;
  }

  request() {
    if (this.raf || !this.ctx) return;
    this.raf = requestAnimationFrame((now) => {
      this.raf = 0;
      this.advance(now);
      this.draw();
      if (this.x || this.v) this.request(); else this.t0 = 0;
    });
  }

  draw() {
    const { ctx, w, h, dpr, words } = this;
    if (!w || !words.length) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = `${this.weight} ${this.size}px "Flex", sans-serif`;
    const mid = w * this.anchor, y = Math.round(h / 2 + this.size * 0.35);
    const start = mid + this.x - this.at;
    const put = (i, x, colour) => {
      const text = words[i], wide = this.width(text);
      const current = i >= this.from && i < this.to;
      // Fades towards the edges, so the line has no hard ends.
      const far = Math.min(1, Math.abs(x + wide / 2 - mid) / (w / 2));
      ctx.globalAlpha = current ? 1 : Math.max(0, 0.95 * (1 - far ** 1.6));
      ctx.fillStyle = colour;
      ctx.fillText(text, x, y);
      if (x > mid || x + wide <= mid) return;
      // Whichever letter is on the middle is lit, so the lit point never moves.
      let k = 0;
      while (k < text.length - 1 && x + this.width(text.slice(0, k + 1)) <= mid) k++;
      const a = x + this.width(text.slice(0, k)), b = x + this.width(text.slice(0, k + 1));
      ctx.save();
      ctx.beginPath(); ctx.rect(a, 0, b - a, h); ctx.clip();
      ctx.clearRect(a, 0, b - a, h);
      ctx.globalAlpha = 1; ctx.fillStyle = this.colours.signal;
      ctx.fillText(text, x, y);
      ctx.restore();
    };
    let x = start;
    for (let i = this.from; i < words.length && x < w; i++) {
      put(i, x, i < this.to ? this.colours.ink : this.colours.aheadText);
      x += this.width(words[i]) + this.space;
    }
    x = start;
    for (let i = this.from - 1; i >= 0 && x > 0; i--) {
      x -= this.width(words[i]) + this.space;
      put(i, x, this.colours.past);
    }
    ctx.globalAlpha = 1;
  }
}
