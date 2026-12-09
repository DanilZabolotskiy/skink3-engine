// Twelve seeded people in two rows behind a fence, waiting: they breathe, shift their weight, blink, and now and
// then clap or wave. The row behind is smaller and drawn with less detail. For the tests of characters and to look at.
//
//   node bin/skink3.mjs render test/fixtures/person-crowd.ts

import { crowd, layer, rect, shot, stroke, type SceneNode } from '../../src/index.ts';
import { FACE, HAIRS, palette, SKINS } from './person-palette.ts';

export const people = crowd({
  id: 'fans',
  count: 12,
  seed: 7,
  at: [0, 470],
  width: 1700,
  rows: 2,
  rowGap: 120,
  shrink: 0.86,
  scale: 0.78,
  skins: SKINS,
  clothes: ['accent.coral', 'mid.ocean', 'mid.jade', 'accent.amber', 'light.snow', 'mid.denim', 'dark.olive', 'accent.red'],
  shoes: ['dark.brown', 'light.snow', 'dark.slate'],
  hairs: HAIRS,
  face: FACE,
  ink: { color: 'deep.ink', width: 4 },
});

export const crowdKeys = people.idle({ from: 0, to: 4, claps: 0.25, waves: 0.15 });

/** A rail fence in front of the front row, at its waist. */
const fence: SceneNode[] = [
  ...[-880, -440, 0, 440, 880].map((x, i) => rect({ id: `post-${i + 1}`, at: [x, 330], w: 26, h: 300, fill: 'light.snow', radius: 6 })),
  stroke({ id: 'rail-top', points: [[-960, 220], [960, 220]], color: 'light.snow', width: 22, smooth: 0 }),
  stroke({ id: 'rail-low', points: [[-960, 360], [960, 360]], color: 'light.snow', width: 18, smooth: 0 }),
];

export default shot({
  id: 'person-crowd',
  seconds: 4,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.ground', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1.03 } },
  layers: [layer({ id: 'stands', depth: 0, nodes: [people.node, ...fence] })],
  timeline: crowdKeys,
});
