// The body of a figure: its build (the sizes of its parts), its rig (where the
// shoulders and hips sit on it, seen from the front or from the side), the
// state of the rig at one moment (where the hands and the feet reach for, how
// the body leans), and the solver that turns a state into the places of the
// parts. Everything here is a pure function of numbers.

import { DEG, type Vec2 } from '../core/math.ts';
import { figureFlesh } from './figure-flesh.ts';
import { reach, type Bend } from './ik.ts';
import type { MittenPose } from './hands.ts';
import type { Flesh } from './profile.ts';

/** The sizes of the parts of a figure, in its units. */
export interface Build {
  /** Radius of the head. */
  readonly head: number;
  /** The torso: a rounded box standing on the pelvis. */
  readonly torso: { readonly w: number; readonly h: number; readonly radius: number };
  /** Upper arm and forearm lengths, and the width of the arm with no flesh. */
  readonly arm: { readonly upper: number; readonly lower: number; readonly width: number };
  /** Thigh and shin lengths, and the width of the leg with no flesh. */
  readonly leg: { readonly upper: number; readonly lower: number; readonly width: number };
  /** The size of a hand: a mitten's length from the wrist (a glove is about 1.2 times as long). */
  readonly hand: number;
  /** A shoe: heel to toe, sole to top, and how far the ankle stands over the sole. */
  readonly shoe: { readonly length: number; readonly height: number; readonly ankle: number };
  /** Muscle on the bones, 0 (none) to 1.5: it swells the shoulders, the biceps and forearms, the thighs and calves and the chest, and narrows the waist. */
  readonly muscle: number;
  /** Fat, 0 (none) to 1.5: it rounds the belly, the hips and the limbs. */
  readonly fat: number;
}

/** The build of a figure that gives none: a large head, a short torso, thin limbs. About 550 units tall. */
export const BUILD: Build = {
  head: 86,
  torso: { w: 150, h: 180, radius: 56 },
  arm: { upper: 100, lower: 92, width: 32 },
  leg: { upper: 104, lower: 100, width: 38 },
  hand: 58,
  shoe: { length: 84, height: 36, ankle: 24 },
  muscle: 0,
  fat: 0,
};

/** How a figure is seen: from the front, or from its side, facing right or left. */
export type View = 'front' | 'right' | 'left';

export const VIEWS: readonly View[] = ['front', 'right', 'left'];

export type Side = 'l' | 'r';

export const SIDES: readonly Side[] = ['l', 'r'];

/** A hand at one moment: where its wrist reaches for (body space), how its elbow bends, its turn from the forearm (degrees), its pose. */
export interface HandState {
  readonly at: Vec2;
  readonly bend: Bend;
  readonly turn: number;
  readonly mitten: MittenPose;
}

/** A foot at one moment: where its ankle reaches for (body space), how its knee bends, the turn of its shoe (degrees, the toe down for a positive turn of a shoe pointing right). */
export interface FootState {
  readonly at: Vec2;
  readonly bend: Bend;
  readonly toe: number;
}

/**
 * The state of a figure's rig at one moment, in real units and degrees. Body
 * space: its origin on the ground under the pelvis of the figure at rest, before
 * any walk; `place` moves it in the figure's space.
 */
export interface RigState {
  /** Where the body stands in the figure's space: what a walk moves. */
  readonly place: Vec2;
  /** The pelvis, the pivot of the torso, in body space. */
  readonly hips: Vec2;
  /** The turn of the torso about the pelvis, degrees clockwise. */
  readonly lean: number;
  /** The turn of the head on the torso, degrees clockwise. */
  readonly head: number;
  readonly hands: { readonly l: HandState; readonly r: HandState };
  readonly feet: { readonly l: FootState; readonly r: FootState };
}

/** The rig of a figure: its build, its view, and where its joints sit. */
export interface Rig {
  readonly build: Build;
  readonly view: View;
  /** 1 for a figure seen from the front or facing right, -1 facing left: the sign of its forward x. */
  readonly facing: 1 | -1;
  /** Per limb, the sign of the x its poses are written in: outward in the front view, forward in a side view. */
  readonly sign: { readonly l: 1 | -1; readonly r: 1 | -1 };
  /** The shoulders in the space of the torso (origin at the pelvis), with the muscle and fat of its build. */
  readonly shoulder: { readonly l: Vec2; readonly r: Vec2 };
  /** A shoulder with other muscle and fat: points of the torso's outline, which move out as it grows. */
  readonly shoulderOf?: (flesh: Flesh, side: Side) => Vec2;
  /** The hip sockets from the pelvis, in body space. */
  readonly hip: { readonly l: Vec2; readonly r: Vec2 };
  /** The centre of the head in the space of the torso. */
  readonly neck: Vec2;
  /** The y of the pelvis with the legs straight down and the soles on the ground. */
  readonly tall: number;
  /** Leg and arm lengths. */
  readonly legLength: number;
  readonly armLength: number;
  /** The side of its x each hand has its thumb on. */
  readonly thumb: { readonly l: 1 | -1; readonly r: 1 | -1 };
  /** Where a hand in a pose holds what it holds: units along it from the wrist. Left out: a mitten's of the build's size. */
  readonly hold?: (pose: MittenPose) => number;
  /** The way each shoe points. */
  readonly toe: { readonly l: 1 | -1; readonly r: 1 | -1 };
}

/** The rig of a build seen in a view. */
export function makeRig(build: Build, view: View): Rig {
  const { w, h } = build.torso;
  const facing: 1 | -1 = view === 'left' ? -1 : 1;
  const front = view === 'front';
  const hy = -0.4 * build.leg.width;
  // From the front the shoulders are at the corners of the torso and the hips under it; from the side the near (r)
  // ones are in the middle, the far (l) ones a little back. A shoulder is a point of the torso's outline, so muscle
  // that widens the torso carries the arms out with it.
  const meat = figureFlesh(build, view);
  const shoulderOf = (flesh: Flesh, side: Side): Vec2 => meat.shoulder(flesh, side);
  const own: Flesh = { muscle: build.muscle, fat: build.fat };
  const shoulder = { l: shoulderOf(own, 'l'), r: shoulderOf(own, 'r') };
  const hip = front ? { l: [-0.26 * w, hy] as Vec2, r: [0.26 * w, hy] as Vec2 } : { l: [-0.1 * w * facing, hy] as Vec2, r: [0.06 * w * facing, hy] as Vec2 };
  const legLength = build.leg.upper + build.leg.lower;
  return {
    build,
    view,
    facing,
    sign: front ? { l: -1, r: 1 } : { l: facing, r: facing },
    shoulder,
    shoulderOf,
    hip,
    neck: [0, -h - 0.8 * build.head],
    tall: -(build.shoe.ankle + legLength) - hy,
    legLength,
    armLength: build.arm.upper + build.arm.lower,
    thumb: front ? { l: -1, r: 1 } : { l: -facing as 1 | -1, r: -facing as 1 | -1 },
    toe: front ? { l: -1, r: 1 } : { l: facing, r: facing },
  };
}

/** The places of the parts of a figure at one moment, each in the space of its parent. */
export interface Parts {
  /** The body group in the figure's space. */
  readonly body: Vec2;
  /** The torso group (pelvis) in body space, and its turn. */
  readonly torso: { readonly at: Vec2; readonly rotation: number };
  /** The turn of the head group on the torso. */
  readonly head: number;
  /** Root, joint and end of each arm and leg, in body space. */
  readonly arms: { readonly l: readonly [Vec2, Vec2, Vec2]; readonly r: readonly [Vec2, Vec2, Vec2] };
  readonly legs: { readonly l: readonly [Vec2, Vec2, Vec2]; readonly r: readonly [Vec2, Vec2, Vec2] };
  /** The hands at the wrists and the shoes at the ankles, in body space, with their turns. */
  readonly hands: { readonly l: Placed; readonly r: Placed };
  readonly shoes: { readonly l: Placed; readonly r: Placed };
  /** True for a limb whose target was out of its reach. */
  readonly clamped: readonly string[];
}

export interface Placed {
  readonly at: Vec2;
  readonly rotation: number;
}

const turn = (p: Vec2, deg: number): Vec2 => {
  const a = deg * DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
};

/** A shoulder in body space, for the pelvis and the lean given, and the flesh (left out: the build's). */
export function shoulderAt(rig: Rig, hips: Vec2, lean: number, side: Side, flesh?: Flesh): Vec2 {
  const p = turn(flesh && rig.shoulderOf ? rig.shoulderOf(flesh, side) : rig.shoulder[side], lean);
  return [hips[0] + p[0], hips[1] + p[1]];
}

/** A hip socket in body space, for the pelvis given. */
export function hipAt(rig: Rig, hips: Vec2, side: Side): Vec2 {
  return [hips[0] + rig.hip[side][0], hips[1] + rig.hip[side][1]];
}

/** The places of the parts for a state of the rig, with the flesh given (left out: the build's). */
export function solve(rig: Rig, st: RigState, flesh?: Flesh): Parts {
  const clamped: string[] = [];
  const arm = (side: Side): { line: [Vec2, Vec2, Vec2]; hand: Placed } => {
    const root = shoulderAt(rig, st.hips, st.lean, side, flesh);
    const h = st.hands[side];
    const r = reach(root, h.at, rig.build.arm.upper, rig.build.arm.lower, h.bend);
    if (r.clamped) clamped.push(`arm-${side}`);
    const dir = Math.atan2(r.end[1] - r.joint[1], r.end[0] - r.joint[0]) / DEG;
    return { line: [root, r.joint, r.end], hand: { at: r.end, rotation: dir + h.turn } };
  };
  const leg = (side: Side): { line: [Vec2, Vec2, Vec2]; shoe: Placed } => {
    const root = hipAt(rig, st.hips, side);
    const f = st.feet[side];
    const r = reach(root, f.at, rig.build.leg.upper, rig.build.leg.lower, f.bend);
    if (r.clamped) clamped.push(`leg-${side}`);
    return { line: [root, r.joint, r.end], shoe: { at: r.end, rotation: f.toe } };
  };
  const al = arm('l');
  const ar = arm('r');
  const ll = leg('l');
  const lr = leg('r');
  return {
    body: st.place,
    torso: { at: st.hips, rotation: st.lean },
    head: st.head,
    arms: { l: al.line, r: ar.line },
    legs: { l: ll.line, r: lr.line },
    hands: { l: al.hand, r: ar.hand },
    shoes: { l: ll.shoe, r: lr.shoe },
    clamped,
  };
}
