// The body of a character: two-bone reach, limbs, gloves and mittens, shoes, the figure
// that assembles them, and its moves (pose, walk, grip). What each does, what
// it refuses, and the numbers the acceptance asks for: a hand on its target
// within half a pixel, a planted foot that drifts at most a pixel.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  circle,
  compileShot,
  computeWorld,
  drive,
  figure,
  glove,
  grip,
  HAND_POSES,
  layer,
  limb,
  mitten,
  pose,
  POSES,
  posesFromBake,
  reach,
  reviewMotion,
  SceneError,
  shoe,
  shot,
  walk,
  type Figure,
  type Ink,
  type Key,
  type PoseSpec,
  type SceneNode,
  type Vec2,
  type View,
} from '../src/index.ts';
import { mittenHold, mittenOutline, MITTEN_POSES } from '../src/character/hands.ts';
import { gloveHold, liesUnder } from '../src/character/glove.ts';
import { shoeOutline } from '../src/character/feet.ts';
import { DEG } from '../src/core/math.ts';
import { FPS } from '../src/core/time.ts';
import type { CompiledShot } from '../src/scene/compile.ts';
import type { GroupNode } from '../src/scene/types.ts';

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const LOOK = { skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral' } as const;

const make = (o: { view?: View; at?: Vec2; scale?: number; held?: SceneNode[]; pose?: string; ink?: Ink } = {}): Figure =>
  figure({ id: 'f', ...LOOK, view: o.view ?? 'right', ...(o.at ? { at: o.at } : {}), ...(o.scale ? { scale: o.scale } : {}), ...(o.held ? { held: o.held } : {}), ...(o.pose ? { pose: o.pose } : {}), ...(o.ink ? { ink: o.ink } : {}) });

const scene = (nodes: SceneNode[], timeline: Key[], seconds = 4) =>
  shot({
    id: 'figure-test',
    seconds,
    seed: 1,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes })],
    timeline,
  });

/** The world transform of each named node at every frame. */
async function worlds(nodes: SceneNode[], timeline: Key[], ids: string[], seconds = 4): Promise<{ c: CompiledShot; at: (id: string, frame: number) => { x: number; y: number; rot: number; scale: number } }> {
  const c = compileShot(scene(nodes, timeline, seconds));
  const poses = posesFromBake(await bakeShot(c));
  const cache = new Map<number, ReturnType<typeof computeWorld>>();
  for (const id of ids) assert.ok(c.byId.has(id), `the shot has a node "${id}"`);
  return {
    c,
    at: (id, frame) => {
      let w = cache.get(frame);
      if (!w) cache.set(frame, (w = computeWorld(c, frame, poses)));
      return w[c.byId.get(id)!.index]!;
    },
  };
}

// --- Two-bone reach ---------------------------------------------------------------------------------------------

test('reach: the end lands on a target in reach, the bones keep their lengths, and the bend picks the side of the joint', () => {
  const root: Vec2 = [10, -20];
  for (const target of [[60, 80], [-90, 30], [0, 150], [120, -40]] as Vec2[]) {
    for (const bend of [1, -1] as const) {
      const r = reach(root, target, 100, 90, bend);
      assert.equal(r.clamped, false);
      assert.ok(dist(r.end, target) < 1e-9, `the end is on the target ${target}`);
      assert.ok(Math.abs(dist(root, r.joint) - 100) < 1e-9 && Math.abs(dist(r.joint, r.end) - 90) < 1e-9, 'the bones keep their lengths');
    }
  }
  // Straight down, bend 1 puts the joint to the left (clockwise of the line on screen), bend -1 to the right.
  assert.ok(reach([0, 0], [0, 150], 100, 90, 1).joint[0] < 0);
  assert.ok(reach([0, 0], [0, 150], 100, 90, -1).joint[0] > 0);
});

test('reach: a target out of reach is reached for in a straight line, one too near folds the limb', () => {
  const far = reach([0, 0], [400, 0], 100, 90);
  assert.equal(far.clamped, true);
  assert.ok(dist(far.end, [190, 0]) < 1e-9 && dist(far.joint, [100, 0]) < 1e-9, 'straight toward the target, at full length');
  const near = reach([0, 0], [1, 0], 100, 90);
  assert.equal(near.clamped, true);
  assert.ok(Math.abs(dist([0, 0], near.end) - 10) < 1e-9, 'folded: the end as near as the bones allow');
  assert.throws(() => reach([0, 0], [Number.NaN, 0], 100, 90), RangeError);
  assert.throws(() => reach([0, 0], [10, 0], -1, 90), RangeError);
});

// --- Parts ---------------------------------------------------------------------------------------------------------

test('limb: one stroke through its joints, with the ink it is given; it refuses a bad width or too few points', () => {
  const arm = limb({ id: 'arm', points: [[0, 0], [20, 40], [0, 80]], width: 30, color: 'light.cream', ink: true });
  assert.equal(arm.type, 'stroke');
  assert.deepEqual(arm.ink, { width: 6, color: null });
  assert.equal(limb({ id: 'arm', points: [[0, 0], [0, 80]], width: 30, color: 'light.cream' }).ink, undefined);
  assert.throws(() => limb({ id: 'arm', points: [[0, 0], [0, 80]], width: 0, color: 'light.cream' }), SceneError);
  assert.throws(() => limb({ id: 'arm', points: [[0, 0]], width: 30, color: 'light.cream' }), SceneError);
  assert.throws(() => limb({ id: 'arm', points: [[0, 0], [0, 80]], width: 30, color: 'light.cream', ink: { width: 0 } }), SceneError);
});

test('mitten: every pose has the same number of points, so that one changes into another; to() swaps or reshapes palm and thumb', () => {
  const counts = MITTEN_POSES.map((p) => {
    const o = mittenOutline(p, 60, 1);
    return [o.palm.length, o.thumb.length];
  });
  assert.ok(counts.every((c) => c[0] === counts[0]![0] && c[1] === counts[0]![1]), 'one count of points for every pose');
  // A left mitten is a right one mirrored across its length.
  const r = mittenOutline('grip', 60, 1);
  const l = mittenOutline('grip', 60, -1);
  assert.ok(r.palm.every((p, i) => Math.abs(p[0] - l.palm[i]![0]) < 1e-9 && Math.abs(p[1] + l.palm[i]![1]) < 1e-9));
  const m = mitten({ id: 'hand', size: 60, color: 'light.cream', ink: true });
  assert.deepEqual([m.palm.id, m.thumb.id], ['hand', 'hand-thumb']);
  const swapped = m.to('fist', { at: 1 });
  assert.deepEqual(swapped.map((k) => [k.kind, (k as { target: string }).target]), [['swap', 'hand'], ['swap', 'hand-thumb']], 'a pose swaps at once');
  const turned = m.to('fist', { at: 1, dur: 0.2 });
  assert.deepEqual(turned.map((k) => k.kind), ['reshape', 'reshape'], 'or turns into the next over a duration');
  assert.ok(mittenHold('grip', 60) > 0 && mittenHold('grip', 60) < 60, 'it holds things in the middle of its palm');
  assert.deepEqual(m.palm.shape.kind === 'polygon' ? m.palm.shape.points.length : 0, mittenOutline('relaxed', 60, 1).palm.length, 'a mitten given no pose hangs relaxed');
  // A hand as wide at the wrist as the forearm it ends.
  const wide = mittenOutline('relaxed', 60, 1, 40);
  const narrow = mittenOutline('relaxed', 60, 1, 20);
  const spread = (pts: Vec2[]): number => Math.max(...pts.map((q) => q[1])) - Math.min(...pts.map((q) => q[1]));
  assert.ok(spread(wide.palm) > 1.5 * spread(narrow.palm), 'a wider wrist makes a wider hand');
  assert.throws(() => mitten({ id: 'hand', size: 60, color: 'light.cream', wrist: 2 }), SceneError);
  assert.throws(() => mitten({ id: 'hand', size: 60, color: 'light.cream', pose: 'claw' as never }), SceneError);
  assert.throws(() => m.to('claw' as never, { at: 2 }), SceneError);
});

test('glove: every pose a fixed drawing in slots of fixed sizes; to() shows, hides and swaps outlines whole; lay() puts it under or over the forearm', () => {
  const g = glove({ id: 'hand', size: 60, wrist: 34, color: 'light.cream', line: 'deep.night', ink: true });
  assert.deepEqual([g.node.id, g.under.id, g.over.id], ['hand', 'hand-under', 'hand-over']);
  assert.deepEqual(g.groups, ['hand', 'hand-under', 'hand-over'], 'three groups placed and turned alike');
  assert.equal(g.lies, 'over');
  // Two copies of the drawing in the arm's outline, one shown at a time; the parts in front each outlined.
  assert.equal(g.under.opacity, 0, 'the copy under the forearm is hidden while it lies over it');
  assert.ok(g.over.children.every((c) => c.type === 'group' && c.ink !== undefined), 'the parts in front are outlined each by itself');
  const count = (n: SceneNode): number => (n.type === 'shape' && n.shape.kind === 'polygon' ? n.shape.points.length : n.type === 'stroke' ? n.path.points.length : 0);
  const slots = (n: GroupNode): number[] => n.children.map(count);
  const before = slots(g.node);
  // Every pose changes outlines in place: a swap gives a node as many points as it has.
  const nodes = new Map<string, SceneNode>();
  const walkTree = (n: SceneNode): void => {
    nodes.set(n.id, n);
    ((n as GroupNode).children ?? []).forEach(walkTree);
  };
  [g.node, g.under, g.over].forEach(walkTree);
  let t = 1;
  for (const p of [...HAND_POSES.slice(1), 'relaxed' as const]) {
    const keys = g.to(p, { at: t });
    assert.ok(keys.length > 0, `relaxed and ${p} differ`);
    for (const k of keys) {
      assert.equal(k.kind, 'swap', `${p}: a pose changes at once`);
      const target = nodes.get((k as { target: string }).target);
      assert.ok(target, `${p}: a key of a part of the glove`);
      const pts = (k as { points?: Vec2[] }).points;
      if (pts) assert.equal(pts.length, count(target!), `${p}: "${target!.id}" keeps its count of points`);
    }
    t += 1;
  }
  assert.deepEqual(slots(g.node), before);
  assert.deepEqual(g.to('relaxed', { at: t }), [], 'no change, no keys');
  // Under and over: the copies swap whether they are seen.
  const down = g.lay(true, { at: 9 });
  assert.deepEqual(down.map((k) => [(k as { target: string }).target, (k as { opacity?: number }).opacity]), [['hand-under', 1], ['hand', 0]]);
  assert.equal(g.lies, 'under');
  assert.deepEqual(g.lay(true, { at: 10 }), []);
  // A hand pointing toward the light (up and to the left) lies under the forearm; one pointing away, over it.
  const light: Vec2 = [-Math.SQRT1_2, -Math.SQRT1_2];
  assert.equal(liesUnder(-135, light, false), true);
  assert.equal(liesUnder(45, light, true), false);
  assert.equal(liesUnder(-45 - 70, light, false), liesUnder(-45 - 70, light, true), 'well toward the light: under either way');
  // It holds things in its palm, beyond the wrist; a wider wrist makes a wider hand.
  assert.ok(gloveHold('grip', 60, 34) > 20 && gloveHold('grip', 60, 34) < 60);
  const spread = (n: GroupNode): number => {
    const ys = n.children.flatMap((c) => (c.type === 'shape' && c.shape.kind === 'polygon' ? c.shape.points.map((q) => q[1]) : []));
    return Math.max(...ys) - Math.min(...ys);
  };
  assert.ok(spread(glove({ id: 'w', size: 60, wrist: 40, color: 'light.cream' }).node) > 1.1 * spread(glove({ id: 'n', size: 60, wrist: 28, color: 'light.cream' }).node));
  assert.equal(glove({ id: 'bare', size: 60, color: 'light.cream' }).node.children.filter((c) => c.type === 'stroke').length, 0, 'no creases without a line colour');
  assert.throws(() => glove({ id: 'hand', size: 60, color: 'light.cream', pose: 'claw' as never }), SceneError);
  assert.throws(() => glove({ id: 'hand', size: 60, color: 'light.cream', wrist: 2 }), SceneError);
  assert.throws(() => g.to('claw' as never, { at: 20 }), SceneError);
});

test('shoe: a sole flat on the ground under its ankle, pointing its way; it refuses a flat shoe or a third way to point', () => {
  const o = shoeOutline(80, 36, 24, 1);
  const bottom = Math.max(...o.map((p) => p[1]));
  assert.ok(Math.abs(bottom - 24) < 1, 'the sole lies on the ground, `ankle` below the ankle');
  assert.ok(Math.max(...o.map((p) => p[0])) > -Math.min(...o.map((p) => p[0])), 'more of the shoe lies ahead of the ankle than behind it');
  const back = shoeOutline(80, 36, 24, -1);
  assert.ok(o.every((p, i) => Math.abs(p[0] + back[i]![0]) < 1e-9), 'a shoe that points the other way is mirrored');
  const node = shoe({ id: 's', length: 80, height: 36, ankle: 24, color: 'accent.coral', ink: { width: 4 } });
  assert.equal(node.shape.kind, 'polygon');
  assert.deepEqual(node.ink, { width: 4, color: null });
  assert.throws(() => shoe({ id: 's', length: 80, height: 0, ankle: 24, color: 'accent.coral' }), SceneError);
  assert.throws(() => shoe({ id: 's', length: 80, height: 36, ankle: 24, color: 'accent.coral', toe: 2 as never }), SceneError);
});

// --- The figure -----------------------------------------------------------------------------------------------------

/** Every id in a tree of nodes, in draw order. */
const idsOf = (n: SceneNode): string[] => [n.id, ...((n as GroupNode).children ?? []).flatMap(idsOf)];

test('figure: one group with named parts; from the side the far arm is behind the body, from the front both arms are in front', () => {
  const side = make({ view: 'right', ink: { width: 5 } });
  const order = idsOf(side.node);
  for (const id of [side.ids.body, side.ids.torso, side.ids.chest, side.ids.head, side.ids.arm.l, side.ids.arm.r, side.ids.hand.l, side.ids.hand.r, side.ids.thumb.l, side.ids.thumb.r, side.ids.leg.l, side.ids.leg.r, side.ids.shoe.l, side.ids.shoe.r]) {
    assert.ok(order.includes(id), `the figure has its part "${id}"`);
  }
  assert.ok(order.indexOf('f-arm-l') < order.indexOf('f-torso') && order.indexOf('f-torso') < order.indexOf('f-arm-r'), 'side: the far arm, the torso, the near arm');
  const front = make({ view: 'front' });
  const o2 = idsOf(front.node);
  assert.ok(o2.indexOf('f-torso') < o2.indexOf('f-arm-l') && o2.indexOf('f-torso') < o2.indexOf('f-arm-r'), 'front: both arms over the torso');
  // What it holds lies between its palms and what of its hands lies in front: a glove's fingers, a mitten's thumb.
  const held = make({ held: [{ ...side.node, id: 'prop', children: [] } as SceneNode] });
  const o3 = idsOf(held.node);
  assert.ok(o3.indexOf('f-hand-r') < o3.indexOf('prop') && o3.indexOf('prop') < o3.indexOf('f-hand-r-over'));
  assert.ok(o3.indexOf('f-hand-r-under') < o3.indexOf('f-arm-r') && o3.indexOf('f-arm-r') < o3.indexOf('f-hand-r'), 'a glove: drawn under the end of the forearm and over it');
  assert.deepEqual(held.ids.hands.r, ['f-hand-r', 'f-hand-r-under', 'f-hand-r-over']);
  const mittened = figure({ id: 'f', ...LOOK, hands: 'mitten', held: [{ ...side.node, id: 'prop', children: [] } as SceneNode] });
  const o4 = idsOf(mittened.node);
  assert.ok(o4.indexOf('f-hand-r') < o4.indexOf('prop') && o4.indexOf('prop') < o4.indexOf('f-hand-r-thumb'), 'a mitten: its palm, what it holds, its thumb');
  assert.throws(() => figure({ id: 'f', ...LOOK, hands: 'claw' as never }), SceneError);
  // Silhouettes, each outlined as one: from the side the far limbs, the trunk, the near arm; none without ink.
  const groups = (side.node.children[0] as GroupNode).children.filter((n) => n.type === 'group') as GroupNode[];
  assert.deepEqual(groups.map((g) => [g.id, g.ink !== undefined && g.ink !== false]), [['f-far', true], ['f-trunk', true], ['f-near-r', true], ['f-hand-r-over', false]], 'and the near hand\'s parts in front, each outlined by itself');
  const bare = figure({ id: 'f', ...LOOK, view: 'right', ink: false });
  assert.ok(((bare.node.children[0] as GroupNode).children.filter((n) => n.type === 'group') as GroupNode[]).every((g) => g.ink === undefined));
  // The head sits on the torso, where a face mounts.
  assert.ok(idsOf(side.node.children[0]!).indexOf('f-head') > idsOf(side.node.children[0]!).indexOf('f-torso'));
});

test('figure: it refuses an unknown view, option, pose or build', () => {
  assert.throws(() => figure({ id: 'f', ...LOOK, view: 'back' as View }), SceneError);
  assert.throws(() => figure({ id: 'f', ...LOOK, colour: 'x' } as never), SceneError);
  assert.throws(() => figure({ id: 'f', ...LOOK, pose: 'cartwheel' }), SceneError);
  assert.throws(() => figure({ id: 'f', ...LOOK, pose: { armR: { hand: [9, 0] } } }), SceneError);
  assert.throws(() => figure({ id: 'f', ...LOOK, build: { neck: 4 } as never }), SceneError);
  assert.throws(() => figure({ id: 'f', ...LOOK, build: { head: -3 } }), SceneError);
});

test('POSES: every named pose stands both ways and keeps its hands and feet on the limbs', () => {
  for (const name of Object.keys(POSES)) {
    for (const view of ['right', 'left', 'front'] as const) {
      const f = make({ view, pose: name });
      const p = f.parts();
      for (const side of ['l', 'r'] as const) {
        assert.ok(dist(p.arms[side][2], p.hands[side].at) < 1e-9 && dist(p.legs[side][2], p.shoes[side].at) < 1e-9, `${name} ${view}: mittens and shoes at the ends of the limbs`);
      }
      assert.ok(p.shoes.l.at[1] <= -f.rig.build.shoe.ankle + 1e-6 && p.shoes.r.at[1] <= -f.rig.build.shoe.ankle + 1e-6, `${name} ${view}: no foot below the ground`);
      const legs = p.clamped.filter((c) => c.startsWith('leg'));
      assert.deepEqual(legs, [], `${name} ${view}: the legs reach the ground`);
    }
  }
  // A figure facing left is the one facing right, mirrored.
  const r = make({ view: 'right', pose: 'punch' }).parts();
  const l = make({ view: 'left', pose: 'punch' }).parts();
  assert.ok(Math.abs(r.hands.r.at[0] + l.hands.r.at[0]) < 1e-9 && Math.abs(r.hands.r.at[1] - l.hands.r.at[1]) < 1e-9);
});

// --- Moves ------------------------------------------------------------------------------------------------------------

test('pose: the hand goes past its pose and settles on it; moves of a figure follow each other in time', async () => {
  const f = make({ view: 'right' });
  const keys = pose(f, 'punch', { at: 0.5, dur: 0.5 });
  const end = f.parts().hands.r.at;
  const { at } = await worlds([f.node], keys, ['f-hand-r'], 2);
  const start: Vec2 = [at('f-hand-r', 0).x, at('f-hand-r', 0).y];
  const dir: Vec2 = [end[0] - start[0], end[1] - start[1]];
  const len = Math.hypot(dir[0], dir[1]);
  let most = 0;
  for (let fr = 30; fr <= 60; fr++) {
    const w = at('f-hand-r', fr);
    most = Math.max(most, ((w.x - start[0]) * dir[0] + (w.y - start[1]) * dir[1]) / len);
  }
  assert.ok(most > len + 2, `the fist goes past its place: ${most.toFixed(1)} of ${len.toFixed(1)}`);
  const last = at('f-hand-r', 90);
  assert.ok(dist([last.x, last.y], end) < 0.5, 'and settles on it');
  assert.throws(() => pose(f, 'point', { at: 0.8 }), SceneError, 'a move that starts before the last one ends');
  assert.throws(() => pose(f, 'nap', { at: 2 }), SceneError);
  assert.throws(() => pose({} as Figure, 'point', { at: 2 }), SceneError);
});

test('pose: from its turnaround the travel eases in at any overshoot, so a leg starts without a jolt, and the body still backs away first', async () => {
  // A crouch from a stand: the knees, near straight in the stand, swing out far for a small drop of the pelvis.
  const crouch: PoseSpec = { hips: [0.06, 0.1], lean: -9, head: -4, armL: { hand: [0.78, 0.18], mitten: 'open' }, armR: { hand: [0.58, 0.6], mitten: 'fist', bend: -1 }, legs: { foot: [0.12, 0] } };
  for (const [anticipation, dur] of [[0.05, 0.6], [0, 0.45]] as const) {
    for (const overshoot of [0, 0.05, 0.1, 0.15, 0.2]) {
      const f = figure({ id: 'f', ...LOOK, view: 'front', at: [0, 300], scale: 0.86 });
      const start = f.parts().hands.l.at;
      const keys = pose(f, crouch, { at: 0.5, dur, anticipation, overshoot });
      const end = f.parts().hands.l.at;
      const { c, at } = await worlds([f.node], keys, ['f-hand-l'], 1.5);
      const { report } = reviewMotion(c, await bakeShot(c));
      const jolts = report.findings.filter((x) => x.kind === 'abrupt-start' || x.kind === 'abrupt-stop' || x.kind === 'jump');
      assert.deepEqual(jolts.map((x) => `${x.kind} ${x.subject}.${x.channel}`), [], `anticipation ${anticipation}, overshoot ${overshoot}`);
      if (anticipation === 0) continue;
      // The hand backs away from where it goes before it goes: at least half of the anticipation, and visibly.
      const s0 = at('f-hand-l', 30);
      const dir: Vec2 = [(end[0] - start[0]) * 0.86, (end[1] - start[1]) * 0.86];
      const len = Math.hypot(dir[0], dir[1]);
      let back = 0;
      for (let fr = 30; fr <= 30 + Math.ceil(0.24 * dur * FPS); fr++) {
        const w = at('f-hand-l', fr);
        back = Math.max(back, -((w.x - s0.x) * dir[0] + (w.y - s0.y) * dir[1]) / len);
      }
      assert.ok(back >= Math.max(2, 0.5 * anticipation * len), `overshoot ${overshoot}: the hand backs away ${back.toFixed(1)} px of a travel of ${len.toFixed(0)} px`);
    }
  }
});

test('pose and grip: an elbow that changes the side it bends to opens to straight on the way, so the forearm never flips', async () => {
  // From hanging to above the shoulder near full reach, back down, and up to a grip, each time bending the other way.
  for (const view of ['front', 'right'] as const) {
    const f = make({ view });
    const b0 = view === 'front' ? -1 : 1; // the side the standing pose bends the elbow to
    const keys = [
      ...pose(f, { armR: { hand: [0.62, -0.35], mitten: 'wave', bend: -b0 as 1 | -1, turn: 0 } }, { at: 0.2, dur: 0.5 }),
      ...pose(f, { armR: { hand: [0.5, 0.12], mitten: 'fist', bend: b0 as 1 | -1, turn: 0 } }, { at: 1, dur: 0.5 }),
      ...grip(f, { at: 1.8, dur: 1, hand: 'r', on: view === 'front' ? [200, -520] : [120, -540], bend: -b0 as 1 | -1 }),
    ];
    const { at } = await worlds([f.node], keys, ['f-hand-r'], 3);
    let worst = 0;
    let where = 0;
    for (let fr = 1; fr <= 3 * FPS; fr++) {
      let d = at('f-hand-r', fr).rot - at('f-hand-r', fr - 1).rot;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      if (Math.abs(d) > worst) [worst, where] = [Math.abs(d), fr];
    }
    // A swing of half a turn in half a second peaks near 25 degrees a frame; an elbow that leapt across flipped 80 to 130.
    assert.ok(worst < 30 * DEG, `${view}: the hand turns at most ${(worst / DEG).toFixed(1)} degrees a frame (frame ${where})`);
    assert.equal(f.state.hands.r.bend, -b0, `${view}: the elbow ends bending the other way`);
  }
});

test('grip: the middle of the hand stays on a moving point within half a pixel, the arm worked out at every frame', async () => {
  const f = make({ view: 'right', at: [120, 200], scale: 1 });
  const on = (s: number): Vec2 => [70 + 40 * Math.sin(2 * s), -300 + 30 * s];
  const keys = grip(f, { at: 0.5, dur: 2.5, hand: 'r', on });
  const hold = f.rig.hold!('grip');
  assert.ok(hold > mittenHold('grip', f.rig.build.hand), 'a glove holds further out than a mitten of its size');
  const { at } = await worlds([f.node], keys, ['f-hand-r', 'f-arm-r'], 3.5);
  let worst = 0;
  // From the end of the reach to the end of the grip.
  for (let fr = Math.ceil((0.5 + 0.35) * FPS); fr <= 3 * FPS; fr++) {
    const w = at('f-hand-r', fr);
    const p = on(fr / FPS - 0.5);
    const mid: Vec2 = [w.x + hold * Math.cos(w.rot), w.y + hold * Math.sin(w.rot)];
    worst = Math.max(worst, dist(mid, [120 + p[0], 200 + p[1]]));
  }
  assert.ok(worst < 0.5, `the hand is on its point within ${worst.toFixed(3)} px`);
  assert.equal(f.state.hands.r.mitten, 'grip', 'the hand closed');
  // Both hands, and the refusals.
  const g = make({ view: 'front' });
  const both = grip(g, { at: 0, dur: 1, hand: 'both', on: { l: [-60, -420], r: [60, -420] } });
  assert.ok(both.some((k) => (k as { target: string }).target === 'f-hand-l') && both.some((k) => (k as { target: string }).target === 'f-hand-r'));
  assert.throws(() => grip(make(), { at: 0, dur: 1, hand: 'both', on: [0, 0] }), SceneError);
  assert.throws(() => grip(make(), { at: 0, dur: 1, hand: 'r', on: { l: [0, 0], r: [0, 0] } }), SceneError);
  assert.throws(() => grip(make(), { at: 0, dur: 1, hand: 'x' as never, on: [0, 0] }), SceneError);
});

test('grip: a point out of reach is reached for, the arm straight toward it', () => {
  const f = make({ view: 'right' });
  grip(f, { at: 0, dur: 1, hand: 'r', on: [900, -300] });
  const p = f.parts();
  assert.ok(p.clamped.includes('arm-r'));
  const [s, e, h] = p.arms.r;
  const cross = (e[0] - s[0]) * (h[1] - s[1]) - (e[1] - s[1]) * (h[0] - s[0]);
  assert.ok(Math.abs(cross) < 1e-6, 'shoulder, elbow and wrist on one line');
});

test('walk: a planted foot stays within a pixel of its place, the body ends where it was sent, and the review sees no slide', async () => {
  const f = make({ view: 'right', at: [-400, 300], scale: 0.9 });
  const keys = walk(f, { at: 0.5, to: 700 });
  assert.equal(f.state.place[0], 700, 'the body stops at `to`');
  assert.ok(Math.abs(f.state.feet.l.at[0] - f.state.feet.r.at[0]) < 40, 'the feet come together at the end');
  const { c, at } = await worlds([f.node], keys, ['f-shoe-l', 'f-shoe-r'], 6);
  let windows = 0;
  for (const k of keys as (Key & { target: string; at: number; planted?: [number, number][] })[]) {
    if (!k.planted) continue;
    for (const [a, b] of k.planted) {
      windows++;
      const f0 = Math.ceil((k.at + a) * FPS - 1e-6);
      const f1 = Math.floor((k.at + b) * FPS + 1e-6);
      const w0 = at(k.target, f0);
      let worst = 0;
      for (let fr = f0; fr <= f1; fr++) {
        const w = at(k.target, fr);
        worst = Math.max(worst, Math.hypot(w.x - w0.x, w.y - w0.y));
      }
      assert.ok(worst <= 1, `${k.target} drifts ${worst.toFixed(3)} px while planted from frame ${f0} to ${f1}`);
    }
  }
  assert.ok(windows >= 8, `both shoes are planted between their steps (${windows} windows)`);
  const { report } = reviewMotion(c, await bakeShot(c));
  assert.deepEqual(report.findings.filter((x) => x.kind === 'slide' || x.kind === 'mechanical' || x.kind === 'jump'), []);
});

test('walk: it refuses a figure seen from the front, a walk to where it stands, and a move into its walk', () => {
  assert.throws(() => walk(make({ view: 'front' }), { at: 0, to: 300 }), SceneError);
  assert.throws(() => walk(make(), { at: 0, to: 0 }), SceneError);
  const f = make();
  walk(f, { at: 0, to: 300 });
  assert.throws(() => pose(f, 'point', { at: 0.5 }), SceneError);
  assert.doesNotThrow(() => pose(f, 'point', { at: f.until }));
});

test('the motion review reports a slide: a node planted on the ground that moves', async () => {
  const k = drive('foot', { at: 0, dur: 2, by: (t) => ({ at: [t < 1 ? 0 : 30 * (t - 1), 0] }) });
  const planted = { ...k, planted: [[0, 2]] } as Key;
  const node = circle({ id: 'foot', r: 20, fill: 'accent.coral' });
  const c = compileShot(scene([node], [planted], 3));
  const { report } = reviewMotion(c, await bakeShot(c));
  const slide = report.findings.find((x) => x.kind === 'slide');
  assert.ok(slide && slide.subject === 'foot' && slide.value > 25, 'the slide is found, with how far it went');
  const still = compileShot(scene([node], [{ ...drive('foot', { at: 0, dur: 2, by: () => ({ at: [5, 0] }) }), planted: [[0, 2]] } as Key], 3));
  assert.deepEqual(reviewMotion(still, await bakeShot(still)).report.findings.filter((x) => x.kind === 'slide'), []);
});
