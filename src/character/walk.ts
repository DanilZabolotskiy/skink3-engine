// A walk: a procedural cycle of steps for a figure seen from the side. The body
// travels at an even pace between an eased start and stop; the feet step in
// turn, each lifted on its swing and planted on the ground between swings,
// where it stays still while the body passes over it (the legs reach it by
// inverse kinematics); the hips bob, the arms swing against the legs.

import type { Vec2 } from '../core/math.ts';
import { rampProgress } from '../motion/curves.ts';
import type { Key } from '../motion/intents.ts';
import { checkKeys, fail, num } from '../scene/build.ts';
import { hipAt, shoulderAt, type FootState, type HandState, type RigState, type Side } from './body.ts';
import { addMove, type Figure } from './figure.ts';
import { STAND_DROP } from './poses.ts';
import type { Bend } from './ik.ts';

/** What a walk is when its key says no more: seconds a step, and shares of the leg's length. */
export const WALK_DEFAULTS = { pace: 0.5, stride: 0.5, lift: 0.14, bob: 0.025, swing: 24, lean: 4 } as const;

/** Share of each step in which both feet stand on the ground, at each of its ends. */
const DOUBLE = 0.1;

/** How much the speed of the body rises and falls within a step: a share of a stride. */
const SURGE = 0.025;

/** How far the legs may stretch toward a planted foot: a share of their full length, so a planted foot is always reached. */
const REACH = 0.985;

const smooth = (x: number): number => {
  const v = Math.min(1, Math.max(0, x));
  return v * v * (3 - 2 * v);
};
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;

/**
 * Walk a figure seen from the side to `to`, the x in the figure's space where
 * its body stops, from wherever its last move left it. It takes whole steps,
 * `pace` seconds each, as near as they come to `stride` leg lengths long; the
 * first and the last step are its eased start and stop, and the last brings the
 * feet together. A foot on the ground stays where it was put while the body
 * passes over it. `lift`: how high a foot swings, `bob`: how far the hips dip
 * between steps (shares of the leg's length); `swing`: degrees the arms swing;
 * `lean`: degrees forward. With swing 0 the arms keep what they held. Its keys
 * mark the windows in which each shoe stands on the ground: the motion review
 * reports a slide if one moves there.
 *
 *   walk(hero, { at: 1, to: 400 })
 */
export function walk(
  fig: Figure,
  opts: { at: number; to: number; pace?: number; stride?: number; lift?: number; bob?: number; swing?: number; lean?: number },
): Key[] {
  const where = `walk("${fig?.id}")`;
  checkKeys(where, opts, ['at', 'to', 'pace', 'stride', 'lift', 'bob', 'swing', 'lean']);
  const rig = fig?.rig;
  if (!rig) fail(where, 'the first argument is a figure made with figure()');
  if (rig.view === 'front') fail(where, `the figure "${fig.id}" is seen from the front: a walk is for a figure seen from the side (view 'right' or 'left')`);
  const start = num(where, 'at', opts.at, -600, 3600);
  const target = num(where, 'to', opts.to, -1e5, 1e5);
  const pace = num(where, 'pace', opts.pace ?? WALK_DEFAULTS.pace, 0.2, 3);
  const strideShare = num(where, 'stride', opts.stride ?? WALK_DEFAULTS.stride, 0.1, 0.8);
  const liftShare = num(where, 'lift', opts.lift ?? WALK_DEFAULTS.lift, 0, 0.5);
  const bob = num(where, 'bob', opts.bob ?? WALK_DEFAULTS.bob, 0, 0.1);
  const swing = num(where, 'swing', opts.swing ?? WALK_DEFAULTS.swing, 0, 80);
  const leanWalk = num(where, 'lean', opts.lean ?? WALK_DEFAULTS.lean, -30, 30);

  const s0 = fig.state;
  const flesh = fig.flesh;
  const f = rig.facing;
  const L = rig.legLength;
  const A = rig.armLength;
  const ankle = rig.build.shoe.ankle;
  // Everything below is worked out forward (x times the facing): the walk's own space, its origin where the body starts.
  const D = (target - s0.place[0]) * f;
  if (Math.abs(D) < 1) fail(where, `the figure "${fig.id}" already stands at ${target}: a walk needs somewhere to go`);
  const n = Math.max(1, Math.round(Math.abs(D) / (strideShare * L)));
  const step = D / n;
  const steps = n + 1;
  const dur = steps * pace;
  const end = start + dur;
  const ramp = 1 / steps;
  const stand = { hipsY: rig.tall + STAND_DROP.side * L };
  // Where each foot stands relative to the body when it stands at rest, and where each starts.
  const rest = { l: hipAt(rig, [0, 0], 'l')[0] * f, r: hipAt(rig, [0, 0], 'r')[0] * f };
  const from = { l: s0.feet.l.at[0] * f, r: s0.feet.r.at[0] * f };
  // The first to step is the foot that is behind; the near one when they are level.
  const behind = (side: Side): number => (from[side] - rest[side]) * Math.sign(D);
  const first: Side = behind('l') < behind('r') - 1e-6 ? 'l' : 'r';
  const other: Side = first === 'l' ? 'r' : 'l';
  // The landings: step k (1-based) moves one foot to k strides, the last brings the trailing foot level.
  type Swing = { side: Side; t0: number; t1: number; x0: number; x1: number };
  const swings: Swing[] = [];
  const last = { ...from };
  for (let k = 1; k <= steps; k++) {
    const side = k % 2 === 1 ? first : other;
    const x1 = Math.min(k, n) * step + rest[side];
    swings.push({ side, t0: start + (k - 1 + DOUBLE) * pace, t1: start + (k - DOUBLE) * pace, x0: last[side], x1 });
    last[side] = x1;
  }
  const planted: Record<Side, [number, number][]> = { l: [], r: [] };
  for (const side of ['l', 'r'] as const) {
    let free = start;
    for (const s of swings.filter((q) => q.side === side)) {
      if (s.t0 > free) planted[side].push([free, s.t0]);
      free = s.t1;
    }
    if (end > free) planted[side].push([free, end]);
  }

  /** A foot at t, forward from where the body started: [x, lift, toe]. */
  const footAt = (side: Side, t: number): [number, number, number] => {
    let x = from[side];
    for (const s of swings) {
      if (s.side !== side || t < s.t0) continue;
      if (t >= s.t1) {
        x = s.x1;
        continue;
      }
      const v = (t - s.t0) / (s.t1 - s.t0);
      const lift = liftShare * L * Math.sin(Math.PI * v) ** 2;
      // The toe down as the heel leaves the ground, up as it reaches for the next step.
      const toe = 16 * Math.sin(2 * Math.PI * v) * Math.sin(Math.PI * v);
      return [lerp(s.x0, s.x1, smooth(v)), lift, toe];
    }
    return [x, 0, 0];
  };

  /** The highest the hips may be with the feet here: no higher than the legs reach a foot on the ground. */
  const highest = (fl: [number, number, number], fr: [number, number, number], travel: number, hipsX: number): number => {
    let most = -Infinity;
    for (const [side, foot] of [['l', fl], ['r', fr]] as const) {
      const dx = foot[0] - travel - (hipsX + rig.hip[side][0] * f);
      const reachY = Math.sqrt(Math.max(0, (REACH * L) ** 2 - dx * dx));
      // The socket stands rig.hip.y from the pelvis; the ankle `ankle` and the lift above the ground.
      most = Math.max(most, -ankle - foot[1] - reachY - rig.hip[side][1]);
    }
    return most;
  };
  // A stand with its feet apart may hold its hips higher than a walk reaches; they keep that height as the walk
  // starts and come down to its reach over the first step, never at once.
  const slack = Math.max(0, highest(footAt('l', start), footAt('r', start), 0, s0.hips[0] * f) - s0.hips[1]);

  const state = (t: number): RigState => {
    const u = (t - start) / dur;
    // A walk is not one speed: the body is fastest as a foot lands and slowest as it passes over the other one.
    const travel = D * rampProgress(u, ramp, ramp) + SURGE * step * Math.sin((2 * Math.PI * (t - start)) / pace) * smooth((t - start) / pace) * smooth((end - t) / pace);
    // Into the walk over its first step, out of it over its last.
    const into = smooth((t - start) / pace) * smooth((end - t) / pace);
    const fl = footAt('l', t);
    const fr = footAt('r', t);
    // The hips dip as the feet are apart, highest as one passes the other; never higher than the legs reach a foot on the ground.
    const phase = ((t - start) / pace) % 1;
    const dip = 0.03 + bob * into * Math.cos(Math.PI * phase) ** 2;
    let hipsY = lerp(s0.hips[1], rig.tall + dip * L, smooth((t - start) / (0.5 * pace)));
    if (t > end - pace) hipsY = lerp(stand.hipsY, hipsY, smooth((end - t) / pace));
    const hipsX = s0.hips[0] * f * (1 - into);
    hipsY = Math.max(hipsY, highest(fl, fr, travel, hipsX) - slack * (1 - smooth((t - start) / pace)));
    const hips: Vec2 = [hipsX * f, hipsY];
    const lean = lerp(s0.lean, leanWalk * f, into);
    const head = lerp(s0.head, 0, into);
    const hand = (side: Side): HandState => {
      const h0 = s0.hands[side];
      const sh0 = shoulderAt(rig, s0.hips, s0.lean, side, flesh);
      const sh = shoulderAt(rig, hips, lean, side, flesh);
      const keep: Vec2 = [sh[0] + h0.at[0] - sh0[0], sh[1] + h0.at[1] - sh0[1]];
      if (swing === 0) return { ...h0, at: keep };
      // An arm swings forward as the opposite foot does.
      const opposite = side === 'l' ? fr : fl;
      const own = side === 'l' ? fl : fr;
      const a = ((swing * Math.max(-1, Math.min(1, (opposite[0] - own[0]) / Math.abs(step)))) * Math.PI) / 180;
      const swingAt: Vec2 = [sh[0] + 0.96 * A * Math.sin(a) * Math.sign(D) * f, sh[1] + 0.96 * A * Math.cos(a)];
      return { ...h0, at: [lerp(keep[0], swingAt[0], into), lerp(keep[1], swingAt[1], into)], bend: (into > 0.5 ? f : h0.bend) as Bend };
    };
    const foot = (q: [number, number, number]): FootState => ({
      at: [(q[0] - travel) * f, -ankle - q[1]],
      bend: (-f) as Bend,
      toe: q[2] * f,
    });
    return {
      place: [s0.place[0] + travel * f, s0.place[1]],
      hips,
      lean,
      head,
      hands: { l: hand('l'), r: hand('r') },
      feet: { l: foot(fl), r: foot(fr) },
    };
  };
  return addMove(where, fig, { name: 'walk', from: start, to: end, state, planted });
}
