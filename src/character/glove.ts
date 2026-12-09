// A glove: a cartoon hand of three fingers and a thumb. Each pose is a fixed drawing, swapped whole on a frame, as an
// animator swaps one: a palm; the fingers and the thumb that join its outline, drawn under it; the creases between
// fingers that touch; and the fingers and the thumb that lie in front (a fist's knuckles, a grip's fingers round what it
// holds), each outlined by itself. The parts sit in slots of fixed sizes, the same in every pose, so a change of pose
// shows, hides and swaps outlines, and nothing is ever reshaped. Its wrist is as wide as the forearm, so the hand grows
// out of the arm.
//
// The cel light shades the edge of a shape away from the light. A hand that points toward the light would show that
// shade across its wrist, a seam where it meets the forearm; so a glove is drawn twice in the outline of its arm, once
// under the end of the forearm and once over it, and one of the two is shown at a time: under while the hand points
// toward the light, over while it does not (lay()).
//
// The drawing is in units of the hand (u): x along it from the wrist, y across it toward the thumb.

import { DEG, type Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import type { Key } from '../motion/intents.ts';
import { hide, show, swap } from '../motion/swap.ts';
import { checkKeys, fail, group, num, region, stroke } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { HAND_POSES, mitten, mittenHold, type HandPose } from './hands.ts';
import type { Ink } from './limb.ts';

/** The kinds of hand a figure or a person has: gloves of three fingers and a thumb (the default), or mittens. */
export const HAND_KINDS = ['glove', 'mitten'] as const;

export type HandKind = (typeof HAND_KINDS)[number];

type P = readonly [number, number];

/** A finger: a round-ended sausage of radius r along a centreline, its ends rounded fully (1) or flatter (less). */
interface Finger {
  readonly c: readonly P[];
  readonly r: number;
  readonly base?: number;
  readonly tip?: number;
}

interface Design {
  /** The palm: where its knuckles are (x), its half-width there, how far its front rounds out past them. */
  readonly palm: readonly [number, number, number];
  /** The fingers and the thumb that join the palm's outline, drawn under the palm. */
  readonly fingers: readonly Finger[];
  /** Creases on the hand. */
  readonly lines: readonly (readonly P[])[];
  /** The fingers and the thumb in front of the palm and of what the hand holds, each outlined by itself. */
  readonly front: readonly Finger[];
  /** Where it holds what it holds: x. */
  readonly hold: number;
}

/** The slots: as many fingers, creases and parts in front as the busiest pose has. */
const FINGERS = 4;
const LINES = 3;
const FRONT = 4;
/** The points of a finger's centreline and of a crease, in every pose. */
const SPINE = 4;

const RT = 0.54; // the thumb's radius at the root of a closed hand
const RO = 0.72; // a finger's radius in an open hand: cartoon-thick, its tip round
const RTO = 0.74; // the thumb's

/** The line between two fingers side by side (centrelines of as many points): from x0 on, `trim` short of their tips. */
function divide(a: readonly P[], b: readonly P[], x0: number, trim: number): P[] {
  const m: P[] = a.map((p, i) => [(p[0] + b[i]![0]) / 2, (p[1] + b[i]![1]) / 2]);
  const out: P[] = [];
  for (let i = 0; i < m.length; i++) {
    const p = m[i]!;
    if (p[0] < x0) continue;
    if (out.length === 0 && i > 0) {
      const q = m[i - 1]!;
      const t = (x0 - q[0]) / (p[0] - q[0]);
      out.push([x0, q[1] + (p[1] - q[1]) * t]);
    }
    out.push(p);
  }
  const e = out[out.length - 1]!;
  const d = out[out.length - 2]!;
  const l = Math.hypot(e[0] - d[0], e[1] - d[1]);
  out[out.length - 1] = [e[0] - ((e[0] - d[0]) / l) * trim, e[1] - ((e[1] - d[1]) / l) * trim];
  return out;
}

/** A line of `n` points through the same points: its longest pieces split in two until it has them. */
function spine(c: readonly P[], n = SPINE): P[] {
  const out = c.map((p) => [p[0], p[1]] as P);
  while (out.length < n) {
    let k = 0;
    let most = -1;
    for (let i = 0; i + 1 < out.length; i++) {
      const l = Math.hypot(out[i + 1]![0] - out[i]![0], out[i + 1]![1] - out[i]![1]);
      if (l > most) {
        most = l;
        k = i;
      }
    }
    out.splice(k + 1, 0, [(out[k]![0] + out[k + 1]![0]) / 2, (out[k]![1] + out[k + 1]![1]) / 2]);
  }
  return out;
}

/** The outline of a finger: its two sides and its two round ends, 2 × SPINE + 6 points. */
function fingerOutline(f: Finger): P[] {
  const c = spine(f.c);
  const n = c.length;
  const tan = (i: number): P => {
    const a = c[Math.max(0, i - 1)]!;
    const b = c[Math.min(n - 1, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  const left: P[] = [];
  const right: P[] = [];
  for (let i = 0; i < n; i++) {
    const t = tan(i);
    left.push([c[i]![0] - t[1] * f.r, c[i]![1] + t[0] * f.r]);
    right.push([c[i]![0] + t[1] * f.r, c[i]![1] - t[0] * f.r]);
  }
  const cap = (i: number, dir: 1 | -1, round: number): P[] => {
    const t = tan(i);
    return [45, 90, 135].map((a) => {
      const cx = Math.cos(a * DEG);
      const sx = Math.sin(a * DEG) * round;
      return [c[i]![0] + (-t[1] * cx + t[0] * dir * sx) * f.r, c[i]![1] + (t[0] * cx + t[1] * dir * sx) * f.r] as P;
    });
  };
  return [...left, ...cap(n - 1, 1, f.tip ?? 1), ...right.reverse(), ...cap(0, -1, f.base ?? 1).reverse()];
}

/**
 * The palm: half-width `root` at the wrist, `half` at the knuckles, `knuckle` along, its front `front` past them. Behind
 * the wrist it narrows into the end of the forearm, so that its corners never stand out of the arm.
 */
function palmOutline([knuckle, half, front]: readonly [number, number, number], root: number): P[] {
  return [
    [-0.5, -0.7 * root], [0.05, -0.99 * root], [0.55, -root - 0.02], [1.3, -half * 0.9], [knuckle - 0.35, -half], [knuckle + front * 0.6, -half * 0.72], [knuckle + front, 0],
    [knuckle + front * 0.6, half * 0.72], [knuckle - 0.35, half], [1.3, half * 0.9], [0.55, root + 0.02], [0.05, 0.99 * root], [-0.5, 0.7 * root],
  ];
}

// The fingers of the open poses, as centrelines: ring, middle, index, thumb. They are thick and nearly parallel,
// touching at their roots; the creases between them say where one ends and the next begins.
const RELAXED = {
  ring: [[2.2, -0.9], [3.35, -0.9], [4.0, -0.76], [4.2, -0.58]] as P[],
  middle: [[2.3, 0], [3.55, 0.03], [4.25, 0.18], [4.45, 0.36]] as P[],
  index: [[2.2, 0.9], [3.3, 0.94], [3.9, 0.98], [4.1, 1.1]] as P[],
  thumb: [[0.55, 0.98], [1.45, 1.48], [2.25, 1.66]] as P[],
};
const OPEN = {
  ring: [[2.3, -1.0], [3.35, -1.14], [4.15, -1.34]] as P[],
  middle: [[2.4, 0], [3.6, 0.02], [4.5, 0.04]] as P[],
  index: [[2.3, 1.0], [3.35, 1.14], [4.15, 1.34]] as P[],
  thumb: [[0.5, 1.0], [1.4, 1.78], [2.05, 2.3]] as P[],
};
const WAVE = {
  ring: [[2.3, -1.0], [3.4, -1.08], [4.2, -1.2]] as P[],
  middle: [[2.4, 0], [3.65, 0], [4.55, 0.02]] as P[],
  index: [[2.3, 1.0], [3.4, 1.08], [4.2, 1.2]] as P[],
  thumb: [[0.5, 1.0], [1.3, 1.72], [1.75, 2.28]] as P[],
};
const FLAT = {
  ring: [[2.25, -0.9], [3.5, -0.92], [4.4, -0.92]] as P[],
  middle: [[2.35, 0], [3.7, 0], [4.7, 0]] as P[],
  index: [[2.25, 0.9], [3.5, 0.92], [4.4, 0.92]] as P[],
  thumb: [[0.55, 0.98], [1.5, 1.5], [2.4, 1.7]] as P[],
};
const spread = (f: typeof RELAXED): Finger[] => [{ c: f.ring, r: RO }, { c: f.middle, r: RO }, { c: f.index, r: RO }, { c: f.thumb, r: RTO }];
/**
 * The creases between the three fingers of an open pose, from `x0` on, up to `gap` short of the notch where their
 * outlines part (past the middle of their tips, as far as their round tips still overlap).
 */
function divides(f: typeof RELAXED, x0: number, gap = 0.12): P[][] {
  const crease = (a: readonly P[], b: readonly P[]): P[] => {
    const d = Math.hypot(a[a.length - 1]![0] - b[b.length - 1]![0], a[a.length - 1]![1] - b[b.length - 1]![1]);
    return divide(a, b, x0, gap - Math.sqrt(Math.max(0, RO * RO - (d * d) / 4)));
  };
  return [crease(f.ring, f.middle), crease(f.middle, f.index)];
}
// The thumb of a closed hand: its root joins the palm, the rest lies across the front or stands out of it.
const THUMB_ROOT: Finger = { c: [[0.35, 0.85], [1, 1.32]], r: RT };
const THUMB_ACROSS: Finger = { c: [[0.7, 1.32], [1.3, 1.12], [1.52, 0.3], [1.52, -0.75]], r: 0.53, tip: 0.8 };
const THUMB_OVER_INDEX: Finger = { c: [[0.7, 1.25], [1.25, 0.95], [1.45, 0.2], [1.45, -0.6]], r: 0.5, tip: 0.8 };
const THUMB_UP: Finger = { c: [[0.45, 0.92], [0.74, 1.8], [0.84, 2.75]], r: 0.64 };
const KNUCKLES: Finger[] = [
  { c: [[1.55, -0.95], [2.5, -0.95]], r: 0.53 },
  { c: [[1.55, 0], [2.6, 0]], r: 0.53 },
  { c: [[1.55, 0.95], [2.5, 0.95]], r: 0.53 },
];
const crease = (t: readonly P[]): P[] => [[t[0]![0] + 0.55, t[0]![1] - 0.2], [t[1]![0] + 0.1, t[1]![1] - 0.48], [t[2]![0] - 0.25, t[2]![1] - 0.5]];

/**
 * The poses:
 * - relaxed: as a hand hangs, the fingers together and curling a little, the thumb loose beside them;
 * - open: the fingers thick and nearly parallel, parting a little at their tips, the thumb out; wave: open, the fingers
 *   closer; flat: straight, together, the thumb along them;
 * - fist: the knuckles in front, the thumb across them; thumbsup: a fist, the thumb standing out of it;
 * - grip: the fingers and the thumb round what it holds, in front of it;
 * - point: the index finger out, the others curled, the thumb over them.
 */
const DESIGNS: Record<HandPose, Design> = {
  relaxed: {
    palm: [2.4, 1.38, 0.25],
    fingers: spread(RELAXED),
    lines: divides(RELAXED, 2.55),
    front: [],
    hold: 2.4,
  },
  open: { palm: [2.5, 1.55, 0.25], fingers: spread(OPEN), lines: [crease(OPEN.thumb), ...divides(OPEN, 2.9)], front: [], hold: 2.5 },
  wave: { palm: [2.5, 1.55, 0.25], fingers: spread(WAVE), lines: [[[0.9, 0.55], [1.5, 0.1], [2, -0.55]], ...divides(WAVE, 2.9)], front: [], hold: 2.5 },
  flat: {
    palm: [2.45, 1.4, 0.25],
    fingers: spread(FLAT),
    lines: divides(FLAT, 2.6),
    front: [],
    hold: 2.5,
  },
  fist: { palm: [2.55, 1.45, 0.35], fingers: [THUMB_ROOT], lines: [], front: [...KNUCKLES, THUMB_ACROSS], hold: 2 },
  thumbsup: { palm: [2.55, 1.45, 0.35], fingers: [THUMB_UP], lines: [], front: KNUCKLES, hold: 2 },
  grip: {
    palm: [2.5, 1.42, 0.35],
    fingers: [THUMB_ROOT],
    lines: [],
    front: [
      { c: [[1.85, -0.92], [3.05, -0.9]], r: 0.5, tip: 0.45 },
      { c: [[1.85, 0], [3.2, 0]], r: 0.5, tip: 0.45 },
      { c: [[1.85, 0.92], [3.05, 0.9]], r: 0.5, tip: 0.45 },
      { c: [[0.9, 1.35], [1.75, 1.25], [2.3, 0.85]], r: RT, tip: 0.8 },
    ],
    hold: 2.4,
  },
  point: {
    palm: [2.5, 1.42, 0.45],
    fingers: [{ c: [[2.2, 0.9], [3.6, 0.96], [4.9, 1]], r: RO }, THUMB_ROOT],
    lines: [],
    front: [{ c: [[1.5, -0.9], [2.6, -0.9]], r: 0.5 }, { c: [[1.5, 0], [2.75, 0]], r: 0.5 }, THUMB_OVER_INDEX],
    hold: 2,
  },
};

/** A glove's length from the wrist to the tip of its middle finger, in units of the hand, at rest (relaxed). */
const LENGTH = 4.1;

/**
 * The unit of a glove `size` long whose wrist is `wrist` wide: a glove is about 1.2 times as long as the size it is
 * given, and its palm meets the forearm's width at the wrist within 0.87 to 1.15 units across each half.
 */
export function gloveUnit(size: number, wrist: number): number {
  const h = wrist / 2;
  return Math.min(1.15 * h, Math.max(0.87 * h, size / LENGTH));
}

/** Where a glove in a pose holds what it holds: units along it from the wrist. */
export function gloveHold(pose: HandPose, size: number, wrist: number): number {
  return DESIGNS[pose].hold * gloveUnit(size, wrist);
}

/** The outlines of a pose, in units of the scene: the palm, the fingers, the creases and the parts in front, each by slot (null: empty). */
function drawing(pose: HandPose, unit: number, root: number, side: 1 | -1): { palm: Vec2[]; fingers: (Vec2[] | null)[]; lines: (Vec2[] | null)[]; front: (Vec2[] | null)[] } {
  const d = DESIGNS[pose];
  const f = (p: P): Vec2 => [p[0] * unit, p[1] * side * unit];
  const slots = <T>(list: readonly T[], n: number, map: (x: T) => Vec2[]): (Vec2[] | null)[] => Array.from({ length: n }, (_, i) => (list[i] === undefined ? null : map(list[i]!)));
  return {
    palm: palmOutline(d.palm, root).map(f),
    fingers: slots(d.fingers, FINGERS, (g) => fingerOutline(g).map(f)),
    lines: slots(d.lines, LINES, (l) => spine(l).map(f)),
    front: slots(d.front, FRONT, (g) => fingerOutline(g).map(f)),
  };
}

for (const pose of HAND_POSES) {
  const d = DESIGNS[pose];
  if (d.fingers.length > FINGERS || d.lines.length > LINES || d.front.length > FRONT) throw new Error(`glove: the pose ${pose} has more parts than its slots`);
}

/** A glove: its two drawings in the arm's outline, its parts in front, and the keys that change its pose and its order. */
export interface Glove {
  /** The drawing under the end of the forearm: the group `id-under`. List it before the arm, in the arm's silhouette. */
  readonly under: GroupNode;
  /** The drawing over the end of the forearm: the group `id`. List it after the arm, in the arm's silhouette. */
  readonly node: GroupNode;
  /** The parts in front: the group `id-over`, each part outlined by itself. List it after what the hand holds. */
  readonly over: GroupNode;
  /** The ids of its three groups, which move together: place and turn each alike. */
  readonly groups: readonly string[];
  /** The ids of its rigid parts: every outline in it. */
  readonly rigid: readonly string[];
  /** The keys that change it into another pose at once, on the frame at `at`. */
  to(pose: HandPose, opts: { at: number }): Key[];
  /** The keys that lay it under the end of the forearm (true) or over it from `at`; none if it lies so already. */
  lay(under: boolean, opts: { at: number }): Key[];
  /** Whether it lies under the end of the forearm, after the keys given so far. */
  readonly lies: 'under' | 'over';
}

/**
 * A hand of three fingers and a thumb, about 1.2 × `size` long from the wrist
 * (its place) along its own x, `wrist` wide where it meets the forearm (0.56 of
 * `size`). `side`: the side of its x the thumb is on (1: +y). `line` and
 * `lineWidth`: the creases between fingers that touch (left out: none). Poses
 * (HAND_POSES): 'relaxed', 'open', 'wave', 'flat', 'fist', 'thumbsup', 'grip'
 * (round what it holds, in front of it), 'point'. Each pose is a fixed drawing:
 * `to` swaps it whole. List `under`, the arm and `node` in one silhouette with
 * the arm, then what the hand holds, then `over`; place and turn the three
 * groups alike. `lay` puts it under or over the end of the forearm (a hand that
 * points toward the light lies under it, so its shade is not a seam at the wrist).
 *
 *   const hand = glove({ id: 'hand', size: 56, color: 'light.cream', pose: 'open', ink: true });
 *   // silhouette: [hand.under, forearm, hand.node], then cup, then hand.over; timeline: hand.to('grip', { at: 2 })
 */
export function glove(o: {
  id: string;
  size: number;
  wrist?: number;
  color: ColorRef;
  line?: ColorRef;
  lineWidth?: number;
  ink?: Ink;
  pose?: HandPose;
  side?: 1 | -1;
  at?: Vec2;
  rotation?: number;
  lit?: boolean;
  under?: boolean;
}): Glove {
  const where = `glove("${o?.id}")`;
  checkKeys(where, o, ['id', 'size', 'wrist', 'color', 'line', 'lineWidth', 'ink', 'pose', 'side', 'at', 'rotation', 'lit', 'under']);
  const size = num(where, 'size', o.size, 4, 2000);
  const wrist = o.wrist === undefined ? 0.56 * size : num(where, 'wrist', o.wrist, 0.2 * size, 1.2 * size);
  let pose = o.pose ?? 'relaxed';
  if (!HAND_POSES.includes(pose)) fail(where, `pose must be one of ${HAND_POSES.join(', ')}, got ${JSON.stringify(pose)}`);
  const side = o.side ?? 1;
  if (side !== 1 && side !== -1) fail(where, `side is 1 or -1, got ${JSON.stringify(side)}`);
  const lineWidth = o.lineWidth === undefined ? Math.max(0.5, 0.06 * wrist) : num(where, 'lineWidth', o.lineWidth, 0.5, 200);
  const unit = gloveUnit(size, wrist);
  const root = wrist / 2 / unit;
  const lit = o.lit ?? true;
  const ink = o.ink ?? true;
  const place = { ...(o.at === undefined ? {} : { at: o.at }), ...(o.rotation === undefined ? {} : { rotation: o.rotation }) };
  const id = o.id;
  const ids = { node: id, under: `${id}-under`, over: `${id}-over` };
  const first = drawing(pose, unit, root, side);
  // Every slot needs an outline from the start, though empty: that of the first pose that fills it.
  const rest = (pick: (d: ReturnType<typeof drawing>) => (Vec2[] | null)[], i: number): Vec2[] => {
    for (const p of [pose, ...HAND_POSES]) {
      const q = pick(drawing(p, unit, root, side))[i];
      if (q) return q;
    }
    throw new Error(`${where}: no pose fills slot ${i}`);
  };
  const shown = (q: Vec2[] | null): { opacity?: number } => (q ? {} : { opacity: 0 });
  const copy = (cid: string, visible: boolean): GroupNode =>
    group({
      id: cid,
      ...place,
      ...(visible ? {} : { opacity: 0 }),
      children: [
        ...first.fingers.map((q, i) => region({ id: `${cid}-finger-${i + 1}`, points: q ?? rest((d) => d.fingers, i), fill: o.color, lit, ...shown(q) })),
        region({ id: `${cid}-palm`, points: first.palm, fill: o.color, lit }),
        ...(o.line === undefined ? [] : first.lines.map((q, i) => stroke({ id: `${cid}-crease-${i + 1}`, points: q ?? rest((d) => d.lines, i), color: o.line!, width: lineWidth, ink: false, ...shown(q) }))),
      ],
    });
  let under = o.under ?? false;
  const nodeUnder = copy(ids.under, under);
  const nodeOver = copy(ids.node, !under);
  const front = group({
    id: ids.over,
    ...place,
    children: first.front.map((q, i) =>
      group({
        id: `${ids.over}-${i + 1}`,
        ...(ink === false ? {} : { ink }),
        ...shown(q),
        children: [region({ id: `${ids.over}-${i + 1}-part`, points: q ?? rest((d) => d.front, i), fill: o.color, lit })],
      }),
    ),
  });
  const rigid = [
    ...[ids.under, ids.node].flatMap((cid) => [
      ...first.fingers.map((_, i) => `${cid}-finger-${i + 1}`),
      `${cid}-palm`,
      ...(o.line === undefined ? [] : first.lines.map((_, i) => `${cid}-crease-${i + 1}`)),
    ]),
    ...first.front.map((_, i) => `${ids.over}-${i + 1}-part`),
  ];
  // A slot's change from one pose to the next: shown, hidden, or given its new outline.
  const same = (a: readonly Vec2[], b: readonly Vec2[]): boolean => a.length === b.length && a.every((p, i) => p[0] === b[i]![0] && p[1] === b[i]![1]);
  const change = (at: number, from: Vec2[] | null, to: Vec2[] | null, nodeId: string, seenId = nodeId): Key[] => {
    if (to && !from) return [show(seenId, { at }), swap(nodeId, { at, points: to })];
    if (!to && from) return [hide(seenId, { at })];
    if (to && from && !same(to, from)) return [swap(nodeId, { at, points: to })];
    return [];
  };
  return {
    under: nodeUnder,
    node: nodeOver,
    over: front,
    groups: [ids.node, ids.under, ids.over],
    rigid,
    to(next: HandPose, opts: { at: number }): Key[] {
      if (!HAND_POSES.includes(next)) fail(where, `pose must be one of ${HAND_POSES.join(', ')}, got ${JSON.stringify(next)}`);
      if (next === pose) return [];
      const a = drawing(pose, unit, root, side);
      const b = drawing(next, unit, root, side);
      const at = opts.at;
      const keys: Key[] = [];
      for (const cid of [ids.under, ids.node]) {
        b.fingers.forEach((q, i) => keys.push(...change(at, a.fingers[i]!, q, `${cid}-finger-${i + 1}`)));
        keys.push(...change(at, a.palm, b.palm, `${cid}-palm`));
        if (o.line !== undefined) b.lines.forEach((q, i) => keys.push(...change(at, a.lines[i]!, q, `${cid}-crease-${i + 1}`)));
      }
      b.front.forEach((q, i) => keys.push(...change(at, a.front[i]!, q, `${ids.over}-${i + 1}-part`, `${ids.over}-${i + 1}`)));
      pose = next;
      return keys;
    },
    lay(next: boolean, opts: { at: number }): Key[] {
      if (next === under) return [];
      under = next;
      return next ? [show(ids.under, { at: opts.at }), hide(ids.node, { at: opts.at })] : [show(ids.node, { at: opts.at }), hide(ids.under, { at: opts.at })];
    },
    get lies() {
      return under ? ('under' as const) : ('over' as const);
    },
  };
}

/** How far toward the light a hand must point to lie under the forearm, and how far back from it to lie over it again. */
const UNDER_ON = 0.3;
const UNDER_OFF = 0.1;

/**
 * Whether a hand turned `rotation` degrees (its x on the screen, y down) lies under the end of its forearm, in a light
 * that comes from the way `light` (a unit vector toward it), when it lay under it (`was`) before.
 */
export function liesUnder(rotation: number, light: Vec2, was: boolean): boolean {
  const toward = Math.cos(rotation * DEG) * light[0] + Math.sin(rotation * DEG) * light[1];
  return toward > (was ? UNDER_OFF : UNDER_ON);
}

/** The hand of a figure or a person, of either kind, as they list, move and change it. */
export interface HandParts {
  readonly kind: HandKind;
  /** In the arm's silhouette, before the arm. */
  readonly under: readonly SceneNode[];
  /** In the arm's silhouette, after the arm. */
  readonly base: readonly SceneNode[];
  /** After what the hand holds. */
  readonly over: readonly SceneNode[];
  /** The nodes placed at the wrist and turned with the hand. */
  readonly placed: readonly string[];
  readonly rigid: readonly string[];
  /** The nodes whose place is the wrist, the end of the arm when shown. */
  readonly wrists: readonly string[];
  to(pose: HandPose, at: number): Key[];
  lay(under: boolean, at: number): Key[];
  readonly lies: 'under' | 'over';
}

/** The ids of the nodes placed at the wrist of a hand of a kind: the first is the hand's own id. */
export function handPlaced(kind: HandKind, id: string): string[] {
  return kind === 'glove' ? [id, `${id}-under`, `${id}-over`] : [id, `${id}-thumb`];
}

/** Where a hand of a kind in a pose holds what it holds: units along it from the wrist. */
export function handHold(kind: HandKind, pose: HandPose, size: number, wrist: number): number {
  return kind === 'glove' ? gloveHold(pose, size, wrist) : mittenHold(pose, size);
}

/** A hand of a figure or a person. `thumbInk`: whether a mitten's thumb is outlined by itself (in front of the body). */
export function handParts(o: {
  kind: HandKind;
  id: string;
  size: number;
  wrist: number;
  color: ColorRef;
  line?: ColorRef;
  lineWidth: number;
  ink: Ink;
  thumbInk: boolean;
  pose: HandPose;
  side: 1 | -1;
  at: Vec2;
  rotation: number;
  lit: boolean;
  under: boolean;
}): HandParts {
  if (o.kind === 'mitten') {
    const m = mitten({ id: o.id, size: o.size, wrist: o.wrist, color: o.color, pose: o.pose, side: o.side, at: o.at, rotation: o.rotation, lit: o.lit, ...(o.thumbInk ? { ink: o.ink } : {}) });
    return {
      kind: 'mitten',
      under: [],
      base: [m.palm],
      over: [m.thumb],
      placed: handPlaced('mitten', o.id),
      rigid: handPlaced('mitten', o.id),
      wrists: [o.id],
      to: (pose, at) => m.to(pose, { at }),
      lay: () => [],
      lies: 'over',
    };
  }
  const g = glove({ id: o.id, size: o.size, wrist: o.wrist, color: o.color, ...(o.line === undefined ? {} : { line: o.line }), lineWidth: Math.max(0.5, o.lineWidth), ink: o.ink, pose: o.pose, side: o.side, at: o.at, rotation: o.rotation, lit: o.lit, under: o.under });
  return {
    kind: 'glove',
    under: [g.under],
    base: [g.node],
    over: [g.over],
    placed: g.groups,
    rigid: g.rigid,
    wrists: [g.node.id, g.under.id],
    to: (pose, at) => g.to(pose, { at }),
    lay: (u, at) => g.lay(u, { at }),
    get lies() {
      return g.lies;
    },
  };
}
