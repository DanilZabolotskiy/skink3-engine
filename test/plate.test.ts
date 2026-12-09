import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { Canvas } from 'skia-canvas';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  circle,
  compileShot,
  decodePicture,
  fadeTo,
  fillTo,
  frameRaw,
  gradeTo,
  group,
  heightFor,
  image,
  intended,
  layer,
  resolveColor,
  reviewMotion,
  shot,
  zoomTo,
  type Key,
  type LayerSpec,
  type ShotSpec,
} from '../src/index.ts';
import { atmosphereLab, gradeHex, gradeTable, gradePixels, GRADE_NONE, meanColour, rgbToLab } from '../src/look/grade.ts';
import { atmosphereTone } from '../src/look/color.ts';
import { pictureRect } from '../src/scene/plate.ts';

// A raster plate (image()): a picture passed in as bytes or pixels, drawn as a rect of a layer, graded into the palette,
// its grade keyed (gradeTo), masked by an outline, drifting; the same bytes give the same pixels; the review names a
// plate whose picture ends inside the frame or is drawn too large.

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
    layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes }), ...more],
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

const rgb = (hex: string): number[] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const near = (p: readonly number[], q: readonly number[], tolerance = 12): boolean => p.every((v, i) => Math.abs(v - q[i]!) <= tolerance);
const hex = (ref: string): string => resolveColor(palette, ref as never);

/** A picture of two halves: a warm red on the left, a cool blue on the right. */
function halves(w = 64, h = 36): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const left = x < w / 2;
      data[i] = left ? 200 : 40;
      data[i + 1] = 40;
      data[i + 2] = left ? 40 : 200;
      data[i + 3] = 255;
    }
  return { width: w, height: h, data };
}

/** A picture of one grey. */
function flat(v: number, w = 32, h = 18): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4).fill(v);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
}

test('decodePicture: the same bytes give the same pixels and digest; what is no picture, or a path, is refused', () => {
  const canvas = new Canvas(40, 20);
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 40, 0);
  g.addColorStop(0, 'black');
  g.addColorStop(1, 'white');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 40, 20);
  const png = canvas.toBufferSync('png');
  const a = decodePicture(png);
  const b = decodePicture(new Uint8Array(png));
  assert.equal(a.width, 40);
  assert.equal(a.height, 20);
  assert.equal(a.data.length, 40 * 20 * 4);
  assert.equal(a.sha256, b.sha256);
  assert.deepEqual([...a.data], [...b.data]);
  assert.ok(a.data[0]! < 20 && a.data[(40 - 1) * 4]! > 235, 'black on the left, white on the right');
  assert.throws(() => decodePicture(new Uint8Array([1, 2, 3, 4])), /no picture/);
  assert.throws(() => decodePicture('sky.png' as never), /reads no file/);
  assert.throws(() => image({ id: 'p', src: 'sky.png' as never, w: 100, h: 100 }), /engine reads no file/);
  // A plate from the bytes and one from the same pixels are the same plate.
  assert.equal(image({ id: 'p', src: png, w: 400, h: 200 }).image!.picture.sha256, image({ id: 'p', pixels: { width: 40, height: 20, data: a.data }, w: 400, h: 200 }).image!.picture.sha256);
});

test('image: options are checked; what is not a picture, a grade or a mask is refused', () => {
  const p = halves();
  const node = image({ id: 'sky', pixels: p, w: 1920, h: 1080, zoom: 1.2, align: [0, 1], drift: [10, 0], grade: { saturation: 0.8, toward: 0.4, tint: ['deep.navy', 0.2] }, mask: { points: [[0, 0], [10, 0], [0, 10]], invert: true, feather: 4 } });
  assert.equal(node.type, 'shape');
  assert.deepEqual(node.image!.grade.toward, { amount: 0.4, colors: null });
  assert.deepEqual(node.image!.align, [0, 1]);
  assert.equal(node.image!.mask!.invert, true);
  assert.throws(() => image({ id: 'p', w: 100, h: 100 }), /give src .* or pixels/);
  assert.throws(() => image({ id: 'p', pixels: p, src: new Uint8Array(4), w: 100, h: 100 }), /one of them/);
  assert.throws(() => image({ id: 'p', pixels: { width: 2, height: 2, data: new Uint8Array(12) }, w: 100, h: 100 }), /16 bytes/);
  assert.throws(() => image({ id: 'p', pixels: { width: 0, height: 2, data: new Uint8Array(0) }, w: 100, h: 100 }), /width/);
  assert.throws(() => image({ id: 'p', pixels: { width: 1, height: 1, data: [1, 2, 3, 4] as never }, w: 100, h: 100 }), /Uint8Array/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, zoom: 0.5 }), /zoom/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, align: [1.5, 0] }), /align/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, grade: { hue: 3 } as never }), /not hue/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, grade: { toward: 2 } }), /toward/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, grade: { tint: ['red' as never, 0.5] } }), /palette reference/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, mask: { region: 'a', points: [[0, 0], [1, 0], [0, 1]] } }), /one of them/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, mask: [[0, 0], [1, 0]] }), /3 to/);
  assert.throws(() => image({ id: 'p', pixels: p, w: 100, h: 100, fill: 'mid.jade' } as never), /unknown option "fill"/);
  assert.throws(() => gradeTo('p', { at: 1, to: { lightness: 9 } }), /lightness/);
  assert.throws(() => gradeTo('p', { at: 1, to: {}, edge: 0.2 }), /give sweep/);
});

test('grade: saturation, lightness, contrast, tint and toward move colours as they say; a table grades pixels as the function does', () => {
  const grey = (h: string): boolean => {
    const [r, g, b] = rgb(h);
    return Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 2;
  };
  assert.equal(gradeHex(GRADE_NONE, '#3366cc').toLowerCase(), '#3366cc');
  assert.ok(grey(gradeHex({ ...GRADE_NONE, saturation: 0 }, '#3366cc')));
  const lab = (h: string): number[] => {
    const [r, g, b] = rgb(h);
    const out = [0, 0, 0];
    rgbToLab(r! / 255, g! / 255, b! / 255, out);
    return out;
  };
  assert.ok(lab(gradeHex({ ...GRADE_NONE, lightness: 0.5 }, '#3366cc'))[0]! < lab('#3366cc')[0]! * 0.55);
  assert.ok(Math.abs(lab(gradeHex({ ...GRADE_NONE, contrast: 0 }, '#3366cc'))[0]! - 50) < 1);
  // A tint keeps the lightness and takes the hue of its colour.
  const tinted = lab(gradeHex({ ...GRADE_NONE, tint: { hex: hex('accent.amber'), amount: 1 } }, '#3366cc'));
  assert.ok(Math.abs(tinted[0]! - lab('#3366cc')[0]!) < 1.5 && tinted[2]! > 30, JSON.stringify(tinted));
  // Toward the palette: all the way to its one colour.
  assert.ok(near(rgb(gradeHex({ ...GRADE_NONE, toward: { hexes: [hex('accent.amber')], amount: 1 } }, '#808080')), rgb(hex('accent.amber')), 3));
  // The table gives what the function gives, between its steps.
  const grade = { ...GRADE_NONE, saturation: 1.4, toward: { hexes: [hex('mid.violet'), hex('accent.amber')], amount: 0.5 } };
  const src = new Uint8ClampedArray([51, 102, 204, 255, 230, 120, 30, 128]);
  const out = new Uint8ClampedArray(8);
  gradePixels(gradeTable(grade), src, out);
  assert.ok(near([out[0]!, out[1]!, out[2]!], rgb(gradeHex(grade, '#3366cc')), 4));
  assert.ok(near([out[4]!, out[5]!, out[6]!], rgb(gradeHex(grade, '#e6781e')), 4));
  assert.equal(out[7], 128, 'alpha is kept');
  assert.equal(meanColour(2, 1, src, GRADE_NONE), meanColour(2, 1, src, GRADE_NONE));
  // The atmosphere tones a picture on a straight line: two neighbours either side of the hue opposite the
  // atmosphere's stay neighbours, where a turn round the colour wheel parts them.
  const mist = hex('mid.mist');
  const pair = ['#8a9a40', '#9a9a40'];
  assert.ok(near(rgb(atmosphereLab(pair[0]!, mist, 0.4)), rgb(atmosphereLab(pair[1]!, mist, 0.4)), 16));
  assert.ok(!near(rgb(atmosphereTone(pair[0]!, mist, 0.4)), rgb(atmosphereTone(pair[1]!, mist, 0.4)), 30), 'round the wheel they part');
  assert.equal(atmosphereLab('#3366cc', mist, 0).toLowerCase(), '#3366cc');
  assert.ok(near(rgb(atmosphereLab('#3366cc', mist, 1)), rgb(mist), 2));
});

test('plate: drawn into its rect, graded toward the palette, the same bytes giving the same pixels; its digest is in the scene hash', async () => {
  const p = halves();
  const plain = make([image({ id: 'sky', pixels: p, w: 1920, h: 1080 })]);
  const f = await raw(plain, 30);
  assert.ok(near(at(f, -480, 0), [200, 40, 40]), `left: ${at(f, -480, 0)}`);
  assert.ok(near(at(f, 480, 0), [40, 40, 200]), `right: ${at(f, 480, 0)}`);
  assert.equal(await hash(plain, 30), await hash(make([image({ id: 'sky', pixels: halves(), w: 1920, h: 1080 })]), 30));
  // Toward one colour of the palette, all the way: the whole plate is that colour.
  const graded = await raw(make([image({ id: 'sky', pixels: p, w: 1920, h: 1080, grade: { toward: { amount: 1, colors: ['accent.amber'] } } })]), 30);
  assert.ok(near(at(graded, -480, 0), rgb(hex('accent.amber')), 6) && near(at(graded, 480, 0), rgb(hex('accent.amber')), 6));
  // The digest of the pixels enters the scene hash, and so the key of the bake.
  const other = halves();
  other.data[0] = 201;
  assert.equal(compileShot(plain).sceneHash, compileShot(make([image({ id: 'sky', pixels: halves(), w: 1920, h: 1080 })])).sceneHash);
  assert.notEqual(compileShot(plain).sceneHash, compileShot(make([image({ id: 'sky', pixels: other, w: 1920, h: 1080 })])).sceneHash);
  // The fill stands for the mean colour of the picture under its grade: what the reviews take for the plate.
  const c = compileShot(plain);
  assert.equal(c.nodes[0]!.colors['fill'], meanColour(p.width, p.height, p.data, GRADE_NONE));
});

test('plate: zoom and align choose the part of the picture; a drift moves it in its rect', async () => {
  const p = halves();
  // At zoom 2 aligned to the left, the left half of the picture fills the rect.
  const left = await raw(make([image({ id: 'sky', pixels: p, w: 1920, h: 1080, zoom: 2, align: [0, 0.5] })]), 0);
  assert.ok(near(at(left, 600, 0), [200, 40, 40]), `${at(left, 600, 0)}`);
  const driftNode = image({ id: 'sky', pixels: p, w: 1920, h: 1080, zoom: 2, drift: [-240, 0] });
  const drifting = make([driftNode]);
  const a = await raw(drifting, 0);
  const b = await raw(drifting, 120);
  assert.ok(near(at(a, 200, 0), [40, 40, 200]) && near(at(b, 200, 0), [40, 40, 200]));
  assert.ok(near(at(a, -200, 0), [200, 40, 40]) && near(at(b, -200, 0), [40, 40, 200]), 'two seconds later the picture has moved 480 units to the left');
  assert.deepEqual(pictureRect(driftNode.image!, 2), [-1920 - 480, -1080, 1920 - 480, 1080]);
  // A still plate is the same at every frame.
  const still = make([image({ id: 'sky', pixels: p, w: 1920, h: 1080 })]);
  assert.equal(await hash(still, 0), await hash(still, 120));
});

test('gradeTo: the grade runs from one to the next, all at once or sweeping across; keys follow each other; refusals', async () => {
  const p = flat(128);
  const amber = rgb(hex('accent.amber'));
  const navy = rgb(hex('dark.navy'));
  const node = image({ id: 'sky', pixels: p, w: 1920, h: 1080, grade: { toward: { amount: 1, colors: ['accent.amber'] } } });
  const fade = make([node], [gradeTo('sky', { at: 1, dur: 1, to: { toward: { amount: 1, colors: ['dark.navy'] } }, profile: 'steady' })]);
  assert.ok(near(at(await raw(fade, 30), 0, 0), amber, 6));
  const mid = at(await raw(fade, 90), 0, 0);
  assert.ok(near(mid, amber.map((v, i) => (v + navy[i]!) / 2), 10), `${mid}`);
  assert.ok(near(at(await raw(fade, 150), 0, 0), navy, 6));
  // A sweep from the left: halfway through, the left has the new grade and the right the old.
  const sweep = make([node], [gradeTo('sky', { at: 1, dur: 1, to: { toward: { amount: 1, colors: ['dark.navy'] } }, sweep: 0, edge: 0.1, profile: 'steady' })]);
  const half = await raw(sweep, 90);
  assert.ok(near(at(half, -800, 0), navy, 8), `${at(half, -800, 0)}`);
  assert.ok(near(at(half, 800, 0), amber, 8), `${at(half, 800, 0)}`);
  assert.ok(near(at(await raw(sweep, 150), 800, 0), navy, 6));
  // What a key leaves out stays: a second key only darkens.
  const chain = make([node], [gradeTo('sky', { at: 0.5, dur: 0.5, to: { toward: { amount: 1, colors: ['dark.navy'] } } }), gradeTo('sky', { at: 1.5, dur: 0.5, to: { lightness: 0.5 } })]);
  const c = compileShot(chain);
  assert.equal(c.nodes[0]!.plate!.states.length, 3);
  assert.deepEqual(c.nodes[0]!.plate!.states[2]!.toward!.hexes, [hex('dark.navy')]);
  assert.equal(c.nodes[0]!.plate!.states[2]!.lightness, 0.5);
  // The fill that stands for it runs too, so the review sees the change.
  assert.notEqual(c.nodes[0]!.fill, null);
  assert.equal(await hash(chain, 100), await hash(chain, 100));
  assert.throws(() => compileShot(make([node], [gradeTo('sky', { at: 1, dur: 1, to: { lightness: 0.5 } }), gradeTo('sky', { at: 1.5, dur: 1, to: { lightness: 0.8 } })])), /one change of the grade at a time/);
  assert.throws(() => compileShot(make([node, circle({ id: 'dot', r: 50, fill: 'accent.aqua' })], [gradeTo('dot', { at: 1, to: { lightness: 0.5 } })])), /gradeTo cannot target shape "dot"/);
  assert.throws(() => compileShot(make([node], [fillTo('sky', { at: 1, to: 'mid.jade' })])), /fillTo cannot target the plate "sky"/);
  assert.throws(() => compileShot(make([node], [gradeTo('sky', { at: 1, to: { tint: ['mid.nothing', 0.5] } })])), /tint/);
});

test('plate: a mask keeps it inside an outline or cuts a hole; by the points of an outline or by a shape of its layer; refusals', async () => {
  const p = flat(200);
  const tri: [number, number][] = [[-400, -300], [400, -300], [400, 300], [-400, 300]];
  const kept = await raw(make([image({ id: 'sky', pixels: p, w: 1920, h: 1080, mask: tri })]), 30);
  const bg = at(await raw(make([]), 30), 0, 0);
  assert.ok(near(at(kept, 0, 0), [200, 200, 200], 4), `${at(kept, 0, 0)}`);
  assert.ok(near(at(kept, 700, 0), bg, 4), 'outside the outline the background shows');
  const hole = await raw(make([image({ id: 'sky', pixels: p, w: 1920, h: 1080, mask: { points: tri, invert: true } })]), 30);
  assert.ok(near(at(hole, 0, 0), bg, 4) && near(at(hole, 700, 0), [200, 200, 200], 4));
  // A shape of the layer is the mask where it is at each frame; it may be invisible itself.
  const window = circle({ id: 'window', at: [300, 0], r: 200, fill: 'mid.jade', opacity: 0 });
  const byRegion = await raw(make([window, image({ id: 'sky', pixels: p, w: 1920, h: 1080, mask: 'window' })]), 30);
  assert.ok(near(at(byRegion, 300, 0), [200, 200, 200], 4) && near(at(byRegion, -300, 0), bg, 4));
  // A soft edge: halfway between inside and out across the outline.
  const soft = await raw(make([image({ id: 'sky', pixels: p, w: 1920, h: 1080, mask: { points: tri, feather: 40 } })]), 30);
  const edge = at(soft, 400, 0);
  assert.ok(edge[0] > bg[0] + 20 && edge[0] < 190, `${edge}`);
  assert.throws(() => compileShot(make([image({ id: 'sky', pixels: p, w: 100, h: 100, mask: 'nowhere' })])), /mask refers to "nowhere", which does not exist/);
  assert.throws(() => compileShot(make([image({ id: 'sky', pixels: p, w: 100, h: 100, mask: 'leaf' })], [], {}, [layer({ id: 'near', depth: -0.3, nodes: [circle({ id: 'leaf', r: 50, fill: 'mid.jade' })] })])), /must be in the same layer/);
  assert.throws(() => compileShot(make([image({ id: 'sky', pixels: p, w: 100, h: 100, mask: 'sky' })])), /cannot be its own mask/);
});

test('plate: it fades, is clipped and moves as a shape does; it lies in a perspective layer too', async () => {
  const p = flat(200);
  const bg = at(await raw(make([]), 30), 0, 0);
  const faded = make([image({ id: 'sky', pixels: p, w: 1920, h: 1080 })], [fadeTo('sky', { at: 0, dur: 0.5, to: 0 })]);
  assert.ok(near(at(await raw(faded, 60), 0, 0), bg, 4));
  const clipped = await raw(make([circle({ id: 'porthole', r: 200, fill: 'mid.jade', opacity: 0 }), image({ id: 'sky', pixels: p, w: 1920, h: 1080, clipTo: 'porthole' })]), 30);
  assert.ok(near(at(clipped, 0, 0), [200, 200, 200], 4) && near(at(clipped, 600, 0), bg, 4));
  // In a group: placed, turned and scaled with it.
  const inGroup = await raw(make([group({ id: 'frame', at: [400, 0], scale: 0.5, children: [image({ id: 'sky', pixels: p, w: 400, h: 400 })] })]), 30);
  assert.ok(near(at(inGroup, 400, 0), [200, 200, 200], 4) && near(at(inGroup, 400, 150), bg, 4));
  // In a perspective layer it stands facing the camera (test/painted-set.test.ts).
  assert.doesNotThrow(() => compileShot(make([], [], {}, [layer({ id: 'floor', depth: 0.5, perspective: true, nodes: [image({ id: 'sky', pixels: p, w: 100, h: 100 })] })])));
});

test('review: a plate whose picture ends inside the frame, or is drawn too large, is reported with its frames', async () => {
  const big = { width: 1920, height: 1080, data: new Uint8ClampedArray(1920 * 1080 * 4).fill(150) };
  const review = async (spec: ShotSpec) => {
    const c = compileShot(spec);
    return reviewMotion(c, await bakeShot(c)).report.findings.filter((f) => f.kind === 'plate-edge' || f.kind === 'plate-upsample');
  };
  // A plate the size of the frame, at its native size: nothing to report.
  assert.deepEqual(await review(make([image({ id: 'sky', pixels: big, w: 1920, h: 1080 })])), []);
  // The camera comes in twice as close: each pixel of the picture covers two of the frame, from about the frame the zoom passes 1.5.
  const up = await review(make([image({ id: 'sky', pixels: big, w: 1920, h: 1080 })], [zoomTo({ at: 1, dur: 1, to: 2 })]));
  assert.equal(up.length, 1);
  assert.equal(up[0]!.kind, 'plate-upsample');
  assert.equal(up[0]!.subject, 'sky');
  assert.ok(up[0]!.from > 60 && up[0]!.from < 120 && up[0]!.to === 239, `${up[0]!.from}-${up[0]!.to}`);
  assert.ok(Math.abs(up[0]!.value - 2) < 0.01);
  // A drift that carries the picture off its rect: the frame shows past the edge it leaves.
  const edge = await review(make([image({ id: 'sky', pixels: big, w: 1920, h: 1080, drift: [60, 0] })]));
  assert.equal(edge.length, 1);
  assert.equal(edge[0]!.kind, 'plate-edge');
  assert.match(edge[0]!.detail, /left edge/);
  assert.ok(edge[0]!.from <= 2 && edge[0]!.to === 239 && Math.abs(edge[0]!.value - 240) < 2, `${edge[0]!.from}-${edge[0]!.to} ${edge[0]!.value}`);
  // With room for the drift (zoom), none.
  const room = { width: 2400, height: 1350, data: new Uint8ClampedArray(2400 * 1350 * 4).fill(150) };
  assert.deepEqual(await review(make([image({ id: 'sky', pixels: room, w: 1920, h: 1080, zoom: 1.25, drift: [60, 0] })])), []);
  // A plate smaller than the frame shows its edges; a mask that keeps it inside its own outline is not reported.
  const small = await review(make([image({ id: 'card', pixels: flat(100, 400, 300), w: 400, h: 300 })]));
  assert.equal(small.length, 1);
  assert.match(small[0]!.detail, /top, right, bottom, left edge/);
  assert.deepEqual(await review(make([image({ id: 'card', pixels: flat(100, 400, 300), w: 400, h: 300, mask: [[-150, -100], [150, -100], [150, 100], [-150, 100]] })])), []);
  // A plate meant to end in the frame is marked so.
  const marked = make([image({ id: 'card', pixels: flat(100, 400, 300), w: 400, h: 300 })], [], { intended: [intended('card', 'plate-edge', 'a picture hung on a wall')] });
  assert.deepEqual(await review(marked), []);
});
