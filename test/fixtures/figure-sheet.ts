// A sheet of the poses of a neutral figure, for the tests of characters and to
// look at: a stand, two phases of a walk, a reach up, a bar held overhead, a
// punch, a point, a sit and a load carried. Each figure starts standing and
// moves into its pose; at 1.6 s every one of them is in it.
//
//   node bin/skink3.mjs still test/fixtures/figure-sheet.ts --time 1.6

import { palette } from '../../examples/demo/palette.ts';
import { figure, grip, layer, pose, rect, shot, stroke, walk, type Figure, type Key, type SceneNode, type View } from '../../src/index.ts';

const SCALE = 0.48;
const COLS = [-600, 0, 600];
const ROWS = [-215, 130, 475];

/** The look every figure of the sheet shares. */
const look = { skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } } as const;

const nodes: SceneNode[] = [];
const timeline: Key[] = [];

/** A figure in the cell at column `col`, row `row` of the sheet, `dx` units of its own aside. */
function cell(id: string, col: number, row: number, view: View, held: SceneNode[] = [], dx = 0): Figure {
  const at: [number, number] = [COLS[col]! + dx * SCALE, ROWS[row]!];
  nodes.push(stroke({ id: `${id}-ground`, points: [[COLS[col]! - 250, at[1]], [COLS[col]! + 250, at[1]]], color: 'dark.haze', width: 6, smooth: 0 }));
  const fig = figure({ id, at, scale: SCALE, view, ...look, held });
  return fig;
}

// The stand, from the front.
nodes.push(cell('stand', 0, 0, 'front').node);

// Two phases of one walk: the second walker starts half a step later.
const walkA = cell('walk-a', 1, 0, 'right', [], -320);
timeline.push(...walk(walkA, { at: 0.1, to: 400 }));
nodes.push(walkA.node);
const walkB = cell('walk-b', 2, 0, 'right', [], -320);
timeline.push(...walk(walkB, { at: 0.35, to: 400 }));
nodes.push(walkB.node);

// A reach up, from the side.
const reachUp = cell('reach', 0, 1, 'right');
timeline.push(...pose(reachUp, 'reach', { at: 0.2 }));
nodes.push(reachUp.node);

// A bar held overhead, from the front: the hands take hold of its ends.
const barY = -555;
const lift = cell('lift', 1, 1, 'front', [rect({ id: 'lift-bar', at: [0, barY], w: 440, h: 22, radius: 8, fill: 'light.snow' })]);
timeline.push(...pose(lift, 'overhead', { at: 0.2 }), ...grip(lift, { at: 0.8, dur: 2, hand: 'both', on: { l: [-110, barY], r: [110, barY] } }));
nodes.push(lift.node);

// A punch, from the side.
const punch = cell('punch', 2, 1, 'right');
timeline.push(...pose(punch, 'punch', { at: 0.4, dur: 0.35 }));
nodes.push(punch.node);

// A point, from the front.
const point = cell('point', 0, 2, 'front');
timeline.push(...pose(point, 'point', { at: 0.2 }));
nodes.push(point.node);

// A sit on a stool, from the side; the stool stands behind the figure.
nodes.push(rect({ id: 'sit-stool', at: [COLS[1]! + 25 * SCALE, ROWS[2]! - 56 * SCALE], w: 130 * SCALE, h: 112 * SCALE, radius: 6, fill: 'mid.rose' }));
const sit = cell('sit', 1, 2, 'left');
timeline.push(...pose(sit, 'sit', { at: 0.2, dur: 0.8 }));
nodes.push(sit.node);

// A load carried in front, from the side: a box among what the figure holds, the hands on its sides.
const box: [number, number] = [110, -290];
const carry = cell('carry', 2, 2, 'right', [rect({ id: 'carry-box', at: box, w: 150, h: 120, radius: 10, fill: 'mid.jade' })], -40);
timeline.push(...pose(carry, 'carry', { at: 0.2 }), ...grip(carry, { at: 0.8, dur: 2, hand: 'both', on: { r: [box[0] - 35, box[1] + 25], l: [box[0] + 35, box[1] + 15] } }));
nodes.push(carry.node);

export default shot({
  id: 'figure-sheet',
  seconds: 2.4,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.indigo', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  vignette: 0,
  camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
  layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes })],
  timeline,
});
