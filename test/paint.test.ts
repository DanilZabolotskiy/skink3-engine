import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  backgroundTo,
  bakeShot,
  bokeh,
  circle,
  colorTo,
  compileShot,
  evaluate,
  fillTo,
  flatItems,
  focusTo,
  frameRaw,
  group,
  heightFor,
  IntentError,
  layer,
  linear,
  radial,
  rect,
  resolveColor,
  shot,
  stroke,
  type Key,
  type LayerSpec,
  type ShotSpec,
} from '../src/index.ts';
import { bokehAt, BOKEH_MAX } from '../src/fx/bokeh.ts';
import { GradientError } from '../src/scene/gradient.ts';

// Paint and optics for rich sets: gradients on shapes and lines, and keyed; a field of bokeh; the look of an x-ray; a
// vignette of a colour of its own; a pull of the focus of the whole shot.

const WIDTH = 480;

function make(nodes: LayerSpec['nodes'], timeline: Key[] = [], extra: Record<string, unknown> = {}, more: LayerSpec[] = []): ShotSpec {
  return shot({
    id: 'tiny',
    seconds: 4,
    seed: 3,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, nodes }), ...more],
    timeline,
    ...extra,
  });
}

async function raw(spec: ShotSpec, frame: number): Promise<Buffer> {
  const c = compileShot(spec);
  return frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false });
}

const hash = async (spec: ShotSpec, frame: number): Promise<string> => createHash('sha256').update(await raw(spec, frame)).digest('hex');

/** The pixel at a place of the stage (units, origin at the centre) in a frame drawn already. */
function at(pixels: Buffer, x: number, y: number): [number, number, number] {
  const k = WIDTH / 1920;
  const i = (Math.round(heightFor(WIDTH) / 2 + y * k) * WIDTH + Math.round(WIDTH / 2 + x * k)) * 4;
  return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
}

const near = (p: readonly number[], hex: string, tolerance = 14): boolean => {
  const n = Number.parseInt(hex.slice(1), 16);
  const q = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return p.every((v, i) => Math.abs(v - q[i]!) <= tolerance);
};

const hex = (ref: string): string => resolveColor(palette, ref as never);

async function itemOf(spec: ShotSpec, id: string, seconds: number) {
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  return flatItems(evaluate(c, bake, Math.round(seconds * 60), 'en').layers[0]!.items).find((i) => i.node.id === id);
}

test('gradient: linear() and radial() take palette stops, spread evenly or placed, and refuse what is not a gradient', () => {
  const g = linear(['deep.night', 'accent.amber']);
  assert.deepEqual(g.stops.map((s) => s.at), [0, 1]);
  assert.deepEqual(radial([[0, 'light.cream'], [0.4, 'accent.amber', 0.5], [1, 'accent.coral', 0]]).stops[1], { at: 0.4, color: 'accent.amber', alpha: 0.5 });
  assert.throws(() => linear(['deep.night']), GradientError);
  assert.throws(() => linear(['deep.night', '#ff0000' as never]), /palette reference/);
  assert.throws(() => linear([[0.6, 'deep.night'], [0.2, 'accent.amber']]), /in order/);
  assert.throws(() => linear(['deep.night', 'accent.amber'], { from: [0, 0] } as never), /both from and to/);
  assert.throws(() => linear(['deep.night', 'accent.amber'], { from: [0, 0], to: [1, 0], angle: 0 }), /not both/);
  assert.throws(() => linear(['deep.night', 'accent.amber'], { from: [3, 3], to: [3, 3] }), /same point/);
  assert.throws(() => radial(['deep.night', 'accent.amber'], { r: 0 }), /r must be/);
  assert.throws(() => radial(['deep.night', 'accent.amber'], { size: 3 } as never), /unknown option "size"/);
  // A gradient written by hand is held to the same rules where a fill takes it.
  assert.throws(() => rect({ id: 'r', w: 10, h: 10, fill: { kind: 'linear', stops: [{ at: 0, color: 'deep.night', alpha: 1 }] } as never }), /stops/);
});

test('gradient: a shape and a line take one; the fill stands for it by its middle stop; the pixels run from stop to stop', async () => {
  const sky = rect({ id: 'sky', w: 800, h: 600, radius: 0, lit: false, fill: linear(['deep.night', 'accent.amber', 'light.cream']) });
  assert.equal(sky.fill, 'accent.amber');
  assert.equal(sky.gradient?.kind, 'linear');
  const line = stroke({ id: 'road', points: [[-700, 400], [700, 400]], width: 40, color: linear(['accent.aqua', 'accent.pink']) });
  const spec = make([sky, circle({ id: 'lamp', at: [600, -300], r: 120, lit: false, fill: radial([[0, 'light.cream'], [1, 'dark.indigo']]) }), line]);
  const pixels = await raw(spec, 0);
  // Top to bottom by default: dark at the top edge, light at the bottom.
  assert.ok(near(at(pixels, 0, -290), hex('deep.night'), 20), `top of the sky ${at(pixels, 0, -290)}`);
  assert.ok(near(at(pixels, 0, 290), hex('light.cream'), 20), `bottom of the sky ${at(pixels, 0, 290)}`);
  // A radial one from the middle out; a line from its first point to its last.
  assert.ok(near(at(pixels, 600, -300), hex('light.cream'), 20), `middle of the lamp ${at(pixels, 600, -300)}`);
  assert.ok(near(at(pixels, -690, 400), hex('accent.aqua'), 24), `start of the road ${at(pixels, -690, 400)}`);
  assert.ok(near(at(pixels, 690, 400), hex('accent.pink'), 24), `end of the road ${at(pixels, 690, 400)}`);
  // A shape without one is the data it always was.
  assert.equal('gradient' in rect({ id: 'plain', w: 10, h: 10, fill: 'deep.night' }), false);
});

test('gradient: fillTo and colorTo run a gradient to another, from a plain colour to a gradient, and back; refusals', async () => {
  const wall = (fill: ReturnType<typeof linear> | 'dark.plum') => [rect({ id: 'wall', w: 600, h: 400, radius: 0, lit: false, fill })];
  const to = linear(['accent.azure', 'light.mint'], { angle: 0 });
  const spec = make(wall(linear(['dark.plum', 'mid.rose'], { angle: 0 })), [fillTo('wall', { at: 1, dur: 1, to })]);
  const mid = await itemOf(spec, 'wall', 1.5);
  const end = await itemOf(spec, 'wall', 2.5);
  assert.ok(mid?.kind === 'shape' && end?.kind === 'shape');
  assert.deepEqual(end.gradient?.colors, [hex('accent.azure'), hex('light.mint')]);
  assert.notDeepEqual(mid.gradient?.colors, end.gradient?.colors);
  assert.equal(mid.gradient?.angle, 0);
  // A plain fill keyed to a gradient takes its form in its one colour first; a gradient keyed to a colour flattens.
  const start = await itemOf(make(wall('dark.plum'), [fillTo('wall', { at: 1, dur: 1, to })]), 'wall', 0.5);
  assert.ok(start?.kind === 'shape');
  assert.deepEqual(start.gradient?.colors, [hex('dark.plum'), hex('dark.plum')]);
  const flat = await itemOf(make(wall(linear(['dark.plum', 'mid.rose'])), [fillTo('wall', { at: 1, dur: 1, to: 'accent.amber' })]), 'wall', 3);
  assert.ok(flat?.kind === 'shape');
  assert.deepEqual(flat.gradient?.colors, [hex('accent.amber'), hex('accent.amber')]);
  // A line's colour too.
  const road = await itemOf(make([stroke({ id: 'road', points: [[-300, 0], [300, 0]], width: 20, color: 'accent.aqua' })], [colorTo('road', { at: 0, dur: 1, to: linear(['accent.aqua', 'accent.pink']) })]), 'road', 2);
  assert.ok(road?.kind === 'stroke');
  assert.deepEqual(road.gradient?.colors, [hex('accent.aqua'), hex('accent.pink')]);
  // A gradient runs only to one of its own form: as many stops, the same kind.
  assert.throws(() => compileShot(make(wall(linear(['dark.plum', 'mid.rose'])), [fillTo('wall', { at: 1, to: linear(['accent.azure', 'light.mint', 'accent.amber']) })])), /stops/);
  assert.throws(() => compileShot(make(wall(linear(['dark.plum', 'mid.rose'])), [fillTo('wall', { at: 1, to: radial(['accent.azure', 'light.mint']) })])), /kind|linear|radial/);
  assert.throws(() => fillTo('wall', { at: 1, to: { kind: 'linear', stops: [] } as never }), IntentError);
});

test('bokeh: seeded discs that drift and wrap, drawn the same every time; refusals', async () => {
  const field = bokeh({ id: 'lights', w: 800, h: 400, colors: ['accent.amber', 'accent.pink'], count: 30, seed: 4 });
  assert.equal(field.bokeh?.area[0], 800);
  const a = bokehAt(field.bokeh!, 1);
  assert.equal(a.length > 0, true);
  assert.deepEqual(bokehAt(field.bokeh!, 1), a);
  assert.notDeepEqual(bokehAt(field.bokeh!, 2.5).map((d) => [d.x, d.y]), a.map((d) => [d.x, d.y]));
  const other = bokeh({ id: 'lights', w: 800, h: 400, colors: ['accent.amber', 'accent.pink'], count: 30, seed: 5 });
  assert.notDeepEqual(bokehAt(other.bokeh!, 1).map((d) => [d.x, d.y]), a.map((d) => [d.x, d.y]));
  for (const d of bokehAt(field.bokeh!, 3)) assert.ok(Math.abs(d.x) <= 400 + d.r && Math.abs(d.y) <= 200 + d.r, 'a disc stays in its area');
  const spec = make([field]);
  assert.equal(await hash(spec, 90), await hash(spec, 90));
  assert.notEqual(await hash(spec, 0), await hash(spec, 120));
  assert.throws(() => bokeh({ id: 'b', w: 100, h: 100, colors: [] }), /colors/);
  assert.throws(() => bokeh({ id: 'b', w: 100, h: 100, colors: ['accent.amber'], count: BOKEH_MAX + 1 }), /count/);
  assert.throws(() => bokeh({ id: 'b', w: 100, h: 100, colors: ['accent.amber'], size: [40, 10] }), /least/);
  assert.throws(() => bokeh({ id: 'b', w: 100, h: 100, colors: ['accent.amber'], blur: 3 } as never), /blur/);
});

test("x-ray: a group with look 'xray' draws its shapes as glowing, translucent bodies with a bright rim; refusals", async () => {
  const body = (look?: 'xray') => [
    rect({ id: 'ground', w: 1920, h: 1080, radius: 0, lit: false, fill: 'deep.abyss' }),
    group({ id: 'clock', ...(look ? { look } : {}), children: [rect({ id: 'case', w: 400, h: 400, radius: 20, fill: 'mid.ocean' }), stroke({ id: 'hand', points: [[0, 0], [0, -150]], width: 10, color: 'light.mint' })] }),
  ];
  const plain = make(body());
  const xray = make(body('xray'));
  const c = compileShot(xray);
  assert.equal(c.byId.get('case')!.xray, true);
  assert.equal(c.byId.get('ground')!.xray, undefined);
  const p = await raw(plain, 0);
  const x = await raw(xray, 0);
  // The body lets the ground through; its rim is brighter than its middle.
  const sum = (v: readonly number[]) => v[0]! + v[1]! + v[2]!;
  assert.ok(sum(at(x, 100, 100)) < sum(at(p, 100, 100)), 'the body is translucent');
  assert.ok(sum(at(x, 199, 100)) > sum(at(x, 100, 100)), 'the rim is brighter than the middle');
  assert.equal(await hash(xray, 0), await hash(xray, 0));
  assert.throws(() => group({ id: 'g', look: 'ghost' as never, children: [] }), /look must be "xray"/);
});

test('vignette: a colour of its own and a start; backgroundTo keys the colour; refusals', async () => {
  const nodes = [rect({ id: 'floor', w: 1920, h: 1080, radius: 0, lit: false, fill: 'light.cream' })];
  const p = await raw(make(nodes, [], { vignette: { amount: 1, color: 'accent.coral', from: 0.2 } }), 0);
  assert.ok(near(at(p, -955, -535), hex('accent.coral'), 30), `corner ${at(p, -955, -535)}`);
  assert.ok(near(at(p, 0, 0), hex('light.cream'), 6), `middle ${at(p, 0, 0)}`);
  const spec = make(nodes, [backgroundTo({ at: 0, dur: 1, vignetteColor: 'accent.azure' })], { vignette: { amount: 1, color: 'accent.coral' } });
  assert.ok(near(at(await raw(spec, 120), -955, -535), hex('accent.azure'), 30));
  assert.throws(() => make(nodes, [], { vignette: { amount: 0.5, hue: 3 } }), /hue/);
  assert.throws(() => make(nodes, [], { vignette: { amount: 0.5, from: 1 } }), /from/);
  assert.throws(() => make(nodes, [], { vignette: { color: 'accent.coral' } }), /amount/);
});

test('focusTo: every layer whose blur comes from its depth runs to the blur of a focus at the depth given; refusals', async () => {
  const far = layer({ id: 'far', depth: 1, nodes: [circle({ id: 'hill', at: [-400, 0], r: 200, fill: 'accent.amber', lit: false })] });
  const nearLayer = layer({ id: 'near', depth: -0.5, nodes: [circle({ id: 'leaf', at: [400, 300], r: 150, fill: 'mid.jade', lit: false })] });
  const spec = make([circle({ id: 'dot', r: 100, fill: 'accent.aqua', lit: false })], [focusTo({ at: 1, depth: -0.5, dur: 1 })], { camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 }, focus: { far: 6, near: 60 } } }, [far, nearLayer]);
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  const blurs = (s: number) => evaluate(c, bake, Math.round(s * 60), 'en').layers.map((l) => [l.layer.spec.id, l.blur ?? l.layer.blur]);
  assert.deepEqual(Object.fromEntries(blurs(0.5)), { far: 6, stage: 0, near: 30 });
  const end = Object.fromEntries(blurs(3)) as Record<string, number>;
  assert.ok(Math.abs(end['far']! - 9) < 1e-9 && Math.abs(end['stage']! - 3) < 1e-9 && Math.abs(end['near']!) < 1e-9, JSON.stringify(end));
  assert.equal(await hash(spec, 150), await hash(spec, 150));
  assert.throws(() => focusTo({ at: 1 } as never), /depth/);
  assert.throws(() => focusTo({ at: 1, depth: 0, layer: 'far' } as never), /layer/);
  const own = make([circle({ id: 'dot', r: 100, fill: 'accent.aqua', lit: false })], [focusTo({ at: 1, depth: 1 })]);
  // Every layer has a blur of its own once it is given one: there is nothing for the focus to pull.
  assert.throws(() => compileShot({ ...own, layers: own.layers.map((l) => ({ ...l, blur: 2 })) }), /no layer takes its blur from its depth/);
});
