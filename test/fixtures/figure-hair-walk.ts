// A figure with a ponytail walks in from the left, stops short, and the ground shakes under it: its hair trails as it
// walks, swings on past the stop, settles, and jolts with the shake. For the tests of hair and to look at.
//
//   node bin/skink3.mjs strip test/fixtures/figure-hair-walk.ts --from 200 --count 12 --step 5 --cols 6 --crop 900,250,600,620

import { palette } from '../../examples/demo/palette.ts';
import { figure, layer, shake, shot, stroke, walk, type HairStyle } from '../../src/index.ts';

export const STYLE: HairStyle = 'ponytail';

export const walker = figure({
  id: 'walker',
  at: [-560, 300],
  scale: 0.9,
  view: 'right',
  skin: 'light.cream',
  shirt: 'accent.amber',
  pants: 'mid.ocean',
  shoes: 'accent.coral',
  ink: { color: 'deep.abyss', width: 5 },
  hair: { style: STYLE, color: 'mid.rose' },
});

/** The walk: brisk steps, the last one a short stop. */
export const walkKeys = walk(walker, { at: 0.3, to: 860, pace: 0.4 });

/** When the ground shakes, in seconds. */
export const SHAKE_AT = 4.8;

export default shot({
  id: 'figure-hair-walk',
  seconds: 6,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [stroke({ id: 'ground', points: [[-900, 300], [900, 300]], color: 'dark.haze', width: 6, smooth: 0 }), walker.node] })],
  timeline: [...walkKeys, shake({ at: SHAKE_AT, amp: 14, dur: 0.5 })],
});
