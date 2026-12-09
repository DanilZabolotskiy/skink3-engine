// A grip: a hand of a figure that takes hold of a point and follows it. The
// point is a place in the body's space, still or moving (a function of time):
// the handle of a prop, the end of a bar, a rope. The hand reaches it, it
// closes into a grip, and from then on the middle of the hand is on the point
// at every frame, the arm worked out by inverse kinematics.

import { DEG, type Vec2 } from '../core/math.ts';
import type { Key } from '../motion/intents.ts';
import { checkKeys, fail, num, vec } from '../scene/build.ts';
import { shoulderAt, type HandState, type RigState, type Side } from './body.ts';
import { addMove, type Figure } from './figure.ts';
import { HAND_POSES, mittenHold, type HandPose } from './hands.ts';
import { reach, type Bend } from './ik.ts';
import { elbowBetween, spanOf } from './poses.ts';

/** Seconds a hand takes to reach the point it grips, when the key gives none. */
export const GRIP_REACH = 0.35;

const smooth = (x: number): number => {
  const v = Math.min(1, Math.max(0, x));
  return v * v * (3 - 2 * v);
};

type Point = Vec2 | ((seconds: number) => Vec2);

/**
 * Take hold of a point with a hand and follow it for `dur` seconds from `at`:
 * `hand` 'l' or 'r' with `on` a point, or `hand` 'both' with `on` { l, r }, a
 * point for each. A point is in the space of what the figure holds (its body:
 * the ground under its pelvis, x and y as on screen): [x, y], or a function of
 * the seconds since `at` that gives it, the same function that moves the prop,
 * so that the hand moves with it. A point outside the figure, in its layer, is
 * ((p - figure's at) / its scale) - fig.state.place. Each hand reaches its
 * point over `reach` seconds along an arc round the shoulder, the hand
 * closing into its pose (`mitten`, default 'grip') half-way; from then on the middle of the
 * hand is on the point at every frame. The rest of the figure holds still. A point out of
 * reach is reached for: the arm lies straight toward it. `turn`: degrees the
 * hand turns from the forearm; `bend`: the side the elbow bends to, as for a
 * figure facing right. The next move of the figure lets go.
 *
 *   grip(hero, { at: 2, dur: 3, hand: 'r', on: [180, -420] })
 *   grip(hero, { at: 2, dur: 3, hand: 'both', on: { l: (t) => [-90, -560 + 40 * t], r: (t) => [90, -560 + 40 * t] } })
 */
export function grip(
  fig: Figure,
  opts: {
    at: number;
    dur: number;
    hand: Side | 'both';
    on: Point | { readonly l: Point; readonly r: Point };
    reach?: number;
    mitten?: HandPose;
    turn?: number;
    bend?: Bend;
  },
): Key[] {
  const where = `grip("${fig?.id}")`;
  checkKeys(where, opts, ['at', 'dur', 'hand', 'on', 'reach', 'mitten', 'turn', 'bend']);
  const rig = fig?.rig;
  if (!rig) fail(where, 'the first argument is a figure made with figure()');
  const start = num(where, 'at', opts.at, -600, 3600);
  const dur = num(where, 'dur', opts.dur, 1 / 60, 3600);
  const hand = opts.hand;
  if (hand !== 'l' && hand !== 'r' && hand !== 'both') fail(where, `hand is 'l', 'r' or 'both', got ${JSON.stringify(hand)}`);
  const reachTime = Math.min(dur, num(where, 'reach', opts.reach ?? GRIP_REACH, 0, 10));
  const pose = opts.mitten ?? 'grip';
  if (!HAND_POSES.includes(pose)) fail(where, `mitten must be one of ${HAND_POSES.join(', ')}, got ${JSON.stringify(pose)}`);
  if (opts.bend !== undefined && opts.bend !== 1 && opts.bend !== -1) fail(where, `bend is 1 or -1, got ${JSON.stringify(opts.bend)}`);
  const turnOpt = opts.turn === undefined ? undefined : num(where, 'turn', opts.turn, -360, 360);
  const toPoint = (name: string, on: unknown): ((s: number) => Vec2) => {
    if (typeof on === 'function') return (s) => vec(`${where} ${name}(${s.toFixed(3)})`, 'the point', (on as (s: number) => Vec2)(s));
    const fixed = vec(where, name, on as Vec2);
    return () => fixed;
  };
  const points: Partial<Record<Side, (s: number) => Vec2>> = {};
  if (hand === 'both') {
    const on = opts.on as { l?: Point; r?: Point };
    if (on === null || typeof on !== 'object' || Array.isArray(on) || on.l === undefined || on.r === undefined) fail(where, "with hand 'both', on is { l: point, r: point }");
    checkKeys(`${where} on`, on, ['l', 'r']);
    points.l = toPoint('on.l', on.l);
    points.r = toPoint('on.r', on.r);
  } else {
    if (opts.on !== null && typeof opts.on === 'object' && !Array.isArray(opts.on)) fail(where, `with hand '${hand}', on is one point: [x, y] or a function of seconds; { l, r } is for hand 'both'`);
    points[hand] = toPoint('on', opts.on);
  }
  const s0 = fig.state;
  const follow = (side: Side, at: (s: number) => Vec2): ((t: number) => HandState) => {
    const h0 = s0.hands[side];
    const turn = turnOpt === undefined ? h0.turn : turnOpt * rig.sign[side];
    const bend = opts.bend === undefined ? h0.bend : ((opts.bend * rig.sign[side]) as Bend);
    const sh = shoulderAt(rig, s0.hips, s0.lean, side, fig.flesh);
    const a0 = Math.atan2(h0.at[1] - sh[1], h0.at[0] - sh[0]);
    const l0 = Math.hypot(h0.at[0] - sh[0], h0.at[1] - sh[1]);
    const { upper, lower } = rig.build.arm;
    // The wrist that holds a point: the point lies in the middle of the hand, not at the wrist, so the wrist stands back
    // from it along the hand, which lies along the forearm (turned by tw), which in turn depends on where the wrist is.
    const holding = (p: Vec2, hold: number, tw: number): Vec2 => {
      let wrist = p;
      for (let i = 0; i < 12 && hold > 0; i++) {
        const r = reach(sh, wrist, upper, lower, bend);
        const dir = Math.atan2(r.end[1] - r.joint[1], r.end[0] - r.joint[0]) + tw * DEG;
        const next: Vec2 = [p[0] - hold * Math.cos(dir), p[1] - hold * Math.sin(dir)];
        const moved = Math.hypot(next[0] - wrist[0], next[1] - wrist[1]);
        wrist = next;
        if (moved < 1e-4) break;
      }
      return wrist;
    };
    const fullHold = rig.hold ? rig.hold(pose) : mittenHold(pose, rig.build.hand);
    return (t) => {
      const target = at(t - start);
      const v = reachTime > 0 ? smooth((t - start) / reachTime) : 1;
      const tw = h0.turn + (turn - h0.turn) * v;
      const mitten = v >= 0.5 ? pose : h0.mitten;
      if (v < 1 && bend !== h0.bend) {
        // The elbow changes the side it bends to: the wrist swings round the shoulder to where it will hold, and the
        // elbow opens to straight on the way and closes on the other side, never leaping across (elbowBetween).
        const end = holding(target, fullHold, turn);
        let d = Math.atan2(end[1] - sh[1], end[0] - sh[0]) - a0;
        d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
        const a = a0 + d * v;
        const e = elbowBetween(upper, lower, l0, h0.bend, Math.hypot(end[0] - sh[0], end[1] - sh[1]), bend, v);
        const len = spanOf(upper, lower, e.open);
        return { at: [sh[0] + len * Math.cos(a), sh[1] + len * Math.sin(a)], bend: e.bend, turn: tw, mitten };
      }
      let p: Vec2 = target;
      if (v < 1) {
        // On the way, the hand swings round the shoulder from where it was toward the point.
        let d = Math.atan2(target[1] - sh[1], target[0] - sh[0]) - a0;
        d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
        const a = a0 + d * v;
        const l = l0 + (Math.hypot(target[0] - sh[0], target[1] - sh[1]) - l0) * v;
        p = [sh[0] + l * Math.cos(a), sh[1] + l * Math.sin(a)];
      }
      return { at: holding(p, fullHold * v, tw), bend, turn: tw, mitten };
    };
  };
  const l = points.l ? follow('l', points.l) : null;
  const r = points.r ? follow('r', points.r) : null;
  const state = (t: number): RigState => ({ ...s0, hands: { l: l ? l(t) : s0.hands.l, r: r ? r(t) : s0.hands.r } });
  return addMove(where, fig, { name: 'grip', from: start, to: start + dur, state });
}
