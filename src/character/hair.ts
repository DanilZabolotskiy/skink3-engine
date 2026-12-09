// Hair: a head of hair as one or two masses, each outlined as one silhouette. A mass is a cap that hugs the head and a
// few clumps (locks) rooted in it, each a group that swings on a spring about its root (a group's sway), so the hair
// lags as the head moves, swings past its rest when the head stops, jolts on a shake and settles. The back mass lies
// behind the head, the front mass over it and over the face, so the hair wraps the ball of the head.

import { springParams, type SpringParams, type SpringSpec } from '../core/dynamics.ts';
import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, group, num, region } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { VIEWS, type View } from './body.ts';
import type { Ink } from './limb.ts';

export type HairStyle = 'tufts' | 'swept' | 'spiky' | 'bob' | 'ponytail' | 'bun' | 'cowlick';

export const HAIR_STYLES: readonly HairStyle[] = ['tufts', 'swept', 'spiky', 'bob', 'ponytail', 'bun', 'cowlick'];

/**
 * The spring of a lock of the middle length (0.6 of the head's radius): it lags, swings once or twice past its rest
 * and settles within about a second. Each lock takes its own from it: a longer one swings slower, a short spike
 * faster, and each a little apart from the next, so they never move as one.
 */
export const HAIR_SPRING: SpringParams = { f: 2.4, z: 0.24, r: 1 };

/** The volume a head of hair may have: how far it stands off the head and how long its locks are. */
const HAIR_VOLUME = { least: 0.6, most: 1.6 } as const;

/** The wind of `breeze: 1`, in radii of the head a second: a brisk breeze. */
const BREEZE = 9;

/** How a head of hair looks and moves: everything but where it is mounted. */
export interface HairLook {
  style: HairStyle;
  color: ColorRef;
  /** 0.6 (close to the head, short locks) to 1.6 (full); default 1. */
  volume?: number;
  /** Where the hair parts, -1 to 1: from the front, the left of the screen to the right; from the side, toward the face. Default 0, and 0.4 for 'swept'. */
  parting?: number;
  /** The spring of a lock of the middle length (a preset or { f, z, r }); default HAIR_SPRING. */
  spring?: SpringSpec;
  /** A gentle wind the locks sway in, 0 (none) to 1 (brisk); default 0. */
  breeze?: number;
  /** The seed of the scatter of messy locks and of each lock's own spring; default 1. */
  seed?: number;
}

export interface HairOptions extends HairLook {
  id: string;
  /** The radius of the head it sits on, in the head's units. */
  r: number;
  /** As the figure: 'front', or a side view facing 'right' or 'left'; default 'front'. */
  view?: View;
  /** The outline of each mass (default true); false: none. */
  ink?: Ink;
  /** Cel light, as the figure's parts (default true). */
  lit?: boolean;
}

export interface Hair {
  readonly id: string;
  readonly style: HairStyle;
  readonly view: View;
  /** The hair behind the head, in the head's space: list it before the head. Null when the style has none in this view. */
  readonly back: GroupNode | null;
  /** The hair over the head and the face, in the head's space: list it after them. Null when the style has none in this view. */
  readonly front: GroupNode | null;
  /** The ids of the locks, each a group that sways about its root. */
  readonly locks: readonly string[];
}

type End = 'point' | 'round' | 'blunt' | 'tail' | 'ball';

/** A lock, in units of the head's radius: its root, the direction of its tip from there (degrees, 0 toward +x, 90 down), its length and its width at the root. */
interface Lock {
  readonly at: Vec2;
  readonly angle: number;
  readonly length: number;
  readonly width: number;
  /** How far its middle bows to the side, a share of its length: + to the side a clockwise turn moves its tip to. */
  readonly bend?: number;
  readonly end?: End;
  /** Times the spring's f: a stiff spike or a bun swings faster and less. */
  readonly stiff?: number;
  /** A second part that hangs on it, at `from` of its length, its angle given from this one's direction: a tail. */
  readonly then?: Omit<Lock, 'at' | 'then'> & { readonly from: number };
}

interface Mass {
  /** The static outlines of the mass, in units of the head's radius: a cap, a knot. */
  readonly caps: readonly (readonly Vec2[])[];
  readonly locks: readonly Lock[];
}

interface StyleShape {
  readonly back: Mass | null;
  readonly front: Mass | null;
}

const RAD = Math.PI / 180;

/** Points on a circle round c, from one angle to another (degrees, either way), both ends included. */
function arc(c: Vec2, rad: number, from: number, to: number, n: number): Vec2[] {
  return Array.from({ length: n + 1 }, (_, i): Vec2 => {
    const a = (from + ((to - from) * i) / n) * RAD;
    return [c[0] + rad * Math.cos(a), c[1] + rad * Math.sin(a)];
  });
}

/** A point at a distance and an angle (degrees) from another. */
const toward = (p: Vec2, angle: number, d: number): Vec2 => [p[0] + d * Math.cos(angle * RAD), p[1] + d * Math.sin(angle * RAD)];

/** The angle (degrees) from one point to another. */
const angleTo = (a: Vec2, b: Vec2): number => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;

/** The height of the hairline seen from the front, `top` at the middle, across the forehead to the temples. */
const hairline = (top: number, x: number): number => top * (1 - 0.75 * x * x);

/** A root seen from the front, lifted where it would lie below the hairline, so the lock grows out of the cap. */
const rooted = (q: Vec2, top: number, width: number): Vec2 => [q[0], Math.min(q[1], hairline(top, q[0]) - 0.6 * width)];

/**
 * The cap of a head seen from the front: from one temple over the top to the other `m` beyond the head, and back along
 * the hairline across the forehead, `top` at the middle and lower toward the temples; with `notch`, a parting there.
 */
function frontCap(m: number, top: number, notch: number | null, from = 192, to = 348): Vec2[] {
  const hy = (x: number): number => hairline(top, x);
  const line: Vec2[] = [0.97, 0.82, 0.62, 0.4, 0.2, 0, -0.2, -0.4, -0.62, -0.82, -0.97].filter((x) => notch === null || Math.abs(x - notch) >= 0.1).map((x): Vec2 => [x, hy(x)]);
  if (notch !== null) {
    const y = hy(notch);
    line.splice(line.findIndex((q) => q[0] < notch), 0, [notch + 0.06, y], [notch, y - 0.17], [notch - 0.06, y]);
  }
  return [...arc([0, 0], 1 + m, from, to, 14), ...line];
}

/**
 * The cap of a head seen from the side, facing +x: from the forehead over the top and down the back `m` beyond the
 * head, to the nape at angle `nape`, and back along the hairline round the ear to the forehead.
 */
function sideCap(m: number, nape = 128, line: readonly Vec2[] = [[-0.36, 0.5], [-0.14, 0.34], [0.04, 0.2], [0.14, -0.06], [0.24, -0.34], [0.4, -0.6], [0.56, -0.76]]): Vec2[] {
  const out = arc([0, 0], 1 + m, 304, nape, 16);
  out.push(toward([0, 0], nape, 0.9), ...line);
  return out;
}

/** The scatter of messy locks: a number in [-1, 1) from the style's stream. */
const jitter = (rng: Rng): number => rng.range(-1, 1);

function styleShape(style: HairStyle, side: boolean, v: number, p: number, rng: Rng): StyleShape {
  // How far the hair stands off the head, and how much longer its locks are, for its volume.
  const m = 0.04 + 0.08 * v;
  const sleek = 0.03 + 0.05 * v;
  const g = v ** 0.6;
  const px = 0.45 * p;
  switch (style) {
    case 'tufts': {
      if (!side) {
        const top = [200, 222, 246, 270, 294, 318, 340].map((a): Lock => {
          const at = a + 4 * jitter(rng);
          return { at: rooted(toward([0, 0], at, 0.84), -0.6, 0.3), angle: at + 16 * jitter(rng), length: (0.32 + 0.1 * jitter(rng)) * g, width: 0.3, bend: 0.22 * jitter(rng) };
        });
        const fringe = [-0.46, -0.16, 0.14, 0.44].map((x): Lock => ({ at: [x + 0.05 * jitter(rng), -0.74], angle: 90 + 28 * x + 14 * jitter(rng), length: 0.3 * g, width: 0.26, bend: 0.25 * jitter(rng) }));
        return { back: null, front: { caps: [frontCap(m, -0.6, null)], locks: [...top, ...fringe] } };
      }
      const top = [292, 270, 246, 222, 196, 170, 146].map((a): Lock => {
        const at = a + 4 * jitter(rng);
        return { at: toward([0, 0], at, 0.86), angle: at - 22 + 14 * jitter(rng), length: (0.32 + 0.1 * jitter(rng)) * g, width: 0.3, bend: 0.22 * jitter(rng) };
      });
      const fringe: Lock[] = [
        { at: [0.38, -0.78], angle: 62 + 10 * jitter(rng), length: 0.3 * g, width: 0.26, bend: -0.15 },
        { at: [0.2, -0.86], angle: 48 + 10 * jitter(rng), length: 0.32 * g, width: 0.26, bend: -0.15 },
      ];
      return { back: null, front: { caps: [sideCap(m)], locks: [...top, ...fringe] } };
    }
    case 'swept': {
      if (!side) {
        // Locks rooted at the parting sweep over the forehead to the other temple, bowed up as a sweep is.
        const s = p >= 0 ? 1 : -1;
        const roots: Vec2[] = [[px, -0.86], [px - s * 0.12, -0.8], [px + s * 0.1, -0.84]];
        const tips: Vec2[] = [[-s * 0.66, -0.5], [-s * 0.9, -0.34], [-s * 0.36, -0.52]];
        const widths = [0.46, 0.36, 0.38];
        const locks = roots.map((at, i): Lock => ({ at, angle: angleTo(at, tips[i]!), length: Math.hypot(tips[i]![0] - at[0], tips[i]![1] - at[1]) * g ** 0.5, width: widths[i]!, bend: s * 0.16 }));
        return { back: null, front: { caps: [frontCap(m, -0.62, px)], locks } };
      }
      const roots: Vec2[] = [[0.2 + 0.12 * p, -0.88], [0.36 + 0.1 * p, -0.8]];
      const tips: Vec2[] = [[0.98, -0.42], [0.88, -0.3]];
      const locks = roots.map((at, i): Lock => ({ at, angle: angleTo(at, tips[i]!), length: Math.hypot(tips[i]![0] - at[0], tips[i]![1] - at[1]) * g ** 0.5, width: i === 0 ? 0.46 : 0.38, bend: -0.16 }));
      return { back: null, front: { caps: [sideCap(m)], locks } };
    }
    case 'spiky': {
      if (!side) {
        const top = [198, 222, 246, 270, 294, 318, 342].map((a): Lock => ({ at: rooted(toward([0, 0], a, 0.72), -0.6, 0.38), angle: a + 8 * jitter(rng), length: (0.62 + 0.1 * jitter(rng)) * g, width: 0.38, bend: 0.08 * jitter(rng), stiff: 1.25 }));
        const fringe = [-0.32, 0, 0.32].map((x): Lock => ({ at: [x, -0.76], angle: 90 + 50 * x + 8 * jitter(rng), length: 0.32 * g, width: 0.28, stiff: 1.25 }));
        return { back: null, front: { caps: [frontCap(m, -0.6, null)], locks: [...top, ...fringe] } };
      }
      const top = [296, 270, 244, 218, 192, 166].map((a): Lock => ({ at: toward([0, 0], a, 0.72), angle: a - 30 + 8 * jitter(rng), length: (0.64 + 0.1 * jitter(rng)) * g, width: 0.38, bend: 0.08 * jitter(rng), stiff: 1.25 }));
      const fringe: Lock[] = [{ at: [0.36, -0.76], angle: 38, length: 0.38 * g, width: 0.3, stiff: 1.25 }];
      return { back: null, front: { caps: [sideCap(m)], locks: [...top, ...fringe] } };
    }
    case 'bob': {
      if (!side) {
        // Behind the head, a helmet of hair that shows beside the cheeks, and the two sides of it hanging to the jaw.
        const behind: Vec2[] = [...arc([0, 0], 1 + m, 160, 380, 22), [0.55, 0.3], [-0.55, 0.3]];
        const sides = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.6, -0.26], angle: 90 - s * 11, length: 0.9 * g, width: 0.74 + 0.06 * v, end: 'blunt' }));
        // Over the head, the cap and a straight fringe of blunt locks.
        const fringe = [-0.48, -0.16, 0.16, 0.48].map((x): Lock => ({ at: [x + 0.14 * p, -0.8], angle: 90 + 8 * x, length: 0.37, width: 0.36, end: 'round' }));
        return { back: { caps: [behind], locks: sides }, front: { caps: [frontCap(m, -0.6, null, 186, 354)], locks: fringe } };
      }
      // From the side, a helmet over the ear and the back of the head, its ends hanging to the jaw.
      // From the side, a helmet over the ear and the back of the head to the jaw; its hem and its fringe swing.
      const hem = 0.5 + 0.08 * v;
      const cap = [...arc([0, 0], 1 + m, 304, 160, 16), [-(1 + m) * 0.98, hem] as Vec2, [-0.1, hem] as Vec2, [0.1, 0.3] as Vec2, [0.22, -0.06] as Vec2, [0.36, -0.46] as Vec2, [0.54, -0.76] as Vec2];
      const locks: Lock[] = [
        ...[-0.86, -0.52, -0.18].map((x): Lock => ({ at: [x, hem - 0.3], angle: 94, length: 0.42, width: 0.44, end: 'blunt' })),
        { at: [0.44, -0.78], angle: 70, length: 0.36, width: 0.36, end: 'round' },
      ];
      return { back: null, front: { caps: [cap], locks } };
    }
    case 'ponytail':
    case 'bun': {
      if (!side) {
        // Hair drawn back from the face: a sleek cap with its parting, and a wisp at each temple.
        const wisps = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.86, -0.4], angle: 90 + s * 4, length: 0.5 * g, width: 0.17, bend: -s * 0.12 }));
        const front: Mass = { caps: [frontCap(sleek, -0.66, px)], locks: wisps };
        if (style === 'bun') {
          const knot: Vec2 = [0, -0.8];
          return { back: { caps: [], locks: [{ at: knot, angle: -90, length: 0.68 * g, width: 0.38, end: 'ball', stiff: 1.6 }] }, front };
        }
        // A high tail: out of the crown to one side, then hanging beside the head.
        const s = p < 0 ? -1 : 1;
        const knot: Vec2 = [s * 0.42, -0.84];
        const tail: Lock = {
          at: knot,
          angle: s > 0 ? -30 : 210,
          length: 0.5 * g,
          width: 0.4,
          end: 'round',
          then: { from: 0.74, angle: s * 90, length: 1.4 * g, width: 0.44, bend: s * 0.12, end: 'tail' },
        };
        return { back: { caps: [arc(knot, 0.2, 0, 360, 10).slice(0, -1)], locks: [tail] }, front };
      }
      const cap = sideCap(sleek);
      if (style === 'bun') {
        return {
          back: null,
          front: {
            caps: [cap],
            locks: [
              { at: [-0.58, -0.66], angle: 222, length: 0.64 * g, width: 0.38, end: 'ball', stiff: 1.6 },
              { at: [-0.62, 0.46], angle: 112, length: 0.32 * g, width: 0.15, bend: 0.15 },
            ],
          },
        };
      }
      const knot: Vec2 = [-0.84, -0.52];
      const tail: Lock = { at: knot, angle: 158, length: 0.44 * g, width: 0.4, end: 'round', then: { from: 0.74, angle: -56, length: 1.36 * g, width: 0.44, bend: -0.1, end: 'tail' } };
      return { back: null, front: { caps: [cap, arc(knot, 0.2, 0, 360, 10).slice(0, -1)], locks: [tail] } };
    }
    case 'cowlick': {
      // Short hair with a hairline of little flicks, and one tuft at the crown that will not lie down.
      if (!side) {
        const flicks = [-0.56, -0.28, 0, 0.28, 0.56].map((x): Lock => ({ at: [x, -0.74], angle: 90 + 30 * x + 12 * jitter(rng), length: 0.2 * g, width: 0.22, bend: 0.2 * jitter(rng) }));
        const tuft: Lock = { at: [0.18 + 0.2 * p, -0.86], angle: -76, length: 0.56 * g, width: 0.27, bend: 0.3 };
        return { back: null, front: { caps: [frontCap(0.03 + 0.05 * v, -0.62, null)], locks: [...flicks, tuft] } };
      }
      const flicks: Lock[] = [
        { at: [0.38, -0.76], angle: 58, length: 0.22 * g, width: 0.22, bend: -0.15 },
        { at: [0.22, -0.84], angle: 44, length: 0.24 * g, width: 0.22, bend: -0.15 },
      ];
      const tuft: Lock = { at: [-0.12, -0.88], angle: -112, length: 0.56 * g, width: 0.27, bend: 0.3 };
      return { back: null, front: { caps: [sideCap(0.03 + 0.05 * v)], locks: [...flicks, tuft] } };
    }
  }
}

/**
 * The shape of a lock along its length: pairs of a share s of its length and its half width there, root to tip (the
 * tip itself, where it is 0, left out). A point bulges and tapers; a round end is as round as the lock is wide; a ball
 * sits on a short neck.
 */
function profile(end: End, length: number, width: number): [number, number][] {
  const h = width / 2;
  const sin = (deg: number): number => Math.sin(deg * RAD);
  const cos = (deg: number): number => Math.cos(deg * RAD);
  if (end === 'point') {
    return Array.from({ length: 12 }, (_, i): [number, number] => {
      const s = 1 - (1 - i / 12) ** 1.25;
      return [s, h * (1 - s) ** 0.9 * (1 + 0.8 * s)];
    });
  }
  if (end === 'tail') {
    // Swells from the tie and tapers to a point: a tail of hair.
    return Array.from({ length: 13 }, (_, i): [number, number] => {
      const s = 1 - (1 - i / 13) ** 1.2;
      return [s, h * (1 - s) ** 0.6 * (1 + 1.4 * s)];
    });
  }
  if (end === 'round' || end === 'blunt') {
    // A body that swells a little, and an end as round as it is wide, or blunt with round corners.
    const e = end === 'round' ? 1.1 : 0.42;
    const s0 = Math.max(0.3, 1 - (h * e) / length);
    const body = Array.from({ length: 8 }, (_, i): [number, number] => {
      const s = (s0 * i) / 8;
      return [s, h * (1 + 0.12 * sin((180 * i) / 8))];
    });
    const corner = end === 'round' ? [0, 20, 40, 60, 75] : [0, 30, 50, 65, 78];
    return [...body, ...corner.map((a): [number, number] => [s0 + (1 - s0) * sin(a), h * cos(a) ** (end === 'round' ? 1 : 0.5)])];
  }
  const b = Math.min(0.46 * length, width * 0.85);
  const c = 1 - b / length;
  // The neck, from the root to where the ball starts; a short one is its root alone.
  const start = 1 - (2 * b) / length;
  const neck = (start > 0.16 ? [0, 0.5 * start, start] : [0]).map((s): [number, number] => [s, h * (1 - 0.25 * s)]);
  const ball = [-60, -40, -20, 0, 20, 40, 60, 76].map((a): [number, number] => [c + (b / length) * sin(a), b * cos(a)]);
  return [...neck, ...ball.filter(([s]) => s > neck[neck.length - 1]![0] + 0.02).map(([s, w]): [number, number] => [s, Math.max(w, s < c ? h * (1 - 0.25 * s) * 0.6 : 0)])];
}

/** The outline of a lock in its own space: its root at the origin and its tip at (length, 0). */
export function lockOutline(length: number, width: number, bend: number, end: End): Vec2[] {
  const spine = (s: number): Vec2 => [length * s, 2 * bend * length * s * (1 - s)];
  const normal = (s: number): Vec2 => {
    const dx = length;
    const dy = 2 * bend * length * (1 - 2 * s);
    const d = Math.hypot(dx, dy);
    return [-dy / d, dx / d];
  };
  const shape = profile(end, length, width);
  const sideOf = (sign: number): Vec2[] =>
    shape.map(([s, h]): Vec2 => {
      const c = spine(s);
      const nn = normal(s);
      return [c[0] + nn[0] * h * sign, c[1] + nn[1] * h * sign];
    });
  const a = sideOf(1);
  const b = sideOf(-1).reverse();
  // The round root, behind the root: its end turns in a disc of its own, whatever the lock's lean.
  const n0 = normal(0);
  const base = Math.atan2(n0[1], n0[0]);
  const h0 = width / 2;
  const root = [1, 2, 3].map((k): Vec2 => {
    const t = base - Math.PI - (Math.PI * k) / 4;
    return [h0 * Math.cos(t), h0 * Math.sin(t)];
  });
  return [...a, [length, 0], ...b, ...root];
}

const mirrorLock = (l: Lock): Lock => ({
  ...l,
  at: [-l.at[0], l.at[1]],
  angle: 180 - l.angle,
  ...(l.bend === undefined ? {} : { bend: -l.bend }),
  ...(l.then ? { then: { ...l.then, angle: -l.then.angle, ...(l.then.bend === undefined ? {} : { bend: -l.then.bend }) } } : {}),
});
const mirrorMass = (m: Mass | null): Mass | null => (m === null ? null : { caps: m.caps.map((c) => c.map((q): Vec2 => [-q[0], q[1]]).reverse()), locks: m.locks.map(mirrorLock) });

/**
 * A head of hair: one or two masses, each outlined as one silhouette, of locks that swing on springs. Mount `back`
 * before the head and `front` after it and its face, in the head's space (its centre, radius `r`); figure({ hair })
 * does that itself. Styles: 'tufts' (short and messy), 'swept' (a fringe swept from the parting over the forehead),
 * 'spiky', 'bob' (to the jaw, with a blunt fringe), 'ponytail', 'bun', 'cowlick' (short, with one tuft standing up).
 *
 *   const h = hair({ id: 'hero-hair', r: 120, style: 'bob', color: 'dark.plum' });
 *   group({ id: 'hero-head', children: [h.back!, circle({ id: 'hero-ball', r: 120, fill: 'light.cream' }), ...faceNodes, h.front!] })
 */
export function hair(o: HairOptions): Hair {
  const where = `hair("${o?.id}")`;
  checkKeys(where, o, ['id', 'r', 'view', 'ink', 'lit', 'style', 'color', 'volume', 'parting', 'spring', 'breeze', 'seed']);
  if (typeof o.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(o.id)) fail(where, `id must be a string of letters, digits, "_", "." or "-", starting with a letter; got ${JSON.stringify(o.id)}`);
  const r = num(where, 'r', o.r, 4, 4000);
  const view = o.view ?? 'front';
  if (!VIEWS.includes(view)) fail(where, `view must be one of ${VIEWS.join(', ')}, got ${JSON.stringify(view)}`);
  if (o.lit !== undefined && typeof o.lit !== 'boolean') fail(where, `lit must be true or false, got ${JSON.stringify(o.lit)}`);
  return hairOf(where, o.id, r, view, o.ink ?? true, o.lit ?? true, o);
}

/** The keys of a HairLook: what figure({ hair }) takes. */
export const HAIR_LOOK_KEYS = ['style', 'color', 'volume', 'parting', 'spring', 'breeze', 'seed'] as const;

/** A head of hair for a head of radius r, checked; what hair() and figure({ hair }) both build. */
export function hairOf(where: string, id: string, r: number, view: View, ink: Ink, lit: boolean, look: HairLook): Hair {
  if (look === null || typeof look !== 'object') fail(where, `hair must be { style, color, ... }, got ${JSON.stringify(look)}`);
  if (!HAIR_STYLES.includes(look.style)) fail(where, `hair style must be one of ${HAIR_STYLES.join(', ')}, got ${JSON.stringify(look.style)}`);
  if (typeof look.color !== 'string' || look.color.length === 0) fail(where, `hair color must be a colour of the palette, got ${JSON.stringify(look.color)}`);
  const volume = look.volume === undefined ? 1 : num(where, 'hair volume', look.volume, HAIR_VOLUME.least, HAIR_VOLUME.most);
  const parting = look.parting === undefined ? (look.style === 'swept' ? 0.4 : 0) : num(where, 'hair parting', look.parting, -1, 1);
  const breeze = look.breeze === undefined ? 0 : num(where, 'hair breeze', look.breeze, 0, 1);
  const seed = look.seed === undefined ? 1 : num(where, 'hair seed', look.seed, -1e9, 1e9);
  let base: SpringParams;
  try {
    base = springParams(look.spring ?? HAIR_SPRING);
  } catch (e) {
    fail(where, `hair spring: ${(e as Error).message}`);
  }
  if (look.spring !== undefined && typeof look.spring === 'object' && look.spring !== null) checkKeys(`${where} hair spring`, look.spring, ['f', 'z', 'r']);

  const rng = new Rng(seed, `hair:${look.style}`);
  const side = view !== 'front';
  // Seen from the left, the hair is the hair seen from the right, mirrored with the head.
  let shape = styleShape(look.style, side, volume, parting, rng.stream('shape'));
  if (view === 'left') shape = { back: mirrorMass(shape.back), front: mirrorMass(shape.front) };
  const springs = rng.stream('springs');
  const locks: string[] = [];
  const wind = breeze * BREEZE * r;

  /** A lock: a group at its root, turned toward its tip, that sways; `at` in units of the head's radius. */
  const lockNode = (lid: string, l: Omit<Lock, 'at' | 'then'> & { then?: Lock['then'] }, at: Vec2, rotation: number): GroupNode => {
    const length = l.length * r;
    const width = l.width * r;
    // A longer lock swings slower; each its own a little, from the seed.
    const f = base.f * Math.min(1.4, Math.max(0.7, (0.6 / l.length) ** 0.4)) * (l.stiff ?? 1) * (1 + 0.08 * springs.range(-1, 1));
    const z = base.z * (1 + 0.1 * springs.range(-1, 1));
    const spring = { f: Math.round(f * 1000) / 1000, z: Math.round(z * 1000) / 1000, r: base.r };
    locks.push(lid);
    const children: SceneNode[] = [region({ id: `${lid}-shape`, points: lockOutline(length, width, l.bend ?? 0, l.end ?? 'point'), smooth: l.end === 'point' || l.end === 'tail' || l.end === undefined ? 0.75 : 1, fill: look.color, lit })];
    // A tail's second part hangs on the first, rooted inside it.
    if (l.then) children.push(lockNode(`${lid}-end`, l.then, [l.then.from * l.length, 0], l.then.angle));
    return group({ id: lid, at: [at[0] * r, at[1] * r], rotation, sway: { tip: [length, 0], spring, ...(wind > 0 ? { breeze: wind } : {}) }, children });
  };

  const massNode = (mass: 'back' | 'front', m: Mass | null): GroupNode | null => {
    if (m === null) return null;
    const mid = `${id}-${mass}`;
    const caps = m.caps.map((c, i) => region({ id: m.caps.length === 1 ? `${mid}-cap` : `${mid}-cap-${i + 1}`, points: c.map((q): Vec2 => [q[0] * r, q[1] * r]), smooth: 0.85, fill: look.color, lit }));
    const ls = m.locks.map((l, i) => lockNode(`${mid}-${i + 1}`, l, l.at, l.angle));
    return group({ id: mid, ...(ink === undefined ? {} : { ink }), children: [...caps, ...ls] });
  };
  return { id, style: look.style, view, back: massNode('back', shape.back), front: massNode('front', shape.front), locks };
}
