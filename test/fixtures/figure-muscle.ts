// The neutral figure at four builds, muscle 0, 0.33, 0.66 and 1: from the front on the top row, from the side below.
// Its limbs and torso are the same swept outlines at every build; only their widths differ.
//
//   node bin/skink3.mjs still test/fixtures/figure-muscle.ts --time 0.5

import { palette } from '../../examples/demo/palette.ts';
import { figure, layer, shot, stroke, type SceneNode, type View } from '../../src/index.ts';

const SCALE = 0.62;
const COLS = [-690, -230, 230, 690];
const ROWS = [-40, 480];
const MUSCLE = [0, 0.33, 0.66, 1];

const look = { skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } } as const;

const nodes: SceneNode[] = [];
ROWS.forEach((y, row) => {
  nodes.push(stroke({ id: `ground-${row}`, points: [[-950, y], [950, y]], color: 'dark.haze', width: 6, smooth: 0 }));
  MUSCLE.forEach((muscle, i) => {
    const view: View = row === 0 ? 'front' : 'right';
    nodes.push(figure({ id: `m${row}-${i}`, at: [COLS[i]!, y], scale: SCALE, view, build: { muscle }, ...look }).node);
  });
});

export default shot({
  id: 'figure-muscle',
  seconds: 1,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  layers: [layer({ id: 'stage', depth: 0, nodes })],
});
