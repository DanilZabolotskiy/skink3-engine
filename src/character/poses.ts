// Poses of a figure: what a pose says (where the hands and feet go, how the
// body leans), the named poses, and the move from one pose to another with an
// anticipation, an overshoot and a settle. A pose is written for a figure
// facing right (x forward) and for one seen from the front (x outward, away
// from the middle of the body); the figure mirrors it to its view.

import type { Vec2 } from '../core/math.ts';
import { ANTICIPATION_SHARE } from '../motion/curves.ts';
import { fail } from '../scene/build.ts';
import { hipAt, shoulderAt, type FootState, type HandState, type Rig, type RigState, type Side } from './body.ts';
import type { Flesh } from './profile.ts';
import { MITTEN_POSES, type MittenPose } from './hands.ts';
import type { Bend } from './ik.ts';

/** An arm in a pose. */
export interface ArmPose {
  /** The wrist from the shoulder, in arm lengths: [forward (outward from the front), down]. [0, 1] hangs straight down; past 1 is out of reach. */
  readonly hand?: Vec2;
  /** The side the elbow bends to (see reach()), as for a figure facing right. */
  readonly bend?: Bend;
  /** Degrees the hand turns from the line of the forearm. */
  readonly turn?: number;
  /** The pose of the hand, a glove's or a mitten's (HAND_POSES). */
  readonly mitten?: MittenPose;
}

/** A leg in a pose. */
export interface LegPose {
  /** The ankle from under the hip, in leg lengths: [forward (outward from the front), up off the ground]. */
  readonly foot?: Vec2;
  /** The side the knee bends to, as for a figure facing right. */
  readonly bend?: Bend;
  /** Degrees the shoe turns, its toe down for a positive turn. */
  readonly toe?: number;
}

/**
 * A pose: what it leaves out is the standing pose's. `hips`: the pelvis moved
 * [forward, down] in leg lengths from where straight legs hold it (a stand is
 * [0, 0.03], a sit about [0, 0.4]). `lean`, `head`: degrees forward. `arms`,
 * `legs`: both limbs; `armL`, `armR`, `legL`, `legR`: one of them, over both.
 * Seen from the side, r is the near limb and l the far one.
 */
export interface PoseSpec {
  readonly hips?: Vec2;
  readonly lean?: number;
  readonly head?: number;
  readonly arms?: ArmPose;
  readonly legs?: LegPose;
  readonly armL?: ArmPose;
  readonly armR?: ArmPose;
  readonly legL?: LegPose;
  readonly legR?: LegPose;
}

const POSE_KEYS = ['hips', 'lean', 'head', 'arms', 'legs', 'armL', 'armR', 'legL', 'legR'];

/** How far the pelvis sits below where straight legs would hold it in a stand, in leg lengths: the knees a little soft. */
export const STAND_DROP = { side: 0.012, front: 0.006 } as const;

/** How far out a standing figure's hands hang from the front for each unit of its muscle, in arm lengths: the lats and the arms' own bulk hold them off its sides. */
export const STAND_SPREAD = 0.08;

/**
 * The standing pose, for a side view and for the front view: at ease, never at attention. The weight on one leg, the
 * pelvis over it and the other leg loose; the torso tilted a little against it and the head against the torso; the
 * elbows a little bent, the hands hanging relaxed a little off the hips, one nearer than the other.
 */
const STAND: Record<'side' | 'front', { hips: Vec2; lean: number; head: number; arm: Record<Side, Required<ArmPose>>; leg: Record<Side, Required<LegPose>> }> = {
  side: {
    hips: [-0.015, STAND_DROP.side],
    lean: 1.5,
    head: 3,
    arm: { l: { hand: [0.03, 0.95], bend: 1, turn: 6, mitten: 'relaxed' }, r: { hand: [0.1, 0.935], bend: 1, turn: 10, mitten: 'relaxed' } },
    leg: { l: { foot: [-0.03, 0], bend: -1, toe: 0 }, r: { foot: [0.12, 0], bend: -1, toe: 0 } },
  },
  front: {
    hips: [0.03, STAND_DROP.front],
    lean: 2,
    head: -5,
    arm: { l: { hand: [0.07, 0.962], bend: -1, turn: -4, mitten: 'relaxed' }, r: { hand: [0.04, 0.97], bend: -1, turn: -4, mitten: 'relaxed' } },
    leg: { l: { foot: [0.1, 0], bend: -1, toe: 0 }, r: { foot: [0, 0], bend: -1, toe: 0 } },
  },
};

/** The named poses: each as seen from the side (facing right), and from the front where that differs. */
export const POSES: Readonly<Record<string, { readonly side: PoseSpec; readonly front?: PoseSpec }>> = {
  stand: { side: {} },
  reach: {
    side: { lean: -4, head: -14, armR: { hand: [0.2, -0.97], mitten: 'open', turn: 0 }, armL: { hand: [-0.12, 0.9] } },
    front: { head: -6, armR: { hand: [0.22, -0.97], mitten: 'open' }, armL: { hand: [0.2, 0.9] } },
  },
  overhead: {
    side: { lean: -6, head: -10, hips: [0, 0.06], arms: { hand: [0.05, -0.95], mitten: 'grip', turn: 0 }, legL: { foot: [-0.18, 0] }, legR: { foot: [0.16, 0] } },
    front: { head: -4, hips: [0, 0.07], arms: { hand: [0.42, -0.86], mitten: 'grip', turn: 0 }, legs: { foot: [0.12, 0] } },
  },
  punch: {
    side: {
      lean: 9, hips: [0.06, 0.08],
      armR: { hand: [1.05, -0.02], mitten: 'fist', turn: 0 }, armL: { hand: [0.24, 0.52], mitten: 'fist', turn: -70 },
      legR: { foot: [0.34, 0] }, legL: { foot: [-0.3, 0], toe: 0 },
    },
  },
  point: {
    side: { head: -6, armR: { hand: [0.82, -0.5], mitten: 'point', turn: 0 } },
    front: { head: -4, armR: { hand: [0.86, -0.42], mitten: 'point', turn: 0 } },
  },
  sit: {
    side: { hips: [-0.06, 0.42], lean: -3, arms: { hand: [0.5, 0.5], mitten: 'flat', turn: 20 }, legs: { foot: [0.5, 0] }, legL: { foot: [0.44, 0] } },
    front: { hips: [0, 0.42], arms: { hand: [0.05, 0.82], mitten: 'flat' }, legs: { foot: [0.2, 0] } },
  },
  carry: {
    side: { hips: [-0.03, 0.06], lean: -7, head: -3, armR: { hand: [0.46, 0.46], mitten: 'grip', turn: -70 }, armL: { hand: [0.62, 0.42], mitten: 'grip', turn: -70 } },
    front: { hips: [0, 0.06], arms: { hand: [-0.2, 0.72], mitten: 'grip', turn: 0 } },
  },
};

/** The names of the poses in POSES. */
export const POSE_NAMES = Object.keys(POSES);

function checkPose(where: string, spec: PoseSpec): void {
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) fail(where, 'a pose is a name of POSES or an object such as { armR: { hand: [0.8, -0.4] } }');
  for (const key of Object.keys(spec)) if (!POSE_KEYS.includes(key)) fail(where, `unknown part of a pose "${key}" (allowed: ${POSE_KEYS.join(', ')})`);
  const vec = (name: string, v: unknown): void => {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 4)) fail(where, `${name} must be [x, y] in lengths of the limb, each within -4..4, got ${JSON.stringify(v)}`);
  };
  const angle = (name: string, v: unknown): void => {
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 360) fail(where, `${name} must be degrees within -360..360, got ${JSON.stringify(v)}`);
  };
  const bend = (name: string, v: unknown): void => {
    if (v !== 1 && v !== -1) fail(where, `${name} is 1 or -1, got ${JSON.stringify(v)}`);
  };
  if (spec.hips !== undefined) vec('hips', spec.hips);
  if (spec.lean !== undefined) angle('lean', spec.lean);
  if (spec.head !== undefined) angle('head', spec.head);
  for (const name of ['arms', 'armL', 'armR'] as const) {
    const a = spec[name];
    if (a === undefined) continue;
    for (const key of Object.keys(a)) if (!['hand', 'bend', 'turn', 'mitten'].includes(key)) fail(where, `${name}: unknown option "${key}" (allowed: hand, bend, turn, mitten)`);
    if (a.hand !== undefined) vec(`${name}.hand`, a.hand);
    if (a.bend !== undefined) bend(`${name}.bend`, a.bend);
    if (a.turn !== undefined) angle(`${name}.turn`, a.turn);
    if (a.mitten !== undefined && !MITTEN_POSES.includes(a.mitten)) fail(where, `${name}.mitten must be one of ${MITTEN_POSES.join(', ')}, got ${JSON.stringify(a.mitten)}`);
  }
  for (const name of ['legs', 'legL', 'legR'] as const) {
    const l = spec[name];
    if (l === undefined) continue;
    for (const key of Object.keys(l)) if (!['foot', 'bend', 'toe'].includes(key)) fail(where, `${name}: unknown option "${key}" (allowed: foot, bend, toe)`);
    if (l.foot !== undefined) vec(`${name}.foot`, l.foot);
    if (l.bend !== undefined) bend(`${name}.bend`, l.bend);
    if (l.toe !== undefined) angle(`${name}.toe`, l.toe);
  }
}

/** The spec of a pose for a rig: a name of POSES (in the view of the rig) or a spec, checked. */
export function poseSpec(where: string, rig: Rig, pose: string | PoseSpec): PoseSpec {
  if (typeof pose === 'string') {
    const named = POSES[pose];
    if (!named) fail(where, `no pose named "${pose}" (named poses: ${POSE_NAMES.join(', ')}); or give a pose such as { armR: { hand: [0.8, -0.4] } }`);
    return rig.view === 'front' ? (named.front ?? named.side) : named.side;
  }
  checkPose(where, pose);
  return pose;
}

/** The state a pose puts a figure in, standing where `place` says, its shoulders where its flesh puts them (left out: its build's). */
export function poseState(rig: Rig, spec: PoseSpec, place: Vec2, flesh?: Flesh): RigState {
  const front = rig.view === 'front';
  const stand = front ? STAND.front : STAND.side;
  const f = rig.facing;
  const L = rig.legLength;
  const A = rig.armLength;
  const hipsSpec = spec.hips ?? stand.hips;
  const hips: Vec2 = [hipsSpec[0] * L * f, rig.tall + hipsSpec[1] * L];
  const lean = (spec.lean ?? stand.lean) * f;
  const head = (spec.head ?? stand.head) * f;
  const muscle = (flesh ?? rig.build).muscle;
  const hand = (side: Side): HandState => {
    const own = side === 'l' ? spec.armL : spec.armR;
    const a = { ...stand.arm[side], ...spec.arms, ...own };
    const s = rig.sign[side];
    const sh = shoulderAt(rig, hips, lean, side, flesh);
    const spread = front && spec.arms?.hand === undefined && own?.hand === undefined ? STAND_SPREAD * muscle : 0;
    return { at: [sh[0] + (a.hand[0] + spread) * A * s, sh[1] + a.hand[1] * A], bend: (a.bend * s) as Bend, turn: a.turn * s, mitten: a.mitten };
  };
  const foot = (side: Side): FootState => {
    const l = { ...stand.leg[side], ...spec.legs, ...(side === 'l' ? spec.legL : spec.legR) };
    const s = rig.sign[side];
    const socket = hipAt(rig, hips, side);
    return { at: [socket[0] + l.foot[0] * L * s, -rig.build.shoe.ankle - l.foot[1] * L], bend: (l.bend * s) as Bend, toe: l.toe * s };
  };
  return { place, hips, lean, head, hands: { l: hand('l'), r: hand('r') }, feet: { l: foot('l'), r: foot('r') } };
}

const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;

/** The shortest turn from one angle to another, in radians. */
const towards = (from: number, to: number): number => {
  let d = (to - from) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
};

/**
 * The state between two states at progress u (which may pass 1 on an
 * overshoot, or fall below 0 on an anticipation). The body moves along u; the
 * hands swing round their shoulders along u, on arcs; the feet step along `feet`
 * (eased, never past their ends), lifted as they go.
 */
export function between(rig: Rig, a: RigState, b: RigState, u: number, feet: number, flesh?: Flesh): RigState {
  const lean = lerp(a.lean, b.lean, u);
  const { upper: U, lower: F } = rig.build.arm;
  const ft = (side: Side): FootState => foot(a.feet[side], b.feet[side], feet);
  const ankles = { l: ft('l'), r: ft('r') };
  const hips = pelvis(rig, a, b, u, ankles);
  const hand = (side: Side): HandState => {
    const ha = a.hands[side];
    const hb = b.hands[side];
    const sa = shoulderAt(rig, a.hips, a.lean, side, flesh);
    const sb = shoulderAt(rig, b.hips, b.lean, side, flesh);
    const s = shoulderAt(rig, hips, lean, side, flesh);
    const ra = [ha.at[0] - sa[0], ha.at[1] - sa[1]] as const;
    const rb = [hb.at[0] - sb[0], hb.at[1] - sb[1]] as const;
    const angA = Math.atan2(ra[1], ra[0]);
    const ang = angA + towards(angA, Math.atan2(rb[1], rb[0])) * u;
    // The elbow opens or closes evenly, not the reach: near straight a small change of reach swings the elbow far.
    const elbow = elbowBetween(U, F, Math.hypot(ra[0], ra[1]), ha.bend, Math.hypot(rb[0], rb[1]), hb.bend, u);
    const len = spanOf(U, F, elbow.open);
    return {
      at: [s[0] + len * Math.cos(ang), s[1] + len * Math.sin(ang)],
      bend: elbow.bend,
      turn: lerp(ha.turn, hb.turn, u),
      mitten: u < 0.5 ? ha.mitten : hb.mitten,
    };
  };
  return {
    place: [lerp(a.place[0], b.place[0], feet), lerp(a.place[1], b.place[1], feet)],
    hips,
    lean,
    head: lerp(a.head, b.head, u),
    hands: { l: hand('l'), r: hand('r') },
    feet: ankles,
  };
}

function foot(fa: FootState, fb: FootState, feet: number): FootState {
  const step = Math.hypot(fb.at[0] - fa.at[0], fb.at[1] - fa.at[1]);
  const lift = step > 1e-6 ? 0.3 * step * Math.sin(Math.PI * feet) : 0;
  return {
    at: [lerp(fa.at[0], fb.at[0], feet), lerp(fa.at[1], fb.at[1], feet) - lift],
    bend: feet < 0.5 ? fa.bend : fb.bend,
    toe: lerp(fa.toe, fb.toe, feet),
  };
}

/**
 * How open a joint of two bones is whose ends are `d` apart: the angle inside it, pi when straight, and beyond pi
 * (or below 0) by how far its ends are out of reach (or too near), so that it grows with `d` all the way.
 */
export function openness(upper: number, lower: number, d: number): number {
  const long = upper + lower;
  const short = Math.abs(upper - lower);
  if (d >= long) return Math.PI + (d - long) / long;
  if (d <= short) return (d - short) / long;
  return Math.acos((upper * upper + lower * lower - d * d) / (2 * upper * lower));
}

/**
 * The elbow at u of a move from one reach (`da`, bending to `ba`) to another (`db`, to `bb`): how open it is and the
 * side it bends to. It opens or closes evenly. An elbow that changes the side it bends to opens to straight on the
 * way and closes on the other side, as an arm does: swapped at once, it would leap across and flip the forearm.
 */
export function elbowBetween(upper: number, lower: number, da: number, ba: Bend, db: number, bb: Bend, u: number): { open: number; bend: Bend } {
  const oa = openness(upper, lower, da);
  const ob = openness(upper, lower, db);
  if (ba === bb) return { open: lerp(oa, ob, u), bend: ba };
  // Signed: how far from straight it bends, toward its side, and how far past straight an arm out of reach is.
  const signed = (o: number, bend: Bend): [number, number] => (o >= Math.PI ? [0, o - Math.PI] : [bend * (Math.PI - o), 0]);
  const [fa, pa] = signed(oa, ba);
  const [fb, pb] = signed(ob, bb);
  const f = lerp(fa, fb, u);
  return { open: Math.PI - Math.abs(f) + lerp(pa, pb, u), bend: f > 0 ? 1 : f < 0 ? -1 : bb };
}

/** How far apart the ends of two bones are whose joint is this open (the inverse of openness). */
export function spanOf(upper: number, lower: number, open: number): number {
  const long = upper + lower;
  const short = Math.abs(upper - lower);
  if (open >= Math.PI) return long + (open - Math.PI) * long;
  if (open <= 0) return Math.max(0, short + open * long);
  return Math.sqrt(upper * upper + lower * lower - 2 * upper * lower * Math.cos(open));
}

/** How open the knees are, on the mean, with the pelvis at `hips` and the ankles where they are. */
function knees(rig: Rig, hips: Vec2, ankles: Readonly<Record<Side, FootState>>): number {
  const { upper, lower } = rig.build.leg;
  let sum = 0;
  for (const side of ['l', 'r'] as const) {
    const h = hipAt(rig, hips, side);
    const f = ankles[side].at;
    sum += openness(upper, lower, Math.hypot(h[0] - f[0], h[1] - f[1]));
  }
  return sum / 2;
}

/**
 * The pelvis between two poses: across, as the body goes; up and down, as low as makes the knees bend evenly from
 * the one pose to the other (their mean openness). A knee near straight swings out far for a small drop of the pelvis,
 * so a pelvis that dropped evenly would kick the knees at the start of the move.
 */
function pelvis(rig: Rig, a: RigState, b: RigState, u: number, ankles: Readonly<Record<Side, FootState>>): Vec2 {
  const x = lerp(a.hips[0], b.hips[0], u);
  const want = lerp(knees(rig, a.hips, a.feet), knees(rig, b.hips, b.feet), u);
  // With the hips above the ankles, the knees open as the pelvis rises (less y): find where they are `want`.
  const legs = rig.build.leg.upper + rig.build.leg.lower;
  let hi = Math.min(ankles.l.at[1], ankles.r.at[1]) - Math.max(rig.hip.l[1], rig.hip.r[1]); // the hips as high as an ankle
  let lo = hi - 3 * legs; // both legs far out of reach
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (knees(rig, [x, mid], ankles) >= want) lo = mid;
    else hi = mid;
  }
  return [x, (lo + hi) / 2];
}

/** Where in its travel a pose's overshoot peaks, as a share of the travel's time. */
export const POSE_PEAK = 0.55;
/** An overshoot of this share of the travel, or more, peaks at POSE_PEAK; a smaller one later, and none is a plain ease. */
const FULL_OVERSHOOT = 0.05;

/** 0 to 1 from rest to rest. */
const ease = (x: number): number => x * x * (3 - 2 * x);

/**
 * The progress of the body and of the feet of a pose move at u in 0..1. The body backs away by `anticipation` over
 * the first ANTICIPATION_SHARE of the time, turns round at rest and eases into its travel, runs past 1 by `overshoot`
 * and settles back, all from rest to rest whatever the overshoot. The feet stand while the body backs away, then step
 * from rest to rest.
 */
export function poseProgress(u: number, anticipation: number, overshoot: number): { body: number; feet: number } {
  if (u <= 0) return { body: 0, feet: 0 };
  if (u >= 1) return { body: 1, feet: 1 };
  const ua = anticipation > 1e-6 ? ANTICIPATION_SHARE : 0;
  if (u < ua) return { body: -anticipation * (0.5 - 0.5 * Math.cos((Math.PI * u) / ua)), feet: 0 };
  const v = (u - ua) / (1 - ua);
  const travel = 1 + anticipation;
  const over = overshoot / travel;
  const peak = 1 - (1 - POSE_PEAK) * Math.min(1, over / FULL_OVERSHOOT);
  const s = v < peak ? (1 + over) * ease(v / peak) : 1 + over - over * ease((v - peak) / (1 - peak));
  return { body: -anticipation + travel * s, feet: ease(v) };
}
