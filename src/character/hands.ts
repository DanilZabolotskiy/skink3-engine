// A mitten: a hand without fingers, the other kind of hand beside the glove (glove.ts). A palm, the mass of the hand
// and its fingers in one, and a thumb apart from it,
// a short curved stroke with round ends. Each pose is drawn as an outline of the same points, so a pose swaps for
// another on a frame, or turns into it point for point; its width at the wrist is the forearm's, so the hand grows
// out of the arm. The palm and the thumb are two nodes at the same place: what the hand holds is drawn between them,
// over the palm and under the thumb, which is a grip.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { reshape, type Key } from '../motion/intents.ts';
import { swap } from '../motion/swap.ts';
import { checkKeys, fail, num, region, stroke } from '../scene/build.ts';
import type { ShapeNode, StrokeNode } from '../scene/types.ts';
import type { Ink } from './limb.ts';

/** The poses of a hand, a glove's and a mitten's alike. */
export const HAND_POSES = ['relaxed', 'open', 'fist', 'grip', 'point', 'flat', 'wave', 'thumbsup'] as const;

export type HandPose = (typeof HAND_POSES)[number];

/** The poses of a mitten: those of every hand. */
export const MITTEN_POSES = HAND_POSES;

export type MittenPose = HandPose;

/** The width of the wrist of a mitten that is given none, a share of its length. */
export const WRIST = 0.56;

/** The width of the thumb, a share of the width of the wrist. */
export const THUMB_WIDTH = 0.5;

/**
 * Each pose: the outline of the palm, twelve points along the hand (x, shares of its length from the wrist) and across
 * it (y, halves of the wrist's width, toward the thumb); the three points of the thumb; and where it holds what it
 * holds (x). The palm reaches a little behind the wrist, into the end of the forearm.
 *
 * - relaxed: as a hand hangs, a little cupped, the fingers curling toward the palm and the thumb loose beside them;
 * - open: spread, the thumb out at an angle; flat: straight, the thumb along it;
 * - fist: a round lump, the thumb across its front; grip: a fist a little open round what it holds;
 * - point: closed below, its back drawn out to a blunt tip, the thumb tucked;
 * - wave: open, the thumb a little out; thumbsup: a fist, the thumb standing out from it.
 */
const SHAPES: Record<MittenPose, { palm: readonly Vec2[]; thumb: readonly [Vec2, Vec2, Vec2]; hold: number }> = {
  relaxed: {
    palm: [[-0.06, -1], [0.24, -1.16], [0.52, -1.3], [0.78, -1.18], [0.95, -0.74], [1, -0.08], [0.93, 0.5], [0.78, 0.66], [0.64, 0.86], [0.42, 1.16], [0.18, 1.12], [-0.06, 1]],
    thumb: [[0.2, 1.02], [0.42, 1.34], [0.62, 1.24]],
    hold: 0.5,
  },
  open: {
    palm: [[-0.06, -1], [0.24, -1.2], [0.54, -1.44], [0.82, -1.4], [0.98, -1.02], [1.04, -0.2], [0.98, 0.58], [0.84, 1.08], [0.62, 1.24], [0.4, 1.2], [0.16, 1.1], [-0.06, 1]],
    thumb: [[0.18, 1], [0.34, 1.7], [0.46, 2.16]],
    hold: 0.5,
  },
  flat: {
    palm: [[-0.06, -1], [0.24, -1.12], [0.54, -1.24], [0.82, -1.2], [0.99, -0.88], [1.04, -0.12], [0.99, 0.62], [0.84, 0.98], [0.62, 1.08], [0.4, 1.1], [0.16, 1.06], [-0.06, 1]],
    thumb: [[0.2, 1], [0.44, 1.3], [0.66, 1.3]],
    hold: 0.52,
  },
  fist: {
    palm: [[-0.06, -1], [0.14, -1.26], [0.34, -1.46], [0.52, -1.38], [0.63, -1.02], [0.67, -0.3], [0.65, 0.42], [0.57, 0.96], [0.43, 1.22], [0.28, 1.26], [0.12, 1.16], [-0.06, 1]],
    thumb: [[0.18, 1.06], [0.38, 0.84], [0.54, 0.32]],
    hold: 0.32,
  },
  grip: {
    palm: [[-0.06, -1], [0.15, -1.26], [0.36, -1.44], [0.55, -1.36], [0.67, -0.98], [0.71, -0.24], [0.68, 0.46], [0.59, 0.98], [0.45, 1.22], [0.3, 1.26], [0.13, 1.16], [-0.06, 1]],
    thumb: [[0.18, 1.08], [0.42, 1.02], [0.64, 0.4]],
    hold: 0.36,
  },
  point: {
    palm: [[-0.06, -1], [0.2, -1.24], [0.44, -1.32], [0.68, -1.14], [0.9, -0.98], [1.06, -0.68], [1.04, -0.06], [0.86, 0.12], [0.62, 0.62], [0.4, 1.14], [0.15, 1.14], [-0.06, 1]],
    thumb: [[0.22, 1.02], [0.4, 0.88], [0.54, 0.52]],
    hold: 0.45,
  },
  wave: {
    palm: [[-0.06, -1], [0.24, -1.2], [0.54, -1.4], [0.82, -1.36], [0.98, -1], [1.04, -0.18], [0.98, 0.56], [0.84, 1.02], [0.62, 1.18], [0.4, 1.16], [0.16, 1.08], [-0.06, 1]],
    thumb: [[0.18, 1], [0.3, 1.56], [0.4, 1.98]],
    hold: 0.5,
  },
  thumbsup: {
    palm: [[-0.06, -1], [0.14, -1.26], [0.34, -1.46], [0.52, -1.38], [0.63, -1.02], [0.67, -0.3], [0.65, 0.42], [0.57, 0.96], [0.43, 1.22], [0.28, 1.26], [0.12, 1.16], [-0.06, 1]],
    thumb: [[0.2, 1.04], [0.25, 1.62], [0.28, 2.12]],
    hold: 0.32,
  },
};

/** Where a mitten in a pose holds what it holds: units along its length from the wrist (the middle of its palm). */
export function mittenHold(pose: MittenPose, size: number): number {
  return SHAPES[pose].hold * size;
}

/**
 * The outline of the palm and the line of the thumb of a pose, for a hand `size` long, `wrist` wide at the wrist
 * (WRIST of its length), with its thumb on the side `side`; and the width of its thumb.
 */
export function mittenOutline(pose: MittenPose, size: number, side: 1 | -1, wrist = WRIST * size): { palm: Vec2[]; thumb: Vec2[]; thumbWidth: number } {
  const s = SHAPES[pose];
  const h = wrist / 2;
  const at = (q: Vec2): Vec2 => [q[0] * size, q[1] * h * side];
  return { palm: s.palm.map(at), thumb: s.thumb.map(at), thumbWidth: THUMB_WIDTH * wrist };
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
 * (its place) along its own x, `wrist` wide where it meets the forearm (WRIST of
 * its length). `side` is the side of its x the thumb is on: 1 its +y, -1 its -y.
 * Poses (HAND_POSES): 'relaxed' (a little cupped, the thumb loose), 'open'
 * (spread, the thumb out), 'flat', 'fist' (a round lump, the thumb across it),
 * 'grip' (a fist round what it holds, the thumb over it), 'point' (drawn out
 * to a blunt point), 'wave' and 'thumbsup'. The palm and the thumb are two nodes with the same place
 * and turn: list the palm, then what the hand holds, then the thumb, and move
 * both alike. `to` gives the keys of a change of pose.
 *
 *   const hand = mitten({ id: 'hand', size: 56, color: 'light.cream', pose: 'open', ink: true });
 *   // nodes: [hand.palm, cup, hand.thumb]; timeline: hand.to('grip', { at: 2 })
 */
export function mitten(o: {
  id: string;
  size: number;
  wrist?: number;
  color: ColorRef;
  ink?: Ink;
  pose?: MittenPose;
  side?: 1 | -1;
  at?: Vec2;
  rotation?: number;
  lit?: boolean;
}): Mitten {
  const where = `mitten("${o?.id}")`;
  checkKeys(where, o, ['id', 'size', 'wrist', 'color', 'ink', 'pose', 'side', 'at', 'rotation', 'lit']);
  const size = num(where, 'size', o.size, 4, 2000);
  const wrist = o.wrist === undefined ? WRIST * size : num(where, 'wrist', o.wrist, 0.2 * size, 1.2 * size);
  const pose = o.pose ?? 'relaxed';
  if (!HAND_POSES.includes(pose)) fail(where, `pose must be one of ${HAND_POSES.join(', ')}, got ${JSON.stringify(pose)}`);
  const side = o.side ?? 1;
  if (side !== 1 && side !== -1) fail(where, `side is 1 or -1, got ${JSON.stringify(side)}`);
  const place = { ...(o.at === undefined ? {} : { at: o.at }), ...(o.rotation === undefined ? {} : { rotation: o.rotation }) };
  const ink = o.ink === undefined ? {} : { ink: o.ink };
  const shape = mittenOutline(pose, size, side, wrist);
  const id = o.id;
  const thumbId = `${id}-thumb`;
  const palm = region({ id, points: shape.palm, fill: o.color, lit: o.lit ?? true, ...place, ...ink });
  const thumb = stroke({ id: thumbId, points: shape.thumb, color: o.color, width: shape.thumbWidth, smooth: 1, ...place, ...ink });
  return {
    palm,
    thumb,
    to(next: MittenPose, opts: { at: number; dur?: number }): Key[] {
      if (!HAND_POSES.includes(next)) fail(where, `pose must be one of ${HAND_POSES.join(', ')}, got ${JSON.stringify(next)}`);
      const out = mittenOutline(next, size, side, wrist);
      if (opts.dur === undefined) return [swap(id, { at: opts.at, points: out.palm }), swap(thumbId, { at: opts.at, points: out.thumb })];
      return [reshape(id, { at: opts.at, dur: opts.dur, points: out.palm }), reshape(thumbId, { at: opts.at, dur: opts.dur, points: out.thumb })];
    },
  };
}
