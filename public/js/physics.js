/* =========================================================================
   A small rigid-body engine for boxes: gravity, stacking, friction, spin.

   Impulse solver in the style of Box2D-Lite. Two boxes are tested on their
   four face normals, the touching face is clipped to at most two contact
   points, and each point is solved a few times per step. Last step's impulses
   are reused as the starting guess (warm starting), which is what lets a heap
   come to rest instead of shivering.

   DOM-free, units are pixels and seconds, y points down. test/physics.mjs
   drives it under node.
   ========================================================================= */

export const STEP = 1 / 120;
const ITERATIONS = 8;
export const GRAVITY = 2400;
const FRICTION = 0.45;
const BOUNCE = 0.18;
const BOUNCE_ABOVE = 160;     // slower contacts than this do not bounce
const SLOP = 0.4;             // overlap left alone, so resting contacts persist
const PUSH = 0.18;            // share of the remaining overlap undone per step
const MAX_SPEED = 2600;       // under one wall thickness per step
const MAX_SPIN = 14;

const clamp = (n, lo, hi) => (n < lo ? lo : n > hi ? hi : n);
let nextId = 1;

export class Body {
  constructor(x, y, w, h, { fixed = false, angle = 0 } = {}) {
    this.id = nextId++;
    this.x = x; this.y = y; this.a = angle;
    this.vx = 0; this.vy = 0; this.va = 0;
    this.hw = w / 2; this.hh = h / 2;
    this.fixed = fixed;
    const m = w * h;
    this.im = fixed ? 0 : 1 / m;
    this.ii = fixed ? 0 : 12 / (m * (w * w + h * h));
    this.falling = false;     // true: passes through everything
    this.ghost = false;       // true: only the room's own walls stop it
    this.sync();
  }

  sync() {
    this.c = Math.cos(this.a); this.s = Math.sin(this.a);
    this.ex = Math.abs(this.c) * this.hw + Math.abs(this.s) * this.hh;
    this.ey = Math.abs(this.s) * this.hw + Math.abs(this.c) * this.hh;
  }

  contains(px, py) {
    const dx = px - this.x, dy = py - this.y;
    return Math.abs(dx * this.c + dy * this.s) <= this.hw && Math.abs(dy * this.c - dx * this.s) <= this.hh;
  }
}

/* Contact points between two boxes: [{ x, y, sep, id }] with the normal (nx, ny)
   pointing from a to b, or null. */
function collide(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) > a.ex + b.ex || Math.abs(dy) > a.ey + b.ey) return null;

  let best = -Infinity, axis = -1, nx = 0, ny = 0;
  for (let i = 0; i < 4; i++) {
    const o = i < 2 ? a : b;
    const ax = i % 2 ? -o.s : o.c, ay = i % 2 ? o.c : o.s;
    const d = dx * ax + dy * ay;
    const ra = Math.abs(ax * a.c + ay * a.s) * a.hw + Math.abs(ay * a.c - ax * a.s) * a.hh;
    const rb = Math.abs(ax * b.c + ay * b.s) * b.hw + Math.abs(ay * b.c - ax * b.s) * b.hh;
    const sep = Math.abs(d) - ra - rb;
    if (sep > 0) return null;
    // Prefer the axis already chosen unless another is clearly better: flipping
    // between near-equal faces throws away the warm start.
    if (sep > best + 0.05 * Math.abs(best === -Infinity ? 0 : best) + 0.01 || axis < 0) {
      best = sep; axis = i;
      const sign = d < 0 ? -1 : 1;
      nx = ax * sign; ny = ay * sign;
    }
  }

  const ref = axis < 2 ? a : b, inc = axis < 2 ? b : a;
  const rx = axis < 2 ? nx : -nx, ry = axis < 2 ? ny : -ny;      // out of ref
  const reach = axis % 2 ? ref.hh : ref.hw, side = axis % 2 ? ref.hw : ref.hh;

  // The face of the other box that looks most directly back at it.
  const lx = rx * inc.c + ry * inc.s, ly = ry * inc.c - rx * inc.s;
  let face, p, q;
  if (Math.abs(lx) * 1 > Math.abs(ly)) {
    const sx = lx > 0 ? -1 : 1; face = lx > 0 ? 0 : 1;
    p = [sx * inc.hw, -inc.hh]; q = [sx * inc.hw, inc.hh];
  } else {
    const sy = ly > 0 ? -1 : 1; face = ly > 0 ? 2 : 3;
    p = [-inc.hw, sy * inc.hh]; q = [inc.hw, sy * inc.hh];
  }
  const world = ([u, v]) => [inc.x + u * inc.c - v * inc.s, inc.y + u * inc.s + v * inc.c];
  p = world(p); q = world(q);

  // Clip that face to the width of the reference face.
  const tx = -ry, ty = rx;
  const along = (v) => (v[0] - ref.x) * tx + (v[1] - ref.y) * ty;
  for (const s of [-1, 1]) {
    const dp = along(p) * s - side, dq = along(q) * s - side;
    if (dp > 0 && dq > 0) return null;
    if (dp > 0 || dq > 0) {
      const t = dp / (dp - dq);
      const cut = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      if (dp > 0) p = cut; else q = cut;
    }
  }
  const points = [];
  [p, q].forEach((v, k) => {
    const sep = (v[0] - ref.x) * rx + (v[1] - ref.y) * ry - reach;
    if (sep <= 0) points.push({ x: v[0], y: v[1], sep, id: axis * 16 + face * 2 + k, pn: 0, pt: 0 });
  });
  return points.length ? { nx, ny, points } : null;
}

export class World {
  constructor() { this.bodies = []; this.walls = []; this.pairs = new Map(); }

  add(b) { (b.fixed ? this.walls : this.bodies).push(b); return b; }
  remove(b) { this.bodies = this.bodies.filter((o) => o !== b); }
  clear() { this.bodies = []; this.pairs.clear(); }

  /** Highest speed of any body, for deciding when nothing needs drawing. */
  get motion() {
    return this.bodies.reduce((m, b) => Math.max(m, Math.abs(b.vx), Math.abs(b.vy), Math.abs(b.va) * b.hw), 0);
  }

  blast(x, y, power, radius) {
    for (const b of this.bodies) {
      const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) || 1;
      if (d > radius) continue;
      const f = power * (1 - d / radius);
      b.vx += (dx / d) * f; b.vy += (dy / d) * f - f * 0.5;
      b.va += (dx > 0 ? 1 : -1) * f * 0.004;
    }
  }

  step(dt = STEP) {
    const { bodies, walls } = this;
    for (const b of bodies) {
      b.vy += GRAVITY * dt;
      b.vx *= 0.9985; b.va *= 0.995;
      b.sync();
    }

    const live = new Map(), list = [];
    const meet = (a, b) => {
      const hit = collide(a, b);
      if (!hit) return;
      const key = a.id * 1e6 + b.id;
      const old = this.pairs.get(key);
      hit.a = a; hit.b = b;
      if (old) for (const p of hit.points) {
        const q = old.points.find((o) => o.id === p.id);
        if (q) { p.pn = q.pn; p.pt = q.pt; }
      }
      live.set(key, hit); list.push(hit);
    };
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.falling) continue;
      for (const w of walls) if (!a.ghost || !w.inner) meet(w, a);
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (!b.falling && !a.ghost && !b.ghost) meet(a, b);
      }
    }
    this.pairs = live;

    const apply = (h, p, ix, iy) => {
      const { a, b } = h;
      a.vx -= ix * a.im; a.vy -= iy * a.im; a.va -= (p.ax * iy - p.ay * ix) * a.ii;
      b.vx += ix * b.im; b.vy += iy * b.im; b.va += (p.bx * iy - p.by * ix) * b.ii;
    };
    const speed = (h, p) => [
      h.b.vx - h.b.va * p.by - h.a.vx + h.a.va * p.ay,
      h.b.vy + h.b.va * p.bx - h.a.vy - h.a.va * p.ax,
    ];

    for (const h of list) {
      const { a, b, nx, ny } = h;
      for (const p of h.points) {
        p.ax = p.x - a.x; p.ay = p.y - a.y; p.bx = p.x - b.x; p.by = p.y - b.y;
        const mass = (ux, uy) => 1 / (a.im + b.im
          + (p.ax * uy - p.ay * ux) ** 2 * a.ii + (p.bx * uy - p.by * ux) ** 2 * b.ii);
        p.mn = mass(nx, ny); p.mt = mass(-ny, nx);
        const [vx, vy] = speed(h, p);
        const vn = vx * nx + vy * ny;
        p.want = Math.max(Math.min(240, (PUSH / dt) * Math.max(0, -p.sep - SLOP)), vn < -BOUNCE_ABOVE ? -vn * BOUNCE : 0);
      }
    }
    for (const h of list) for (const p of h.points) {
      apply(h, p, h.nx * p.pn - h.ny * p.pt, h.ny * p.pn + h.nx * p.pt);
    }
    for (let k = 0; k < ITERATIONS; k++) for (const h of list) {
      const { nx, ny } = h;
      for (const p of h.points) {
        let [vx, vy] = speed(h, p);
        const pn = Math.max(0, p.pn + p.mn * (p.want - vx * nx - vy * ny));
        const dn = pn - p.pn; p.pn = pn;
        apply(h, p, nx * dn, ny * dn);
        [vx, vy] = speed(h, p);
        const lim = FRICTION * p.pn;
        const pt = clamp(p.pt - p.mt * (vy * nx - vx * ny), -lim, lim);
        const dtan = pt - p.pt; p.pt = pt;
        apply(h, p, -ny * dtan, nx * dtan);
      }
    }

    for (const b of bodies) {
      const v = Math.hypot(b.vx, b.vy);
      if (v > MAX_SPEED) { b.vx *= MAX_SPEED / v; b.vy *= MAX_SPEED / v; }
      b.va = clamp(b.va, -MAX_SPIN, MAX_SPIN);
      b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.va * dt;
    }
  }
}
