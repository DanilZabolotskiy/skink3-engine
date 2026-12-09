// A sheet of the six body types of person(): from the front on the top row, from the side below, each in its usual
// clothes, standing.
//
//   node bin/skink3.mjs still test/fixtures/person-sheet.ts --time 0.5

import { layer, person, shot, stroke, type Person, type SceneNode, type View } from '../../src/index.ts';
import { FACE, palette } from './person-palette.ts';

const SCALE = 0.68;
const COLS = [-800, -480, -160, 160, 480, 800];
const ROWS = [-70, 500];

const PEOPLE = [
  { type: 'athletic', skin: 'mid.tan', top: { kind: 'tank', color: 'mid.ocean' }, bottom: { kind: 'shorts', color: 'dark.slate' }, shoes: 'light.snow', hair: { style: 'tufts', color: 'mid.ginger' }, beard: 'mid.ginger' },
  { type: 'runner', skin: 'dark.umber', top: { kind: 'tank', color: 'light.snow' }, bottom: { kind: 'shorts', color: 'mid.jade' }, shoes: 'accent.coral', hair: { style: 'spiky', color: 'deep.coal', volume: 0.7 } },
  { type: 'woman', skin: 'light.beige', top: { kind: 'tshirt', color: 'accent.coral' }, bottom: { kind: 'skirt', color: 'mid.denim' }, shoes: 'dark.brown', hair: { style: 'ponytail', color: 'dark.chestnut' } },
  { type: 'elderly', skin: 'light.peach', top: { kind: 'jacket', color: 'mid.mist' }, bottom: { kind: 'trousers', color: 'dark.olive' }, shoes: 'dark.brown', hair: { style: 'bun', color: 'light.silver' } },
  { type: 'child', skin: 'mid.cocoa', top: { kind: 'tshirt', color: 'accent.amber' }, bottom: { kind: 'shorts', color: 'mid.ocean' }, shoes: 'accent.red', hair: { style: 'tufts', color: 'deep.coal', volume: 1.2 } },
  { type: 'heavy', skin: 'light.peach', top: { kind: 'tshirt', color: 'mid.jade' }, bottom: { kind: 'trousers', color: 'mid.denim' }, shoes: 'dark.slate', hair: { style: 'swept', color: 'dark.chestnut' } },
] as const;

const nodes: SceneNode[] = [];
const people: Person[] = [];
ROWS.forEach((y, row) => {
  nodes.push(stroke({ id: `ground-${row}`, points: [[-950, y], [950, y]], color: 'dark.ground', width: 6, smooth: 0 }));
  PEOPLE.forEach((look, i) => {
    const view: View = row === 0 ? 'front' : 'right';
    const p = person({ id: `p${row}-${i}`, view, at: [COLS[i]!, y], scale: SCALE, face: FACE, ink: { color: 'deep.ink', width: 4 }, ...look });
    people.push(p);
    nodes.push(p.node);
  });
});

export default shot({
  id: 'person-sheet',
  seconds: 1,
  seed: 1,
  palette,
  strings: { en: {} },
  background: { inner: 'dark.ground', outer: 'deep.night' },
  atmosphere: 'mid.mist',
  layers: [layer({ id: 'people', depth: 0, nodes })],
});
