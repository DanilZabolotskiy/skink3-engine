// A small shot for the graph of a point of an outline: a line whose middle
// point bends out while its group carries it to the right, and a square
// region that grows. The graph of the line as a node shows only the group's
// move; a point of its outline shows the bend.
//
//   0-1 s   still
//   1-2 s   "line" bends: its point 1 runs from [0, 0] to [60, 0]
//   2-3 s   "rig" carries it 300 units to the right
//   1-3 s   "pad" grows from 80 to 160 units across

import { circle, group, layer, moveTo, region, reshape, shot, stroke, type Vec2 } from 'skink3-engine';
import { palette } from '../../examples/demo/palette.ts';

const square = (half: number): Vec2[] => [[-half, -half], [half, -half], [half, half], [-half, half]];

export default shot({
  id: 'outline-point',
  seconds: 4,
  seed: 3,
  palette,
  strings: { en: {} },
  background: { inner: 'deep.night', outer: 'deep.abyss' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [
    layer({
      id: 'stage',
      depth: 0,
      nodes: [
        group({
          id: 'rig',
          at: [-400, 0],
          children: [stroke({ id: 'line', points: [[0, -150], [0, 0], [0, 150]], smooth: 0, color: 'accent.amber', width: 12 })],
        }),
        region({ id: 'pad', at: [400, 0], fill: 'accent.azure', lit: false, points: square(40), smooth: 0 }),
        circle({ id: 'ball', at: [0, 300], r: 40, fill: 'mid.rose' }),
      ],
    }),
  ],
  timeline: [
    reshape('line', { at: 1, dur: 1, points: [[0, -150], [60, 0], [0, 150]] }),
    moveTo('rig', { at: 2, dur: 1, to: [-100, 0] }),
    reshape('pad', { at: 1, dur: 2, points: square(80) }),
  ],
});
