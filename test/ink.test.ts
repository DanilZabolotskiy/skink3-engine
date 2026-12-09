import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { bakeShot, capsule, circle, compileShot, definePalette, frameRaw, group, heightFor, hsv, layer, lightness, PaletteError, rect, SceneError, shot, stroke, type LayerSpec, type ShotSpec } from '../src/index.ts';
import { hexToHsv } from '../src/look/color.ts';
import { INK_DEFAULTS, paletteInk } from '../src/look/ink.ts';

// Ink: an outline round a shape, a line or a whole group, under its fill, as wide on screen at any zoom and any size.
// A group with ink is one silhouette: the outlines of all its members under all their fills, so where an arm overlaps
// the body no line shows between them. Opt-in: a node without it is the data, and a shot the picture, it was.

/** The frame is drawn 1920 wide: a unit of the frame is a pixel. */
const WIDTH = 1920;

function make(nodes: LayerSpec['nodes'], zoom = 1, pal = palette): ShotSpec {
  return shot({
    id: 'ink',
    seconds: 1,
    seed: 5,
    palette: pal,
    strings: { en: {} },
    background: { inner: 'light.snow', outer: 'light.snow' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: zoom, to: zoom } },
    layers: [layer({ id: 'stage', depth: 0, nodes })],
    timeline: [],
  });
}

/** A frame as pixels, and a reader of the pixel at a place of the frame (pixels from its centre). */
async function picture(spec: ShotSpec): Promise<(x: number, y: number) => [number, number, number]> {
  const c = compileShot(spec);
  const pixels = await frameRaw(c, await bakeShot(c), 0, { width: WIDTH, lang: 'en', gpu: false });
  return (x, y) => {
    const i = (Math.round(heightFor(WIDTH) / 2 + y) * WIDTH + Math.round(WIDTH / 2 + x)) * 4;
    return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
  };
}

const luma = ([r, g, b]: readonly number[]): number => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
const SNOW = luma([...palette.colors.get('light.snow')!.slice(1).match(/../g)!.map((h) => parseInt(h, 16))]);
const INK = paletteInk(palette);
const INK_LUMA = luma(INK.slice(1).match(/../g)!.map((h) => parseInt(h, 16)));

/**
 * How wide the outline is on screen, in pixels, where the row through the middle of the frame crosses it once, from
 * `from` to `to`: the sum of how much of each pixel is ink, so a soft edge counts by its share. The fill and the
 * background are the same colour, so the ink is all there is of anything darker.
 */
function inkWidth(at: (x: number, y: number) => [number, number, number], from: number, to: number): number {
  let sum = 0;
  for (let x = from; x <= to; x++) sum += Math.max(0, Math.min(1, (SNOW - luma(at(x, 0))) / (SNOW - INK_LUMA)));
  return sum;
}

test('ink: a shape, a line and a group take it as true or { width, color }, and it refuses what it does not take', () => {
  assert.deepEqual(circle({ id: 'a', r: 10, fill: 'light.snow', ink: true }).ink, { width: INK_DEFAULTS.width, color: null });
  assert.equal(INK_DEFAULTS.width, 6);
  assert.deepEqual(rect({ id: 'a', w: 10, h: 10, fill: 'light.snow', ink: { width: 3, color: 'deep.ink' } }).ink, { width: 3, color: 'deep.ink' });
  assert.deepEqual(group({ id: 'g', ink: { width: 4 } }).ink, { width: 4, color: null });
  assert.equal(capsule({ id: 'a', length: 40, r: 5, fill: 'light.snow', ink: false }).ink, false);
  assert.deepEqual(stroke({ id: 's', points: [[0, 0], [10, 0]], color: 'deep.ink', ink: true }).ink, { width: 6, color: null });
  // Left out, nothing is written: the data of a node without it is what it was, and so is the compiled shot.
  assert.ok(!('ink' in circle({ id: 'a', r: 10, fill: 'light.snow' })));
  assert.equal(compileShot(make([circle({ id: 'a', r: 10, fill: 'light.snow' })])).ink, null);

  const refused = (run: () => unknown, words: RegExp): void => {
    assert.throws(run, (e: unknown) => e instanceof SceneError && words.test(e.message), String(words));
  };
  refused(() => circle({ id: 'a', r: 10, fill: 'light.snow', ink: { width: 0 } }), /ink\.width must be a number in 0\.5\.\.60/);
  refused(() => circle({ id: 'a', r: 10, fill: 'light.snow', ink: { width: 61 } }), /ink\.width must be a number in 0\.5\.\.60/);
  refused(() => circle({ id: 'a', r: 10, fill: 'light.snow', ink: { size: 2 } as never }), /ink: unknown option "size" \(allowed: width, color\)/);
  refused(() => circle({ id: 'a', r: 10, fill: 'light.snow', ink: { color: '#000000' } as never }), /ink\.color must be a palette reference/);
  refused(() => circle({ id: 'a', r: 10, fill: 'light.snow', ink: 'thick' as never }), /ink must be true, false or \{ width\?, color\? \}/);
  refused(() => rect({ id: 'a', w: 10, h: 10, fill: 'light.snow', rise: 20, ink: true }), /ink outlines a flat shape, and this is a body \(rise\)/);
  refused(() => stroke({ id: 's', points: [[0, 0], [10, 0]], color: 'deep.ink', rise: 20, ink: true }), /ink outlines a flat line, and this is a wall \(rise\)/);
  // A colour of the palette that does not exist is found when the shot is compiled.
  assert.throws(() => compileShot(make([circle({ id: 'a', r: 10, fill: 'light.snow', ink: { color: 'deep.none' } })])), /ink\.color/);
});

test('ink: a group is one silhouette: its members are outlined with it, a group of its own ink apart, and false leaves a member out', () => {
  const c = compileShot(make([
    group({
      id: 'figure',
      ink: { width: 5, color: 'dark.plum' },
      children: [
        rect({ id: 'body', w: 100, h: 160, fill: 'light.snow', children: [circle({ id: 'button', r: 6, fill: 'accent.amber' })] }),
        circle({ id: 'head', at: [0, -120], r: 50, fill: 'light.snow', ink: { width: 8 } }),
        circle({ id: 'glint', at: [10, -130], r: 6, fill: 'light.snow', ink: false, children: [circle({ id: 'speck', r: 2, fill: 'light.snow' })] }),
        group({ id: 'arm', ink: true, children: [capsule({ id: 'upper', length: 120, r: 12, fill: 'light.snow' })] }),
        group({ id: 'empty' }),
      ],
    }),
    circle({ id: 'lone', at: [400, 0], r: 40, fill: 'light.snow', ink: true, children: [circle({ id: 'inner', r: 10, fill: 'accent.amber' })] }),
  ]));
  const of = (id: string) => c.ink![c.nodes.find((n) => n.id === id)!.index];
  const index = (id: string) => c.nodes.find((n) => n.id === id)!.index;
  const plum = palette.colors.get('dark.plum')!;
  assert.deepEqual(of('figure'), { width: 5, color: plum, unit: index('figure') });
  assert.deepEqual(of('body'), { width: 5, color: plum, unit: index('figure') });
  assert.deepEqual(of('button'), { width: 5, color: plum, unit: index('figure') });
  // Its own width, the colour and the pass of its group.
  assert.deepEqual(of('head'), { width: 8, color: plum, unit: index('figure') });
  assert.equal(of('glint'), null);
  assert.equal(of('speck'), null);
  // A silhouette of its own: outlined where it is drawn, in the colour of the group it is in when it names none.
  assert.deepEqual(of('arm'), { width: 6, color: plum, unit: index('arm') });
  assert.deepEqual(of('upper'), { width: 6, color: plum, unit: index('arm') });
  // A group in a silhouette is drawn through its members.
  assert.equal(of('empty'), null);
  // Alone: outlined just under itself, and what is in it is not.
  assert.deepEqual(of('lone'), { width: 6, color: INK, unit: -1 });
  assert.equal(of('inner'), null);
});

test('ink: its default colour is the palette\'s, a dark tone of its darkest colour leaning to the shadow hue, never black; tones.ink names it', () => {
  const ink = hexToHsv(INK);
  assert.notEqual(INK, '#000000');
  assert.ok(lightness(INK) < 15, `dark: L* ${lightness(INK)}`);
  // Within what a colour of eight bits per channel holds.
  assert.ok(ink.s >= 0.3 - 0.02 && ink.s <= 0.6 + 0.02, `coloured: saturation ${ink.s}`);
  assert.ok(ink.v >= 0.12 - 0.005 && ink.v <= 0.18 + 0.005, `value ${ink.v}`);
  assert.ok(Math.abs(ink.h - 262) < 2, `the hue of the shadows: ${ink.h}`);
  const named = definePalette({ ...palette.spec, tones: { ink: 'dark.plum' } });
  assert.equal(paletteInk(named), palette.colors.get('dark.plum'));
  assert.throws(() => definePalette({ ...palette.spec, tones: { ink: 'dark.none' } } as never), (e: unknown) => e instanceof PaletteError && /tones\.ink must name a colour of the palette/.test(e.message));
  // A grey palette with no shadow hue keeps its ink grey.
  const grey = definePalette({ deep: { a: hsv(0, 0, 0.05) }, dark: { a: hsv(0, 0, 0.2) }, mid: { a: hsv(0, 0, 0.5) }, accent: { a: hsv(0, 0, 0.7) }, light: { a: hsv(0, 0, 0.95) }, tones: { shadowHue: null } });
  assert.equal(hexToHsv(paletteInk(grey)).s, 0);
  // It is a part of what the frame is drawn with: a palette that names it is another scene.
  const hash = (p: typeof palette) => compileShot(make([circle({ id: 'a', r: 10, fill: 'light.snow', ink: true })], 1, p)).sceneHash;
  assert.notEqual(hash(named), hash(palette));
});

test('ink: as wide on screen at zoom 1 and zoom 3, and in a group drawn at half its size', async () => {
  const lone = (extra: object = {}) => [circle({ id: 'a', r: 100, fill: 'light.snow', lit: false, ink: true, ...extra })];
  // The outline lies outside the shape: from its edge, 100 units out, to 6 pixels past it.
  const one = await picture(make(lone()));
  const w1 = inkWidth(one, 80, 130);
  assert.ok(Math.abs(w1 - 6) <= 0.5, `at zoom 1 it is ${w1.toFixed(2)} pixels wide`);
  assert.ok(luma(one(103, 0)) < INK_LUMA + 10 && luma(one(97, 0)) > SNOW - 2 && luma(one(109, 0)) > SNOW - 2, 'from the edge of the shape outward');
  const three = await picture(make(lone(), 3));
  const w3 = inkWidth(three, 270, 330);
  assert.ok(Math.abs(w3 - 6) <= 0.5, `at zoom 3 it is ${w3.toFixed(2)} pixels wide`);
  assert.ok(luma(three(303, 0)) < INK_LUMA + 10, 'round the shape three times as large');
  const half = await picture(make([group({ id: 'g', scale: 0.5, ink: { width: 3 }, children: [circle({ id: 'a', r: 200, fill: 'light.snow', lit: false })] })]));
  const wh = inkWidth(half, 80, 130);
  assert.ok(Math.abs(wh - 3) <= 0.5, `a group at half its size, ink 3 wide: ${wh.toFixed(2)} pixels`);
  // Its colour is the palette's ink.
  const [r, g, b] = one(103, 0);
  const want = INK.slice(1).match(/../g)!.map((h) => parseInt(h, 16));
  assert.ok(Math.abs(r - want[0]!) <= 2 && Math.abs(g - want[1]!) <= 2 && Math.abs(b - want[2]!) <= 2, `the colour ${[r, g, b]} is ${want}`);
});

test('ink: in one group, an arm over the body shows no line where it crosses it; outlined alone, or as a group of its own, it does', async () => {
  const body = rect({ id: 'body', w: 200, h: 300, fill: 'light.snow', lit: false });
  const arm = capsule({ id: 'arm', at: [0, -50], length: 400, r: 20, fill: 'light.snow', lit: false });
  /** The dark pixels inside the body along the arm, above it and below it, where a seam would be. */
  const seam = (at: (x: number, y: number) => [number, number, number]): number => {
    let dark = 0;
    for (let x = -90; x <= 90; x++) for (const y of [-74, -73, -72, -28, -27, -26]) if (luma(at(x, y)) < SNOW - 30) dark++;
    return dark;
  };
  const one = await picture(make([group({ id: 'figure', ink: true, children: [body, arm] })]));
  assert.equal(seam(one), 0, 'one silhouette: no seam');
  // The silhouette itself is outlined: above the body, and round the arm out past the body.
  assert.ok(luma(one(0, -153)) < INK_LUMA + 10 && luma(one(150, -73)) < INK_LUMA + 10);
  const alone = await picture(make([rect({ id: 'body', w: 200, h: 300, fill: 'light.snow', lit: false, ink: true }), capsule({ id: 'arm', at: [0, -50], length: 400, r: 20, fill: 'light.snow', lit: false, ink: true })]));
  assert.ok(seam(alone) > 300, `outlined alone, the arm's line crosses the body: ${seam(alone)} dark pixels`);
  const own = await picture(make([group({ id: 'figure', ink: true, children: [body, group({ id: 'front', ink: true, children: [arm] })] })]));
  assert.ok(seam(own) > 300, `an arm that is a silhouette of its own keeps its line over the body: ${seam(own)} dark pixels`);
});

test('ink: a figure of silhouettes in their order: a back arm under the body\'s line, a front arm with its own line over it, each seamless inside', async () => {
  const L = { fill: 'light.snow', lit: false } as const;
  const figure = (children: LayerSpec['nodes']) => make([group({ id: 'figure', ink: true, children })]);
  // A back arm, behind the body, sticks out past its right edge.
  const back = group({ id: 'back', ink: true, children: [capsule({ id: 'backArm', at: [0, 60], length: 360, r: 18, ...L })] });
  const torso = rect({ id: 'torso', w: 200, h: 300, radius: 0, ...L });
  const head = circle({ id: 'head', at: [0, -190], r: 70, ...L });
  // A front arm of two parts, bent at the elbow: across the torso, then down outside it.
  const front = group({
    id: 'front',
    ink: true,
    children: [capsule({ id: 'upper', at: [50, -40], length: 216, r: 18, ...L }), capsule({ id: 'fore', at: [140, 20], length: 156, r: 18, rotation: 90, ...L })],
  });
  const at = await picture(figure([back, torso, head, front]));
  const dark = (x: number, y: number): boolean => luma(at(x, y)) < SNOW - 30;
  const count = (xs: readonly number[], ys: readonly number[]): number => xs.reduce((n, x) => n + ys.filter((y) => dark(x, y)).length, 0);
  const span = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  // The body's line shows over the back arm, where the arm leaves the body, and the arm is outlined past it.
  assert.ok(dark(103, 60), 'the body\'s line over the back arm');
  assert.ok(!dark(111, 60), 'then the back arm itself');
  assert.ok(dark(181, 60) && dark(170, 39), 'the back arm\'s own outline, past the body');
  // Behind the body, the back arm shows nothing.
  assert.equal(count(span(-90, 90), [39, 40, 41, 79, 80, 81]), 0, 'no line of the back arm inside the body');
  // The front arm keeps its line over the torso: above and below the upper arm.
  assert.ok(count(span(-20, 80), [-61, -60, -20, -19]) > 300, 'the front arm\'s line over the torso');
  // The body is one silhouette: no line where the head overlaps the torso.
  assert.equal(count(span(-40, 40), span(-148, -124)), 0, 'no seam between the head and the torso');
  // The front arm is one silhouette: no line at the elbow.
  assert.equal(count(span(130, 150), span(-50, -30)), 0, 'no seam at the elbow');
});

test('ink: a line is outlined along both sides and round its ends, under it', async () => {
  const at = await picture(make([stroke({ id: 's', points: [[-200, 0], [200, 0]], color: 'light.snow', width: 20, ink: true })]));
  // 10 units on each side of its middle is the line; the next 6 its outline.
  assert.ok(luma(at(0, 5)) > SNOW - 2, 'the line');
  assert.ok(luma(at(0, 13)) < INK_LUMA + 10 && luma(at(0, -13)) < INK_LUMA + 10, 'its outline on both sides');
  assert.ok(luma(at(0, 19)) > SNOW - 2, 'and past it the background');
  assert.ok(luma(at(213, 0)) < INK_LUMA + 10 && luma(at(-213, 0)) < INK_LUMA + 10, 'round its ends');
});
