// A neutral figure that walks across the stage, seen from the side: its feet
// stay put while they stand on the ground. For the tests of characters and to
// look at.
//
//   node bin/skink3.mjs strip test/fixtures/figure-walk.ts --from 60 --count 12 --step 3

import { palette } from '../../examples/demo/palette.ts';
import { figure, layer, shot, stroke, walk } from '../../src/index.ts';

export const walker = figure({
  id: 'walker',
  at: [-420, 300],
  scale: 0.9,
  view: 'right',
  skin: 'light.cream',
  shirt: 'accent.amber',
  pants: 'mid.ocean',
  shoes: 'accent.coral',
  ink: { color: 'deep.abyss', width: 5 },
});

export const walkKeys = walk(walker, { at: 0.5, to: 900 });

export default shot({
  id: 'figure-walk',
  seconds: 6,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [stroke({ id: 'ground', points: [[-900, 300], [900, 300]], color: 'dark.haze', width: 6, smooth: 0 }), walker.node] })],
  timeline: walkKeys,
});
