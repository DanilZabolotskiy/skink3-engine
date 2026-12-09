// A limb: an arm or a leg drawn as one smooth stroke through its joints
// (shoulder, elbow, wrist; hip, knee, ankle), so a bent elbow or knee has no
// seam. Its outline is the engine's ink, along both sides and round the ends.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, num, stroke } from '../scene/build.ts';
import type { StrokeNode } from '../scene/types.ts';

/** The ink of a part, as on any node: true (the palette's ink, 6 units on screen), { width?, color? }, or false. */
export type Ink = boolean | { readonly width?: number; readonly color?: ColorRef };

/** How round a limb is at its joints: the smooth of its stroke. */
export const LIMB_SMOOTH = 0.7;

/**
 * An arm or a leg: one stroke with round ends through `points` (its root, its
 * middle joint and its end, or more), `width` units wide, in `color`, with
 * `ink` as any stroke takes it. Move it with drive(), its points per frame.
 *
 *   limb({ id: 'arm', points: [[0, 0], [30, 90], [100, 120]], width: 34, color: 'light.cream', ink: true })
 */
export function limb(o: { id: string; points: readonly Vec2[]; width: number; color: ColorRef; ink?: Ink; smooth?: number }): StrokeNode {
  const where = `limb("${o?.id}")`;
  checkKeys(where, o, ['id', 'points', 'width', 'color', 'ink', 'smooth']);
  if (!Array.isArray(o.points) || o.points.length < 2) fail(where, 'points must run through the joints of the limb, at least two of them');
  const smooth = o.smooth === undefined ? LIMB_SMOOTH : num(where, 'smooth', o.smooth, 0, 1);
  const width = num(where, 'width', o.width, 0.5, 2000);
  return stroke({ id: o.id, points: o.points, color: o.color, width, smooth, ...(o.ink === undefined ? {} : { ink: o.ink }) });
}
