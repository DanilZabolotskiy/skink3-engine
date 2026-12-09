// A person: a cartoon human of a body type (physique.ts), drawn as a mascot figure is, from parts that never swim. Its
// torso, neck, arms and legs, and the clothes over them, are outlines swept at fixed widths along smooth curves through
// their joints (profile.ts): an elbow bends as a drawn arm does, and a sleeve or a trouser leg is the same profile a
// little wider, on the same curve. Its head (a skull with its jaw, ears, a nose, a beard, a face and hair), its hands,
// its shoes and a skirt are rigid: carried, turned, and changed only by a swap. It takes the figure's moves (pose,
// walk, grip, buildTo) and its own: idle() and viewTo().

import { DEG, type Vec2 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { lightVector, type LightFrom } from '../look/light.ts';
import type { ColorRef } from '../look/palette.ts';
import { drive, type Key } from '../motion/intents.ts';
import { hide, show } from '../motion/swap.ts';
import { checkKeys, fail, group, num, region, stroke, vec } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { humanArm, humanArmSide, humanLegFront, humanLegSide, humanTorsoFront, humanTorsoSide, HUMAN_NECK } from './anatomy.ts';
import { shoulderAt, solve, SIDES, VIEWS, type Build, type Rig, type RigState, type Side, type View } from './body.ts';
import type { Face } from './face.ts';
import { shoe } from './feet.ts';
import { addMove, checkFlesh, figureIds, fleshAt, handKeys, moveWith, type Figure, type FigureIds, type Move, type PlantedKey } from './figure.ts';
import { HAND_KINDS, handHold, handParts, liesUnder, type HandKind, type HandParts } from './glove.ts';
import type { Hair, HairLook } from './hair.ts';
import { reach } from './ik.ts';
import { blink } from './lids.ts';
import type { Ink } from './limb.ts';
import { personHead, type PersonFace } from './person-head.ts';
import { physique, type BodyType, type Jaw, type Physique } from './physique.ts';
import { poseSpec, poseState, type PoseSpec } from './poses.ts';
import { alongPath, chainPath, halfWidths, limbPath, shares, spinePath, subPath, sweep, sweptPoint, type Flesh, type Path, type ProfileSpec } from './profile.ts';
import { BEND_ROUND } from './figure-flesh.ts';
import { promise, type Joint, type SweptPart } from './stable.ts';

/** What a person can wear over its torso, and over its hips and legs. */
export const TOPS = ['none', 'tank', 'tshirt', 'jacket'] as const;
export type Top = (typeof TOPS)[number];
export const BOTTOMS = ['shorts', 'trousers', 'skirt'] as const;
export type Bottom = (typeof BOTTOMS)[number];

/** How much the torso lengthens at the top of a breath: a share of its length. */
export const BREATH = 0.014;

export interface PersonOptions {
  id: string;
  /** Its body (athletic). */
  type?: BodyType;
  /** How it is seen at the start (front), and every view it can turn to with viewTo() (that one only). */
  view?: View;
  views?: readonly View[];
  at?: Vec2;
  scale?: number;
  depth?: number;
  /** Its height, a factor of its type's (0.6 to 1.5); its muscle and fat, 0 to 1.5 (its type's); its jaw (its type's). */
  height?: number;
  muscle?: number;
  fat?: number;
  jaw?: Jaw;
  skin: ColorRef;
  /** What it wears: a top over the torso (none), a bottom over the hips and legs, and shoes. */
  top?: { kind: Top; color: ColorRef };
  bottom: { kind: Bottom; color: ColorRef };
  shoes: ColorRef;
  /** Its hair (hair()'s look), or none. */
  hair?: HairLook | null;
  beard?: ColorRef;
  /** Its face: face()'s colours and eyes (no id, size or place: the head gives them), or null for none. */
  face: PersonFace | null;
  /** The colour of the lines inside the body (the nose, the ears, the lines of muscle): the face's ink, or the ink's. */
  line?: ColorRef;
  pose?: string | PoseSpec;
  /** What it holds: drawn over its palms and under what of its hands lies in front (a grip's fingers, a thumb). */
  held?: SceneNode[];
  ink?: Ink;
  lit?: boolean;
  /** Seen far away: fewer points, dots for eyes, no nose, no lines in the ears and no lines of muscle, mittens. */
  far?: boolean;
  /** Its hands: 'glove' (three fingers and a thumb; the default) or 'mitten' (the default of a person seen far away). */
  hands?: HandKind;
  /** Where the shot's light comes from, if not 'top-left': a hand that points toward it is drawn under the end of its forearm. */
  light?: LightFrom | number;
}

/** The ids of a person's parts in one view. */
export interface PersonIds extends FigureIds {
  readonly neck: string;
  /** The head's twin behind the body, that carries the hair behind it. */
  readonly behind: string;
  readonly shirt: string | null;
  readonly sleeve: { readonly l: string; readonly r: string } | null;
  readonly hips: string | null;
  readonly legCover: { readonly l: string; readonly r: string } | null;
  readonly skirt: string | null;
}

/** A person: a figure on its own rig, with its type, its physique, the view it is in and its face. */
export interface Person extends Figure {
  readonly ids: PersonIds;
  readonly type: BodyType;
  readonly physique: Physique;
  /** The view it is in at the end of the moves planned so far. */
  readonly view: View;
  readonly views: readonly View[];
  /** The face of that view (null without one). */
  readonly face: Face | null;
  readonly faces: Readonly<Partial<Record<View, Face>>>;
  readonly far: boolean;
}

/** One sample of a node that a frame gives: its place and turn, or its points, and its opacity. */
interface Sample {
  at?: Vec2;
  rotation?: number;
  points?: Vec2[];
  opacity?: number;
}

/** The geometry of a body at one moment: the samples of its nodes. */
type Frame = Map<string, Sample>;

interface Halves {
  readonly a: number[];
  readonly b: number[];
}

const turnBy = (p: Vec2, deg: number): Vec2 => {
  const a = deg * DEG;
  return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
};
const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
const near = (deg: number, to: number): number => deg - 360 * Math.round((deg - to) / 360);
const smooth = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};
const plus = (h: Halves, d: number): Halves => ({ a: h.a.map((v) => v + d), b: h.b.map((v) => v + d) });
const plusEach = (h: Halves, d: readonly number[]): Halves => ({ a: h.a.map((v, i) => v + d[i]!), b: h.b.map((v, i) => v + d[i]!) });
const swapped = (h: Halves, yes: boolean): Halves => (yes ? { a: h.b, b: h.a } : h);
const sameNums = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
const flat = (pts: readonly Vec2[]): number[] => pts.flatMap((q) => [q[0], q[1]]);

/** The lines of muscle show from this much muscle, fully a little above it. */
const LINES_FROM = 0.4;
const LINES_FULL = 0.72;

/** One view of a person: its rig, its nodes, the geometry of a moment, and the plan of its moves. */
interface Body {
  readonly view: View;
  readonly rig: Rig;
  readonly ids: PersonIds;
  readonly node: GroupNode;
  readonly face: Face | null;
  readonly hair: Hair | null;
  readonly hands: { l: HandParts; r: HandParts };
  readonly rigid: string[];
  readonly swept: SweptPart[];
  readonly joints: Joint[];
  frame(st: RigState, flesh: Flesh, breath: number): Frame;
  state: RigState;
  until: number;
  last: Map<string, Sample>;
  handFree: { l: number; r: number };
}

interface Plan {
  bodies: Map<View, Body>;
  cur: Body;
  light: Vec2;
  until: number;
  flesh: Flesh;
  changes: { from: number; to: number; flesh: (t: number) => Flesh }[];
}

const plans = new WeakMap<Person, Plan>();

/** The look a person's bodies share. */
interface Look {
  readonly skin: ColorRef;
  readonly line: ColorRef;
  readonly top: { kind: Top; color: ColorRef };
  readonly bottom: { kind: Bottom; color: ColorRef };
  readonly shoes: ColorRef;
  readonly hair: HairLook | null;
  readonly beard: ColorRef | null;
  readonly face: PersonFace | null;
  readonly ink: Ink;
  readonly lit: boolean;
  readonly far: boolean;
  readonly held: SceneNode[];
  readonly hands: HandKind;
  readonly light: Vec2;
}

/**
 * A person: a cartoon human of a body type, from parts that never change shape.
 *
 *   const judge = person({ id: 'judge', type: 'elderly', skin: 'light.sand', face: { ink: 'deep.ink', white: 'light.snow' },
 *     top: { kind: 'jacket', color: 'mid.ocean' }, bottom: { kind: 'trousers', color: 'dark.slate' }, shoes: 'dark.night' });
 *   pose(judge, 'point', { at: 2 });
 *
 * It takes the moves of a figure (pose, walk, grip, buildTo), idle() and viewTo().
 */
export function person(o: PersonOptions): Person {
  const where = `person("${o?.id}")`;
  checkKeys(where, o, ['id', 'type', 'view', 'views', 'at', 'scale', 'depth', 'height', 'muscle', 'fat', 'jaw', 'skin', 'top', 'bottom', 'shoes', 'hair', 'beard', 'face', 'line', 'pose', 'held', 'ink', 'lit', 'far', 'hands', 'light']);
  if (typeof o.id !== 'string' || o.id.length === 0) fail(where, 'id must be a non-empty string');
  const view = o.view ?? 'front';
  if (!VIEWS.includes(view)) fail(where, `view must be one of ${VIEWS.join(', ')}, got ${JSON.stringify(view)}`);
  const views = o.views ?? [view];
  if (!Array.isArray(views) || views.length === 0 || views[0] !== view || views.some((v) => !VIEWS.includes(v)) || new Set(views).size !== views.length) {
    fail(where, `views lists the views it can turn to, each once, its view first: got ${JSON.stringify(views)}`);
  }
  if (o.face === undefined) fail(where, "a person needs its face's colours, face: { ink, white } (and eyes: 'oval' or another kind), or face: null");
  checkFlesh(where, o);
  const type = o.type ?? 'athletic';
  const ph = physique(where, type, { ...(o.height === undefined ? {} : { height: o.height }), ...(o.muscle === undefined ? {} : { muscle: o.muscle }), ...(o.fat === undefined ? {} : { fat: o.fat }), ...(o.jaw === undefined ? {} : { jaw: o.jaw }) });
  const top = o.top ?? { kind: 'none' as const, color: o.skin };
  checkKeys(`${where} top`, top, ['kind', 'color']);
  if (!TOPS.includes(top.kind)) fail(where, `top kind must be one of ${TOPS.join(', ')}, got ${JSON.stringify(top.kind)}`);
  if (o.bottom === undefined || o.bottom === null || typeof o.bottom !== 'object') fail(where, `bottom must be { kind: ${BOTTOMS.join(' | ')}, color }`);
  checkKeys(`${where} bottom`, o.bottom, ['kind', 'color']);
  if (!BOTTOMS.includes(o.bottom.kind)) fail(where, `bottom kind must be one of ${BOTTOMS.join(', ')}, got ${JSON.stringify(o.bottom.kind)}`);
  const ink: Ink = o.ink ?? true;
  const inkColor = typeof ink === 'object' ? ink.color : undefined;
  const line = o.line ?? o.face?.ink ?? inkColor;
  if (line === undefined) fail(where, 'give line, the colour of the lines inside the body, or a face or an ink with a colour');
  const hands = o.hands ?? (o.far ? 'mitten' : 'glove');
  if (!HAND_KINDS.includes(hands)) fail(where, `hands must be one of ${HAND_KINDS.join(', ')}, got ${JSON.stringify(hands)}`);
  let light: Vec2;
  try {
    light = lightVector({ from: o.light ?? 'top-left' });
  } catch (e) {
    fail(where, (e as Error).message);
  }
  const look: Look = {
    skin: o.skin,
    line,
    top,
    bottom: o.bottom,
    shoes: o.shoes,
    hair: o.hair ?? null,
    beard: o.beard ?? null,
    face: o.face,
    ink,
    lit: o.lit ?? true,
    far: o.far ?? false,
    held: o.held ?? [],
    hands,
    light,
  };
  const bodies = new Map<View, Body>();
  views.forEach((v, i) => bodies.set(v, makeBody(where, i === 0 ? o.id : `${o.id}-${v}`, ph, v, look, o.pose ?? 'stand', i === 0)));
  const first = bodies.get(view)!;
  const node = group({
    id: o.id,
    ...(o.at === undefined ? {} : { at: vec(where, 'at', o.at) }),
    ...(o.scale === undefined ? {} : { scale: num(where, 'scale', o.scale, 0.001, 1000) }),
    ...(o.depth === undefined ? {} : { depth: o.depth }),
    children: [...bodies.values()].map((b) => b.node),
  });
  const plan: Plan = { bodies, cur: first, until: -Infinity, flesh: ph.flesh, changes: [], light: look.light };
  const faces: Partial<Record<View, Face>> = {};
  for (const [v, b] of bodies) if (b.face) faces[v] = b.face;
  const p: Person = {
    id: o.id,
    node,
    type,
    physique: ph,
    views,
    far: look.far,
    faces,
    get ids() {
      return plan.cur.ids;
    },
    get rig() {
      return plan.cur.rig;
    },
    get state() {
      return plan.cur.state;
    },
    get until() {
      return plan.until;
    },
    get flesh() {
      return plan.flesh;
    },
    get view() {
      return plan.cur.view;
    },
    get face() {
      return plan.cur.face;
    },
    get hair() {
      return plan.cur.hair;
    },
    parts: () => solve(plan.cur.rig, plan.cur.state),
  };
  plans.set(p, plan);
  moveWith(p, (w, move) => {
    if (!(move.to > move.from)) fail(w, `the move must last: from ${move.from} s to ${move.to} s`);
    if (move.from < plan.until - 1e-9) fail(w, `the person "${o.id}" is still in its previous move until ${plan.until.toFixed(3)} s; give its moves in order of time, each from where the last ends`);
    return plays(plan, plan.cur, move);
  });
  const many = bodies.size > 1;
  promise(node, {
    id: o.id,
    rigid: [...bodies.values()].flatMap((b) => b.rigid),
    swept: [...bodies.values()].flatMap((b) => b.swept),
    joints: [...bodies.values()].flatMap((b) => (many ? b.joints.map((j) => ({ ...j, name: `${b.view} ${j.name}` })) : b.joints)),
    flesh: (t) => fleshAt(ph.flesh, plan.changes, t),
    get changes() {
      return plan.changes.map((c) => [c.from, c.to] as const);
    },
  });
  return p;
}

function planOf(where: string, p: Person): Plan {
  const plan = p && typeof p === 'object' ? plans.get(p) : undefined;
  if (!plan) fail(where, 'the first argument is a person made with person()');
  return plan;
}

/** Turns a move into the drive keys of one body of a person: a sample of every node that changes, at every frame. */
function plays(plan: Plan, b: Body, move: Move): Key[] {
  const f0 = Math.ceil(move.from * FPS - 1e-6);
  const f1 = Math.max(f0 + 1, Math.ceil(move.to * FPS - 1e-6));
  const at = f0 / FPS;
  const dur = (f1 - f0) / FPS;
  const states: RigState[] = [];
  const frames: Frame[] = [];
  for (let f = f0; f <= f1; f++) {
    const t = Math.min(move.to, Math.max(move.from, f / FPS));
    const st = move.state(t);
    states.push(st);
    frames.push(b.frame(st, move.flesh ? move.flesh(t) : plan.flesh, move.breath ? move.breath(t) : 0));
  }
  const keys: Key[] = [];
  const planted = (id: string): readonly (readonly [number, number])[] | undefined => (id === b.ids.shoe.l ? move.planted?.l : id === b.ids.shoe.r ? move.planted?.r : undefined);
  for (const id of frames[0]!.keys()) {
    const last = b.last.get(id) ?? {};
    const samples: { at?: Vec2[]; rotation?: number[]; points?: Vec2[][]; opacity?: number[] } = {};
    let moves = false;
    const first = frames[0]!.get(id)!;
    if (first.at) {
      samples.at = frames.map((fr) => fr.get(id)!.at!);
      moves ||= samples.at.some((q) => !sameNums(q, last.at ?? q));
    }
    if (first.rotation !== undefined) {
      let r = last.rotation ?? 0;
      samples.rotation = frames.map((fr) => (r = near(fr.get(id)!.rotation!, r)));
      moves ||= samples.rotation.some((v) => Math.abs(v - (last.rotation ?? v)) > 1e-9);
    }
    if (first.points) {
      samples.points = frames.map((fr) => fr.get(id)!.points!);
      moves ||= samples.points.some((q) => !sameNums(flat(q), flat(last.points ?? q)));
    }
    if (first.opacity !== undefined) {
      samples.opacity = frames.map((fr) => fr.get(id)!.opacity!);
      moves ||= samples.opacity.some((v) => Math.abs(v - (last.opacity ?? v)) > 1e-9);
    }
    if (!moves) continue;
    const key = drive(id, { at, dur, samples });
    const windows = (planted(id) ?? []).map(([a, z]) => [Math.max(0, a - at), Math.min(dur, z - at)] as const).filter(([a, z]) => z > a);
    keys.push(windows.length > 0 ? ({ ...key, planted: windows } as PlantedKey) : key);
    const end = frames[frames.length - 1]!.get(id)!;
    b.last.set(id, { ...end, ...(samples.rotation ? { rotation: samples.rotation[samples.rotation.length - 1]! } : {}) });
  }
  // A hand swaps its drawing for the next pose on the frame the state changes it, and lies under or over the end of
  // its forearm as it turns toward the light or away from it.
  for (const side of SIDES) {
    keys.push(...handKeys(b.hands[side], b.handFree, side, b.state.hands[side].mitten, states.map((s) => s.hands[side].mitten), frames.map((fr) => fr.get(b.ids.hand[side])!.rotation!), f0, plan.light));
  }
  if (move.flesh) {
    plan.changes.push({ from: move.from, to: move.to, flesh: move.flesh });
    plan.flesh = move.flesh(move.to);
  }
  b.state = states[states.length - 1]!;
  b.until = move.to;
  plan.until = Math.max(plan.until, move.to);
  return keys;
}

/** Builds one view of a person. */
function makeBody(where: string, pid: string, ph: Physique, view: View, look: Look, startPose: string | PoseSpec, visible: boolean): Body {
  const front = view === 'front';
  const facing: 1 | -1 = view === 'left' ? -1 : 1;
  const far = look.far;
  const nT = far ? 9 : 13;
  const nL = far ? 11 : 15;
  const nN = far ? 4 : 6;
  const hh = ph.hh;
  const usT = shares(nT);
  const usL = shares(nL);
  const usN = shares(nN);
  const S = ph.topH - ph.crotchH;
  const W = front ? ph.torso.width : ph.torso.depth;
  const torsoSpec: ProfileSpec = front
    ? humanTorsoFront(ph.marks, ph.torso.hips, ph.torso.neck)
    : humanTorsoSide(ph.marks, ph.bust, Math.min(0.95, (1.25 * ph.neck.width) / ph.torso.depth));
  const elbow = ph.arm.upper / (ph.arm.upper + ph.arm.lower);
  const knee = ph.leg.upper / (ph.leg.upper + ph.leg.lower);
  const armSpec = front ? humanArm(elbow) : humanArmSide(elbow);
  const legSpec = front ? humanLegFront(knee) : humanLegSide(knee);
  // A spine runs up: its first side is the left of the screen, the front of a torso that faces left. A limb runs
  // down: its first side is the right of the screen, the back of a leg that faces left.
  const torsoHalves = (fl: Flesh, us = usT): Halves => swapped(halfWidths(torsoSpec, W, fl, us), !front && facing === 1);
  const armHalves = (fl: Flesh, us = usL): Halves => swapped(halfWidths(armSpec, ph.arm.width, fl, us), !front && facing === 1);
  const legHalves = (fl: Flesh, us = usL): Halves => swapped(halfWidths(legSpec, ph.leg.width, fl, us), !front && facing === 1);
  const neckHalves = (fl: Flesh): Halves => halfWidths(HUMAN_NECK, ph.neck.width, fl, usN);
  const back = facing === 1 ? 0 : 1; // the across of the back of a torso seen from the side
  const toFront = (k: number): number => (back === 0 ? 0.5 + k : 0.5 - k);

  // The clothes: the share of each part a piece covers, and how far it stands off the body.
  const top = look.top.kind;
  const bottom = look.bottom.kind;
  const shirt = top === 'none' ? null : top === 'tank' ? { u0: 0.12, u1: Math.min(0.9, ph.marks.armpit + 0.03), off: 0.018 * hh } : top === 'tshirt' ? { u0: 0.12, u1: 0.975, off: 0.04 * hh } : { u0: 0.02, u1: 0.985, off: 0.07 * hh };
  // A shirt hangs from the shoulders: it hugs them, and stands off the body below the armpits; so its shoulders lie
  // under the sleeves.
  const shirtOff = (us: readonly number[]): number[] => us.map((u) => shirt!.off * (1 - (top === 'tank' ? 0 : 0.7) * smooth((u - ph.marks.armpit + 0.08) / 0.1)));
  // A sleeve hugs the deltoid at the top and stands off more toward its hem, where it flares a little.
  const sleeve = top === 'tshirt' ? { u1: 0.31, top: 0.006 * hh, hem: 0.05 * hh, flare: 2 } : top === 'jacket' ? { u1: 0.93, top: 0.012 * hh, hem: 0.045 * hh, flare: 0.8 } : null;
  const sleeveOff = (us: readonly number[]): number[] => us.map((u) => sleeve!.top + (sleeve!.hem - sleeve!.top) * Math.pow(u / sleeve!.u1, sleeve!.flare));
  const hipU = Math.min(0.9, ph.marks.waist + 0.035);
  const hipOff = (bottom === 'skirt' ? 0.03 : 0.05) * hh;
  const legCover = bottom === 'shorts' ? { u1: 0.42, off: 0.06 * hh } : bottom === 'trousers' ? { u1: 0.97, off: 0.055 * hh } : null;
  const armsBare = top === 'none' || top === 'tank';
  const shinsBare = bottom !== 'trousers';
  const chestBare = top === 'none' || top === 'tank';
  const mS = far ? 7 : 11;
  const mC = far ? 6 : 9;

  // The ids.
  const pair = (part: string): { l: string; r: string } => ({ l: `${pid}-${part}-l`, r: `${pid}-${part}-r` });
  const base = figureIds(pid, look.hands);
  const ids: PersonIds = {
    figure: pid,
    body: `${pid}-body`,
    torso: `${pid}-torso`,
    chest: `${pid}-torso`,
    head: `${pid}-head`,
    arm: base.arm,
    hand: base.hand,
    thumb: base.thumb,
    hands: base.hands,
    leg: base.leg,
    shoe: base.shoe,
    far: base.far,
    trunk: base.trunk,
    near: base.near,
    neck: `${pid}-neck`,
    behind: `${pid}-head-behind`,
    shirt: shirt ? `${pid}-shirt` : null,
    sleeve: sleeve ? pair('sleeve') : null,
    hips: `${pid}-hips`,
    legCover: legCover ? pair('leg-cover') : null,
    skirt: bottom === 'skirt' ? `${pid}-skirt` : null,
  };

  // The torso at a moment: its spine from the crotch to the base of the neck, leaning about the pelvis.
  const torsoAt = (hips: Vec2, lean: number, fl: Flesh, breath: number): { path: Path; h: Halves; pts: Vec2[]; top: Vec2 } => {
    const bottomAt: Vec2 = [hips[0], hips[1] + (ph.hipH - ph.crotchH)];
    const topAt = add(hips, turnBy([0, -(ph.topH - ph.hipH) * (1 + BREATH * breath)], lean));
    const path = spinePath(bottomAt, topAt, 0.3 * lean, lean, nT);
    const h = torsoHalves(fl);
    return { path, h, pts: sweep(path, h.a, h.b, torsoSpec, W), top: topAt };
  };
  // The anchors on the torso, from its outline at rest: the shoulders, the hip joints, the base of the neck.
  const rest = torsoAt([0, 0], ph.stoop, ph.flesh, 0);
  const station = (u: number): number => u * (nT - 1);
  // From the side the arm hangs a little under the top of the shoulder, so its deltoid rounds into the trapezius;
  // from the front a little over it, at the edge of the torso, so that the top of a sleeve meets the line of the
  // shoulder and its seam runs down to the armpit, not across the chest.
  const sShoulder = station((ph.shoulderH - ph.crotchH) / S + (front ? 0.025 : -0.04));
  const sHip = station(ph.marks.joint);
  const sNeck = station(1 - (0.1 * hh) / S);
  const widthAt = (s: number): number => {
    const a = sweptPoint(rest.pts, nT, s, 0);
    const b = sweptPoint(rest.pts, nT, s, 1);
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  const inShoulder = Math.min(0.45, (0.15 * ph.arm.width) / widthAt(sShoulder));
  const inHip = Math.min(0.45, (0.47 * ph.leg.width) / widthAt(sHip));
  const across = {
    shoulder: front ? { l: inShoulder, r: 1 - inShoulder } : { l: toFront(-0.08), r: toFront(0.02) },
    hip: front ? { l: inHip, r: 1 - inHip } : { l: toFront(-0.06), r: toFront(0.06) },
    neck: front ? 0.5 : toFront(0.06),
  };
  const restShoulder = { l: sweptPoint(rest.pts, nT, sShoulder, across.shoulder.l), r: sweptPoint(rest.pts, nT, sShoulder, across.shoulder.r) };
  const restHip = { l: sweptPoint(rest.pts, nT, sHip, across.hip.l), r: sweptPoint(rest.pts, nT, sHip, across.hip.r) };
  const legLength = ph.leg.upper + ph.leg.lower;
  const hy = (restHip.l[1] + restHip.r[1]) / 2;
  const build: Build = {
    head: hh / 2,
    torso: { w: W, h: ph.topH - ph.hipH, radius: 0.2 * W },
    arm: ph.arm,
    leg: ph.leg,
    hand: ph.hand,
    shoe: ph.shoe,
    muscle: ph.flesh.muscle,
    fat: ph.flesh.fat,
  };
  const neckTop = (top: Vec2, lean: number): Vec2 => add(top, turnBy([0, -ph.neck.length], lean));
  const rig: Rig = {
    build,
    view,
    facing,
    sign: front ? { l: -1, r: 1 } : { l: facing, r: facing },
    shoulder: restShoulder,
    shoulderOf: (fl, side) => sweptPoint(torsoAt([0, 0], ph.stoop, fl, 0).pts, nT, sShoulder, across.shoulder[side]),
    hip: restHip,
    neck: neckTop(rest.top, ph.stoop),
    tall: -(ph.shoe.ankle + legLength) - hy,
    legLength,
    armLength: ph.arm.upper + ph.arm.lower,
    thumb: front ? { l: -1, r: 1 } : { l: -facing as 1 | -1, r: -facing as 1 | -1 },
    toe: front ? { l: -1, r: 1 } : { l: facing, r: facing },
    hold: (pose) => handHold(look.hands, pose, ph.hand, wrist(ph.flesh)),
  };
  const cover = (path: Path, u0: number, u1: number, m: number, spec: ProfileSpec, width: number, h: (us: number[]) => Halves, corner: readonly [number, number]): Vec2[] => {
    const us = shares(m, u0, u1);
    const hw = h(us);
    return sweep(subPath(path, u0, u1, m), hw.a, hw.b, { start: spec.start, end: spec.end, corner }, width);
  };
  const wrist = (fl: Flesh): number => {
    const h = armHalves(fl);
    return h.a[nL - 1]! + h.b[nL - 1]!;
  };
  const lineOpacity = (fl: Flesh): number => smooth((fl.muscle - LINES_FROM) / (LINES_FULL - LINES_FROM));
  const lineLength = (fl: Flesh): number => 0.55 + 0.45 * Math.min(1, fl.muscle);

  const frame = (st: RigState, fl: Flesh, breath: number): Frame => {
    const out: Frame = new Map();
    const lean = st.lean + ph.stoop;
    const torso = torsoAt(st.hips, lean, fl, breath);
    out.set(ids.body, { at: st.place });
    out.set(ids.torso, { points: torso.pts });
    const anchor = (s: number, k: number): Vec2 => sweptPoint(torso.pts, nT, s, k);
    // The neck from its base in the torso to the pivot of the head.
    const pivot = neckTop(torso.top, st.lean + 0.5 * ph.stoop);
    const neckPath = chainPath([anchor(sNeck, across.neck), pivot], 0, nN);
    const nh = neckHalves(fl);
    out.set(ids.neck, { points: sweep(neckPath, nh.a, nh.b, HUMAN_NECK, ph.neck.width) });
    const headTurn = st.lean + st.head + 0.3 * ph.stoop;
    out.set(ids.head, { at: pivot, rotation: headTurn });
    out.set(ids.behind, { at: pivot, rotation: headTurn });
    // The clothes of the torso.
    if (shirt && ids.shirt) out.set(ids.shirt, { points: cover(torso.path, shirt.u0, shirt.u1, mS, torsoSpec, W, (us) => plusEach(torsoHalves(fl, us), shirtOff(us)), [0.025, top === 'tank' ? 0.03 : 0.02]) });
    out.set(ids.hips!, { points: cover(torso.path, 0, hipU, mC, torsoSpec, W, (us) => plus(torsoHalves(fl, us), hipOff), [0.04, 0.015]) });
    if (ids.skirt) out.set(ids.skirt, { at: [st.hips[0], st.hips[1]], rotation: 0 });
    // A tank top's straps, from its top edge over the shoulders beside the neck.
    if (top === 'tank') {
      const straps = front ? ([[0.27, 0.22], [0.73, 0.78]] as const) : ([[toFront(0.08), toFront(-0.02)]] as const);
      straps.forEach(([k0, k1], i) => out.set(`${pid}-strap-${i + 1}`, { points: [anchor(station(shirt!.u1 - 0.02), k0), anchor(station((shirt!.u1 + (front ? 0.95 : 0.94)) / 2), (k0 + k1) / 2), anchor(station(front ? 0.95 : 0.94), k1)] }));
    }
    if (top === 'jacket' && front) out.set(`${pid}-zip`, { points: [anchor(station(shirt!.u0 + 0.02), 0.5), anchor(station(0.6), 0.5), anchor(station(0.95), 0.5)] });
    // The lines of muscle on a bare chest or a tank top.
    const alpha = lineOpacity(fl);
    const g = lineLength(fl);
    if (!far && chestBare) {
      const { chest, waist } = ph.marks;
      if (front) {
        for (const [i, s] of [[1, 1], [2, -1]] as const) {
          const k = (x: number): number => (s === 1 ? x : 1 - x);
          const pts = Array.from({ length: 5 }, (_, j): Vec2 => {
            const x = j / 4;
            const u = chest + 0.05 * (1 - x) ** 2 * g - 0.03 * Math.sin(Math.PI * x);
            return anchor(station(u), k(0.47 - 0.33 * g * (1 - x)));
          });
          out.set(`${pid}-pec-${i}`, { points: pts, opacity: alpha });
        }
        out.set(`${pid}-abs`, { points: [0, 0.5, 1].map((x) => anchor(station(chest - 0.05 - (chest - 0.05 - waist) * x * g), 0.5)), opacity: alpha });
        [0.12, 0.22].forEach((d, i) => {
          for (const [j, s] of [[1, 1], [2, -1]] as const) {
            const k = (x: number): number => (s === 1 ? x : 1 - x);
            out.set(`${pid}-ab-${i + 1}-${j}`, { points: [anchor(station(chest - d + 0.01), k(0.4)), anchor(station(chest - d), k(0.46))], opacity: alpha });
          }
        });
      } else {
        const pts = Array.from({ length: 4 }, (_, j): Vec2 => {
          const x = j / 3;
          return anchor(station(ph.marks.chest - 0.03 * Math.sin(Math.PI * x) + 0.03 * (1 - x)), toFront(0.05 + 0.4 * x * g));
        });
        out.set(`${pid}-pec-1`, { points: pts, opacity: alpha });
      }
    }
    // The arms, from the shoulders on the torso.
    for (const side of SIDES) {
      const h = st.hands[side];
      const root = anchor(sShoulder, across.shoulder[side]);
      const r = reach(root, h.at, ph.arm.upper, ph.arm.lower, h.bend);
      const ah = armHalves(fl);
      const path = limbPath([root, r.joint, r.end], ah.a, ah.b, BEND_ROUND, nL, Math.floor(nL * elbow));
      out.set(ids.arm[side], { points: sweep(path, ah.a, ah.b, armSpec, ph.arm.width) });
      const dir = Math.atan2(r.end[1] - r.joint[1], r.end[0] - r.joint[0]) / DEG;
      for (const id of ids.hands[side]) out.set(id, { at: r.end, rotation: dir + h.turn });
      if (sleeve && ids.sleeve) out.set(ids.sleeve[side], { points: cover(path, 0, sleeve.u1, mC, armSpec, ph.arm.width, (us) => plusEach(armHalves(fl, us), sleeveOff(us)), [0, 0.04]) });
      if (!far && armsBare && (front || side === 'r')) {
        // The inside of an arm that hangs from the front, its front from the side.
        const k = front ? (side === 'l' ? 1 : -1) : facing;
        out.set(`${pid}-biceps-${side}`, { points: alongPath(path, ah.a, ah.b, 0.2, 0.2 + 0.22 * g, (u) => k * (0.5 + 0.3 * Math.sin((Math.PI * (u - 0.2)) / (0.22 * g))), 5), opacity: alpha });
      }
    }
    // The legs, from the hip joints on the torso.
    for (const side of SIDES) {
      const ft = st.feet[side];
      const root = anchor(sHip, across.hip[side]);
      const r = reach(root, ft.at, ph.leg.upper, ph.leg.lower, ft.bend);
      const lh = legHalves(fl);
      const path = limbPath([root, r.joint, r.end], lh.a, lh.b, BEND_ROUND, nL, Math.floor(nL * knee));
      out.set(ids.leg[side], { points: sweep(path, lh.a, lh.b, legSpec, ph.leg.width) });
      out.set(ids.shoe[side], { at: r.end, rotation: ft.toe });
      if (legCover && ids.legCover) out.set(ids.legCover[side], { points: cover(path, 0, legCover.u1, mC, legSpec, ph.leg.width, (us) => plus(legHalves(fl, us), legCover.off), [0, 0.03]) });
      if (!far && shinsBare && (front || side === 'r')) {
        // The calf: inside a leg from the front, behind it from the side.
        const k = front ? (side === 'l' ? 1 : -1) : -facing;
        out.set(`${pid}-calf-${side}`, { points: alongPath(path, lh.a, lh.b, 0.6, 0.6 + 0.16 * g, (u) => k * (0.5 + 0.25 * Math.sin((Math.PI * (u - 0.6)) / (0.16 * g))), 5), opacity: alpha });
      }
    }
    return out;
  };

  // The nodes, at the start pose.
  const state = poseState(rig, poseSpec(where, rig, startPose), [0, 0], ph.flesh);
  const first = frame(state, ph.flesh, 0);
  const pts = (id: string): Vec2[] => first.get(id)!.points!;
  const lit = look.lit;
  const ink = look.ink;
  const lineW = Math.max(1.5, 0.03 * hh);
  const silhouette = (sid: string, members: SceneNode[]): GroupNode => group({ id: sid, ...(ink === false ? {} : { ink }), children: members });
  const skinRegion = (id: string): SceneNode => region({ id, points: pts(id), fill: look.skin, lit, smooth: 1 });
  const cloth = (id: string, color: ColorRef): SceneNode => region({ id, points: pts(id), fill: color, lit, smooth: 1 });
  const line = (id: string, width = lineW): SceneNode | null => (first.has(id) ? stroke({ id, points: pts(id), color: look.line, width, ink: false, opacity: first.get(id)!.opacity ?? 1 }) : null);
  const lines = (ids_: string[]): SceneNode[] => ids_.map((id) => line(id)).filter((n): n is SceneNode => n !== null);

  const head = personHead(where, `${pid}-head`, ph, view, { skin: look.skin, line: look.line, hair: look.hair, beard: look.beard, face: look.face, ink, lit, far });
  const headPlace = first.get(ids.head)!;
  const headNode = group({ id: ids.head, at: headPlace.at!, rotation: headPlace.rotation!, children: head.children });
  // The head's twin behind the body is always there (the mover drives it), empty when nothing hangs behind the head.
  const behind: SceneNode[] = [group({ id: ids.behind, at: headPlace.at!, rotation: headPlace.rotation!, children: head.back ? [head.back] : [] })];

  const hands = {} as { l: HandParts; r: HandParts };
  for (const side of SIDES) {
    const hp = first.get(ids.hand[side])!;
    hands[side] = handParts({
      kind: look.hands,
      id: ids.hand[side],
      size: ph.hand,
      wrist: wrist(ph.flesh),
      color: look.skin,
      line: look.line,
      lineWidth: lineW,
      ink,
      thumbInk: front || side === 'r',
      pose: state.hands[side].mitten,
      side: rig.thumb[side],
      at: hp.at!,
      rotation: hp.rotation!,
      lit,
      under: liesUnder(hp.rotation!, look.light, false),
    });
  }
  const shoes = {} as Record<Side, SceneNode>;
  for (const side of SIDES) {
    const sp = first.get(ids.shoe[side])!;
    const length = front ? ph.shoe.length * 0.62 : ph.shoe.length;
    shoes[side] = shoe({ id: ids.shoe[side], length, height: ph.shoe.height, ankle: ph.shoe.ankle, color: look.shoes, toe: rig.toe[side], at: sp.at!, rotation: sp.rotation!, lit });
  }
  // A skirt: a rigid flare from the waist to above the knees, carried with the pelvis.
  const skirtNode = (): SceneNode[] => {
    if (!ids.skirt) return [];
    const waistY = (ph.hipH - ph.crotchH) - ph.marks.waist * S;
    const wTop = (front ? ph.torso.width * 0.72 : ph.torso.depth * 0.75) / 2 + hipOff;
    const wHem = (front ? ph.torso.width * ph.torso.hips * 1.2 : ph.torso.depth * 1.15) / 2;
    const hemY = 0.75 * ph.leg.upper;
    const shift = front ? 0 : -0.06 * hh * facing;
    const outline: Vec2[] = [
      [-wTop, waistY],
      [0, waistY - 0.02 * hh],
      [wTop, waistY],
      [wHem * 0.92 + shift / 2, hemY * 0.6],
      [wHem + shift, hemY],
      [0 + shift, hemY + 0.03 * hh],
      [-wHem + shift, hemY],
      [-wHem * 0.92 + shift / 2, hemY * 0.6],
    ];
    return [group({ id: ids.skirt, at: [state.hips[0], state.hips[1]], children: [region({ id: `${ids.skirt}-shape`, points: outline, fill: look.bottom.color, lit, smooth: 0.7 })] })];
  };
  const pantsColor = look.bottom.color;
  const topColor = look.top.color;
  const pants = (sides: readonly Side[], withHips: boolean, gid: string): SceneNode[] => {
    const members: SceneNode[] = [];
    if (ids.legCover) for (const s of sides) members.push(cloth(ids.legCover[s], pantsColor));
    if (withHips) members.push(cloth(ids.hips!, pantsColor), ...skirtNode());
    return members.length ? [silhouette(gid, members)] : [];
  };
  const shirtGroup: SceneNode[] = shirt && ids.shirt
    ? [silhouette(`${pid}-top`, [cloth(ids.shirt, topColor), ...[...first.keys()].filter((k) => k.startsWith(`${pid}-strap-`)).map((k) => stroke({ id: k, points: pts(k), color: topColor, width: 0.16 * hh, smooth: 1 }))])]
    : [];
  const zip = top === 'jacket' && front ? [stroke({ id: `${pid}-zip`, points: pts(`${pid}-zip`), color: look.line, width: lineW * 0.8, ink: false, opacity: 0.8 })] : [];
  const torsoLines = lines([...first.keys()].filter((k) => k.startsWith(`${pid}-pec-`) || k === `${pid}-abs` || k.startsWith(`${pid}-ab-`)));
  const sleeveOf = (s: Side): SceneNode[] => (ids.sleeve ? [silhouette(`${pid}-sleeve-${s}-ink`, [cloth(ids.sleeve[s], topColor)])] : []);
  const armOf = (s: Side): SceneNode[] => [...hands[s].under, skinRegion(ids.arm[s]), ...lines([`${pid}-biceps-${s}`]), ...hands[s].base, ...sleeveOf(s)];
  const legOf = (s: Side): SceneNode[] => [skinRegion(ids.leg[s]), ...lines([`${pid}-calf-${s}`]), shoes[s]];
  const trunkCore = (legSides: readonly Side[]): SceneNode[] => [
    ...legSides.flatMap(legOf),
    skinRegion(ids.torso),
    skinRegion(ids.neck),
    ...pants(legSides, true, `${pid}-pants`),
    ...shirtGroup,
    ...zip,
    ...torsoLines,
    headNode,
  ];
  const children: SceneNode[] = front
    ? [...behind, silhouette(ids.trunk, trunkCore(['l', 'r'])), silhouette(ids.near.l, armOf('l')), silhouette(ids.near.r, armOf('r')), ...look.held, ...hands.l.over, ...hands.r.over]
    : [
        silhouette(ids.far, [...legOf('l'), ...pants(['l'], false, `${pid}-pants-far`), ...hands.l.under, skinRegion(ids.arm.l), ...hands.l.base, ...hands.l.over, ...sleeveOf('l')]),
        ...behind,
        silhouette(ids.trunk, trunkCore(['r'])),
        silhouette(ids.near.r, armOf('r')),
        ...look.held,
        ...hands.r.over,
      ];
  const node = group({ id: ids.body, ...(visible ? {} : { opacity: 0 }), children });

  // What it promises: rigid parts, swept parts at the widths of its flesh, joints that hold.
  const widths = (h: Halves): number[] => h.a.map((v, i) => v + h.b[i]!);
  const swept: SweptPart[] = [
    { node: ids.torso, stations: nT, widths: (fl) => widths(torsoHalves(fl)) },
    { node: ids.neck, stations: nN, widths: (fl) => widths(neckHalves(fl)) },
    ...SIDES.flatMap((s): SweptPart[] => [
      { node: ids.arm[s], stations: nL, widths: (fl) => widths(armHalves(fl)) },
      { node: ids.leg[s], stations: nL, widths: (fl) => widths(legHalves(fl)) },
      ...(sleeve && ids.sleeve ? [{ node: ids.sleeve[s], stations: mC, widths: (fl: Flesh) => widths(plusEach(armHalves(fl, shares(mC, 0, sleeve.u1)), sleeveOff(shares(mC, 0, sleeve.u1)))) }] : []),
      ...(legCover && ids.legCover ? [{ node: ids.legCover[s], stations: mC, widths: (fl: Flesh) => widths(plus(legHalves(fl, shares(mC, 0, legCover.u1)), legCover.off)) }] : []),
    ]),
    { node: ids.hips!, stations: mC, widths: (fl) => widths(plus(torsoHalves(fl, shares(mC, 0, hipU)), hipOff)) },
    ...(shirt && ids.shirt ? [{ node: ids.shirt, stations: mS, widths: (fl: Flesh) => widths(plusEach(torsoHalves(fl, shares(mS, shirt.u0, shirt.u1)), shirtOff(shares(mS, shirt.u0, shirt.u1)))) }] : []),
  ];
  const joints: Joint[] = [
    { name: 'neck', a: { node: ids.neck, station: 0, across: 0.5 }, b: { node: ids.torso, station: sNeck, across: across.neck } },
    { name: 'head', a: { node: ids.neck, station: nN - 1, across: 0.5 }, b: { node: ids.head } },
    ...SIDES.flatMap((s): Joint[] => [
      { name: `shoulder-${s}`, a: { node: ids.arm[s], station: 0, across: 0.5 }, b: { node: ids.torso, station: sShoulder, across: across.shoulder[s] } },
      ...hands[s].wrists.map((w, i): Joint => ({ name: i === 0 ? `wrist-${s}` : `wrist-${s}-${i + 1}`, a: { node: ids.arm[s], station: nL - 1, across: 0.5 }, b: { node: w } })),
      { name: `hip-${s}`, a: { node: ids.leg[s], station: 0, across: 0.5 }, b: { node: ids.torso, station: sHip, across: across.hip[s] } },
      { name: `ankle-${s}`, a: { node: ids.leg[s], station: nL - 1, across: 0.5 }, b: { node: ids.shoe[s] } },
      ...(ids.sleeve ? [{ name: `sleeve-${s}`, a: { node: ids.sleeve[s], station: 0, across: 0.5 }, b: { node: ids.arm[s], station: 0, across: 0.5 } }] : []),
      ...(ids.legCover ? [{ name: `leg-cover-${s}`, a: { node: ids.legCover[s], station: 0, across: 0.5 }, b: { node: ids.leg[s], station: 0, across: 0.5 } }] : []),
    ]),
  ];
  const rigid = [...SIDES.flatMap((s) => [...hands[s].rigid, ids.shoe[s]]), ...head.rigid, ...(ids.skirt ? [`${ids.skirt}-shape`] : [])];
  const last = new Map<string, Sample>();
  for (const [id, s] of first) last.set(id, s);
  return { view, rig, ids, node, face: head.face, hair: head.hair, hands, rigid, swept, joints, frame, state, until: -Infinity, last, handFree: { l: -Infinity, r: -Infinity } };
}

/**
 * Turns a person to another of its views at `at`, at once, as an animator swaps a drawing: the body it was in is
 * hidden and the other shown on that frame, standing where it stood, in a pose (stand).
 */
export function viewTo(p: Person, view: View, opts: { at: number; pose?: string | PoseSpec }): Key[] {
  const where = `viewTo("${p?.id}")`;
  const plan = planOf(where, p);
  checkKeys(where, opts, ['at', 'pose']);
  const at = num(where, 'at', opts.at, -600, 3600);
  const to = plan.bodies.get(view);
  if (!to) fail(where, `the person "${p.id}" has no ${JSON.stringify(view)} view: list it in views (${p.views.join(', ')})`);
  if (to === plan.cur) fail(where, `the person "${p.id}" is already seen ${view} at ${at} s`);
  if (at < plan.until - 1e-9) fail(where, `the person "${p.id}" is still in its previous move until ${plan.until.toFixed(3)} s`);
  const from = plan.cur;
  const st = poseState(to.rig, poseSpec(where, to.rig, opts.pose ?? 'stand'), from.state.place, plan.flesh);
  // The view it turns to takes its place and pose while still hidden, on the two frames before.
  const hold = Math.max(to.until, at - 2 / FPS);
  const keys = hold < at - 1e-9 ? plays(plan, to, { name: 'turn', from: hold, to: at, state: () => st }) : [];
  keys.push(hide(from.ids.body, { at }), show(to.ids.body, { at }));
  plan.cur = to;
  plan.until = Math.max(plan.until, at);
  return keys;
}

/** The options of idle(): how long, and what it does now and then. */
export interface IdleOptions {
  from: number;
  to: number;
  /** The seed of its timing and of its gestures (1). */
  seed?: number;
  /** How many claps and waves it makes in the span, on average (0 each). */
  claps?: number;
  waves?: number;
  /** How far it sways its weight from foot to foot, 0 to 1 (0.5). */
  sway?: number;
  /** Its eyes blink now and then (true). */
  blink?: boolean;
}

/** A small seeded generator, enough for the timing of a person's idle. */
function rng(seed: number): () => number {
  let s = (Math.floor(seed * 2654435761) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A person that waits: it breathes, shifts its weight, turns its head a little, blinks, and now and then claps or
 * waves. It starts and ends in the state it is in, so other moves follow it.
 */
export function idle(p: Person, o: IdleOptions): Key[] {
  const where = `idle("${p?.id}")`;
  const plan = planOf(where, p);
  checkKeys(where, o, ['from', 'to', 'seed', 'claps', 'waves', 'sway', 'blink']);
  const from = num(where, 'from', o.from, -600, 3600);
  const to = num(where, 'to', o.to, from + 0.1, 3600);
  const next = rng(num(where, 'seed', o.seed ?? 1, -1e9, 1e9));
  const sway = num(where, 'sway', o.sway ?? 0.5, 0, 1);
  const claps = num(where, 'claps', o.claps ?? 0, 0, 100);
  const waves = num(where, 'waves', o.waves ?? 0, 0, 100);
  const rig = p.rig;
  const base = p.state;
  const L = rig.legLength;
  const A = rig.armLength;
  const front = rig.view === 'front';
  const f = rig.facing;
  // Slow drifts: the breath, the weight from foot to foot, the head.
  const breathRate = 0.22 + 0.06 * next();
  const breathPhase = next() * Math.PI * 2;
  const swayRate = 0.12 + 0.08 * next();
  const swayPhase = next() * Math.PI * 2;
  const headRate = 0.07 + 0.06 * next();
  const headPhase = next() * Math.PI * 2;
  // Gestures: each a span, kept apart and inside the idle.
  const gestures: { kind: 'clap' | 'wave'; at: number; dur: number; side: Side }[] = [];
  const span = to - from;
  const place = (kind: 'clap' | 'wave', count: number): void => {
    let n = Math.floor(count) + (next() < count - Math.floor(count) ? 1 : 0);
    for (let tries = 0; n > 0 && tries < 40; tries++) {
      const dur = kind === 'clap' ? 1.4 + 0.6 * next() : 1.6 + 0.8 * next();
      if (dur > span - 0.6) break;
      const at = from + 0.3 + next() * (span - dur - 0.6);
      if (gestures.some((g) => at < g.at + g.dur + 0.3 && g.at < at + dur + 0.3)) continue;
      gestures.push({ kind, at, dur, side: next() < 0.7 ? 'r' : 'l' });
      n--;
    }
  };
  place('clap', claps);
  place('wave', waves);
  const ease = (t: number, g: { at: number; dur: number }): number => smooth((t - g.at) / 0.3) * smooth((g.at + g.dur - t) / 0.3);
  // The drifts fade in and out at the ends of the idle, so it starts and ends in its state.
  const edge = (t: number): number => smooth((t - from) / 0.6) * smooth((to - t) / 0.6);
  const chestY = base.hips[1] - 0.72 * (p.physique.shoulderH - p.physique.hipH);
  const state = (t: number): RigState => {
    const e = edge(t);
    const w = Math.sin(2 * Math.PI * swayRate * (t - from) + swayPhase) * e * sway;
    const hips: Vec2 = front ? [base.hips[0] + 0.035 * L * w, base.hips[1] + 0.008 * L * Math.abs(w)] : [base.hips[0] + 0.02 * L * w * f, base.hips[1]];
    const lean = base.lean + (front ? -1.2 * w : 0.8 * w * f);
    const head = base.head + 3 * Math.sin(2 * Math.PI * headRate * (t - from) + headPhase) * e + (front ? 1.5 * w : 0);
    const hands = { l: base.hands.l, r: base.hands.r };
    for (const g of gestures) {
      const k = ease(t, g);
      if (k <= 0) continue;
      if (g.kind === 'clap') {
        // Both hands in front of the chest, meeting about three times a second.
        const beat = 0.5 + 0.5 * Math.cos(2 * Math.PI * 2.8 * Math.max(0, t - g.at - 0.3));
        const gap = (0.02 + 0.1 * beat) * A;
        for (const s of SIDES) {
          const target: Vec2 = front ? [base.hips[0] + rig.sign[s] * gap, chestY] : [base.hips[0] + f * (0.42 * A + (s === 'r' ? gap : -gap) * 0.2), chestY + (s === 'r' ? -gap : gap) * 0.3];
          const h = base.hands[s];
          hands[s] = { ...h, at: [h.at[0] + (target[0] - h.at[0]) * k, h.at[1] + (target[1] - h.at[1]) * k], mitten: k > 0.5 ? 'flat' : h.mitten, turn: h.turn };
        }
      } else {
        // One hand up beside the head, waving.
        const s = g.side;
        const sh = shoulderAt(rig, base.hips, base.lean, s, plan.flesh);
        const wag = Math.sin(2 * Math.PI * 1.8 * Math.max(0, t - g.at - 0.3));
        const target: Vec2 = front ? [sh[0] + rig.sign[s] * (0.32 + 0.1 * wag) * A, sh[1] - 0.82 * A] : [sh[0] + f * (0.3 + 0.1 * wag) * A, sh[1] - 0.84 * A];
        const h = base.hands[s];
        hands[s] = { ...h, at: [h.at[0] + (target[0] - h.at[0]) * k, h.at[1] + (target[1] - h.at[1]) * k], mitten: k > 0.5 ? 'open' : h.mitten, turn: h.turn };
      }
    }
    return { ...base, hips, lean, head, hands };
  };
  const breath = (t: number): number => Math.sin(2 * Math.PI * breathRate * (t - from) + breathPhase) * edge(t);
  if (from < plan.until - 1e-9) fail(where, `the person "${p.id}" is still in its previous move until ${plan.until.toFixed(3)} s`);
  const keys = addMove(where, p, { name: 'idle', from, to, state, breath });
  // Toon eyes blink when told; the engine's eyes blink by themselves.
  if (o.blink !== false && p.face?.toon) keys.push(...blink(p.face, { from, to }));
  return keys;
}

