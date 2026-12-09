// A shoe: the foot of a figure, a rounded sneaker shape with a flat sole. Its
// place is the ankle, where the leg ends; its sole lies `ankle` units below it,
// so a shoe at rest stands on the ground when the ankle is that high.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, num, region } from '../scene/build.ts';
import type { ShapeNode } from '../scene/types.ts';
import type { Ink } from './limb.ts';

/** Points of the outline of a shoe. */
const SHOE_POINTS = 16;

/** Share of its length a shoe reaches behind the ankle; the rest is in front, to its toe. */
export const SHOE_HEEL = 0.28;

/**
 * The outline of a shoe in the space of its ankle: `length` from heel to toe,
 * `height` from the sole to the top at the heel, the sole `ankle` below the
 * ankle, the toe toward +x (`toe` 1) or -x (-1). The sole is flat, the toe cap
 * lower than the heel.
 */
export function shoeOutline(length: number, height: number, ankle: number, toe: 1 | -1): Vec2[] {
  const e = 2 / 3.2;
  const half = length / 2;
  const cx = length * (0.5 - SHOE_HEEL);
  const out: Vec2[] = [];
  for (let i = 0; i < SHOE_POINTS; i++) {
    const a = (i / SHOE_POINTS) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = Math.sign(c) * Math.abs(c) ** e;
    const v = Math.sign(s) * Math.abs(s) ** e;
    // The lower half reaches the sole everywhere; the upper half is lower toward the toe.
    const top = height * (0.5 - 0.17 * (u + 1));
    const y = ankle - height / 2 + (v > 0 ? (v * height) / 2 : v * top);
    out.push([(cx + half * u) * toe, y]);
  }
  return out;
}

/**
 * A shoe, its place at the ankle: `length` units from heel to toe, `height`
 * from its sole to its top at the heel, its sole `ankle` units below its
 * place, the toe toward its own +x (`toe` 1) or -x (-1). Turn it with its
 * rotation (the toe up or down) and move it with the end of its leg.
 *
 *   shoe({ id: 'shoe', length: 80, height: 34, ankle: 26, color: 'accent.coral', ink: true })
 */
export function shoe(o: {
  id: string;
  length: number;
  height: number;
  ankle: number;
  color: ColorRef;
  ink?: Ink;
  toe?: 1 | -1;
  at?: Vec2;
  rotation?: number;
  lit?: boolean;
}): ShapeNode {
  const where = `shoe("${o?.id}")`;
  checkKeys(where, o, ['id', 'length', 'height', 'ankle', 'color', 'ink', 'toe', 'at', 'rotation', 'lit']);
  const length = num(where, 'length', o.length, 2, 4000);
  const height = num(where, 'height', o.height, 1, 4000);
  const ankle = num(where, 'ankle', o.ankle, 0, 4000);
  const toe = o.toe ?? 1;
  if (toe !== 1 && toe !== -1) fail(where, `toe is 1 or -1, got ${JSON.stringify(toe)}`);
  return region({
    id: o.id,
    points: shoeOutline(length, height, ankle, toe),
    fill: o.color,
    lit: o.lit ?? true,
    ...(o.at === undefined ? {} : { at: o.at }),
    ...(o.rotation === undefined ? {} : { rotation: o.rotation }),
    ...(o.ink === undefined ? {} : { ink: o.ink }),
  });
}
