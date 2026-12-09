// A person who walks in from the left, seen from the side, stops, and points ahead: a walk and a pose change, for
// the tests of characters and to look at.
//
//   node bin/skink3.mjs strip test/fixtures/person-walk.ts --from 0 --count 12 --step 20

import { layer, person, pose, shot, stroke, walk } from '../../src/index.ts';
import { FACE, palette } from './person-palette.ts';

export const walker = person({
  id: 'walker',
  type: 'woman',
  view: 'right',
  at: [-560, 330],
  scale: 0.95,
  face: FACE,
  ink: { color: 'deep.ink', width: 5 },
  skin: 'mid.tan',
  top: { kind: 'jacket', color: 'mid.jade' },
  bottom: { kind: 'trousers', color: 'dark.slate' },
  shoes: 'accent.coral',
  hair: { style: 'ponytail', color: 'dark.chestnut' },
});

export const walkerKeys = [...walk(walker, { at: 0.2, to: 640 }), ...pose(walker, 'point', { at: 2.75, dur: 0.6 }), ...pose(walker, 'stand', { at: 3.6, dur: 0.4 })];

export default shot({
  id: 'person-walk',
  seconds: 4,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.ground', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [stroke({ id: 'ground', points: [[-900, 330], [900, 330]], color: 'dark.ground', width: 6, smooth: 0 }), walker.node] })],
  timeline: walkerKeys,
});
