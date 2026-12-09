import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  cameraTo,
  circle,
  compileShot,
  decodePicture,
  evaluate,
  FPS,
  frameRaw,
  heightFor,
  image,
  layer,
  plateFit,
  plateGuide,
  PLATE_FIT_DEFAULTS,
  rect,
  resolveColor,
  shake,
  shot,
  zoomTo,
  type Key,
  type LayerSpec,
  type ShotSpec,
} from '../src/index.ts';
import zoomEdges from './fixtures/zoom-edges.ts';

// plateFit: the rect of a layer that the camera shows at a moment, grown by a margin, where a plate painted for that
// moment lies; plateGuide (skink3 guide): the frame at that moment drawn through the same rects, flat, the picture the
// plate is painted on. A plate painted on the guide and laid with plateFit lines up with the shot.

const WIDTH = 480;
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A shot whose camera does all a camera does: drifts and wanders, pushes in, is keyed and zoomed. */
function scene(far: LayerSpec['nodes'] = [], stage: LayerSpec['nodes'] = [], extra: Record<string, unknown> = {}, keys: Key[] = []): ShotSpec {
  return shot({
    id: 'fit',
    seconds: 4,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0.4, wander: 12 }, pushIn: { from: 1, to: 1.3 } },
    layers: [layer({ id: 'far', depth: 1, tint: 0, blur: 0, nodes: far }), layer({ id: 'stage', depth: 0, tint: 0, nodes: stage })],
    timeline: [cameraTo({ at: 1, to: [160, -90], zoom: 1.4, dur: 0.8 }), zoomTo({ at: 2, to: 1.2, dur: 1 }), ...keys],
    ...extra,
  });
}

const rgb = (ref: string): number[] => {
  const n = Number.parseInt(resolveColor(palette, ref as never).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const near = (p: readonly number[], q: readonly number[], tolerance: number): boolean => p.every((v, i) => Math.abs(v - q[i]!) <= tolerance);

/** The pixel at (x, y) of RGBA pixels `w` wide. */
const pixel = (data: Uint8Array | Uint8ClampedArray, w: number, x: number, y: number): number[] => {
  const i = (Math.round(y) * w + Math.round(x)) * 4;
  return [data[i]!, data[i + 1]!, data[i + 2]!];
};

/** The centre of the pixels near a colour, in px. */
function centroid(data: Uint8Array | Uint8ClampedArray, w: number, colour: readonly number[]): [number, number] {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (!near([data[i]!, data[i + 1]!, data[i + 2]!], colour, 40)) continue;
    const p = i / 4;
    sx += (p % w) + 0.5;
    sy += Math.floor(p / w) + 0.5;
    n++;
  }
  assert.ok(n > 20, `the colour ${colour.join(',')} is drawn`);
  return [sx / n, sy / n];
}

test('plateFit: the rect covers exactly the frame the camera shows the layer, through parallax, push-in, keys and wander', async () => {
  const spec = scene();
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  const widths = new Set<string>();
  for (const t of [0, 0.5, 1.4, 2.5, 3.98]) {
    for (const [li, id] of [[0, 'far'], [1, 'stage']] as const) {
      const r = plateFit(spec, { layer: id, at: t, margin: 0 });
      const v = evaluate(c, bake, Math.round(t * FPS), 'en').layers[li]!.view;
      const corners = [(r.at[0] - r.w / 2) * v.zoom + v.tx, (r.at[1] - r.h / 2) * v.zoom + v.ty, (r.at[0] + r.w / 2) * v.zoom + v.tx, (r.at[1] + r.h / 2) * v.zoom + v.ty];
      corners.forEach((got, k) => assert.ok(Math.abs(got - [0, 0, 1920, 1080][k]!) < 1e-6, `${id} at ${t} s: a corner of the rect is on the frame's (${got})`));
      assert.ok(Math.abs(r.w / r.h - 16 / 9) < 1e-9, 'the frame\'s proportions');
      widths.add(r.w.toFixed(3));
    }
  }
  assert.ok(widths.size >= 8, 'the camera zooms the layers apart and over time: the test sees it');
  // The far layer moves and zooms less than the near one.
  const far = plateFit(spec, { layer: 'far', at: 2.5, margin: 0 });
  const stage = plateFit(spec, { layer: 'stage', at: 2.5, margin: 0 });
  assert.ok(far.w > stage.w && Math.abs(far.at[0]) < Math.abs(stage.at[0]), 'parallax');
});

test('plateFit: a margin grows the rect about its centre; the default is 4 %; a shot or its compiled shot; a shake is left out', () => {
  const spec = scene();
  const zero = plateFit(spec, { layer: 'far', at: 2, margin: 0 });
  const ten = plateFit(spec, { layer: 'far', at: 2, margin: 0.1 });
  assert.deepEqual(ten.at, zero.at);
  assert.ok(Math.abs(ten.w - zero.w * 1.1) < 1e-9 && Math.abs(ten.h - zero.h * 1.1) < 1e-9);
  assert.equal(PLATE_FIT_DEFAULTS.margin, 0.04);
  const fallback = plateFit(spec, { layer: 'far', at: 2 });
  assert.ok(Math.abs(fallback.w - zero.w * 1.04) < 1e-9);
  assert.deepEqual(plateFit(compileShot(spec), { layer: 'far', at: 2 }), fallback);
  // A shake moves the picture of the layer, not where the camera looks: the margin is its room.
  const shaken = scene([], [], {}, [shake({ at: 1.9, amp: 30 })]);
  assert.deepEqual(plateFit(shaken, { layer: 'far', at: 2 }), fallback);
  const c = compileShot(shaken);
  assert.ok(c.cameraTrack?.shakes, 'the shot shakes');
});

test('plateFit refuses an unknown layer, a perspective layer, a moment outside the shot, a bad margin and an unknown option', () => {
  const spec = scene();
  assert.throws(() => plateFit(spec, { layer: 'sky', at: 1 }), /no layer "sky".*layers: far, stage/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: -0.1 }), /outside the shot/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: 4 }), /outside the shot/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: Number.NaN }), /at must be a number/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: 1, margin: -0.01 }), /margin must be a number in 0\.\.2/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: 1, margin: 3 }), /margin must be a number in 0\.\.2/);
  assert.throws(() => plateFit(spec, { layer: 'far', at: 1, scale: 2 } as never), /unknown option "scale"/);
  const room = scene([], [], { layers: [layer({ id: 'room', depth: 0, nodes: [], perspective: true })] });
  assert.throws(() => plateFit(room, { layer: 'room', at: 1 }), /perspective layer/);
});

test('plateGuide: a plate painted on the guide and laid with plateFit lines up with the shot', async () => {
  const marks = [
    circle({ id: 'mark', at: [120, -40], r: 40, fill: 'accent.amber', lit: false }),
    rect({ id: 'bar', at: [-300, 130], w: 220, h: 34, fill: 'light.cream', lit: false }),
  ];
  const layout = scene(marks);
  const cl = compileShot(layout);
  const at = 1.5;
  const margin = 0.1;
  const png = await plateGuide(cl, await bakeShot(cl), { at, margin, layers: ['far'] }, { width: 960, lang: 'en', gpu: false });
  const picture = decodePicture(png);
  assert.equal(picture.width, 960);
  assert.equal(picture.height, 540);
  const laid = scene([image({ id: 'plate', pixels: picture, ...plateFit(layout, { layer: 'far', at, margin }) })]);
  const frame = Math.round(at * FPS);
  const draw = async (spec: ShotSpec): Promise<Buffer> => {
    const c = compileShot(spec);
    return frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false });
  };
  const [vector, plate] = [await draw(layout), await draw(laid)];
  for (const colour of [rgb('accent.amber'), rgb('light.cream')]) {
    const a = centroid(vector, WIDTH, colour);
    const b = centroid(plate, WIDTH, colour);
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.35, `the plate's mark is where the vector one is: ${a.join(',')} and ${b.join(',')}`);
  }
});

test('plateGuide: the frame made smaller about its centre by the margin, flat: no depth blur, no tone, no vignette', async () => {
  // The far layer is blurred and toned by its depth, and the shot darkens its corners toward a colour.
  const layout = scene([], [], {
    layers: [
      layer({ id: 'far', depth: 2, nodes: [circle({ id: 'mark', at: [200, -60], r: 60, fill: 'accent.amber', lit: false })] }),
      layer({ id: 'stage', depth: 0, tint: 0, nodes: [circle({ id: 'near', at: [-200, 100], r: 60, fill: 'accent.coral', lit: false })] }),
    ],
    vignette: { amount: 1, color: 'accent.coral' },
  });
  const c = compileShot(layout);
  const bake = await bakeShot(c);
  const at = 2.2;
  const margin = 0.2;
  const k = WIDTH / 1920;
  const data = decodePicture(await plateGuide(c, bake, { at, margin }, { width: WIDTH, lang: 'en', gpu: false })).data;
  const state = evaluate(c, bake, Math.round(at * FPS), 'en');
  // Where the shot's frame shows a point of a layer, made smaller about the centre of the frame.
  const guided = (li: number, p: readonly [number, number]): [number, number] => {
    const v = state.layers[li]!.view;
    return [(960 + (p[0] * v.zoom + v.tx - 960) / (1 + margin)) * k, (540 + (p[1] * v.zoom + v.ty - 540) / (1 + margin)) * k];
  };
  const [mx, my] = guided(0, [200, -60]);
  assert.ok(near(pixel(data, WIDTH, mx, my), rgb('accent.amber'), 3), 'the far mark in its own colour: not toned by its depth');
  const [nx, ny] = guided(1, [-200, 100]);
  assert.ok(near(pixel(data, WIDTH, nx, ny), rgb('accent.coral'), 3), 'the near mark, where the frame has it');
  assert.ok(near(pixel(data, WIDTH, 1, 1), rgb('deep.night'), 3), 'no vignette in the corner');
  // The shot itself tones the far layer and darkens its corners.
  const frame = await frameRaw(c, bake, Math.round(at * FPS), { width: WIDTH, lang: 'en', gpu: false });
  const v = state.layers[0]!.view;
  assert.ok(!near(pixel(frame, WIDTH, (200 * v.zoom + v.tx) * k, (-60 * v.zoom + v.ty) * k), rgb('accent.amber'), 6), 'the shot tones the far mark');
  assert.ok(!near(pixel(frame, WIDTH, 1, 1), rgb('deep.night'), 6), 'the shot has its vignette');
  // Only the layers named.
  const far = decodePicture(await plateGuide(c, bake, { at, margin, layers: ['far'] }, { width: WIDTH, lang: 'en', gpu: false })).data;
  assert.ok(near(pixel(far, WIDTH, mx, my), rgb('accent.amber'), 3));
  assert.ok(near(pixel(far, WIDTH, nx, ny), rgb('deep.night'), 3), 'the near layer is left out');
});

test('plateGuide refuses an unknown layer, no layers, a moment outside the shot, a bad margin and an unknown option', async () => {
  const c = compileShot(scene());
  const bake = await bakeShot(c);
  const opts = { width: 160, lang: 'en', gpu: false };
  await assert.rejects(async () => plateGuide(c, bake, { at: 1, layers: ['sky'] }, opts), /no layer "sky"/);
  await assert.rejects(async () => plateGuide(c, bake, { at: 1, layers: [] }, opts), /layers must be a list/);
  await assert.rejects(async () => plateGuide(c, bake, { at: 9 }, opts), /outside the shot/);
  await assert.rejects(async () => plateGuide(c, bake, { at: 1, margin: Number.NaN }, opts), /margin must be a number/);
  await assert.rejects(async () => plateGuide(c, bake, { at: 1, frame: 3 } as never, opts), /unknown option "frame"/);
});

test('skink3 guide writes the guide plateGuide draws', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skink3-guide-'));
  try {
    const file = join(dir, 'guide.png');
    const run = (args: string[]): ReturnType<typeof spawnSync> =>
      spawnSync(process.execPath, [join(ROOT, 'bin', 'skink3.mjs'), 'guide', join(ROOT, 'test', 'fixtures', 'zoom-edges.ts'), ...args, '--cache', join(dir, 'cache')], { cwd: dir, encoding: 'utf8' });
    const r = run(['--cpu', '--width', '160', '--time', '1.5', '--margin', '0.1', '--out', file]);
    assert.equal(r.status, 0, String(r.stderr));
    assert.match(String(r.stdout), /guide of frame 90 /);
    const c = compileShot(zoomEdges);
    const lang = Object.keys(zoomEdges.strings)[0]!;
    const api = await plateGuide(c, await bakeShot(c), { at: 1.5, margin: 0.1 }, { width: 160, lang, gpu: false });
    const written = decodePicture(readFileSync(file));
    assert.equal(written.height, heightFor(160));
    assert.deepEqual(written.data, decodePicture(api).data);
    const bad = run(['--cpu', '--width', '160', '--time', '1,2']);
    assert.notEqual(bad.status, 0);
    assert.match(String(bad.stderr), /--time takes one moment/);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
