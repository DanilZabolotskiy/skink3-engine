// Poses of a figure: what a pose says (where the hands and feet go, how the
// body leans), the named poses, and the move from one pose to another with an
// anticipation, an overshoot and a settle. A pose is written for a figure
// facing right (x forward) and for one seen from the front (x outward, away
// from the middle of the body); the figure mirrors it to its view.

import type { Vec2 } from '../core/math.ts';
import { moveProgress } from '../motion/curves.ts';
import { fail } from '../scene/build.ts';
import { hipAt, shoulderAt, type FootState, type HandState, type Rig, type RigState, type Side } from './body.ts';
import { MITTEN_POSES, type MittenPose } from './hands.ts';
import type { Bend } from './ik.ts';

/** An arm in a pose. */
export interface ArmPose {
  /** The wrist from the shoulder, in arm lengths: [forward (outward from the front), down]. [0, 1] hangs straight down; past 1 is out of reach. */
  readonly hand?: Vec2;
  /** The side the elbow bends to (see reach()), as for a figure facing right. */
  readonly bend?: Bend;
  /** Degrees the mitten turns from the line of the forearm. */
  readonly turn?: number;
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

/** The standing pose, for a side view and for the front view. */
const STAND = {
  side: { hips: [0, STAND_DROP.side] as Vec2, lean: 0, head: 0, arm: { hand: [0.05, 0.97] as Vec2, bend: 1 as Bend, turn: 0, mitten: 'flat' as MittenPose }, leg: { foot: [0, 0] as Vec2, bend: -1 as Bend, toe: 0 } },
  front: { hips: [0, STAND_DROP.front] as Vec2, arm: { hand: [0.1, 0.97] as Vec2, bend: -1 as Bend, turn: 0, mitten: 'flat' as MittenPose }, leg: { foot: [0.03, 0] as Vec2, bend: -1 as Bend, toe: 0 } },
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
      armR: { hand: [1.05, -0.02], mitten: 'fist', turn: 0 }, armL: { hand: [0.12, 0.42], mitten: 'fist', turn: -70 },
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

/** The state a pose puts a figure in, standing where `place` says. */
export function poseState(rig: Rig, spec: PoseSpec, place: Vec2): RigState {
  const front = rig.view === 'front';
  const stand = front ? { ...STAND.side, ...STAND.front } : STAND.side;
  const f = rig.facing;
  const L = rig.legLength;
  const A = rig.armLength;
  const hipsSpec = spec.hips ?? stand.hips;
  const hips: Vec2 = [hipsSpec[0] * L * f, rig.tall + hipsSpec[1] * L];
  const lean = (spec.lean ?? stand.lean) * f;
  const head = (spec.head ?? stand.head) * f;
  const hand = (side: Side): HandState => {
    const a = { ...stand.arm, ...spec.arms, ...(side === 'l' ? spec.armL : spec.armR) };
    const s = rig.sign[side];
    const sh = shoulderAt(rig, hips, lean, side);
    return { at: [sh[0] + a.hand[0] * A * s, sh[1] + a.hand[1] * A], bend: (a.bend * s) as Bend, turn: a.turn * s, mitten: a.mitten };
  };
  const foot = (side: Side): FootState => {
    const l = { ...stand.leg, ...spec.legs, ...(side === 'l' ? spec.legL : spec.legR) };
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
export function between(rig: Rig, a: RigState, b: RigState, u: number, feet: number): RigState {
  const hips: Vec2 = [lerp(a.hips[0], b.hips[0], u), lerp(a.hips[1], b.hips[1], u)];
  const lean = lerp(a.lean, b.lean, u);
  const hand = (side: Side): HandState => {
    const ha = a.hands[side];
    const hb = b.hands[side];
    const sa = shoulderAt(rig, a.hips, a.lean, side);
    const sb = shoulderAt(rig, b.hips, b.lean, side);
    const s = shoulderAt(rig, hips, lean, side);
    const ra = [ha.at[0] - sa[0], ha.at[1] - sa[1]] as const;
    const rb = [hb.at[0] - sb[0], hb.at[1] - sb[1]] as const;
    const angA = Math.atan2(ra[1], ra[0]);
    const ang = angA + towards(angA, Math.atan2(rb[1], rb[0])) * u;
    const len = lerp(Math.hypot(ra[0], ra[1]), Math.hypot(rb[0], rb[1]), u);
    return {
      at: [s[0] + len * Math.cos(ang), s[1] + len * Math.sin(ang)],
      bend: u < 0.5 ? ha.bend : hb.bend,
      turn: lerp(ha.turn, hb.turn, u),
      mitten: u < 0.5 ? ha.mitten : hb.mitten,
    };
  };
  const foot = (side: Side): FootState => {
    const fa = a.feet[side];
    const fb = b.feet[side];
    const step = Math.hypot(fb.at[0] - fa.at[0], fb.at[1] - fa.at[1]);
    const lift = step > 1e-6 ? 0.3 * step * Math.sin(Math.PI * feet) : 0;
    return {
      at: [lerp(fa.at[0], fb.at[0], feet), lerp(fa.at[1], fb.at[1], feet) - lift],
      bend: feet < 0.5 ? fa.bend : fb.bend,
      toe: lerp(fa.toe, fb.toe, feet),
    };
  };
  return {
    place: [lerp(a.place[0], b.place[0], feet), lerp(a.place[1], b.place[1], feet)],
    hips,
    lean,
    head: lerp(a.head, b.head, u),
    hands: { l: hand('l'), r: hand('r') },
    feet: { l: foot('l'), r: foot('r') },
  };
}

/** The progress of the body and of the feet of a pose move at u in 0..1. */
export function poseProgress(u: number, anticipation: number, overshoot: number): { body: number; feet: number } {
  const x = Math.min(1, Math.max(0, u));
  return { body: moveProgress(x, anticipation, overshoot), feet: x * x * (3 - 2 * x) };
}
