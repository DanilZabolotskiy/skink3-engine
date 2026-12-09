import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { bakeShot, compileShot, frameRaw, heightFor, layer, rect, region, shot, type LayerSpec, type ShotSpec } from '../src/index.ts';
import { lightTone, SHINE } from '../src/look/color.ts';
import { toneHues } from '../src/look/palette.ts';

// A shine: a shape drawn in the shine tone of its fill (lighter, leaning to the palette's highlight hue) with no light
// of its own, as the streaks along hair are. It asks for lit: false, and refuses anything else.

const WIDTH = 960;

function make(nodes: LayerSpec['nodes']): ShotSpec {
  return shot({
    id: 'shine',
    seconds: 1,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes })],
    timeline: [],
  });
}

type Rgb = readonly [number, number, number];

/** The pixel at the middle of the frame. */
async function middle(spec: ShotSpec): Promise<Rgb> {
  const c = compileShot(spec);
  const pixels = await frameRaw(c, await bakeShot(c), 0, { width: WIDTH, lang: 'en', gpu: false });
  const i = (Math.round(heightFor(WIDTH) / 2) * WIDTH + WIDTH / 2) * 4;
  return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
}

const rgb = (hex: string): Rgb => hex.slice(1).match(/../g)!.map((h) => parseInt(h, 16)) as unknown as Rgb;
const far = (a: Rgb, b: Rgb): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

test('shine: the shape is drawn in the shine tone of its fill, lighter and toward the highlight hue, with no light', async () => {
  const fill = palette.colors.get('accent.coral')!;
  const plain = await middle(make([rect({ id: 'r', w: 400, h: 300, fill: 'accent.coral', lit: false })]));
  const shine = await middle(make([rect({ id: 'r', w: 400, h: 300, fill: 'accent.coral', lit: false, shine: true })]));
  assert.ok(far(plain, rgb(fill)) <= 2, `without it, the fill: ${plain}`);
  const want = rgb(lightTone(fill, SHINE, toneHues(palette).highlight));
  assert.ok(far(shine, want) <= 2, `the shine tone ${want}, got ${shine}`);
  assert.ok(shine[0] + shine[1] + shine[2] > plain[0] + plain[1] + plain[2] + 60, 'lighter than the fill');
  // shine: false is the shape without it.
  assert.ok(far(await middle(make([rect({ id: 'r', w: 400, h: 300, fill: 'accent.coral', lit: false, shine: false })])), plain) <= 1);
});

test('shine: it refuses a shape with light of its own, and anything but true or false', () => {
  const points: [number, number][] = [[0, 0], [100, 0], [50, 80]];
  assert.equal(region({ id: 'r', points, fill: 'accent.coral', lit: false, shine: true }).shine, true);
  assert.throws(() => region({ id: 'r', points, fill: 'accent.coral', shine: true }), /lit: false/);
  assert.throws(() => rect({ id: 'r', w: 10, h: 10, fill: 'accent.coral', lit: true, shine: true }), /lit: false/);
  assert.throws(() => rect({ id: 'r', w: 10, h: 10, fill: 'accent.coral', lit: false, shine: 'yes' as never }), /shine/);
});
