// Every style of hair on a neutral figure, from the front (upper row) and from the side (lower row). Each figure
// starts standing, bows with its head tipped at 0.3 s and stands up again at 1.4 s; its hair swings and settles. For the tests of
// hair and to look at.
//
//   node bin/skink3.mjs still test/fixtures/figure-hair.ts --time 3

import { palette } from '../../examples/demo/palette.ts';
import { figure, HAIR_STYLES, layer, pose, shot, stroke, type ColorRef, type Figure, type HairStyle, type Key, type PoseSpec, type SceneNode, type View } from '../../src/index.ts';

const SCALE = 0.5;
const COLS = HAIR_STYLES.map((_, i) => -824 + i * 206);
const ROWS = [-70, 430];
const COLORS: Record<HairStyle, ColorRef> = {
  tufts: 'dark.plum',
  swept: 'accent.amber',
  spiky: 'deep.ink',
  shaggy: 'mid.violet',
  bob: 'accent.coral',
  ponytail: 'mid.rose',
  bun: 'mid.ocean',
  cowlick: 'accent.pink',
  lines: 'deep.abyss',
};

/** The look every figure of the sheet shares. */
const look = { skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } } as const;

/** The pose change: a bow with the head tipped, from the hips; the hair swings with the head. */
const NOD: PoseSpec = { hips: [0, 0.04], lean: 16, head: 16 };

export const figures: Figure[] = [];
const nodes: SceneNode[] = [];
const timeline: Key[] = [];

HAIR_STYLES.forEach((style, col) => {
  (['front', 'right'] as View[]).forEach((view, row) => {
    const id = `${style}-${view}`;
    const at: [number, number] = [COLS[col]!, ROWS[row]!];
    nodes.push(stroke({ id: `${id}-ground`, points: [[at[0] - 100, at[1]], [at[0] + 100, at[1]]], color: 'dark.haze', width: 6, smooth: 0 }));
    const fig = figure({ id, at, scale: SCALE, view, ...look, hair: { style, color: COLORS[style] } });
    timeline.push(...pose(fig, NOD, { at: 0.3, dur: 0.6 }), ...pose(fig, 'stand', { at: 1.4, dur: 0.6 }));
    figures.push(fig);
    nodes.push(fig.node);
  });
});

export default shot({
  id: 'figure-hair',
  seconds: 3.2,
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
