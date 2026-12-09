import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  compileShot,
  emitter,
  evaluate,
  fire,
  flatItems,
  frameRaw,
  impact,
  layer,
  readBake,
  reviewMotion,
  reviewPhysics,
  smoke,
  speedLines,
  shot,
  writeBake,
  type Key,
  type LayerSpec,
  type ShotSpec,
} from '../src/index.ts';
import { PARTICLE_STRIDE, PARTICLE_TURN_STRIDE } from '../src/physics/cache.ts';
import type { EmitterNode, GroupNode, ShapeNode } from '../src/scene/types.ts';

// Shaped particles: petals, leaves, confetti, shards, motes of dust, puffs and lines, that spin, flutter and sway, or
// point along their way; a ring to be born on; and the presets made of them: fire, smoke, speed lines and an impact.

const WIDTH = 960;

function make(nodes: LayerSpec['nodes'], timeline: readonly Key[] = [], seconds = 4): ShotSpec {
  return shot({
    id: 'shaped',
    seconds,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes })],
    timeline,
  });
}

/** The pixels of the frame brighter than the night, in red. */
async function lit(spec: ShotSpec, frame: number): Promise<number> {
  const c = compileShot(spec);
  const raw = await frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false });
  let n = 0;
  for (let i = 0; i < raw.length; i += 4) if (raw[i]! > 140) n++;
  return n;
}

const base = { colors: ['light.cream'] as const, life: 3, drag: 0 };

test('shape: an emitter takes a shape, a spin, a flutter, a heading and a ring, and writes only what it is given', () => {
  const plain = emitter({ id: 'p', ...base, rate: 5, size: 4 }) as EmitterNode;
  for (const k of ['shape', 'spin', 'flutter', 'orient', 'ring']) assert.ok(!(k in plain), `${k} is not written when not given`);
  const petals = emitter({ id: 'p', ...base, rate: 5, size: 12, shape: 'petal', spin: [30, 90], flutter: { rate: [0.5, 1], sway: 20 } }) as EmitterNode;
  assert.equal(petals.shape, 'petal');
  assert.deepEqual(petals.spin, [30, 90]);
  assert.deepEqual(petals.flutter, { rate: [0.5, 1], sway: 20 });
  assert.deepEqual((emitter({ id: 'p', ...base, rate: 5, size: 12, shape: 'rect', flutter: 2 }) as EmitterNode).flutter, { rate: [2, 2], sway: 0 });
  assert.equal((emitter({ id: 'p', ...base, rate: 5, size: 12, shape: 'leaf', orient: true }) as EmitterNode).orient, true);
  const ring = emitter({ id: 'p', ...base, rate: 5, size: 3, shape: 'line', streak: 0.05, ring: [100, 120] }) as EmitterNode;
  assert.deepEqual(ring.ring, [100, 120]);
  assert.equal(ring.spread, 0, 'a ring sends its particles straight out from its middle');
});

test('shape: the refusals say what is wrong', () => {
  const refuses = (o: object, re: RegExp): void => assert.throws(() => emitter({ id: 'p', ...base, rate: 5, size: 12, ...o } as Parameters<typeof emitter>[0]), re);
  refuses({ shape: 'star' }, /shape must be one of "disc", "petal"/);
  refuses({ shape: 'dust', spin: 90 }, /spin/);
  refuses({ shape: 'disc', flutter: 1 }, /flutter/);
  refuses({ flutter: 1 }, /flutter/);
  refuses({ shape: 'petal', spin: 90, orient: true }, /orient/);
  refuses({ shape: 'puff', orient: true }, /orient/);
  refuses({ shape: 'line' }, /streak/);
  refuses({ shape: 'petal', core: 0.5 }, /core/);
  refuses({ shape: 'rect', spin: 4000 }, /spin/);
  refuses({ shape: 'rect', flutter: { rate: 20 } }, /rate/);
  refuses({ shape: 'line', streak: 0.05, ring: [10, 20], direction: 0 }, /ring/);
});

test('shape: the bake keeps the turn of every particle that turns, and a cache file keeps it too', async () => {
  const spec = make([
    emitter({ id: 'confetti', at: [0, 0], bursts: [{ at: 0, count: 12 }], ...base, size: 20, shape: 'rect', spin: [180, 180], flutter: [1, 1], speed: 0 }),
    emitter({ id: 'motes', at: [0, 0], rate: 10, ...base, size: 4, shape: 'dust' }),
  ]);
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  assert.equal(bake.header.sizes.particleTurns, bake.particleTurns.length);
  const a = bake.turnsAt(0, 30)!;
  const b = bake.turnsAt(0, 60)!;
  assert.equal(a.length, 12 * PARTICLE_TURN_STRIDE);
  for (let i = 0; i < 12; i++) {
    const t = i * PARTICLE_TURN_STRIDE;
    // Half a second at 180 degrees a second is a quarter turn, one way or the other.
    const turned = Math.abs(b[t]! - a[t]!);
    assert.ok(Math.abs(turned - Math.PI / 2) < 0.02, `turned ${turned}`);
    // A flip of once a second: half a second later its face is the other way round.
    assert.ok(Math.abs(a[t + 1]! + b[t + 1]!) < 0.02, `flip ${a[t + 1]} then ${b[t + 1]}`);
    // Its turn speed: the faster of its spin (half a turn a second) and its flip (a whole turn a second).
    assert.ok(Math.abs(a[t + 2]! - 2 * Math.PI) < 1e-3, `turn speed ${a[t + 2]}`);
  }
  const items = flatItems(evaluate(c, bake, 30, 'en').layers[0]!.items);
  const kinds = items.filter((i) => i.kind === 'particles').map((i) => i.kind === 'particles' && 'turns' in i);
  assert.deepEqual(kinds, [true, false], 'motes of dust are round and carry no turn');
  const dir = mkdtempSync(join(tmpdir(), 'skink3-shapes-'));
  try {
    const file = join(dir, 'bake.bin');
    await writeBake(file, bake);
    const again = await readBake(file);
    assert.deepEqual(Array.from(again.turnsAt(0, 60)!), Array.from(b));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const round = await bakeShot(compileShot(make([emitter({ id: 'motes', at: [0, 0], rate: 10, ...base, size: 4, shape: 'dust' })])));
  assert.ok(!('particleTurns' in round.header.sizes), 'a bake without particles that turn names no turns');
  assert.equal(round.turnsAt(0, 30), null);
});

test('shape: a particle that points along its way turns with it; a flutter sways it across its fall', async () => {
  const leaves = make([emitter({ id: 'leaf', at: [0, 0], bursts: [{ at: 0, count: 1 }], ...base, size: 10, shape: 'leaf', orient: true, speed: 200, direction: 0, spread: 0, gravity: [0, 400] })]);
  const bake = await bakeShot(compileShot(leaves));
  for (const f of [10, 40, 80]) {
    const turn = bake.turnsAt(0, f)!;
    const v = bake.velocitiesAt(0, f);
    const heading = Math.atan2(v[1]!, v[0]!);
    assert.ok(Math.abs(turn[0]! - heading) < 0.05, `frame ${f}: drawn at ${turn[0]}, flies at ${heading}`);
  }
  const fall = (sway: number): ShotSpec =>
    make([emitter({ id: 'petal', at: [0, -300], bursts: [{ at: 0, count: 1 }], ...base, size: 10, shape: 'petal', flutter: { rate: [1, 1], sway }, speed: 0, gravity: [0, 40] })]);
  const straight = await bakeShot(compileShot(fall(0)));
  const swaying = await bakeShot(compileShot(fall(30)));
  let most = 0;
  for (let f = 1; f < 120; f++) {
    assert.equal(straight.particlesAt(0, f)[0], 0, 'without a sway it falls straight');
    most = Math.max(most, Math.abs(swaying.particlesAt(0, f)[0]!));
  }
  assert.ok(most > 28 && most <= 30.01, `it sways 30 units either side, went ${most}`);
});

test('shape: a burst on a ring is born on it, spread evenly round it, and sent out from its middle', async () => {
  const spec = make([emitter({ id: 'ring', at: [0, 0], bursts: [{ at: 0.5, count: 8 }], ...base, life: 1, size: 3, shape: 'line', streak: 0.05, ring: [100, 110], speed: 300 })]);
  const bake = await bakeShot(compileShot(spec));
  const data = bake.particlesAt(0, 31);
  const vel = bake.velocitiesAt(0, 31);
  assert.equal(data.length / PARTICLE_STRIDE, 8);
  const angles: number[] = [];
  for (let i = 0; i < 8; i++) {
    const x = data[i * PARTICLE_STRIDE]!;
    const y = data[i * PARTICLE_STRIDE + 1]!;
    const r = Math.hypot(x, y);
    assert.ok(r >= 100 && r <= 116, `born on the ring: ${r}`);
    const out = (x * vel[i * 2]! + y * vel[i * 2 + 1]!) / (r * Math.hypot(vel[i * 2]!, vel[i * 2 + 1]!));
    assert.ok(out > 0.999, 'sent straight out');
    angles.push(Math.atan2(y, x));
  }
  angles.sort((p, q) => p - q);
  const gaps = angles.map((x, i) => (i + 1 < angles.length ? angles[i + 1]! - x : angles[0]! + 2 * Math.PI - x));
  assert.ok(Math.max(...gaps) < (2 * Math.PI) / 8 + 1.5 * ((0.7 * 2 * Math.PI) / 8), `no two bunch and no side is bare: ${gaps.map((g) => g.toFixed(2))}`);
});

test('shape: every shape draws, a flat thing seen edge on draws thin, and the frames are the same each time', async () => {
  const one = (shape: string, extra: object = {}): ShotSpec =>
    make([emitter({ id: 'one', at: [0, 0], bursts: [{ at: 0, count: 1 }], ...base, size: 60, sizing: 'steady', speed: 0, shape, ...extra } as Parameters<typeof emitter>[0])]);
  for (const shape of ['petal', 'leaf', 'rect', 'shard', 'dust', 'puff']) assert.ok((await lit(one(shape), 30)) > 100, `${shape} draws`);
  assert.ok((await lit(one('line', { streak: 0.2, speed: 400, drag: 0 }), 30)) > 50, 'a line draws');
  // A flip of once in two seconds: face on at its start, edge on half a second later.
  const flat = one('rect', { flutter: [0.5, 0.5] });
  const c = compileShot(flat);
  const bake = await bakeShot(c);
  // The frame its face is the most turned away and the one it faces us the most.
  let edge = 1;
  let face = 1;
  for (let f = 1; f < 120; f++) {
    const flip = Math.abs(bake.turnsAt(0, f)![1]!);
    if (flip < Math.abs(bake.turnsAt(0, edge)![1]!)) edge = f;
    if (flip > Math.abs(bake.turnsAt(0, face)![1]!)) face = f;
  }
  const thin = await lit(flat, edge);
  const full = await lit(flat, face);
  assert.ok(thin < full * 0.3, `edge on ${thin}, face on ${full}`);
  const again = await lit(flat, edge);
  assert.equal(again, thin);
});

test('shape: the motion review measures a spin by its edge: confetti that whirls strobes, a gentle spin is sound', async () => {
  const whirl = (spin: number): ShotSpec =>
    make([emitter({ id: 'confetti', at: [0, 0], area: [1600, 900], rate: 40, prewarm: 3, ...base, size: 14, sizing: 'steady', shape: 'rect', spin: [spin, spin], speed: 0 })]);
  const fast = async (spec: ShotSpec): Promise<string[]> => {
    const c = compileShot(spec);
    return reviewMotion(c, await bakeShot(c)).report.findings.filter((f) => f.kind === 'too-fast').map((f) => `${f.subject} ${f.channel}`);
  };
  assert.deepEqual(await fast(whirl(3600)), ['confetti particles'], 'the planted defect: ten turns a second');
  assert.deepEqual(await fast(whirl(240)), [], 'the sound scene: two thirds of a turn a second');
});

test('shape: the physics review knows it: a turn that is not a number is a broken bake', async () => {
  const c = compileShot(make([emitter({ id: 'petals', at: [0, 0], rate: 10, ...base, size: 10, shape: 'petal', spin: [60, 120], speed: 50 })]));
  const bake = await bakeShot(c);
  assert.deepEqual(reviewPhysics(c, bake).findings.map((f) => f.kind), []);
  bake.particleTurns[bake.particleTurns.length - 1] = Number.NaN;
  const r = reviewPhysics(c, bake);
  assert.deepEqual(r.findings.map((f) => `${f.kind} ${f.subject}`), ['not-finite petals']);
  assert.match(r.findings[0]!.detail, /^particles: the turn of a particle of this emitter is not a number at frame 239$/);
});

const flame = ['accent.coral', 'accent.amber', 'light.cream'] as const;

test('fire: three nested flames that flicker, licks that ride on them, and the refusals', async () => {
  const f = fire({ id: 'camp', at: [0, 200], colors: flame, dur: 4 });
  assert.equal(f.nodes.length, 2);
  const licks = f.nodes[0] as EmitterNode;
  assert.equal(licks.type, 'emitter');
  assert.equal(licks.attach, 'camp');
  assert.equal(licks.shape, 'leaf');
  assert.equal(f.node, f.nodes[1]);
  const group = f.node as GroupNode;
  assert.deepEqual(group.children.map((n) => n.id), ['camp.flame0', 'camp.flame1', 'camp.flame2']);
  assert.equal(f.timeline.length, 3);
  assert.equal(fire({ id: 'still', colors: flame, dur: 1, licks: 0 }).nodes.length, 1, 'no licks: the flames alone');
  const spec = make([...f.nodes], f.timeline);
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  const outline = (frame: number): string => {
    const item = flatItems(evaluate(c, bake, frame, 'en').layers[0]!.items).find((i) => i.kind === 'shape' && i.node.id === 'camp.flame0')!;
    return JSON.stringify(item.kind === 'shape' ? item.shape : null);
  };
  assert.notEqual(outline(20), outline(40), 'the flames move');
  assert.ok((await lit(spec, 60)) > 2000, 'and they draw');
  const core = group.children[2] as ShapeNode;
  assert.ok(core.glow > 0, 'the core glows');
  assert.throws(() => fire({ id: 'x', colors: ['accent.coral'], dur: 1 } as never), /three palette references/);
  assert.throws(() => fire({ id: 'x', colors: flame, dur: 1, tongues: 2.5 }), /whole number/);
  assert.throws(() => fire({ id: 'x', colors: flame, dur: 1, flicker: 10 }), /flicker/);
  assert.throws(() => fire({ id: 'x', colors: flame, dur: 1, colour: 'red' } as never), /colour/);
});

test('smoke, speed lines and an impact: presets of the emitter, whose options are the emitter\'s', () => {
  const s = smoke({ id: 'puffs', colors: ['dark.haze'] }) as EmitterNode;
  assert.equal(s.shape, 'puff');
  assert.equal(s.sizing, 'grow');
  assert.ok(s.gravity[1] < 0, 'smoke rises');
  assert.equal((smoke({ id: 'puffs', colors: ['dark.haze'], rate: 2 }) as EmitterNode).rate, 2, 'any option of the emitter overrides');
  const radial = speedLines({ id: 'rush', colors: ['light.snow'] }) as EmitterNode;
  assert.equal(radial.shape, 'line');
  assert.ok(radial.ring && radial.ring[0] >= 320, 'radial lines leave the middle clear');
  const parallel = speedLines({ id: 'wind', colors: ['light.snow'], kind: 'parallel', direction: 180 }) as EmitterNode;
  assert.equal(parallel.spread, 0);
  assert.ok(!parallel.ring);
  assert.throws(() => speedLines({ id: 'x', colors: ['light.snow'], kind: 'parallel', direction: 45 }), /direction/);
  assert.throws(() => speedLines({ id: 'x', colors: ['light.snow'], kind: 'spiral' } as never), /kind/);
  const hit = impact({ id: 'bang', at: [100, 0], time: [1, 2], colors: ['light.snow'], count: 9 }) as EmitterNode;
  assert.deepEqual(hit.bursts.map((b) => [b.at, b.count]), [[1, 9], [2, 9]]);
  assert.equal(hit.rate, 0);
  assert.throws(() => impact({ id: 'x', at: [0, 0], time: 1, colors: ['light.snow'], count: 1 }), /count/);
});

test('impact: a burst fills the full ring unless it is given an arc, and a ground keeps every line above it', async () => {
  const at: [number, number] = [0, 200];
  const plain = impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'] }) as EmitterNode;
  assert.ok(!('arc' in plain), 'the full ring by default');
  const up = impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], direction: -90, spread: 160 }) as EmitterNode;
  assert.deepEqual(up.arc, [-90, 160]);
  // A ground through the point: the upper half, less the width of a line at each side.
  const flat = impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], ground: 200 }) as EmitterNode;
  const tilt = (Math.asin(4.5 / 150) * 180) / Math.PI;
  assert.ok(Math.abs(flat.arc![0] + 90) < 1e-9 && Math.abs(flat.arc![1] - (180 - 2 * tilt)) < 1e-9, `the upper half: ${flat.arc}`);
  assert.deepEqual((impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], spread: 160, ground: 200 }) as EmitterNode).arc, [-90, 160], 'an arc clear of the ground is kept');
  const side = impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], direction: 0, spread: 120, ground: 200 }) as EmitterNode;
  assert.ok(Math.abs(side.arc![0] - (-60 - tilt) / 2) < 1e-9 && Math.abs(side.arc![1] - (60 - tilt)) < 1e-9, `an arc into the ground is cut at it: ${side.arc}`);
  assert.ok(!('arc' in (impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], ground: 400 }) as EmitterNode)), 'a ground beyond the reach cuts nothing');
  // The refusals.
  const hit = { id: 'x', at, time: 0.5, colors: ['light.snow' as const] };
  assert.throws(() => impact({ ...hit, direction: -90 }), /a full ring points nowhere: give spread/);
  assert.throws(() => impact({ ...hit, ground: 150 }), /the ground \(y 150\) is above where it strikes \(y 200\)/);
  assert.throws(() => impact({ ...hit, direction: 90, spread: 60, ground: 200 }), /every line of the arc .* would reach the ground/);
  assert.throws(() => impact({ ...hit, direction: 90, spread: 300, ground: 200 }), /the ground cuts the arc .* in two/);
  assert.throws(() => impact({ ...hit, spread: 0 }), /spread/);
  assert.throws(() => emitter({ id: 'e', ...base, rate: 5, size: 3, arc: 90 }), /arc is the part of a ring the particles are born on: give ring/);
  // Baked: every line lies above the ground at every frame, and they fill the arc from side to side.
  const spec = make([impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], count: 16, ground: 200 })]);
  const bake = await bakeShot(compileShot(spec));
  let seen = 0;
  const angles: number[] = [];
  for (let frame = 30; frame < 50; frame++) {
    const data = bake.particlesAt(0, frame);
    for (let i = 0; i < data.length / PARTICLE_STRIDE; i++) {
      const x = data[i * PARTICLE_STRIDE]!;
      const y = data[i * PARTICLE_STRIDE + 1]!;
      assert.ok(y + data[i * PARTICLE_STRIDE + 2]! <= 200 + 1e-6, `above the ground at frame ${frame}: ${y}`);
      if (frame === 31) angles.push((Math.atan2(y - 200, x) * 180) / Math.PI);
      seen++;
    }
  }
  assert.ok(seen > 0 && angles.length === 16);
  assert.ok(Math.min(...angles) < -165 && Math.max(...angles) > -15, `from side to side: ${Math.min(...angles).toFixed(0)}..${Math.max(...angles).toFixed(0)}`);
  // A full ring sends half of them below.
  const ring = await bakeShot(compileShot(make([impact({ id: 'hit', at, time: 0.5, colors: ['light.snow'], count: 16 })])));
  const below = ring.particlesAt(0, 31).filter((v, i) => i % PARTICLE_STRIDE === 1 && v > 200).length;
  assert.ok(below >= 6, `without a ground, lines go below: ${below}`);
});
