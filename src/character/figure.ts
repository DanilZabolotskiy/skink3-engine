// A figure: a character built from parts (a torso with a head on it, two arms,
// two hands, two legs, two shoes) as one group with named parts, and the
// moves that animate it (pose, walk, grip). A move is planned on the figure and
// turned into drive keys of its parts, sampled at every frame, so the compiler
// sees nothing but groups, shapes, strokes and drives.

import type { Vec2 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { lightVector, type LightFrom } from '../look/light.ts';
import type { ColorRef } from '../look/palette.ts';
import { drive, type DriveKey, type Key } from '../motion/intents.ts';
import { checkKeys, circle, fail, group, num, region, stroke, vec } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { BUILD, makeRig, solve, SIDES, VIEWS, type Build, type Parts, type Rig, type RigState, type Side, type View } from './body.ts';
import type { HandPose } from './hands.ts';
import { figureFlesh } from './figure-flesh.ts';
import { shoe } from './feet.ts';
import { hairOf, HAIR_LOOK_KEYS, type Hair, type HairLook } from './hair.ts';
import { HAND_KINDS, handHold, handParts, handPlaced, liesUnder, type HandKind, type HandParts } from './glove.ts';
import type { Ink } from './limb.ts';
import { between, poseProgress, poseSpec, poseState, type PoseSpec } from './poses.ts';
import { FLESH_MAX, type Flesh } from './profile.ts';
import { promise } from './stable.ts';

/** The ids of the parts of a figure `id`. */
export interface FigureIds {
  /** The figure: the outer group, the scene's to place, scale, pop or move. */
  readonly figure: string;
  /** The body: the group a walk moves; what the figure holds lies in it. */
  readonly body: string;
  /** The torso group, its pivot at the pelvis, and the shape of the torso in it. */
  readonly torso: string;
  readonly chest: string;
  /** The head: a group on the torso, at the centre of the head, where a face mounts. */
  readonly head: string;
  readonly arm: { readonly l: string; readonly r: string };
  /** The hand: a glove's drawing over the forearm (a group), a mitten's palm. */
  readonly hand: { readonly l: string; readonly r: string };
  /** What of the hand lies over what it holds: a glove's parts in front (the group `-over`), a mitten's thumb. */
  readonly thumb: { readonly l: string; readonly r: string };
  /** Every node of each hand that moves with it: a glove's drawings under and over the forearm and its parts in front. */
  readonly hands: { readonly l: readonly string[]; readonly r: readonly string[] };
  readonly leg: { readonly l: string; readonly r: string };
  readonly shoe: { readonly l: string; readonly r: string };
  /**
   * The silhouettes, each a group outlined as one: `far` (from the side: the far arm and leg), `trunk` (the legs in
   * front of it, the torso and the head) and `near` (each arm in front of the body: from the side only `near.r`).
   */
  readonly far: string;
  readonly trunk: string;
  readonly near: { readonly l: string; readonly r: string };
}

export function figureIds(id: string, hands: HandKind = 'glove'): FigureIds {
  const pair = (part: string): { l: string; r: string } => ({ l: `${id}-${part}-l`, r: `${id}-${part}-r` });
  const placed = { l: handPlaced(hands, `${id}-hand-l`), r: handPlaced(hands, `${id}-hand-r`) };
  return {
    figure: id,
    body: `${id}-body`,
    torso: `${id}-torso`,
    chest: `${id}-chest`,
    head: `${id}-head`,
    arm: pair('arm'),
    hand: pair('hand'),
    thumb: { l: placed.l[placed.l.length - 1]!, r: placed.r[placed.r.length - 1]! },
    hands: placed,
    leg: pair('leg'),
    shoe: pair('shoe'),
    far: `${id}-far`,
    trunk: `${id}-trunk`,
    near: pair('near'),
  };
}

/** A figure: its group, the ids of its parts, its rig, and the plan of its moves. */
export interface Figure {
  readonly id: string;
  /** The figure's group: list it in a layer. */
  readonly node: GroupNode;
  readonly ids: FigureIds;
  readonly rig: Rig;
  /** The state of the rig at the end of the moves planned so far, and when they end (seconds). */
  readonly state: RigState;
  readonly until: number;
  /** The muscle and fat it carries at the end of the moves planned so far (its build's, then what buildTo() gave it). */
  readonly flesh: Flesh;
  /** The places of the parts at the end of the moves planned so far. */
  parts(): Parts;
  /** Its hair, when it has one: the ids of its masses and its locks. */
  readonly hair: Hair | null;
}

/** A move of a figure: from one moment to another, a state of the rig at every moment between. */
export interface Move {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  state(t: number): RigState;
  /** The flesh at every moment of a move that changes it (buildTo); left out, the flesh stays as it is. */
  flesh?(t: number): Flesh;
  /** The breath at every moment: a share the chest is larger by (a person; a figure does not breathe). */
  breath?(t: number): number;
  /** Windows of shot seconds in which a foot stands on the ground and must not slide. */
  readonly planted?: { readonly l: readonly (readonly [number, number])[]; readonly r: readonly (readonly [number, number])[] };
}

/** A drive key of a node that stands on the ground in some windows: seconds from the start of the key. The motion review reports a slide in one. */
export interface PlantedKey extends DriveKey {
  readonly planted: readonly (readonly [number, number])[];
}

interface Plan {
  state: RigState;
  until: number;
  flesh: Flesh;
  /** The changes of flesh planned so far: their spans and the flesh at each moment of them. */
  changes: { from: number; to: number; flesh: (t: number) => Flesh }[];
  /** The last rotation given to each turned part, to keep its turns continuous. */
  rotations: Map<string, number>;
  hands: { l: HandParts; r: HandParts };
  /** When each hand is free to change its pose again: the frame after its last change. */
  handFree: { l: number; r: number };
  /** The way to the light, which decides whether a hand lies under the end of its forearm. */
  light: Vec2;
  /** The hair behind the body: the groups that carry it as the torso and the head are carried, or null. */
  behind: { torso: string; head: string } | null;
  /** The ids of the lines muscle draws on the chest, or none. */
  lines: string[];
}

const plans = new WeakMap<Figure, Plan>();

/** Characters on the figure's rig that turn its moves into keys their own way (person()). */
const movers = new WeakMap<Figure, (where: string, move: Move) => Key[]>();

/** Moves of `fig` (pose, walk, grip, buildTo) are turned into keys by `mover`: for a character that shares the figure's rig. */
export function moveWith(fig: Figure, mover: (where: string, move: Move) => Key[]): void {
  movers.set(fig, mover);
}

/** The flesh at moment t of a character with these changes of flesh, from `start`. */
export function fleshAt(start: Flesh, changes: readonly { from: number; to: number; flesh: (t: number) => Flesh }[], t: number): Flesh {
  let now = start;
  for (const c of changes) {
    if (t < c.from) break;
    now = c.flesh(Math.min(t, c.to));
  }
  return now;
}

/** Checks the muscle and fat of a build or of a change of flesh. */
export function checkFlesh(where: string, f: { muscle?: number; fat?: number }): void {
  if (f.muscle !== undefined) num(where, 'muscle', f.muscle, 0, FLESH_MAX);
  if (f.fat !== undefined) num(where, 'fat', f.fat, 0, FLESH_MAX);
}

/** The seconds a pose move takes when its key gives none. */
export const POSE_DUR = 0.6;

/**
 * A figure: a character built from parts, as one group `id` with named parts
 * (FigureIds): a torso on the pelvis with a head on it, arms and legs as limbs
 * (each one outline swept at fixed widths along the curve through its joints,
 * so a bent elbow has no seam and no part swims), hands and shoes; its build's
 * `muscle` and `fat` (0 to 1.5) swell them, and buildTo() changes them. `at` is the place
 * on the ground under it. `view`: 'front', or a side view facing 'right' or
 * 'left'. `face`: nodes mounted on the head (its space: the centre of the head,
 * radius build.head). `held`: what the figure holds, drawn over its palms and
 * under its thumbs, in the space of its body (the ground under the pelvis). The
 * colours: `skin` (head, arms, hands), `shirt`, `pants`, `shoes`; `ink` its
 * outline; `line` the lines inside it (the creases of its gloves, the lines of
 * muscle). `hands`: 'glove' (three fingers and a thumb, the default) or
 * 'mitten'. `light`: where the shot's light comes from, if not 'top-left' (a
 * hand that points toward it is drawn under the end of its forearm). `hair`: a head of hair (HairLook: style, color, volume, parting, spring, breeze, seed), mounted on the head
 * and behind it as hair() describes, its locks swinging as the head moves. `pose`: where it starts (a name of POSES or a PoseSpec). Animate it
 * with pose(), walk() and grip(), in order of time.
 *
 *   const hero = figure({ id: 'hero', at: [0, 300], view: 'right', skin: 'light.cream', shirt: 'accent.amber', pants: 'dark.indigo', shoes: 'light.cream' });
 */
export function figure(o: {
  id: string;
  at?: Vec2;
  scale?: number;
  depth?: number;
  view?: View;
  build?: Partial<Build>;
  skin: ColorRef;
  shirt: ColorRef;
  pants: ColorRef;
  shoes: ColorRef;
  ink?: Ink;
  line?: ColorRef;
  pose?: string | PoseSpec;
  face?: SceneNode | readonly SceneNode[];
  hair?: HairLook;
  held?: readonly SceneNode[];
  lit?: boolean;
  hands?: HandKind;
  light?: LightFrom | number;
}): Figure {
  const where = `figure("${o?.id}")`;
  checkKeys(where, o, ['id', 'at', 'scale', 'depth', 'view', 'build', 'skin', 'shirt', 'pants', 'shoes', 'ink', 'line', 'pose', 'face', 'hair', 'held', 'lit', 'hands', 'light']);
  const kind = o.hands ?? 'glove';
  if (!HAND_KINDS.includes(kind)) fail(where, `hands must be one of ${HAND_KINDS.join(', ')}, got ${JSON.stringify(kind)}`);
  let light: Vec2;
  try {
    light = lightVector({ from: o.light ?? 'top-left' });
  } catch (e) {
    fail(where, (e as Error).message);
  }
  const view = o.view ?? 'front';
  if (!VIEWS.includes(view)) fail(where, `view must be one of ${VIEWS.join(', ')}, got ${JSON.stringify(view)}`);
  if (o.build !== undefined) checkKeys(`${where} build`, o.build, Object.keys(BUILD));
  const build: Build = { ...BUILD, ...o.build };
  num(where, 'build.head', build.head, 1, 4000);
  num(where, 'build.hand', build.hand, 1, 4000);
  for (const [name, part] of Object.entries({ torso: build.torso, arm: build.arm, leg: build.leg, shoe: build.shoe })) {
    for (const [k, v] of Object.entries(part)) num(where, `build.${name}.${k}`, v, 0, 4000);
  }
  checkFlesh(`${where} build`, build);
  const flesh: Flesh = { muscle: build.muscle, fat: build.fat };
  const ink: Ink = o.ink ?? true;
  const lit = o.lit ?? true;
  const meat = figureFlesh(build, view);
  const wrist0 = meat.wrist(flesh);
  const rig: Rig = { ...makeRig(build, view), hold: (pose) => handHold(kind, pose, build.hand, wrist0) };
  const ids = figureIds(o.id, kind);
  const state = poseState(rig, poseSpec(where, rig, o.pose ?? 'stand'), [0, 0], flesh);
  const p = solve(rig, state);
  const face = o.face === undefined ? [] : Array.isArray(o.face) ? (o.face as SceneNode[]) : [o.face as SceneNode];
  // The hair: its front over the head and the face; its back behind the whole body, in groups carried as the torso and
  // the head are, so it hangs behind the shoulders and turns with the head.
  if (o.hair !== undefined && o.hair !== null && typeof o.hair === 'object') checkKeys(`${where} hair`, o.hair, HAIR_LOOK_KEYS);
  const hair = o.hair === undefined ? null : hairOf(where, `${o.id}-hair`, build.head, view, ink, lit, o.hair, { ...(o.scale === undefined ? {} : { scale: o.scale }), face });
  const head = group({
    id: ids.head,
    at: rig.neck,
    rotation: p.head,
    children: [circle({ id: `${ids.head}-ball`, r: build.head, fill: o.skin, lit }), ...face, ...(hair?.front ? [hair.front] : [])],
  });
  const behind = hair?.back ? { torso: `${ids.torso}-behind`, head: `${ids.head}-behind` } : null;
  const back: SceneNode[] =
    hair?.back && behind
      ? [group({ id: behind.torso, at: p.torso.at, rotation: p.torso.rotation, children: [group({ id: behind.head, at: rig.neck, rotation: p.head, children: [hair.back] })] })]
      : [];
  // The lines muscle draws on the chest, in the colour of the ink; they show as it gains muscle.
  const lineColor = o.line ?? (typeof ink === 'object' ? ink.color : undefined);
  const drawn = meat.lines(flesh);
  const lineIds = lineColor === undefined ? [] : drawn.paths.map((_, i) => `${ids.chest}-line-${i + 1}`);
  const lineWidth = Math.max(1.5, 0.05 * build.head);
  const chestLines = lineIds.map((id, i) => stroke({ id, points: drawn.paths[i]!, color: lineColor!, width: lineWidth, ink: false, opacity: drawn.opacity, smooth: 1 }));
  const torso = group({
    id: ids.torso,
    at: p.torso.at,
    rotation: p.torso.rotation,
    // From the side the torso is narrower: its depth, not its width.
    children: [region({ id: ids.chest, points: meat.torso(flesh), fill: o.shirt, lit, smooth: 1 }), ...chestLines, head],
  });
  const hands = {} as { l: HandParts; r: HandParts };
  const arms = {} as Record<Side, SceneNode>;
  const legs = {} as Record<Side, SceneNode[]>;
  for (const side of SIDES) {
    // A mitten's thumb in front of the body is outlined by itself, over what the hand holds; the far one is in the
    // silhouette behind. A glove's parts in front are each outlined by themselves.
    hands[side] = handParts({
      kind,
      id: ids.hand[side],
      size: build.hand,
      wrist: wrist0,
      color: o.skin,
      ...(lineColor === undefined ? {} : { line: lineColor }),
      lineWidth,
      ink,
      thumbInk: view === 'front' || side === 'r',
      pose: state.hands[side].mitten,
      side: rig.thumb[side],
      at: p.hands[side].at,
      rotation: p.hands[side].rotation,
      lit,
      under: liesUnder(p.hands[side].rotation, light, false),
    });
    arms[side] = region({ id: ids.arm[side], points: meat.arm(p.arms[side], flesh), fill: o.skin, lit, smooth: 1 });
    const length = view === 'front' ? build.shoe.length * 0.72 : build.shoe.length;
    legs[side] = [
      region({ id: ids.leg[side], points: meat.leg(p.legs[side], flesh), fill: o.pants, lit, smooth: 1 }),
      shoe({ id: ids.shoe[side], length, height: build.shoe.height, ankle: build.shoe.ankle, color: o.shoes, toe: rig.toe[side], at: p.shoes[side].at, rotation: p.shoes[side].rotation, lit }),
    ];
  }
  const held = o.held ?? [];
  // The figure is drawn as silhouettes, back to front, each outlined as one: from the side the far arm and leg, then
  // the near leg with the torso and the head, then the near arm; from the front the legs with the torso, then each arm.
  // What the hand holds lies over the palm and under what of the hand lies in front.
  const silhouette = (sid: string, members: SceneNode[]): GroupNode => group({ id: sid, ...(ink === false ? {} : { ink }), children: members });
  const arm = (s: Side): SceneNode[] => [...hands[s].under, arms[s], ...hands[s].base];
  const children: SceneNode[] =
    view === 'front'
      ? [...back, silhouette(ids.trunk, [...legs.l, ...legs.r, torso]), silhouette(ids.near.l, arm('l')), silhouette(ids.near.r, arm('r')), ...held, ...hands.l.over, ...hands.r.over]
      : [
          silhouette(ids.far, [...arm('l'), ...hands.l.over, ...legs.l]),
          ...back,
          silhouette(ids.trunk, [...legs.r, torso]),
          silhouette(ids.near.r, arm('r')),
          ...held,
          ...hands.r.over,
        ];
  const body = group({ id: ids.body, children });
  const node = group({
    id: o.id,
    ...(o.at === undefined ? {} : { at: vec(where, 'at', o.at) }),
    ...(o.scale === undefined ? {} : { scale: o.scale }),
    ...(o.depth === undefined ? {} : { depth: o.depth }),
    children: [body],
  });
  const rotations = new Map<string, number>([
    [ids.torso, p.torso.rotation],
    [ids.head, p.head],
    ...(behind ? ([[behind.torso, p.torso.rotation], [behind.head, p.head]] as [string, number][]) : []),
    ...SIDES.flatMap((s) => [...hands[s].placed.map((id) => [id, p.hands[s].rotation]), [ids.shoe[s], p.shoes[s].rotation]] as [string, number][]),
  ]);
  const plan: Plan = { state, until: -Infinity, flesh, changes: [], rotations, hands, handFree: { l: -Infinity, r: -Infinity }, light, behind, lines: lineIds };
  const fig: Figure = {
    id: o.id,
    node,
    ids,
    rig,
    get state() {
      return plan.state;
    },
    get until() {
      return plan.until;
    },
    get flesh() {
      return plan.flesh;
    },
    parts: () => solve(rig, plan.state, plan.flesh),
    hair,
  };
  plans.set(fig, plan);
  // What it promises about its geometry: rigid hands and shoes, limbs and a torso at the widths of its flesh, and
  // joints that hold (the review: checkRig).
  promise(node, {
    id: o.id,
    rigid: SIDES.flatMap((s) => [...hands[s].rigid, ids.shoe[s]]),
    swept: meat.swept(ids),
    joints: SIDES.flatMap((s) => [
      { name: `shoulder-${s}`, a: { node: ids.arm[s], station: 0, across: 0.5 }, b: { node: ids.chest, station: meat.shoulders.station, across: meat.shoulders.across[s] } },
      ...hands[s].wrists.map((w, i) => ({ name: i === 0 ? `wrist-${s}` : `wrist-${s}-${i + 1}`, a: { node: ids.arm[s], station: meat.stations - 1, across: 0.5 }, b: { node: w } })),
      { name: `hip-${s}`, a: { node: ids.leg[s], station: 0, across: 0.5 }, b: { node: ids.torso, local: rig.hip[s], turn: false } },
      { name: `ankle-${s}`, a: { node: ids.leg[s], station: meat.stations - 1, across: 0.5 }, b: { node: ids.shoe[s] } },
    ]),
    flesh: (t) => fleshAt(flesh, plan.changes, t),
    get changes() {
      return plan.changes.map((c) => [c.from, c.to] as const);
    },
  });
  return fig;
}

/** The plan of a figure made with figure(). */
function planOf(where: string, fig: Figure): Plan {
  const plan = fig && typeof fig === 'object' ? plans.get(fig) : undefined;
  if (!plan) fail(where, 'the first argument is a figure made with figure()');
  return plan;
}

/**
 * The keys of a hand over the frames of a move from frame f0: it swaps its drawing for the next pose on the frame the
 * state changes it, and lies under or over the end of its forearm as it turns toward the light or away from it.
 */
export function handKeys(hand: HandParts, free: { l: number; r: number }, side: Side, from: HandPose, poses: readonly HandPose[], rotations: readonly number[], f0: number, light: Vec2): Key[] {
  const keys: Key[] = [];
  let pose = from;
  poses.forEach((next, i) => {
    if (next === pose) return;
    pose = next;
    const when = Math.max((f0 + i) / FPS, free[side]);
    keys.push(...hand.to(next, when));
    free[side] = when + 1 / FPS;
  });
  rotations.forEach((r, i) => keys.push(...hand.lay(liesUnder(r, light, hand.lies === 'under'), (f0 + i) / FPS)));
  return keys;
}

/** Brings an angle next to another by whole turns, so that a turn never jumps by 360 degrees. */
const near = (deg: number, to: number): number => deg - 360 * Math.round((deg - to) / 360);

const same = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);

/**
 * Plan a move on a figure: the drive keys of its parts, a sample at every frame
 * from the first frame at or after `from` to the first at or after `to`, and
 * the swap keys of its hands where their pose changes. Moves of a figure
 * follow each other in time.
 */
export function addMove(where: string, fig: Figure, move: Move): Key[] {
  const mover = fig && typeof fig === 'object' ? movers.get(fig) : undefined;
  if (mover) return mover(where, move);
  const plan = planOf(where, fig);
  if (!(move.to > move.from)) fail(where, `the move must last: from ${move.from} s to ${move.to} s`);
  if (move.from < plan.until - 1e-9) {
    fail(where, `the figure "${fig.id}" is still in its previous move until ${plan.until.toFixed(3)} s; give its moves in order of time, each from where the last ends`);
  }
  const rig = fig.rig;
  const ids = fig.ids;
  const f0 = Math.ceil(move.from * FPS - 1e-6);
  const f1 = Math.max(f0 + 1, Math.ceil(move.to * FPS - 1e-6));
  const states: RigState[] = [];
  for (let f = f0; f <= f1; f++) states.push(move.state(Math.min(move.to, Math.max(move.from, f / FPS))));
  const fleshes = states.map((_, i) => (move.flesh ? move.flesh(Math.min(move.to, Math.max(move.from, (f0 + i) / FPS))) : plan.flesh));
  const parts = states.map((s, i) => solve(rig, s, fleshes[i]));
  const meat = figureFlesh(rig.build, rig.view);
  const at = f0 / FPS;
  const dur = (f1 - f0) / FPS;
  const keys: Key[] = [];
  const flat = (pts: readonly Vec2[]): number[] => pts.flatMap((q) => [q[0], q[1]]);
  /** A drive of the place of a node, its turn, or its points, when any of them changes during the move. */
  const put = (id: string, ch: { at?: (q: Parts) => Vec2; rotation?: (q: Parts) => number; points?: (q: Parts, i: number) => readonly Vec2[] }, planted?: readonly (readonly [number, number])[]): void => {
    const samples: { at?: Vec2[]; rotation?: number[]; points?: Vec2[][] } = {};
    let moves = false;
    if (ch.at) {
      samples.at = parts.map(ch.at);
      moves ||= samples.at.some((q) => !same(q, samples.at![0]!));
    }
    if (ch.rotation) {
      let last = plan.rotations.get(id) ?? 0;
      samples.rotation = parts.map((q) => (last = near(ch.rotation!(q), last)));
      plan.rotations.set(id, last);
      moves ||= samples.rotation.some((r) => Math.abs(r - samples.rotation![0]!) > 1e-9);
    }
    if (ch.points) {
      samples.points = parts.map((q, i) => ch.points!(q, i).map((v) => [v[0], v[1]] as Vec2));
      moves ||= samples.points.some((q) => !same(flat(q), flat(samples.points![0]!)));
    }
    if (!moves) return;
    const key = drive(id, { at, dur, samples });
    if (planted && planted.length > 0) {
      const windows = planted.map(([a, b]) => [Math.max(0, a - at), Math.min(dur, b - at)] as const).filter(([a, b]) => b > a);
      keys.push(windows.length > 0 ? ({ ...key, planted: windows } as PlantedKey) : key);
    } else keys.push(key);
  };
  put(ids.body, { at: (q) => q.body });
  put(ids.torso, { at: (q) => q.torso.at, rotation: (q) => q.torso.rotation });
  put(ids.head, { rotation: (q) => q.head });
  if (plan.behind) {
    put(plan.behind.torso, { at: (q) => q.torso.at, rotation: (q) => q.torso.rotation });
    put(plan.behind.head, { rotation: (q) => q.head });
  }
  for (const side of SIDES) {
    put(ids.arm[side], { points: (q, i) => meat.arm(q.arms[side], fleshes[i]!) });
    put(ids.leg[side], { points: (q, i) => meat.leg(q.legs[side], fleshes[i]!) });
    for (const id of plan.hands[side].placed) put(id, { at: (q) => q.hands[side].at, rotation: (q) => q.hands[side].rotation });
    put(ids.shoe[side], { at: (q) => q.shoes[side].at, rotation: (q) => q.shoes[side].rotation }, move.planted?.[side]);
    keys.push(...handKeys(plan.hands[side], plan.handFree, side, plan.state.hands[side].mitten, states.map((s) => s.hands[side].mitten), parts.map((q) => q.hands[side].rotation), f0, plan.light));
  }
  put(ids.chest, { points: (_q, i) => meat.torso(fleshes[i]!) });
  if (plan.lines.length > 0 && move.flesh) {
    const drawn = fleshes.map((f) => meat.lines(f));
    plan.lines.forEach((id, k) => keys.push(drive(id, { at, dur, samples: { points: drawn.map((d) => d.paths[k]!.map((v) => [v[0], v[1]] as Vec2)), opacity: drawn.map((d) => d.opacity) } })));
  }
  if (move.flesh) {
    plan.changes.push({ from: move.from, to: move.to, flesh: move.flesh });
    plan.flesh = move.flesh(move.to);
  }
  plan.state = states[states.length - 1]!;
  plan.until = move.to;
  return keys;
}

/**
 * Move a figure into a pose: a name of POSES (stand, reach, overhead, punch,
 * point, sit, carry) or a PoseSpec, from wherever its last move left it, over
 * `dur` seconds, with an anticipation and an overshoot (shares of the move, as
 * in moveTo) and a settle. The hands swing round the shoulders on arcs, the
 * feet step to their new places, and the hands change their pose half-way.
 *
 *   pose(hero, 'point', { at: 2 })
 *   pose(hero, { armR: { hand: [0.9, -0.3], mitten: 'open' } }, { at: 3, dur: 0.4 })
 */
export function pose(fig: Figure, to: string | PoseSpec, opts: { at: number; dur?: number; anticipation?: number; overshoot?: number }): Key[] {
  const where = `pose("${fig?.id}")`;
  if (!fig || typeof fig !== 'object' || (!plans.has(fig) && !movers.has(fig))) fail(where, 'the first argument is a figure made with figure() or person()');
  checkKeys(where, opts, ['at', 'dur', 'anticipation', 'overshoot']);
  const from = num(where, 'at', opts.at, -600, 3600);
  const dur = num(where, 'dur', opts.dur ?? POSE_DUR, 0.05, 60);
  const anticipation = num(where, 'anticipation', opts.anticipation ?? 0.05, 0, 0.5);
  const overshoot = num(where, 'overshoot', opts.overshoot ?? 0.08, 0, 0.5);
  const a = fig.state;
  const b = poseState(fig.rig, poseSpec(where, fig.rig, to), a.place, fig.flesh);
  return addMove(where, fig, {
    name: 'pose',
    from,
    to: from + dur,
    state: (t) => {
      const u = poseProgress((t - from) / dur, anticipation, overshoot);
      return between(fig.rig, a, b, u.body, u.feet, fig.flesh);
    },
  });
}
