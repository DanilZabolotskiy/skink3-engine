import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { SWAY_MAX_RATE } from '../src/core/dynamics.ts';
import { bakeShot, circle, compileShot, computeWorld, group, layer, moveTo, posesFromBake, region, reviewMotion, shake, shot, type Key, type SceneNode } from '../src/index.ts';

// A group that sways swings on a spring about its place, as a stick from there to its tip would: hair, a tail, a flag.
// It leans against the sideways travel of its tip, swings back past its rest when that stops and settles; a shake of its
// layer jolts it; a breeze sways it in gusts. It is baked like every spring, so it is the same in every render.

const lock = (sway: Record<string, unknown>): SceneNode =>
  group({ id: 'lock', at: [0, 40], sway: sway as never, children: [region({ id: 'lock-shape', points: [[-20, 0], [20, 0], [8, 120], [-8, 120]], fill: 'accent.amber', smooth: 0.5 })] });

function scene(timeline: Key[], sway: Record<string, unknown> = { tip: [0, 120] }, seconds = 4) {
  return compileShot(
    shot({
      id: 'group-sway',
      seconds,
      seed: 3,
      palette,
      strings: { en: {} },
      background: { inner: 'deep.night', outer: 'deep.night' },
      atmosphere: 'mid.mist',
      vignette: 0,
      camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
      layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [group({ id: 'head', at: [-400, 0], children: [circle({ id: 'ball', r: 60, fill: 'light.cream' }), lock(sway)] })] })],
      timeline,
    }),
  );
}

/** The turn of the lock against its rest, in degrees, and its place, at every frame. */
async function track(c: ReturnType<typeof scene>): Promise<{ lean: number[]; place: [number, number][]; head: [number, number][] }> {
  const poses = posesFromBake(await bakeShot(c));
  const li = c.nodes.findIndex((n) => n.id === 'lock');
  const hi = c.nodes.findIndex((n) => n.id === 'head');
  const lean: number[] = [];
  const place: [number, number][] = [];
  const head: [number, number][] = [];
  for (let f = 0; f < c.frames; f++) {
    const w = computeWorld(c, f, poses);
    lean.push((w[li]!.rot * 180) / Math.PI);
    place.push([w[li]!.x, w[li]!.y]);
    head.push([w[hi]!.x, w[hi]!.y]);
  }
  return { lean, place, head };
}

test('group sway: it lags a move, keeps its place, swings past its rest after the stop and settles', async () => {
  const c = scene([moveTo('head', { at: 0.5, to: [400, 0], dur: 0.8 })]);
  const { lean, place, head } = await track(c);
  // Its place is where its parent puts it, at every frame: it only turns.
  for (let f = 0; f < c.frames; f++) {
    assert.ok(Math.abs(place[f]![0] - head[f]![0]) < 1e-6 && Math.abs(place[f]![1] - (head[f]![1] + 40)) < 1e-6, `frame ${f}: the lock left its place`);
  }
  // Moving right with its tip hanging down, the tip trails: a clockwise (positive) lean.
  const during = Math.max(...lean);
  assert.ok(during > 15, `it trails the move, at most ${during.toFixed(1)} degrees`);
  // As the move stops it swings past its rest the other way, and then settles.
  const after = Math.min(...lean.slice(lean.indexOf(during)));
  assert.ok(after < -2, `it swings past its rest after the stop, to ${after.toFixed(1)} degrees`);
  assert.ok(Math.abs(lean[c.frames - 1]!) < 0.05, `it settles, ${lean[c.frames - 1]!.toFixed(3)} degrees at the end`);
  assert.equal(lean[0], 0);
  // Its angle never jumps: in a frame it turns no more than twice the fastest lean it may want (as a capsule's sway).
  const most = (2 * SWAY_MAX_RATE * 180) / Math.PI / 60;
  for (let f = 1; f < c.frames; f++) assert.ok(Math.abs(lean[f]! - lean[f - 1]!) < most, `frame ${f}: it jumps by ${(lean[f]! - lean[f - 1]!).toFixed(1)} degrees`);
});

test('group sway: the motion review reports it as a sway spring and finds nothing wrong', async () => {
  const c = scene([moveTo('head', { at: 0.5, to: [400, 0], dur: 0.8 })]);
  const { report } = reviewMotion(c, await bakeShot(c));
  assert.deepEqual(report.findings.map((f) => `${f.kind} ${f.subject}`), []);
  const spring = report.springs.find((s) => s.id === 'lock');
  assert.equal(spring?.kind, 'sway');
  assert.ok(spring!.responses.length > 0);
});

test('group sway: a shake jolts it, where the shake moves its layer; at rest without one it stays still', async () => {
  const still = await track(scene([]));
  assert.ok(still.lean.every((v) => v === 0), 'at rest, unshaken, it does not move');
  const shaken = await track(scene([shake({ at: 1, amp: 20, dur: 0.6 })]));
  const jolt = Math.max(...shaken.lean.slice(60, 120).map(Math.abs));
  assert.ok(jolt > 0.5, `a shake jolts it, ${jolt.toFixed(2)} degrees`);
  assert.ok(Math.abs(shaken.lean[shaken.lean.length - 1]!) < 0.05, 'and it settles after the shake');
  // The picture shakes, not the world: what the bake stores is not moved by the shake.
  for (let f = 0; f < still.place.length; f++) assert.deepEqual(shaken.place[f], still.place[f]);
  // A shake that leaves its layer still leaves it still too.
  const elsewhere = await track(scene([shake({ at: 1, amp: 20, dur: 0.6, layers: { stage: 0 } })]));
  assert.ok(elsewhere.lean.every((v) => v === 0), 'a shake of other layers does not jolt it');
});

test('group sway: a breeze sways it in gusts, the same in every bake', async () => {
  const a = await track(scene([], { tip: [0, 120], breeze: 400 }));
  const b = await track(scene([], { tip: [0, 120], breeze: 400 }));
  assert.deepEqual(a.lean, b.lean);
  const most = Math.max(...a.lean.map(Math.abs));
  assert.ok(most > 1 && most < 30, `a breeze sways it gently, at most ${most.toFixed(1)} degrees`);
  // Gusts: it leans both ways.
  assert.ok(Math.min(...a.lean) < -0.2 && Math.max(...a.lean) > 0.2, 'it sways both ways');
});

test('group sway: it refuses what it cannot do', () => {
  const kids = [circle({ id: 'k', r: 4, fill: 'mid.mist' })];
  const throwsWith = (o: Record<string, unknown>, re: RegExp): void => assert.throws(() => group({ id: 'g', children: kids, ...o } as never), re);
  throwsWith({ sway: {} }, /sway\.tip/);
  throwsWith({ sway: { tip: [0, 0] } }, /at least half a unit/);
  throwsWith({ sway: { tip: [0, 50], weight: 2 } }, /weight/);
  throwsWith({ sway: { tip: [0, 50] }, follow: 'light' }, /either sway or follow/);
  throwsWith({ sway: { tip: [0, 50] }, plane: 'floor' }, /flat group/);
  throwsWith({ sway: { tip: [0, 50], breeze: -1 } }, /breeze/);
  throwsWith({ sway: { tip: [0, 50], breeze: 5000 } }, /breeze/);
  throwsWith({ sway: { tip: [0, 50], spring: 'wobbly' } }, /unknown spring preset/);
  throwsWith({ sway: { tip: [0, 50], spring: { f: 0, z: 1, r: 0 } } }, /f > 0/);
  throwsWith({ sway: 'light' }, /sway must be/);
  // Without a sway, a group is the data it always was.
  assert.equal('sway' in group({ id: 'g', children: kids }), false);
});
