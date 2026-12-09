// A mitten: a hand without fingers. A palm, a rounded paddle, and a thumb, a
// short stick with round ends. Its poses are outlines of the same points, so a
// pose swaps for another on a frame, or turns into it point for point. The palm
// and the thumb are two nodes at the same place: what the hand holds is drawn
// between them, over the palm and under the thumb, which is a grip.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { reshape, type Key } from '../motion/intents.ts';
import { swap } from '../motion/swap.ts';
import { checkKeys, fail, num, region, stroke } from '../scene/build.ts';
import type { ShapeNode, StrokeNode } from '../scene/types.ts';
import type { Ink } from './limb.ts';

/** The poses of a mitten. */
export const MITTEN_POSES = ['open', 'fist', 'grip', 'point', 'flat'] as const;

export type MittenPose = (typeof MITTEN_POSES)[number];

/** Points of the outline of a palm. */
const PALM_POINTS = 16;

/** How square the palm is: the exponent of its superellipse (2 is an ellipse). */
const SQUARENESS = 2.8;

/** The width of the thumb, as a share of the size of the hand. */
export const THUMB_WIDTH = 0.3;

/**
 * Each pose in shares of the size of the hand (its length from the wrist), along
 * the hand (x, from the wrist) and across it (y, toward the thumb): the middle
 * and half-length of the palm, its half-width at the wrist and at the tip, and
 * the two ends of the thumb.
 */
const SHAPES: Record<MittenPose, { cx: number; hl: number; base: number; tip: number; thumb: readonly [Vec2, Vec2] }> = {
  open: { cx: 0.5, hl: 0.52, base: 0.36, tip: 0.42, thumb: [[0.22, 0.3], [0.5, 0.62]] },
  flat: { cx: 0.52, hl: 0.54, base: 0.35, tip: 0.38, thumb: [[0.22, 0.28], [0.62, 0.36]] },
  fist: { cx: 0.4, hl: 0.4, base: 0.4, tip: 0.42, thumb: [[0.22, 0.26], [0.54, 0.04]] },
  grip: { cx: 0.44, hl: 0.44, base: 0.38, tip: 0.4, thumb: [[0.2, 0.3], [0.64, -0.02]] },
  point: { cx: 0.6, hl: 0.62, base: 0.36, tip: 0.2, thumb: [[0.22, 0.3], [0.46, 0.46]] },
};

/** Where a mitten in a pose holds what it holds: units along its length from the wrist (the middle of its palm). */
export function mittenHold(pose: MittenPose, size: number): number {
  return SHAPES[pose].cx * size;
}

/** The outline of the palm and the line of the thumb of a pose, for a hand `size` long with its thumb on the side `side`. */
export function mittenOutline(pose: MittenPose, size: number, side: 1 | -1): { palm: Vec2[]; thumb: [Vec2, Vec2] } {
  const s = SHAPES[pose];
  const e = 2 / SQUARENESS;
  const palm: Vec2[] = [];
  for (let i = 0; i < PALM_POINTS; i++) {
    const a = (i / PALM_POINTS) * Math.PI * 2;
    const c = Math.cos(a);
    const n = Math.sin(a);
    const u = Math.sign(c) * Math.abs(c) ** e;
    const x = s.cx + s.hl * u;
    const w = s.base + (s.tip - s.base) * ((u + 1) / 2);
    palm.push([x * size, w * Math.sign(n) * Math.abs(n) ** e * size * side]);
  }
  const [a, b] = s.thumb;
  return { palm, thumb: [[a[0] * size, a[1] * size * side], [b[0] * size, b[1] * size * side]] };
}

/** A mitten: its palm and its thumb, drawn in that order, and the way to change its pose. */
export interface Mitten {
  /** The palm: the region `id`. What the hand holds is drawn after it. */
  readonly palm: ShapeNode;
  /** The thumb: the stroke `id-thumb`, at the same place. Drawn after what the hand holds. */
  readonly thumb: StrokeNode;
  /**
   * The keys that turn the mitten into another pose at `at`: at once, on that frame, as an animator swaps a
   * drawing; or over `dur` seconds (at least 0.1), point for point.
   */
  to(pose: MittenPose, opts: { at: number; dur?: number }): Key[];
}

/**
 * A hand without fingers: a palm and a thumb, `size` units long from the wrist
 * (its place) along its own x. `side` is the side of its x the thumb is on: 1
 * its +y, -1 its -y. Poses: 'open', 'fist' (a rounded lump, the thumb across
 * it), 'grip' (the thumb across the palm, drawn over what the hand holds),
 * 'point' (the paddle tapered toward its tip) and 'flat'. The palm and the
 * thumb are two nodes with the same place and turn: list the palm, then what
 * the hand holds, then the thumb, and move both alike. `to` gives the keys of a
 * change of pose.
 *
 *   const hand = mitten({ id: 'hand', size: 56, color: 'light.cream', pose: 'open', ink: true });
 *   // nodes: [hand.palm, cup, hand.thumb]; timeline: hand.to('grip', { at: 2 })
 */
export function mitten(o: {
  id: string;
  size: number;
  color: ColorRef;
  ink?: Ink;
  pose?: MittenPose;
  side?: 1 | -1;
  at?: Vec2;
  rotation?: number;
  lit?: boolean;
}): Mitten {
  const where = `mitten("${o?.id}")`;
  checkKeys(where, o, ['id', 'size', 'color', 'ink', 'pose', 'side', 'at', 'rotation', 'lit']);
  const size = num(where, 'size', o.size, 4, 2000);
  const pose = o.pose ?? 'open';
  if (!MITTEN_POSES.includes(pose)) fail(where, `pose must be one of ${MITTEN_POSES.join(', ')}, got ${JSON.stringify(pose)}`);
  const side = o.side ?? 1;
  if (side !== 1 && side !== -1) fail(where, `side is 1 or -1, got ${JSON.stringify(side)}`);
  const place = { ...(o.at === undefined ? {} : { at: o.at }), ...(o.rotation === undefined ? {} : { rotation: o.rotation }) };
  const ink = o.ink === undefined ? {} : { ink: o.ink };
  const shape = mittenOutline(pose, size, side);
  const id = o.id;
  const thumbId = `${id}-thumb`;
  const palm = region({ id, points: shape.palm, fill: o.color, lit: o.lit ?? true, ...place, ...ink });
  const thumb = stroke({ id: thumbId, points: shape.thumb, color: o.color, width: THUMB_WIDTH * size, ...place, ...ink });
  return {
    palm,
    thumb,
    to(next: MittenPose, opts: { at: number; dur?: number }): Key[] {
      if (!MITTEN_POSES.includes(next)) fail(where, `pose must be one of ${MITTEN_POSES.join(', ')}, got ${JSON.stringify(next)}`);
      const out = mittenOutline(next, size, side);
      if (opts.dur === undefined) return [swap(id, { at: opts.at, points: out.palm }), swap(thumbId, { at: opts.at, points: out.thumb })];
      return [reshape(id, { at: opts.at, dur: opts.dur, points: out.palm }), reshape(thumbId, { at: opts.at, dur: opts.dur, points: out.thumb })];
    },
  };
}
