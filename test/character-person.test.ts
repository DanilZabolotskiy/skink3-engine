// People drawn as one swept outline per limb and torso: the profiles they are swept with, person() and what it
// refuses, crowd(), buildTo() and the rig check, which proves that no part changes shape: rigid parts keep their
// outline bit for bit, every swept width is what the flesh says, joints close, and nothing pops but by a swap.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bakeShot,
  BODY_TYPES,
  buildTo,
  checkRig,
  compileShot,
  crowd,
  drive,
  figure,
  formatRig,
  idle,
  layer,
  person,
  pose,
  SceneError,
  shot,
  viewTo,
  walk,
  type Key,
  type Person,
  type PersonOptions,
  type SceneNode,
  type Vec2,
} from '../src/index.ts';
import { chainPath, halfWidths, NO_FLESH, sweep, sweptWidths, type ProfileSpec } from '../src/character/profile.ts';
import { FIGURE_ARM, humanArm } from '../src/character/anatomy.ts';
import { BUILD } from '../src/character/body.ts';
import { figureFlesh } from '../src/character/figure-flesh.ts';
import { regionFault } from '../src/shape/geometry.ts';
import { FACE, HAIRS, palette, SKINS } from './fixtures/person-palette.ts';

const LOOK = {
  skin: 'mid.tan',
  top: { kind: 'tshirt', color: 'mid.ocean' },
  bottom: { kind: 'trousers', color: 'dark.slate' },
  shoes: 'light.snow',
  hair: { style: 'tufts', color: 'deep.coal' },
  face: FACE,
  ink: { color: 'deep.ink', width: 4 },
} as const;

function someone(o: Partial<PersonOptions> & { id: string }): Person {
  return person({ ...LOOK, ...o } as PersonOptions);
}

function scene(nodes: SceneNode[], timeline: Key[], seconds = 2) {
  return shot({
    id: 'people',
    seconds,
    seed: 1,
    palette,
    strings: { en: {} },
    background: { inner: 'dark.ground', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, nodes })],
    timeline,
  });
}

async function rig(nodes: SceneNode[], timeline: Key[], seconds = 2) {
  const c = compileShot(scene(nodes, timeline, seconds));
  return checkRig(c, await bakeShot(c));
}

const area = (pts: readonly Vec2[]): number => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

test('profile: half-widths follow the controls; a sweep is clockwise and as wide as its profile on any bend', () => {
  const spec: ProfileSpec = humanArm(0.55);
  const us = [0, 0.25, 0.5, 0.75, 1];
  const thin = halfWidths(spec, 20, NO_FLESH, us);
  const strong = halfWidths(spec, 20, { muscle: 1, fat: 0 }, us);
  assert.equal(thin.a.length, 5);
  for (let i = 0; i < 5; i++) assert.ok(strong.a[i]! >= thin.a[i]! - 1e-9, 'muscle never narrows an arm');
  // The same profile on a straight arm and on a bent one: the widths at its stations are the same.
  const n = 13;
  const hw = halfWidths(FIGURE_ARM, 18, { muscle: 0.6, fat: 0.2 }, Array.from({ length: n }, (_, i) => i / (n - 1)));
  const straight = sweep(chainPath([[0, 0], [0, 60], [0, 120]], 0, n), hw.a, hw.b, FIGURE_ARM, 18);
  const bent = sweep(chainPath([[0, 0], [10, 60], [70, 80]], 30, n), hw.a, hw.b, FIGURE_ARM, 18);
  assert.equal(straight.length, bent.length);
  // y runs down, so a clockwise outline on screen has a positive signed area here.
  assert.ok(area(straight) > 0 && area(bent) > 0, 'swept outlines run clockwise, as region() keeps them');
  const w0 = sweptWidths(straight, n);
  const w1 = sweptWidths(bent, n);
  for (let i = 0; i < n; i++) assert.ok(Math.abs(w0[i]! - w1[i]!) < 1e-6, `station ${i}: ${w0[i]} against ${w1[i]}`);
});

test('muscle: the shoulders move out with it, and a bent arm of any build keeps an outline that never folds', () => {
  for (const view of ['front', 'right', 'left'] as const) {
    const meat = figureFlesh(BUILD, view);
    const x = (muscle: number): number => meat.shoulder({ muscle, fat: 0 }, 'r')[0] - meat.shoulder({ muscle, fat: 0 }, 'l')[0];
    if (view === 'front') assert.ok(x(1) > x(0) + 0.1 * BUILD.torso.w, 'from the front the shoulders broaden by a tenth of the torso and more');
    for (const muscle of [0, 0.5, 1]) {
      for (let deg = 0; deg <= 110; deg += 10) {
        for (const turn of [1, -1]) {
          const a = (deg * turn * Math.PI) / 180;
          const elbow: Vec2 = [0, BUILD.arm.upper];
          const hand: Vec2 = [elbow[0] + Math.sin(a) * BUILD.arm.lower, elbow[1] + Math.cos(a) * BUILD.arm.lower];
          const fault = regionFault(meat.arm([[0, 0], elbow, hand], { muscle, fat: 0.3 }), 1);
          assert.equal(fault, null, `${view}, muscle ${muscle}, an elbow bent ${deg * turn} degrees`);
        }
      }
    }
  }
});

test('person: every body type from the front and from either side; clothes, hair and a beard', () => {
  for (const type of BODY_TYPES) {
    for (const view of ['front', 'right', 'left'] as const) {
      const p = someone({ id: `${type}-${view}`, type, view, top: { kind: type === 'athletic' ? 'tank' : 'jacket', color: 'mid.jade' }, bottom: { kind: type === 'woman' ? 'skirt' : 'shorts', color: 'mid.denim' }, beard: 'deep.coal' });
      assert.equal(p.type, type);
      assert.equal(p.view, view);
      assert.ok(p.physique.tall > 0);
    }
  }
  const child = someone({ id: 'c', type: 'child' });
  const grown = someone({ id: 'g', type: 'runner' });
  assert.ok(child.physique.tall < grown.physique.tall * 0.75, 'a child is much shorter');
  assert.ok(child.physique.hh / child.physique.tall > grown.physique.hh / grown.physique.tall, 'and its head is larger for its height');
});

test('person: what it refuses', () => {
  assert.throws(() => someone({ id: 'x', type: 'giant' as never }), SceneError);
  assert.throws(() => someone({ id: 'x', top: { kind: 'coat' as never, color: 'mid.jade' } }), SceneError);
  assert.throws(() => someone({ id: 'x', bottom: { kind: 'kilt' as never, color: 'mid.jade' } }), SceneError);
  assert.throws(() => someone({ id: 'x', muscle: 3 }), SceneError);
  assert.throws(() => someone({ id: 'x', height: 0.1 }), SceneError);
  assert.throws(() => someone({ id: 'x', wings: true } as never), SceneError);
  assert.throws(() => someone({ id: 'x', view: 'front', views: ['right'] }), SceneError);
  const p = someone({ id: 'w', view: 'right' });
  assert.throws(() => walk(p, { at: 0.1, to: 0 }), SceneError);
  assert.throws(() => viewTo(p, 'front', { at: 1 }), SceneError, 'a view it does not have');
});

test('rig check: a walk and a pose change, a mascot growing, a crowd waiting and a turn keep every part its shape', async () => {
  const walker = someone({ id: 'walker', type: 'woman', view: 'right', at: [-300, 200], scale: 0.6, top: { kind: 'jacket', color: 'mid.jade' } });
  const walking = [...walk(walker, { at: 0.1, to: 300 }), ...pose(walker, 'point', { at: 1.9, dur: 0.5 })];
  // It idles from the side, blinking its toon eyes, turns to the front and reaches.
  const turner = someone({ id: 'turner', type: 'elderly', view: 'left', views: ['left', 'front'], at: [400, 200], scale: 0.6 });
  const turning = [...idle(turner, { from: 0, to: 1.2, seed: 3, claps: 1 }), ...viewTo(turner, 'front', { at: 1.4 }), ...pose(turner, 'reach', { at: 1.6, dur: 0.6 })];
  const r = await rig([walker.node, turner.node], [...walking, ...turning], 2.5);
  assert.ok(r.ok, formatRig(r));
  const t = r.characters.find((c) => c.id === 'turner')!;
  assert.ok(t.order.swaps > 0, 'the turn is a swap');

  const look = { skin: 'light.peach', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral' } as const;
  const front = figure({ id: 'grow-f', at: [-200, 200], scale: 0.6, view: 'front', build: { muscle: 0 }, ...look });
  const side = figure({ id: 'grow-s', at: [200, 200], scale: 0.6, view: 'right', build: { muscle: 0 }, ...look });
  const grows = [...buildTo(front, { at: 0.3, dur: 1, to: { muscle: 1 } }), ...buildTo(side, { at: 0.3, dur: 1, to: { muscle: 1 } }), ...walk(side, { at: 1.4, to: 200 })];
  const g = await rig([front.node, side.node], grows, 2.5);
  assert.ok(g.ok, formatRig(g));
  assert.ok(g.characters.every((c) => c.changing > 50), 'the growth is a change of flesh, and only inside its span');

  const fans = crowd({ id: 'fans', count: 8, seed: 5, width: 1400, rows: 2, scale: 0.5, skins: SKINS, clothes: ['mid.jade', 'accent.coral', 'mid.denim'], hairs: HAIRS, face: FACE });
  const w = await rig([fans.node], fans.idle({ from: 0, to: 2, claps: 0.5, waves: 0.5 }), 2);
  assert.ok(w.ok, formatRig(w));
  assert.equal(w.characters.length, 8);
});

test('rig check: it finds a reshaped rigid part, a width that swims, a gap at a joint and a pop', async () => {
  const base = (): Person => someone({ id: 'p', view: 'front', scale: 0.6 });
  const run = async (keys: (p: Person) => Key[]) => {
    const p = base();
    return rig([p.node], keys(p), 1);
  };
  const kinds = (r: Awaited<ReturnType<typeof run>>): string[] => [...new Set(r.findings.map((f) => f.kind))];

  const squashed = await run((p) => [drive(p.ids.shoe.r, { at: 0.2, dur: 0.3, samples: { scale: [1, 1.3] } })]);
  assert.ok(!squashed.ok && kinds(squashed).includes('rigid'), formatRig(squashed));

  const swelling = await run((p) => {
    const arm = p.ids.arm.r;
    // The arm's own outline, widened about its middle line by a tenth, then back.
    const found = findPoints(p.node, arm);
    const cx = found.reduce((s, q) => s + q[0], 0) / found.length;
    const wide = found.map((q): Vec2 => [cx + (q[0] - cx) * 1.1, q[1]]);
    return [drive(arm, { at: 0.2, dur: 0.4, samples: { points: [found, wide, found] } })];
  });
  assert.ok(!swelling.ok && kinds(swelling).includes('width'), formatRig(swelling));

  const parted = await run((p) => [drive(p.ids.head, { at: 0.2, dur: 0.3, samples: { at: [[0, -400], [0, -430]] } })]);
  assert.ok(!parted.ok && kinds(parted).includes('joint'), formatRig(parted));

  const popped = await run((p) => [drive(p.ids.hand.l, { at: 0.3, dur: 0.05, samples: { opacity: [1, 0] } })]);
  assert.ok(!popped.ok && kinds(popped).includes('order'), formatRig(popped));
});

test('crowd: seeded, so the same seed gives the same people and another seed others; far rows take less detail', () => {
  const make = (seed: number) => crowd({ id: 'c', count: 12, seed, width: 1600, rows: 2, skins: SKINS, clothes: ['mid.jade', 'accent.coral', 'mid.denim', 'light.snow'], hairs: HAIRS, face: FACE });
  const a = make(4);
  const b = make(4);
  const c = make(5);
  assert.equal(a.people.length, 12);
  assert.deepEqual(JSON.stringify(a.node), JSON.stringify(b.node));
  assert.notDeepEqual(JSON.stringify(a.node), JSON.stringify(c.node));
  assert.ok(a.people.slice(0, 6).every((p) => !p.far) && a.people.slice(6).every((p) => p.far), 'the row behind is far');
  assert.ok(new Set(a.people.map((p) => p.type)).size >= 3, 'a mix of bodies');
  assert.equal(new Set(a.people.map((p) => JSON.stringify([p.state.hips, p.state.lean, p.state.head]))).size, 12, 'each stands at ease its own way');
  assert.throws(() => crowd({ id: 'c', count: 0, width: 100, skins: SKINS, clothes: ['mid.jade'], hairs: HAIRS, face: FACE }), SceneError);
  assert.throws(() => crowd({ id: 'c', count: 3, width: 100, skins: [], clothes: ['mid.jade'], hairs: HAIRS, face: FACE }), SceneError);
});

/** The points of a shape by its id, in a tree of nodes. */
function findPoints(n: SceneNode, id: string): Vec2[] {
  const stack: SceneNode[] = [n];
  while (stack.length) {
    const x = stack.pop()! as SceneNode & { children?: SceneNode[]; shape?: { points?: Vec2[] }; points?: Vec2[] };
    if (x.id === id) {
      const pts = x.shape?.points ?? x.points;
      if (pts) return pts.map((q) => [q[0], q[1]] as Vec2);
    }
    if (x.children) stack.push(...x.children);
  }
  throw new Error(`no points for ${id}`);
}
