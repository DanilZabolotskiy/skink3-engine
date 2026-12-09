import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { bakeShot, circle, compileShot, frameRaw, heightFor, layer, rect, region, SceneError, shot, type LayerSpec, type ShotSpec } from '../src/index.ts';
import { celTone, CEL } from '../src/look/cel.ts';
import { hexToHsv, lightness } from '../src/look/color.ts';

// The cel light, the default light of a shape: its fill where the light falls and one shadow tone on the side away
// from it, parted by a terminator that is soft (hard with edge: 0); no rim and no highlight stroke unless asked for.
// 'set' is a softer variant for set pieces; 'gloss' is the glossy light the engine drew before.

const WIDTH = 1920;

function make(nodes: LayerSpec['nodes'], from: number): ShotSpec {
  return shot({
    id: 'cel',
    seconds: 1,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    light: { from },
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, nodes })],
    timeline: [],
  });
}

type Rgb = readonly [number, number, number];

/** A frame as pixels, and a reader of the pixel at a place of the frame (pixels from its centre). */
async function picture(spec: ShotSpec): Promise<(x: number, y: number) => Rgb> {
  const c = compileShot(spec);
  const pixels = await frameRaw(c, await bakeShot(c), 0, { width: WIDTH, lang: 'en', gpu: false });
  return (x, y) => {
    const i = (Math.round(heightFor(WIDTH) / 2 + y) * WIDTH + Math.round(WIDTH / 2 + x)) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
}

const rgb = (hex: string): Rgb => hex.slice(1).match(/../g)!.map((h) => parseInt(h, 16)) as unknown as Rgb;
const far = (a: Rgb, b: Rgb): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const luma = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

const FILL = 'mid.violet';
const BASE = rgb(palette.colors.get(FILL)!);
const SHADE = rgb(celTone(palette.colors.get(FILL)!));

test('cel light: the shadow tone is darker and a little richer, leaning to the shadow hue; the set tone is gentler', () => {
  // A near-white lavender takes a soft lavender shadow.
  const lavender = rgb(celTone('#e5e1eb'));
  assert.ok(far(lavender, [152, 140, 172]) <= 6, `${lavender}`);
  for (const hex of Object.values(Object.fromEntries(palette.colors))) {
    const cel = celTone(hex);
    const set = celTone(hex, CEL.set.depth);
    assert.ok(lightness(cel) < lightness(set) && lightness(set) < lightness(hex) + 1e-9, `${hex}: ${cel} is darker than ${set}, and that than the fill`);
    assert.ok(hexToHsv(cel).s >= hexToHsv(hex).s - 0.01, `${hex}: its shadow is no greyer`);
  }
  // A grey takes the shadow hue; with none (null) it stays grey.
  assert.ok(Math.abs(hexToHsv(celTone('#808080')).h - 262) < 3);
  assert.equal(hexToHsv(celTone('#808080', 1, null)).s, 0);
});

test('cel light: lit is the cel light by default, \'set\' and \'gloss\' are its other kinds, and edge is its terminator; what it refuses', () => {
  assert.equal(circle({ id: 'a', r: 10, fill: FILL }).lit, true);
  assert.equal(circle({ id: 'a', r: 10, fill: FILL, lit: 'cel' }).lit, true);
  assert.equal(circle({ id: 'a', r: 10, fill: FILL, lit: 'set' }).lit, 'set');
  assert.equal(circle({ id: 'a', r: 10, fill: FILL, lit: 'gloss' }).lit, 'gloss');
  assert.equal(circle({ id: 'a', r: 10, fill: FILL, edge: 0 }).edge, 0);
  assert.ok(!('edge' in circle({ id: 'a', r: 10, fill: FILL })));
  const refused = (run: () => unknown, words: RegExp): void => {
    assert.throws(run, (e: unknown) => e instanceof SceneError && words.test(e.message), String(words));
  };
  refused(() => circle({ id: 'a', r: 10, fill: FILL, lit: 'matte' as never }), /lit must be true \(the cel light\), 'cel', 'set', 'gloss' or false/);
  refused(() => circle({ id: 'a', r: 10, fill: FILL, lit: 'gloss', edge: 0.2 }), /edge is the terminator of the cel light, and the shape has the glossy light/);
  refused(() => circle({ id: 'a', r: 10, fill: FILL, lit: false, edge: 0.2 }), /edge is the terminator of the cel light, and the shape has no light/);
  refused(() => circle({ id: 'a', r: 10, fill: FILL, edge: 3 }), /edge must be a number in 0\.\.2/);
});

test('cel light: from the left, the top and the bottom right, the fill where the light falls and the shadow on the far side; nothing lighter than the fill', async () => {
  for (const from of [180, -90, 45]) {
    const at = await picture(make([circle({ id: 'ball', r: 200, fill: FILL })], from));
    const toward = [Math.cos((from * Math.PI) / 180), Math.sin((from * Math.PI) / 180)] as const;
    const along = (d: number): Rgb => at(toward[0] * d, toward[1] * d);
    assert.ok(far(along(150), BASE) <= 2, `light from ${from}: the lit side is the fill, ${along(150)}`);
    assert.ok(far(along(0), BASE) <= 2, `light from ${from}: so is the middle`);
    assert.ok(far(along(-100), BASE) <= 2, `light from ${from}: the shadow is a crescent, not a half`);
    assert.ok(far(along(-175), SHADE) <= 3, `light from ${from}: the far side is the shadow tone ${SHADE}, ${along(-175)}`);
    // No highlight: no pixel of the shape is lighter than its fill.
    for (let y = -195; y <= 195; y += 5) for (let x = -195; x <= 195; x += 5) {
      if (x * x + y * y < 195 * 195) assert.ok(luma(at(x, y)) <= luma(BASE) + 1, `light from ${from}: ${x}, ${y} is no lighter than the fill`);
    }
  }
});

test('cel light: edge 0 is a hard terminator, the default a soft one, and \'set\' a softer, gentler one; \'gloss\' keeps its highlight', async () => {
  /** The pixels between the lit fill and the shadow, along the line away from the light (from the right). */
  const between = (at: (x: number, y: number) => Rgb, shade: Rgb): number => {
    let n = 0;
    for (let x = -199; x <= 0; x++) if (far(at(x, 0), BASE) > 4 && far(at(x, 0), shade) > 4) n++;
    return n;
  };
  const hard = await picture(make([circle({ id: 'ball', r: 200, fill: FILL, edge: 0 })], 0));
  const soft = await picture(make([circle({ id: 'ball', r: 200, fill: FILL })], 0));
  const set = await picture(make([circle({ id: 'ball', r: 200, fill: FILL, lit: 'set' })], 0));
  assert.ok(between(hard, SHADE) <= 2, `hard: ${between(hard, SHADE)} pixels between`);
  assert.ok(between(soft, SHADE) >= 10, `soft: ${between(soft, SHADE)} pixels between`);
  const gentle = rgb(celTone(palette.colors.get(FILL)!, CEL.set.depth));
  assert.ok(far(set(-199, 0), gentle) <= 3, `the set's shadow is gentler: ${set(-199, 0)} is ${gentle}`);
  assert.ok(luma(set(-199, 0)) > luma(soft(-199, 0)) + 10);
  assert.ok(between(set, gentle) > between(soft, SHADE), 'and its terminator wider');
  // The glossy light draws its highlight; asked for, the cel light does too.
  const lighter = (at: (x: number, y: number) => Rgb): number => {
    let n = 0;
    for (let y = -195; y <= 195; y += 3) for (let x = -195; x <= 195; x += 3) if (x * x + y * y < 195 * 195 && luma(at(x, y)) > luma(BASE) + 8) n++;
    return n;
  };
  assert.ok(lighter(await picture(make([circle({ id: 'ball', r: 200, fill: FILL, lit: 'gloss' })], -135))) > 20, 'gloss: a highlight');
  assert.ok(lighter(await picture(make([circle({ id: 'ball', r: 200, fill: FILL, highlight: true })], -135))) > 20, 'cel with highlight: true');
  assert.equal(lighter(await picture(make([circle({ id: 'ball', r: 200, fill: FILL })], -135))), 0, 'cel: none');
});

test('cel light: a turned shape keeps its shadow away from the light, and a region of a few thousand points takes it', async () => {
  // A card turned a quarter: the light from the right still lights its right side.
  const at = await picture(make([rect({ id: 'card', w: 200, h: 400, radius: 20, rotation: 90, fill: FILL })], 0));
  assert.ok(far(at(150, 0), BASE) <= 2 && far(at(-190, 0), SHADE) <= 3, `${at(150, 0)} ${at(-190, 0)}`);
  const ring = Array.from({ length: 3000 }, (_, i) => {
    const a = (i / 3000) * Math.PI * 2;
    const r = 180 + 8 * Math.sin(a * 40);
    return [r * Math.cos(a), r * Math.sin(a)] as [number, number];
  });
  const big = await picture(make([region({ id: 'coast', points: ring, smooth: 0, fill: FILL })], 0));
  assert.ok(far(big(100, 0), BASE) <= 2 && far(big(-165, 0), SHADE) <= 3, `${big(100, 0)} ${big(-165, 0)}`);
});
