// The neutral figure grows from muscle 0 to 1 while it stands, from the front and from the side: buildTo() changes
// the widths of its swept limbs and torso smoothly, and only inside its span.
//
//   node bin/skink3.mjs strip test/fixtures/figure-grow.ts --from 0 --count 10 --step 18

import { palette } from '../../examples/demo/palette.ts';
import { buildTo, figure, layer, shot, stroke } from '../../src/index.ts';

const look = { skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } } as const;

export const front = figure({ id: 'grow-front', at: [-330, 360], scale: 0.9, view: 'front', build: { muscle: 0 }, ...look });
export const side = figure({ id: 'grow-side', at: [330, 360], scale: 0.9, view: 'right', build: { muscle: 0 }, ...look });

export const growKeys = [...buildTo(front, { at: 0.5, dur: 2, to: { muscle: 1 } }), ...buildTo(side, { at: 0.5, dur: 2, to: { muscle: 1 } })];

export default shot({
  id: 'figure-grow',
  seconds: 3,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes: [stroke({ id: 'ground', points: [[-900, 360], [900, 360]], color: 'dark.haze', width: 6, smooth: 0 }), front.node, side.node] })],
  timeline: growKeys,
});
