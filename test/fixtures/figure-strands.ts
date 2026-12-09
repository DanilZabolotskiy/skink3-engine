// Line hair: two figures with faces and a few strokes of ink from the crown. The one from the front runs through the
// faces' expressions, and so through every state of its strands: rest, a shock that springs them up (with the mark of
// shock, which they draw in place of its lines), strain and anger that tremble, happy, sad and, by strandsTo, tired.
// The one from the side walks, takes a shock that comes and goes, strains and stops. For the tests of
// line hair and to look at.
//
//   node bin/skink3.mjs still test/fixtures/figure-strands.ts --time 0.9

import { palette } from '../../examples/demo/palette.ts';
import { emote, expression, face, figure, layer, shot, strandsTo, stroke, walk, type Key } from '../../src/index.ts';

const look = { skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } } as const;
const marks = { ink: 'deep.abyss', white: 'light.snow', anger: 'accent.coral', shock: 'light.cream' } as const;

export const frontFace = face({ id: 'front-face', r: 86, ...marks });
export const front = figure({ id: 'front', at: [-420, 330], scale: 1.1, view: 'front', ...look, face: [frontFace.node], hair: { style: 'lines', color: 'deep.abyss' } });

export const sideFace = face({ id: 'side-face', r: 64, at: [32, 4], ...marks });
export const side = figure({ id: 'side', at: [-60, 330], scale: 0.9, view: 'right', ...look, face: [sideFace.node], hair: { style: 'lines', color: 'deep.abyss', strands: 5 } });

/** When the front figure's face changes, and to what. */
export const CHANGES: readonly [number, string][] = [
  [0.5, 'surprised'],
  [1.6, 'strain'],
  [2.8, 'angry'],
  [3.8, 'happy'],
  [4.6, 'sad'],
  [6.2, 'neutral'],
];
/** When the front figure's strands go to 'tired' by themselves. */
export const TIRED_AT = 5.4;
/** When the side figure takes a shock, and strains. */
export const SIDE_SHOCK = 2.6;
export const SIDE_STRAIN = 4.2;

const timeline: Key[] = [];
for (const [at, name] of CHANGES) timeline.push(...expression(frontFace, name, { at }));
timeline.push(...emote(frontFace, 'shock', { at: 0.5 }));
timeline.push(...strandsTo(front, 'tired', { at: TIRED_AT }));
timeline.push(...walk(side, { at: 0.2, to: 640, pace: 0.4 }));
timeline.push(...emote(sideFace, 'shock', { at: SIDE_SHOCK }));
timeline.push(...strandsTo(side, 'strain', { at: SIDE_STRAIN, dur: 1.4 }));

export default shot({
  id: 'figure-strands',
  seconds: 7,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [stroke({ id: 'ground', points: [[-900, 330], [900, 330]], color: 'dark.haze', width: 6, smooth: 0 }), front.node, side.node] })],
  timeline,
});
