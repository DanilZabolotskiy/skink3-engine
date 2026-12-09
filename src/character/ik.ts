// Two-bone inverse kinematics: where the middle joint of a limb lies (an elbow,
// a knee) when its root (a shoulder, a hip) and the end it reaches for (a wrist,
// an ankle) are given. Analytic, by the law of cosines: the same numbers give the
// same limb, so a frame stays a pure function of the shot.

import type { Vec2 } from '../core/math.ts';

/** What a limb does when it reaches for a point. */
export interface Reach {
  /** The middle joint: an elbow or a knee. */
  readonly joint: Vec2;
  /** The end of the second bone: the target itself, or the point nearest to it that the limb can reach. */
  readonly end: Vec2;
  /** True when the target lies out of reach (too far, or too near the root to fold to) and the limb stops short of it. */
  readonly clamped: boolean;
}

/** Bend direction of a middle joint: 1 puts it clockwise of the line from root to target, as seen on screen (y down); -1 counterclockwise. */
export type Bend = 1 | -1;

/**
 * Reach from `root` toward `target` with two bones of lengths `upper` and
 * `lower`. The joint between them bends to the side `bend` names: 1 clockwise
 * of the line from root to target as seen on screen, -1 counterclockwise; for a
 * line straight down, 1 is to the left. A target farther than the two bones
 * reach is not reached: the limb lies straight toward it (it clamps at full
 * reach). A target nearer than the bones can fold to is met as near as they
 * fold. A target on the root itself is reached for straight down.
 *
 *   reach([0, 0], [120, 80], 100, 90, -1).joint
 */
export function reach(root: Vec2, target: Vec2, upper: number, lower: number, bend: Bend = 1): Reach {
  if (![...root, ...target].every(Number.isFinite)) throw new RangeError(`reach: root and target must be finite points, got ${JSON.stringify(root)} and ${JSON.stringify(target)}`);
  if (!(upper > 0 && lower > 0)) throw new RangeError(`reach: both bones need a length above 0, got ${upper} and ${lower}`);
  if (bend !== 1 && bend !== -1) throw new RangeError(`reach: bend is 1 or -1, got ${String(bend)}`);
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const d = Math.hypot(dx, dy);
  // Down when the target lies on the root: a limb at rest hangs.
  const ux = d > 1e-9 ? dx / d : 0;
  const uy = d > 1e-9 ? dy / d : 1;
  const longest = upper + lower;
  const shortest = Math.abs(upper - lower);
  let reached = d;
  let clamped = false;
  if (d > longest) {
    reached = longest;
    clamped = true;
  } else if (d < shortest) {
    reached = shortest;
    clamped = d < shortest - 1e-9;
  }
  const end: Vec2 = clamped ? [root[0] + ux * reached, root[1] + uy * reached] : [target[0], target[1]];
  // The angle at the root between the line to the end and the upper bone.
  const cos = reached > 1e-9 ? (upper * upper + reached * reached - lower * lower) / (2 * upper * reached) : 1;
  const a = Math.acos(Math.min(1, Math.max(-1, cos))) * bend;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Turned by a: clockwise on screen for a positive angle, since y runs down.
  const joint: Vec2 = [root[0] + upper * (ux * c - uy * s), root[1] + upper * (ux * s + uy * c)];
  return { joint, end, clamped };
}
