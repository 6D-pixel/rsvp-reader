// The rigid-body engine, offline: what has to be true for a heap to look right.
import { World, Body } from '../public/js/physics.js';

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const run = (w, s) => { for (let t = 0; t < s; t += 1 / 120) w.step(); };
const room = () => {
  const w = new World();
  w.add(new Body(300, 460, 900, 120, { fixed: true }));       // floor at y = 400
  w.add(new Body(-60, 0, 120, 3000, { fixed: true }));
  w.add(new Body(660, 0, 120, 3000, { fixed: true }));
  return w;
};

let w = room();
const one = w.add(new Body(300, 100, 80, 30));
run(w, 2);
check('a box comes to rest on the floor', Math.abs(one.y - 385) < 1 && w.motion < 12, `y ${one.y.toFixed(2)}`);

w = room();
const tilted = w.add(new Body(300, 100, 80, 30, { angle: 0.6 }));
run(w, 3);
const flat = Math.abs(Math.sin(tilted.a));
check('a tilted box lands flat', flat < 0.02, `sin ${flat.toFixed(4)}`);

w = room();
const stack = Array.from({ length: 6 }, (_, i) => w.add(new Body(300, 384 - i * 31, 90, 30)));
run(w, 2);
const landed = stack.map((b) => b.x);
run(w, 5);
check('a stack of six stands', stack.every((b, i) => Math.abs(b.y - (385 - i * 30)) < 4 && Math.abs(b.a) < 0.02));
check('and does not creep', stack.every((b, i) => Math.abs(b.x - landed[i]) < 0.2));

w = room();
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let i = 0; i < 70; i++) w.add(new Body(60 + rnd() * 480, -i * 25, 40 + rnd() * 90, 30, { angle: rnd() - 0.5 }));
run(w, 8);
const inside = w.bodies.every((b) => b.x - b.ex > -3 && b.x + b.ex < 603 && b.y + b.ey < 404);
check('seventy blocks stay in the room', inside);
let deepest = 0;
for (const h of w.pairs.values()) for (const p of h.points) deepest = Math.max(deepest, -p.sep);
check('and do not sink into each other', deepest < 3, `deepest overlap ${deepest.toFixed(2)}px`);
check('and settle', w.motion < 25, `fastest ${w.motion.toFixed(1)}px/s`);

const top = w.bodies.reduce((a, b) => (a.y < b.y ? a : b));
const before = w.bodies.filter((b) => b.y > 350);
before.slice(0, 6).forEach((b) => w.remove(b));
const y0 = top.y;
run(w, 3);
check('taking blocks from the bottom lets the heap down', top.y > y0, `${y0.toFixed(0)} -> ${top.y.toFixed(0)}`);

w = room();
const shot = w.add(new Body(300, 380, 60, 30));
shot.vx = 1e6;
run(w, 1);
check('nothing goes through a wall, however fast', shot.x < 601 && shot.x > -1, shot.x.toFixed(0));

const t0 = performance.now();
w = room();
for (let i = 0; i < 70; i++) w.add(new Body(60 + rnd() * 480, -i * 25, 40 + rnd() * 90, 30));
run(w, 4);
const ms = (performance.now() - t0) / 240;
check('two steps of seventy blocks fit in a frame', ms < 8, `${ms.toFixed(2)}ms per 60 Hz frame`);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
