// A change of build over time: a figure or a person gains or loses muscle and fat, its limbs and torso swelling or
// slimming smoothly while their profiles keep their shape. Outside such a change its widths stay as they are.

import { checkKeys, fail, num } from '../scene/build.ts';
import type { Key } from '../motion/intents.ts';
import { addMove, checkFlesh, type Figure } from './figure.ts';
import { fleshEase, mixFlesh, type Flesh } from './profile.ts';

/**
 * Changes the muscle and fat of a figure or a person from `at` over `dur` seconds (1), easing in and out, while it
 * holds its pose:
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
  return addMove(where, fig, { name: 'buildTo', from, to: from + dur, state: () => st, flesh: (t) => mixFlesh(a, b, fleshEase((t - from) / dur)) });
}
