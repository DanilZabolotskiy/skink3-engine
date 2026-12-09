import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  circle,
  compileShot,
  computeWorld,
  crane,
  dolly,
  eyeOf,
  FPS,
  frameRaw,
  group,
  heightFor,
  image,
  IntentError,
  layer,
  orbit,
  perspectiveMoves,
  perspectiveTo,
  planeCorners,
  planeFit,
  planeMap,
  planePoint,
  posesFromBake,
  project,
  rect,
  reviewMotion,
  shot,
  standee,
  STANDEE_DEFAULTS,
  truck,
  type Key,
  type LayerSpec,
  type ShotSpec,
  type Vec3,
} from '../src/index.ts';
import type { ScaleToKey } from '../src/motion/intents.ts';
import type { SwapKey } from '../src/motion/swap.ts';
import { PLANES } from '../src/scene/space.ts';

// A painted set in a perspective layer: plates that stand facing the camera or lie in planes (image()), the rect of a
// plane a move of the camera sees (planeFit) and where it is drawn (planeCorners), the review of their edges through
// the planes, the moves of the camera (perspectiveMoves: dolly, orbit, crane, truck) and a character as a standee.

const WIDTH = 480;
const SET = { aim: [0, 150, 0] as Vec3, distance: 1600, tilt: 6 };

function make(nodes: LayerSpec['nodes'], timeline: Key[] = [], seconds = 4, view: object | null = SET): ShotSpec {
  return shot({
    id: 'set',
    seconds,
    seed: 3,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'set', depth: 0, tint: 0, nodes, ...(view ? { perspective: view } : {}) })],
    timeline,
  });
}

/** A picture of one colour, opaque, or with a clear border `clear` pixels wide. */
function flat(rgb: readonly [number, number, number], w = 64, h = 36, clear = 0): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data.set([rgb[0], rgb[1], rgb[2], x < clear || y < clear || x >= w - clear || y >= h - clear ? 0 : 255], i);
    }
  return { width: w, height: h, data };
}

async function pixel(spec: ShotSpec, frame: number, x: number, y: number): Promise<number[]> {
  const c = compileShot(spec);
  const raw = await frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false });
  const k = WIDTH / 1920;
  const i = (Math.round(heightFor(WIDTH) / 2 + y * k) * WIDTH + Math.round(WIDTH / 2 + x * k)) * 4;
  return [raw[i]!, raw[i + 1]!, raw[i + 2]!];
}

async function plates(spec: ShotSpec): Promise<string[]> {
  const c = compileShot(spec);
  return reviewMotion(c, await bakeShot(c))
    .report.findings.filter((f) => f.kind === 'plate-edge' || f.kind === 'plate-upsample')
    .map((f) => `${f.kind} ${f.subject}`)
    .sort();
}

const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;
const red: [number, number, number] = [220, 30, 30];
const isRed = (p: number[]): boolean => p[0]! > 150 && p[1]! < 90;

test('painted set: a plate lies in the plane of its group, or stands facing the camera at its place; a region mask is refused there', async () => {
  const wall = (o: object = {}) => group({ id: 'back', at: [0, 0, 600], plane: 'wall', children: [image({ id: 'paint', pixels: flat(red), w: 800, h: 450, ...o })] });
  const turned = { ...SET, turn: 30 };
  const spec = make([wall()], [], 1, turned);
  const map = planeMap(eyeOf({ ...turned, turn: 30, lens: 1600 }), [0, 0, 600], PLANES.wall)!;
  // Inside its corners, as the map of the turned plane draws them, it is red; just outside, it is not.
  for (const [u, v] of [[0, 0], [370, 200], [-370, -200], [370, -200]] as const) assert.ok(isRed(await pixel(spec, 0, ...planePoint(map, [u, v]))), `inside ${u}, ${v}`);
  for (const [u, v] of [[440, 0], [-440, 0], [0, 260]] as const) assert.ok(!isRed(await pixel(spec, 0, ...planePoint(map, [u, v]))), `outside ${u}, ${v}`);
  // Facing the camera at [x, y, z]: drawn where its place projects, at the size its distance gives.
  const card = make([image({ id: 'card', pixels: flat(red), w: 400, h: 225, at: [300, 100, 400] })]);
  const c = compileShot(card);
  const xf = computeWorld(c, 0, posesFromBake(await bakeShot(c)))[c.byId.get('card')!.index]!;
  const p = project(eyeOf({ ...SET, turn: 0, lens: 1600 }), [300, 100, 400]);
  assert.ok(near(xf.x, p.x) && near(xf.y, p.y) && near(xf.scale, p.k));
  assert.ok(isRed(await pixel(card, 0, p.x, p.y)));
  // A mask of its own points is drawn through the plane; a mask by a region of the layer is refused there.
  assert.ok(!isRed(await pixel(make([wall({ mask: [[-400, 0], [400, 0], [400, 225], [-400, 225]] })], [], 1, turned), 0, ...planePoint(map, [0, -100]))));
  assert.throws(() => compileShot(make([circle({ id: 'hole', r: 50, fill: 'mid.jade' }), wall({ mask: 'hole' })])), /mask is points of its own/);
});

test('planeFit: the rect of a plane that a move sees, grown by its margin; planeCorners: where it is drawn; refusals', async () => {
  const moves = perspectiveMoves('set', SET, [dolly({ at: 0, dur: 2, to: 1200 }), orbit({ at: 2, dur: 2, by: 18 })]);
  const probe = make([], [...moves.keys]);
  const fit = planeFit(probe, { layer: 'set', place: [0, 0, 1200] });
  assert.ok(fit.w > 1920 && fit.h > 1080 && fit.w / fit.h > 1.2, JSON.stringify(fit));
  const shot = (k: number) => make([group({ id: 'back', at: [0, 0, 1200], plane: 'wall', children: [image({ id: 'paint', pixels: flat(red, 640, 360), w: fit.w * k, h: fit.h * k, at: fit.at })] })], [...moves.keys]);
  // Laid on the fit, no frame of the move shows past its picture's edge; a tenth smaller, some do.
  assert.deepEqual((await plates(shot(1))).filter((f) => f.startsWith('plate-edge')), []);
  assert.ok((await plates(shot(0.9))).includes('plate-edge paint'));
  // The corners at a moment are the map of the plane at that frame, in units of the frame (a still shot camera: the
  // layer's origin in the middle of it).
  const corners = planeCorners(probe, { layer: 'set', at: 3, place: [0, 0, 1200], rect: fit });
  const map = planeMap(eyeOf(moves.at(3)), [0, 0, 1200], PLANES.wall)!;
  const want = planePoint(map, [fit.at[0] + fit.w / 2, fit.at[1] + fit.h / 2]);
  assert.ok(near(corners[2]![0], want[0] + 960, 1e-6) && near(corners[2]![1], want[1] + 540, 1e-6), `${corners[2]} ${want}`);
  // A floor seen to its horizon needs bounds, inside which the rect stays.
  assert.throws(() => planeFit(probe, { layer: 'set', place: [0, 300, 0], plane: 'floor' }), /to its horizon .* give bounds/);
  const ground = planeFit(probe, { layer: 'set', place: [0, 300, 0], plane: 'floor', bounds: [-3000, -2000, 3000, 800], margin: 0 });
  assert.ok(ground.at[1] - ground.h / 2 >= -2000 - 1e-6 && ground.at[1] + ground.h / 2 <= 800 + 1e-6);
  // What the camera sees of the plane past the bounds does not widen the rect: bounds far out to the sides leave it
  // as wide as the frame's footprint at the far edge.
  const wide = planeFit(probe, { layer: 'set', place: [0, 300, 0], plane: 'floor', bounds: [-30000, -2000, 30000, 800], margin: 0 });
  assert.ok(wide.w < 8000 && near(wide.at[1] - wide.h / 2, -2000, 1e-3) && near(wide.h, ground.h, 1e-6), JSON.stringify(wide));
  assert.throws(() => planeFit(make([], [], 1, null), { layer: 'set', place: [0, 0, 0] }), /flat layer/);
  assert.throws(() => planeFit(probe, { layer: 'set', place: [0, 0, 0], plane: { x: [1, 0, 0], y: [1, 1, 0] } }), /right angles/);
  assert.throws(() => planeFit(probe, { layer: 'set', place: [0, 0, 0], margin: 0.2, pad: 1 } as never), /pad/);
});

test('review: a plate in a plane is followed through its map; an edge its picture keeps clear is not reported; its pixels drawn large are', async () => {
  // A card in a plane, smaller than the frame: its edges show, unless the picture is clear there (a prop on a keyed matte).
  const card = (clear: number) => make([group({ id: 'mid', at: [0, 0, 300], plane: 'wall', children: [image({ id: 'prop', pixels: flat(red, 200, 100, clear), w: 400, h: 200 })] })]);
  assert.deepEqual(await plates(card(0)), ['plate-edge prop', 'plate-upsample prop']);
  assert.deepEqual(await plates(card(8)), ['plate-upsample prop']);
  // A picture with pixels to spare is not reported as drawn large.
  assert.deepEqual(await plates(make([group({ id: 'mid', at: [0, 0, 300], plane: 'wall', children: [image({ id: 'prop', pixels: flat(red, 800, 400, 8), w: 400, h: 200 })] })])), []);
});

test('perspectiveMoves: a dolly, an orbit, a crane and a truck as keys of perspectiveTo; the camera they give is the one drawn', async () => {
  // A move alone that one key makes is that key.
  const d = perspectiveMoves('set', SET, [dolly({ at: 1 })]);
  assert.equal(d.keys.length, 1);
  assert.equal(d.keys[0]!.distance, 1600 * 0.85);
  assert.equal(d.keys[0]!.profile, 'ease');
  assert.equal(d.keys[0]!.dur, 3);
  assert.equal(d.at(4).distance, 1360);
  assert.equal(d.at(0.5).distance, 1600);
  assert.deepEqual(perspectiveMoves('set', SET, [orbit({ at: 0, by: 12 })]).keys.map((k) => k.turn), [12]);
  const t = perspectiveMoves('set', { ...SET, turn: 90 }, [truck({ at: 0, by: 100 })]);
  assert.ok(near(t.keys[0]!.aim![0], 0) && near(t.keys[0]!.aim![2], -100), 'to the right of a camera turned 90 degrees is -z');
  assert.deepEqual(perspectiveMoves('set', SET, [crane({ at: 0, by: 50, keep: false })]).keys[0]!.aim, [0, 100, 0]);
  // A crane that keeps its aim rises straight up and looks down more: it is made of short keys along its way.
  const c = perspectiveMoves('set', SET, [crane({ at: 0, dur: 2, by: 200 })]);
  assert.ok(c.keys.length > 20 && c.keys.every((k) => k.profile === 'steady' && k.dur >= 0.05));
  const before = eyeOf(c.at(0)).pos;
  const after = eyeOf(c.at(2)).pos;
  assert.ok(near(after[1], before[1] - 200, 1e-6) && near(after[0], before[0], 1e-6) && near(after[2], before[2], 1e-6));
  assert.deepEqual(c.at(2).aim, SET.aim);
  assert.ok(c.at(2).tilt > SET.tilt + 5);
  // An orbit round another point carries the aim round it; moves that overlap add up.
  const o = perspectiveMoves('set', SET, [orbit({ at: 0, dur: 2, by: 20, around: [0, 150, 400] }), dolly({ at: 1, dur: 2, by: 300 })]);
  const end = o.at(3);
  assert.ok(near(end.turn, 20, 1e-9) && near(Math.hypot(end.aim[0], end.aim[2] - 400), 400, 1e-6) && end.distance < 1600);
  // The engine draws the camera at(t) gives, at every frame.
  const spec = make([circle({ id: 'post', r: 20, fill: 'accent.pink', at: [200, 300, 300] })], [...o.keys]);
  const cs = compileShot(spec);
  const poses = posesFromBake(await bakeShot(cs));
  for (const f of [0, 37, 90, 150, 239]) {
    const xf = computeWorld(cs, f, poses)[cs.byId.get('post')!.index]!;
    const p = project(eyeOf(o.at(f / FPS)), [200, 300, 300]);
    assert.ok(near(xf.x, p.x, 1e-6) && near(xf.y, p.y, 1e-6), `frame ${f}`);
  }
  // Refusals.
  assert.throws(() => dolly({ at: 0, by: 10, to: 900 }), IntentError);
  assert.throws(() => dolly({ at: 0, speed: 2 } as never), /unknown option "speed"/);
  assert.throws(() => orbit({ at: 0 } as never), /by must be a number/);
  assert.throws(() => crane({ at: 0, by: 10, keep: 'yes' as never }), /keep/);
  assert.throws(() => perspectiveMoves('set', SET, [dolly({ at: 0, by: 1700 })]), /within 1 unit of its aim/);
  assert.throws(() => perspectiveMoves('set', SET, [{ kind: 'zoom' } as never]), /made by dolly/);
  assert.throws(() => perspectiveMoves('set', { aim: [0, 0] }, []), /aim/);
  assert.equal(perspectiveTo('set', { at: 0, turn: 1 }).kind, 'perspectiveTo');
});

test('standee: it stands on its place facing the camera at every frame, its shadow under it, and its side is swapped in past the angle', async () => {
  const front = rect({ id: 'body-front', at: [0, -100], w: 60, h: 200, fill: 'accent.pink', lit: false });
  const right = rect({ id: 'body-right', at: [0, -100], w: 30, h: 200, fill: 'accent.aqua', lit: false });
  const moves = perspectiveMoves('set', SET, [orbit({ at: 0, dur: 2, by: 25 }), orbit({ at: 2, dur: 2, by: -25 })]);
  const hero = standee({ id: 'hero', at: [0, 300, 0], front, right, camera: moves, shadow: { color: 'deep.night', r: 50 } });
  // It goes right once the camera is 15 degrees round, and back to the front on the way back, past 14.
  const swapKeys = hero.keys.filter((k): k is SwapKey => k.kind === 'swap');
  assert.deepEqual(swapKeys.map((k) => `${k.target} ${k.opacity}`), ['hero.front 0', 'hero.right 1', 'hero.right 0', 'hero.front 1']);
  const angle = (t: number): number => moves.at(t).turn;
  const swaps = swapKeys.map((k) => Math.round(k.at * FPS + 0.5));
  assert.ok(angle((swaps[0]! - 1) / FPS) <= STANDEE_DEFAULTS.side && angle(swaps[0]! / FPS) > STANDEE_DEFAULTS.side);
  assert.ok(angle((swaps[2]! - 1) / FPS) >= STANDEE_DEFAULTS.side - 1 && angle(swaps[2]! / FPS) < STANDEE_DEFAULTS.side - 1);
  const spec = make([hero.ground!, hero.node], [...moves.keys, ...hero.keys]);
  const c = compileShot(spec);
  const poses = posesFromBake(await bakeShot(c));
  for (const f of [0, 50, 119, 200]) {
    const xf = computeWorld(c, f, poses)[c.byId.get('hero')!.index]!;
    const p = project(eyeOf(moves.at(f / FPS)), [0, 300, 0]);
    assert.ok(near(xf.x, p.x, 1e-6) && near(xf.y, p.y, 1e-6), `its feet at its place, frame ${f}`);
  }
  // Seen straight on it is the front; at the end of the way round, the side.
  const at = (f: number) => project(eyeOf(moves.at(f / FPS)), [0, 200, 0]);
  const p0 = await pixel(spec, 0, at(0).x, at(0).y);
  const p1 = await pixel(spec, 119, at(119).x, at(119).y);
  assert.ok(p0[0]! > p0[2]! && p1[2]! > p1[0]!, `${p0} ${p1}`);
  assert.deepEqual(hero.ground!.plane, PLANES.floor);
  // Each swap is a cartoon turn: it squashes in x to its narrowest at the swap over three frames and springs back over
  // four with an overshoot. Just before the swap the front is narrow; long before it, whole.
  const turns = hero.keys.filter((k): k is ScaleToKey => k.kind === 'scaleTo');
  assert.deepEqual(turns.map((k) => [k.target, k.axes, k.profile ?? 'spring', near(k.at, swapKeys[0]!.at - 0.05) || near(k.at, swapKeys[0]!.at) || near(k.at, swapKeys[2]!.at - 0.05) || near(k.at, swapKeys[2]!.at)]), [
    ['hero', [STANDEE_DEFAULTS.turn.narrow, 1], 'in', true],
    ['hero', [1, 1], 'spring', true],
    ['hero', [STANDEE_DEFAULTS.turn.narrow, 1], 'in', true],
    ['hero', [1, 1], 'spring', true],
  ]);
  assert.equal(turns[1]!.overshoot, STANDEE_DEFAULTS.turn.overshoot);
  assert.ok(near(turns[0]!.dur, 3 / FPS) && near(turns[1]!.dur, 4 / FPS), `${turns[0]!.dur} ${turns[1]!.dur}`);
  const side = (f: number) => ({ x: at(f).x + 22, y: at(f).y });
  const whole = await pixel(spec, swaps[0]! - 8, side(swaps[0]! - 8).x, side(swaps[0]! - 8).y);
  const narrow = await pixel(spec, swaps[0]! - 1, side(swaps[0]! - 1).x, side(swaps[0]! - 1).y);
  assert.ok(whole[0]! > 150 && narrow[0]! < 100, `${whole} ${narrow}`);
  assert.deepEqual(standee({ id: 'h', at: [0, 300, 0], front, right, camera: moves, turn: false }).keys.map((k) => k.kind), ['swap', 'swap', 'swap', 'swap']);
  assert.deepEqual(standee({ id: 'h', at: [0, 300, 0], front, right, camera: moves, turn: { frames: 10 } }).keys.filter((k) => k.kind === 'scaleTo').map((k) => k.dur), [4 / FPS, 6 / FPS, 4 / FPS, 6 / FPS]);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, right, camera: moves, turn: { frames: 4 } }), /turn.frames/);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, right, camera: moves, turn: { frames: 7.5 } }), /whole number/);
  // Without a side, no swap; refusals.
  assert.deepEqual(standee({ id: 'h', at: [0, 300, 0], front, camera: moves }).keys, []);
  assert.equal(standee({ id: 'h', at: [0, 300, 0], front, camera: moves }).ground, null);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, camera: moves, side: 90 }), /side/);
  assert.throws(() => standee({ id: 'h', at: [0, 300], front, camera: moves } as never), /at must be \[x, y, z\]/);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, camera: {} as never }), /perspectiveMoves/);
});

test('standee: with three quarters its views step from the front to three quarters and to the side, a turn on each step', () => {
  const card = (id: string, w: number) => rect({ id, at: [0, -100], w, h: 200, fill: 'accent.pink', lit: false });
  const [front, frontRight, right, left] = [card('f', 60), card('fr', 45), card('r', 30), card('l', 30)];
  const moves = perspectiveMoves('set', SET, [orbit({ at: 0, dur: 3, by: 45 }), orbit({ at: 3, dur: 3, by: -45 })]);
  const hero = standee({ id: 'hero', at: [0, 300, 0], front, frontRight, right, left, camera: moves });
  assert.deepEqual(hero.node.children.map((n) => n.id), ['hero.front', 'hero.front-right', 'hero.right', 'hero.left']);
  // Out past 10 degrees to three quarters and past 35 to the side; back a degree short of each.
  const swapKeys = hero.keys.filter((k): k is SwapKey => k.kind === 'swap');
  assert.deepEqual(swapKeys.filter((k) => k.opacity === 1).map((k) => k.target), ['hero.front-right', 'hero.right', 'hero.front-right', 'hero.front']);
  const angle = (t: number): number => moves.at(t).turn;
  const frames = swapKeys.filter((k) => k.opacity === 1).map((k) => Math.round(k.at * FPS + 0.5));
  const past = [STANDEE_DEFAULTS.quarter, STANDEE_DEFAULTS.sideWithQuarter, STANDEE_DEFAULTS.sideWithQuarter - 1, STANDEE_DEFAULTS.quarter - 1];
  frames.forEach((f, i) => {
    const [before, after] = [angle((f - 1) / FPS), angle(f / FPS)];
    assert.ok(i < 2 ? before <= past[i]! && after > past[i]! : before >= past[i]! && after < past[i]!, `swap ${i} at frame ${f}: ${before} to ${after}`);
  });
  // A turn on each step: four squashes and four springs back.
  assert.deepEqual(hero.keys.filter((k) => k.kind === 'scaleTo').length, 8);
  // On the side without three quarters, the side is still past 15.
  const round = perspectiveMoves('set', SET, [orbit({ at: 0, dur: 2, by: -25 })]);
  const leftAt = standee({ id: 'h', at: [0, 300, 0], front, frontRight, right, left, camera: round }).keys.find((k): k is SwapKey => k.kind === 'swap' && k.opacity === 1)!;
  assert.equal(leftAt.target, 'h.left');
  assert.ok(near(round.at(leftAt.at + 0.5 / FPS).turn, -STANDEE_DEFAULTS.side, 0.6), `${round.at(leftAt.at + 0.5 / FPS).turn}`);
  // Steps that come a frame or two apart make one turn: narrow before the first, back after the last.
  const fast = standee({ id: 'h', at: [0, 300, 0], front, frontRight, right, quarter: 10, side: 12, camera: perspectiveMoves('set', SET, [orbit({ at: 0, dur: 0.5, by: 45, profile: 'steady' })]) });
  assert.deepEqual(fast.keys.filter((k) => k.kind === 'swap' && k.opacity === 1).map((k) => (k as SwapKey).target), ['h.front-right', 'h.right']);
  const turns = fast.keys.filter((k): k is ScaleToKey => k.kind === 'scaleTo');
  assert.deepEqual(turns.map((k) => k.axes), [[STANDEE_DEFAULTS.turn.narrow, 1], [1, 1]]);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, frontRight, right, quarter: 10, side: 11, camera: moves }), /past quarter/);
  assert.throws(() => standee({ id: 'h', at: [0, 300, 0], front, frontRight, quarter: 0, camera: moves }), /quarter/);
});
