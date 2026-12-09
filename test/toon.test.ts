import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { BLINK_SHARES, eyePlan, frameOf } from '../src/character/lids.ts';
import { EYE_PARTS, eyeParts, TOON_DESIGNS, type EyeState } from '../src/character/toon.ts';
import { regionFault } from '../src/shape/geometry.ts';
import {
  bakeShot,
  blink,
  circle,
  compileShot,
  evaluate,
  expression,
  EXPRESSIONS,
  face,
  IntentError,
  layer,
  look,
  reviewMotion,
  SceneError,
  shot,
  TOON_EYES,
  type Face,
  type Key,
  type SceneNode,
  type ShotSpec,
  type Vec2,
} from '../src/index.ts';

// Toon eyes: regions whose outlines come from a few numbers, drawn anew by an expression, a blink and a look; the
// creases of strain. What each does, and what each refuses.

const COLOURS = { ink: 'deep.ink', white: 'light.snow', iris: 'accent.azure' } as const;

function make(nodes: SceneNode[], timeline: Key[] = [], seconds = 4): ShotSpec {
  return shot({
    id: 'toon',
    seconds,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, nodes })],
    timeline,
  });
}

const head = (f: Face): SceneNode => circle({ id: `${f.id}-head`, r: f.r, fill: 'accent.amber', children: [f.node] });
const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => (e instanceof SceneError || e instanceof IntentError) && re.test(e.message), String(re));

type Item = { kind: string; node?: { id: string; node: { shape?: { points: Vec2[] } } }; items?: Item[]; opacity?: number; alpha?: number; shape?: { points: Vec2[] }; xf?: { x: number; y: number } };

function items(c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number): Item[] {
  const out: Item[] = [];
  const walk = (list: readonly Item[]): void => {
    for (const i of list) {
      out.push(i);
      if (i.items) walk(i.items);
    }
  };
  walk(evaluate(c, bake, frame, 'en').layers[0]!.items as unknown as Item[]);
  return out;
}
const drawn = (c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number, id: string): Item | undefined =>
  items(c, bake, frame).find((i) => i.kind !== 'group' && i.kind !== 'clip' && i.node?.id === id);
const points = (c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number, id: string): Vec2[] => {
  const item = drawn(c, bake, frame, id)!;
  return item.shape?.points ?? item.node!.node.shape!.points;
};
const area = (p: readonly Vec2[]): number => Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * q[1], 0) / 2);
const EGG = { ink: 'deep.ink', white: 'light.snow', eyes: 'egg' } as const;

test('toon eyes: every part of every design is a region, clockwise, in every state the lids can take', () => {
  let checked = 0;
  for (const kind of TOON_EYES) {
    const d = TOON_DESIGNS[kind];
    for (const open of [0, 0.1, 0.28, 0.5, 0.75, 1])
      for (const tilt of [-40, -20, 0, 20, 40])
        for (const squint of [0, 0.4, 0.8, 1])
          for (const [wide, pupils] of [[1, 1], [1.6, 0.25], [0.5, 1.5]] as const) {
            const s: EyeState = { open, tilt, squint, wide, pupils };
            for (const side of [0, 1] as const) {
              const parts = eyeParts(d, s, 1, side, [-0.6, -0.8]);
              for (const part of EYE_PARTS) {
                const p = parts[part];
                if (p === null) continue;
                const fault = regionFault(p, 1, 1);
                assert.equal(fault, null, `${kind} ${part} side ${side} in ${JSON.stringify(s)}: ${fault}`);
                checked++;
              }
            }
          }
  }
  assert.ok(checked > 5000, `${checked} outlines`);
});

test('toon eyes: a face makes each eye of its parts, and an expression draws them anew, with its creases', () => {
  const f = face({ id: 'f', r: 100, ...COLOURS, eyes: 'almond' });
  assert.equal(f.toon?.kind, 'almond');
  assert.deepEqual(Object.keys(f.toon!.parts[0]).sort(), ['glint', 'iris', 'lash', 'lid', 'lower', 'pupil', 'spark', 'white'].sort());
  assert.equal(f.toon!.parts[1].iris, 'f-eye-r-iris');
  // An oval eye has a shine only in an iris colour; an egg has none.
  assert.equal(face({ id: 'o', r: 100, ...COLOURS, eyes: 'oval' }).toon!.parts[0].shine, 'o-eye-l-shine');
  assert.equal(face({ id: 'o', r: 100, ink: 'deep.ink', white: 'light.snow', eyes: 'oval' }).toon!.parts[0].shine, undefined);
  const keys = expression(f, 'strain', { at: 1 });
  const targets = new Set(keys.map((k) => (k as { target: string }).target));
  for (const id of ['f-eye-l-white', 'f-eye-l-lid', 'f-eye-r-lash', 'f-eye-r-iris', 'f-brow-l', 'f-crease-l', 'f-mouth']) assert.ok(targets.has(id), id);
  assert.ok(!targets.has('f-eye-l'), 'no openTo or scaleTo of a toon eye');
  // Strain shows the creases; the next expression without them hides them.
  const crease = (k: Key[]): number | undefined => (k.find((x) => (x as { target: string }).target === 'f-crease-r') as { opacity?: number } | undefined)?.opacity;
  assert.equal(crease(keys), 1);
  assert.equal(crease(expression(f, 'neutral', { at: 2 })), 0);
  assert.equal(eyePlan(f)!.changes.length, 2);
});

test('toon eyes: a blink shuts the lids over two frames, holds three, opens over two, and gives back the eyes of the expression', async () => {
  const f = face({ id: 'f', r: 120, ...COLOURS, eyes: 'oval', expression: 'neutral' });
  const timeline = [...expression(f, 'angry', { at: 1 }), ...blink(f, { at: 2 })];
  const c = compileShot(make([head(f)], timeline));
  const bake = await bakeShot(c);
  const f0 = frameOf(2);
  // The opening is the white: its area.
  const white = (frame: number): number => area(points(c, bake, frame, 'f-eye-l-white'));
  const open = white(f0 - 1);
  BLINK_SHARES.forEach((share, i) => {
    if (share === 0) assert.ok(white(f0 + i) < 0.08 * open, `frame ${f0 + i} is shut (${white(f0 + i)} of ${open})`);
    else assert.ok(white(f0 + i) < 0.95 * open && white(f0 + i) > 0.08 * open, `frame ${f0 + i} is part open (${white(f0 + i)} of ${open})`);
  });
  // After it, the angry eyes, as before it.
  assert.equal(JSON.stringify(points(c, bake, f0 + BLINK_SHARES.length, 'f-eye-l-lid')), JSON.stringify(points(c, bake, f0 - 1, 'f-eye-l-lid')));
  // The motion review takes each drawing as intended.
  const findings = reviewMotion(c, bake).report.findings.filter((x) => x.subject.startsWith('f-'));
  assert.deepEqual(findings.map((x) => `${x.kind} ${x.subject} ${x.channel} f${x.from}`), []);
});

test('toon eyes: blinks now and then, every 3 to 6 seconds on a seeded schedule, never over a switch of the expression', () => {
  const series = (id: string, switches: number[]): number[] => {
    const f = face({ id, r: 100, ...EGG });
    for (const at of switches) expression(f, 'happy', { at });
    blink(f, { from: 0, to: 40 });
    return eyePlan(f)!.blinks.map((b) => b.from);
  };
  const a = series('a', []);
  assert.deepEqual(series('a', []), a, 'the same face, the same blinks');
  assert.notDeepEqual(series('b', []), a, 'another face, other blinks');
  assert.ok(a[0]! / 60 < 3, 'the first blink comes within the first wait');
  for (let i = 1; i < a.length; i++) assert.ok(a[i]! - a[i - 1]! >= 3 * 60 - 1 && a[i]! - a[i - 1]! <= 6 * 60 + 1, `gap ${a[i]! - a[i - 1]!}`);
  // A switch where a blink would fall: that blink is left out.
  const at = (a[2]! + 2) / 60;
  const b = series('a', [at]);
  assert.ok(!b.some((f) => Math.abs(f - frameOf(at)) <= 12), 'no blink round the switch');
  assert.ok(b.length >= a.length - 1);
  // every
  const f = face({ id: 'e', r: 100, ...EGG });
  blink(f, { from: 0, to: 20, every: [1, 1.5] });
  assert.ok(eyePlan(f)!.blinks.length >= 12);
});

test('look: the irises turn, as far as the design lets them, and stay', async () => {
  const f = face({ id: 'f', r: 100, ...EGG });
  const keys = look(f, { at: 1, to: [1, 0] });
  assert.deepEqual(keys.map((k) => (k as { target: string }).target), ['f-eye-l-iris', 'f-eye-r-iris']);
  const c = compileShot(make([head(f)], [...keys, ...expression(f, 'surprised', { at: 2 })]));
  const bake = await bakeShot(c);
  const x = (frame: number): number => drawn(c, bake, frame, 'f-eye-l-iris')!.xf!.x - drawn(c, bake, frame, 'f-eye-l-white')!.xf!.x;
  const reach = TOON_DESIGNS.egg.travel * TOON_DESIGNS.egg.w * TOON_DESIGNS.egg.size;
  assert.ok(Math.abs(x(0)) < 1e-6);
  assert.ok(Math.abs(x(100) - reach) < 1e-6, `${x(100)} against ${reach}`);
  // An expression after it draws the iris anew where it looks.
  assert.ok(Math.abs(x(200) - reach) < 1e-6);
});

test('toon eyes: what face(), blink() and look() refuse', () => {
  refuses(() => face({ id: 'f', r: 100, ink: 'deep.ink', white: 'light.snow', eyes: 'almond' }), /almond eyes need iris/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'egg' }), /egg eyes have none: leave iris out/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'oval', rim: true }), /rim of their design/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'oval', lookAt: 'x' }), /look\(face, \{ at, to \}\)/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'oval', blink: true }), /blink when told/);
  const f = face({ id: 'f', r: 100, ...COLOURS, eyes: 'oval' });
  blink(f, { at: 2 });
  refuses(() => blink(f, { at: 2.05 }), /runs over another blink/);
  refuses(() => expression(f, 'sad', { at: 1 }), /give a face's expressions before its blinks/);
  expression(f, 'sad', { at: 3 });
  refuses(() => blink(f, { at: 3 - 2 / 60 }), /switches its eyes at 3 s, inside the blink/);
  refuses(() => blink(f, { from: 5, to: 4 }), /to \(4\) must be after from \(5\)/);
  refuses(() => blink(f, { from: 5, to: 9, every: [6, 3] }), /every is \[least, most\]/);
  refuses(() => blink(f, { at: 5, to: 9 } as never), /unknown option "at"/);
  refuses(() => look(f, { at: 1, to: [1, 1] }), /1\.41 long; at most 1/);
  refuses(() => look(f, { at: 1, to: [1] as never }), /to must be \[x, y\]/);
  const round = face({ id: 'r', r: 100, ink: 'deep.ink', white: 'light.snow', eyes: 'round' });
  refuses(() => look(round, { at: 1, to: [0, 0] }), /lookAt; look\(\) turns toon eyes/);
  refuses(() => blink(round, { from: 0, to: 4 }), /blinks by itself now and then/);
  // Of an engine eye's id, or of a face of engine eyes: the engine's blink.
  assert.equal((blink('r-eye-l', { at: 1 }) as { kind: string }).kind, 'blink');
  assert.deepEqual(blink(round, { at: 1 }).map((k) => (k as { target: string }).target), ['r-eye-l', 'r-eye-r']);
  // The expressions every face knows, strain among them, give every toon eye a state it can draw.
  assert.ok(EXPRESSIONS.strain!.creases);
});
