// A change of build over time: a figure or a person gains or loses muscle and fat, its limbs and torso swelling or
// slimming smoothly while their profiles keep their shape. Outside such a change its widths stay as they are.

import type { Vec2 } from '../core/math.ts';
import { checkKeys, fail, num } from '../scene/build.ts';
import type { Key } from '../motion/intents.ts';
import { shoulderAt, type HandState, type RigState, type Side } from './body.ts';
import { addMove, checkFlesh, type Figure } from './figure.ts';
import { STAND_SPREAD } from './poses.ts';
import { fleshEase, mixFlesh, type Flesh } from './profile.ts';

/**
 * Changes the muscle and fat of a figure or a person from `at` over `dur` seconds (1), easing in and out, while it
 * holds its pose; its hands keep their places from its shoulders, which muscle carries out, and from the front hang
 * further off its sides as it gains muscle (STAND_SPREAD):
 *
 *   buildTo(hero, { at: 2, dur: 3, to: { muscle: 1 } })
 */
export function buildTo(fig: Figure, o: { at: number; dur?: number; to: { muscle?: number; fat?: number } }): Key[] {
  const where = `buildTo("${(fig as Figure | null)?.id}")`;
  if (!fig || typeof fig !== 'object') fail(where, 'the first argument is a figure made with figure() or person()');
  checkKeys(where, o, ['at', 'dur', 'to']);
  if (!o.to || typeof o.to !== 'object') fail(where, 'to must be { muscle?, fat? }');
  checkKeys(`${where} to`, o.to, ['muscle', 'fat']);
  checkFlesh(`${where} to`, o.to);
  const from = num(where, 'at', o.at, -600, 3600);
  const dur = num(where, 'dur', o.dur ?? 1, 0.1, 60);
  const a = fig.flesh;
  const b: Flesh = { muscle: o.to.muscle ?? a.muscle, fat: o.to.fat ?? a.fat };
  const st = fig.state;
  const rig = fig.rig;
  const flesh = (t: number): Flesh => mixFlesh(a, b, fleshEase((t - from) / dur));
  const state = (t: number): RigState => {
    const f = flesh(t);
    const hand = (side: Side): HandState => {
      const s0 = shoulderAt(rig, st.hips, st.lean, side, a);
      const s1 = shoulderAt(rig, st.hips, st.lean, side, f);
      const spread = rig.view === 'front' ? STAND_SPREAD * (f.muscle - a.muscle) * rig.armLength * rig.sign[side] : 0;
      const at: Vec2 = [st.hands[side].at[0] + s1[0] - s0[0] + spread, st.hands[side].at[1] + s1[1] - s0[1]];
      return { ...st.hands[side], at };
    };
    return { ...st, hands: { l: hand('l'), r: hand('r') } };
  };
  return addMove(where, fig, { name: 'buildTo', from, to: from + dur, state, flesh });
}
