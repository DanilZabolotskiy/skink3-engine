// Hair: a head of hair as one or two masses, each outlined as one silhouette. A mass is a cap that hugs the head and a
// few clumps (locks) rooted in it, each a group that swings on a spring about its root (a group's sway), so the hair
// lags as the head moves, swings past its rest when the head stops, jolts on a shake and settles. The back mass lies
// behind the head, the front mass over it and over the face, so the hair wraps the ball of the head. Line hair (style
// 'lines') is a few strokes of ink instead, in strands.ts.

import { springParams, type SpringParams, type SpringSpec } from '../core/dynamics.ts';
import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { celTone } from '../look/cel.ts';
import { HIGHLIGHT_HUE, lightTone, SHADOW_HUE, SHINE } from '../look/color.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, group, num, region } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { INK_DEFAULTS } from '../look/ink.ts';
import { VIEWS, type View } from './body.ts';
import type { Ink } from './limb.ts';
import { HAIR_STRANDS, lineHair, STRAND_WEIGHT } from './strands.ts';

export type HairStyle = 'tufts' | 'swept' | 'spiky' | 'shaggy' | 'bob' | 'ponytail' | 'bun' | 'cowlick' | 'lines';

export const HAIR_STYLES: readonly HairStyle[] = ['tufts', 'swept', 'spiky', 'shaggy', 'bob', 'ponytail', 'bun', 'cowlick', 'lines'];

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

/**
 * The three tones a colour of hair is drawn in: its cel shadow, itself and its shine, with the shadow and highlight
 * hues of a palette's tones (by default the engine's). With the engine's, an orange (hue 20 to 30, saturated) keeps
 * orange in all three: its shadow leans red and its shine gold.
 */
export function hairRamp(hex: string, hues: { shadowHue?: number | null; highlightHue?: number | null } = {}): { readonly shadow: string; readonly base: string; readonly shine: string } {
  const shadow = hues.shadowHue === undefined ? SHADOW_HUE : hues.shadowHue;
  const light = hues.highlightHue === undefined ? HIGHLIGHT_HUE : hues.highlightHue;
  return { shadow: celTone(hex, 1, shadow), base: hex, shine: lightTone(hex, SHINE, light) };
}

/** How a head of hair looks and moves: everything but where it is mounted. */
export interface HairLook {
  style: HairStyle;
  /** The colour of the hair; of line hair, the colour of its lines: give the ink's. */
  color: ColorRef;
  /** 0.6 (close to the head, short locks) to 1.6 (full); default 1. */
  volume?: number;
  /** Where the hair parts, -1 to 1: from the front, the left of the screen to the right; from the side, toward the face. Default 0, 0.4 for 'swept' and -0.5 for 'lines'. */
  parting?: number;
  /** The spring of a lock of the middle length (a preset or { f, z, r }); default HAIR_SPRING. */
  spring?: SpringSpec;
  /** A gentle wind the locks sway in, 0 (none) to 1 (brisk); default 0. */
  breeze?: number;
  /** The seed of the scatter of messy locks and of each lock's own spring; default 1. */
  seed?: number;
  /** Line hair only: how many strands, 3 to 6; default 4. */
  strands?: number;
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
  /** Line hair only: the width of a strand at its root, in the head's units; default the outline's (ink) width, 1.1 times. */
  weight?: number;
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
  /** A streak of shine along it, on its lit side. */
  readonly shine?: boolean;
  /** Under the caps of its mass: only what of it reaches past them shows. */
  readonly under?: boolean;
}

interface Mass {
  /** The static outlines of the mass, in units of the head's radius: a cap, a knot. */
  readonly caps: readonly (readonly Vec2[])[];
  /** Streaks of shine on the caps. */
  readonly shines?: readonly CapShine[];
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

/** The middle of the hairline seen from the front (y, in radii of the head, up is -), high enough for a fringe of points. */
const TOP = -0.72;

/**
 * Where the hair keeps off the face, in radii of the head (up is -). From the front, over the eyes and the ends of the
 * brows (`BROW_SPAN` either side of the middle), it reaches no lower than `BROW_CLEAR`; over the arch of the brows
 * (`ARCH_SPAN` either side), no lower than `ARCH_CLEAR`, above them raised in surprise (0.55 above the middle) with their
 * ink. From a side (facing +x), in front of `SIDE_FACE_FROM` it reaches no lower than `SIDE_BROW_CLEAR`: the face of a
 * side view (a face of radius 0.74 put 0.37 toward the front) shows whole, its eye, its brow raised and the temple
 * behind them; only behind it does the hair come down, in front of the ear and behind it.
 */
export const BROW_CLEAR = -0.5;
export const BROW_SPAN = 0.62;
export const ARCH_CLEAR = -0.58;
export const ARCH_SPAN = 0.48;
export const SIDE_FACE_FROM = 0;
export const SIDE_BROW_CLEAR = -0.4;

/** The height of the hairline seen from the front, `top` at the middle, across the forehead to the temples. */
const hairline = (top: number, x: number): number => top * (1 - 0.62 * x * x);

/** A root seen from the front, lifted where it would lie below the hairline, so the lock grows out of the cap. */
const rooted = (q: Vec2, top: number, width: number): Vec2 => [q[0], Math.min(q[1], hairline(top, q[0]) - 0.6 * width)];

/**
 * The cap of a head seen from the front: from one temple over the top to the other `m` beyond the head, and back along
 * the hairline across the forehead, `top` at the middle and lower toward the temples; with `notch`, a parting there.
 */
function frontCap(m: number, top: number, notch: number | null, from = 192, to = 348): Vec2[] {
  const hy = (x: number): number => hairline(top, x);
  // The hair stands off the head fully over the top and less toward the temples, so it ends at them without a corner.
  const over = arc([0, 0], 1, from, to, 14).map((q, i): Vec2 => {
    const k = 1 + m * (0.3 + 0.7 * Math.sin((Math.PI * i) / 14) ** 0.6);
    return [q[0] * k, q[1] * k];
  });
  // The hairline runs between the ends of the arc, inside them.
  const inside = (x: number): boolean => x > over[0]![0] + 0.06 && x < over[14]![0] - 0.06;
  const line: Vec2[] = [0.97, 0.82, 0.62, 0.4, 0.2, 0, -0.2, -0.4, -0.62, -0.82, -0.97].filter((x) => inside(x) && (notch === null || Math.abs(x - notch) >= 0.1)).map((x): Vec2 => [x, hy(x)]);
  if (notch !== null) {
    const y = hy(notch);
    line.splice(line.findIndex((q) => q[0] < notch), 0, [notch + 0.06, y], [notch, y - 0.17], [notch - 0.06, y]);
  }
  return [...over, ...line];
}

/**
 * The cap of a head seen from the side, facing +x: from the forehead over the top and down the back `m` beyond the
 * head, to the nape at angle `nape`, and back along the hairline round the ear to the forehead.
 */
function sideCap(m: number, nape = 140, line: readonly Vec2[] = [[-0.56, 0.5], [-0.38, 0.3], [-0.27, 0.1], [-0.16, 0.02], [-0.1, -0.06], [-0.08, -0.32], [-0.03, -0.46], [0.1, -0.52], [0.26, -0.59], [0.42, -0.68], [0.56, -0.79]]): Vec2[] {
  const out = arc([0, 0], 1 + m, 304, nape, 16);
  out.push(toward([0, 0], nape, 0.9), ...line);
  return out;
}

/** The scatter of messy locks: a number in [-1, 1) from the style's stream. */
const jitter = (rng: Rng): number => rng.range(-1, 1);

/** A lock from its root to its tip, as wide as `width` at the root. */
const strand = (at: Vec2, tip: Vec2, width: number, o: Partial<Omit<Lock, 'at' | 'angle' | 'length' | 'width'>> = {}): Lock => ({ at, angle: angleTo(at, tip), length: Math.hypot(tip[0] - at[0], tip[1] - at[1]), width, ...o });

/** Locks round the head, rooted `rr` from its middle at these angles (degrees), each from `make` (its tilt off the line out from the middle, its length, ...). */
function around(angles: readonly number[], rr: number, make: (a: number, i: number) => Omit<Lock, 'at' | 'angle'> & { tilt: number }, root?: (q: Vec2, width: number) => Vec2): Lock[] {
  return angles.map((a, i) => {
    const { tilt, ...l } = make(a, i);
    const q = toward([0, 0], a, rr);
    return { ...l, at: root ? root(q, l.width) : q, angle: a + tilt };
  });
}

/** The length from a root along a direction (degrees) to where it meets the circle of radius `to` round the middle. */
function reach(at: Vec2, angle: number, to: number): number {
  const u: Vec2 = [Math.cos(angle * RAD), Math.sin(angle * RAD)];
  const b = at[0] * u[0] + at[1] * u[1];
  return -b + Math.sqrt(Math.max(0, b * b - (at[0] * at[0] + at[1] * at[1]) + to * to));
}

/**
 * Locks under the cap that break its outline: rooted `rr` from the middle at these angles (degrees), each turned `tilt`
 * off the line out from the middle, its tip `to` from the middle; only their points past the cap show.
 */
function layered(angles: readonly number[], rr: number, make: (a: number, i: number) => Omit<Lock, 'at' | 'angle' | 'length'> & { tilt: number; to: number }, root?: (q: Vec2, width: number) => Vec2): Lock[] {
  return angles.map((a, i) => {
    const { tilt, to, ...l } = make(a, i);
    const q = toward([0, 0], a, rr);
    const at = root ? root(q, l.width) : q;
    return { ...l, at, angle: a + tilt, length: reach(at, a + tilt, to), under: true };
  });
}

/**
 * A fringe seen from the front: points hanging from the hairline, roots `rootY`, their tips between `tipY` and a
 * little higher, scattered by the seed, each leaning out from the middle by `lean` of its place.
 */
function fringe(xs: readonly number[], rootY: number, tipY: number, width: number, lean: number, rng: Rng): Lock[] {
  return xs.map((x) => {
    const at: Vec2 = [x + 0.03 * jitter(rng), rootY];
    const tip: Vec2 = [x + lean * x + 0.05 * jitter(rng), tipY - 0.04 * (1 + jitter(rng))];
    return strand(at, tip, width, { bend: 0.18 * jitter(rng) });
  });
}

/** A streak of shine on a cap: along points of the cap, `width` wide at its middle. */
interface CapShine {
  readonly spine: readonly Vec2[];
  readonly width: number;
}

/** A streak of shine along an arc of the cap, round the middle of the head. */
const arcShine = (rr: number, from: number, to: number, width: number): CapShine => ({ spine: arc([0, 0], rr, from, to, 6), width });

function styleShape(style: Exclude<HairStyle, 'lines'>, side: boolean, v: number, p: number, rng: Rng): StyleShape {
  // How far the hair stands off the head, and how much longer its locks are, for its volume.
  const m = 0.04 + 0.08 * v;
  const sleek = 0.03 + 0.05 * v;
  const g = v ** 0.6;
  const px = 0.45 * p;
  const j = (): number => jitter(rng);
  const inCap = (q: Vec2, width: number): Vec2 => rooted(q, TOP, width);
  /** From the side, a root whose round end would reach in front of the hairline is set high enough that it stays above the temple. */
  const temple = (q: Vec2, width: number): Vec2 => (q[0] + width / 2 > SIDE_FACE_FROM ? [q[0], Math.min(q[1], SIDE_BROW_CLEAR - 0.1 - width / 2)] : q);
  /** From the side, points under the cap that break its hairline: in front of the ear, behind it and at the nape. */
  const edges = (k = 1): Lock[] => [
    { at: [-0.2, -0.3], angle: 100, length: 0.3 * k, width: 0.22, bend: 0.1, under: true },
    { at: [-0.36, -0.04], angle: 116, length: 0.34 * k, width: 0.26, bend: 0.12, under: true },
    { at: [-0.58, 0.34], angle: 110, length: 0.34 * k, width: 0.28, bend: 0.12, under: true },
  ];
  switch (style) {
    case 'tufts': {
      if (!side) {
        // Short messy tufts all round the crown and out over the ears, and a fringe of points.
        const crown = around([196, 216, 238, 260, 282, 304, 326, 346], 0.84, (_, i) => ({ tilt: 18 * j(), length: (0.36 + 0.08 * j()) * g, width: 0.3, bend: 0.22 * j(), shine: i === 1 || i === 2 }), inCap);
        const ears = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.84, -0.5], angle: 90 - s * 42 + 8 * j(), length: 0.3 * g, width: 0.26, bend: -s * 0.18 }));
        return { back: null, front: { caps: [frontCap(m, TOP, null)], locks: [...crown, ...ears, ...fringe([-0.44, -0.16, 0.12, 0.4], -0.8, -0.6, 0.24, 0.1, rng)] } };
      }
      // From the side: tufts that lie back over the head and stick out past it, one over the top with its shine, and points
      // at the forehead, round the ear and at the nape.
      const crown = layered([284, 256, 228, 200, 172], 0.62, (a) => ({ tilt: -40 + (a < 200 ? 14 : 0) + 8 * j(), to: 1 + m + (0.26 + 0.05 * j()) * g, width: 0.42, bend: 0.14 * j() }), temple);
      const over: Lock = { at: [0.3, -0.82], angle: 206, length: 0.46 * g, width: 0.3, bend: 0.14, shine: true };
      const front = [strand([0.38, -0.8], [0.62, -0.56], 0.26, { bend: -0.15 }), strand([0.2, -0.88], [0.46, -0.6], 0.26, { bend: -0.15 })];
      return { back: null, front: { caps: [sideCap(m)], locks: [...crown, ...edges(g), over, ...front] } };
    }
    case 'swept': {
      if (!side) {
        // Locks rooted at the parting sweep over the forehead to the other temple, bowed up as a sweep is, their ends
        // points above the brows; a few fall the other way, and short ones break the crown and flick at the temples.
        const s = p >= 0 ? 1 : -1;
        // Rooted in a fan beside the parting, half way down from the top of the head to the hairline, so a root stays
        // in the cap at any parting and volume.
        const root = (x: number): Vec2 => [x, Math.min(-0.62, (hairline(-0.84, x) - Math.sqrt(Math.max(0, 1 - x * x))) / 2)];
        const tips: [number, Vec2, number][] = [
          [px - s * 0.11, [-s * 0.86, -0.54], 0.36],
          [px - s * 0.15, [-s * 0.6, -0.67], 0.44],
          [px - s * 0.19, [-s * 0.3, -0.7], 0.38],
          [px - s * 0.23, [px - s * 0.47, -0.7], 0.3],
        ];
        const sweep = tips.map(([x, tip, w], i) => strand(root(x), tip, w, { bend: s * 0.12, stiff: 1.3, shine: i === 1 }));
        const other = [strand(root(px + s * 0.16), [s * 0.42, -0.64], 0.3, { bend: -s * 0.1 }), strand([s * 0.66, -0.7], [s * 0.92, -0.36], 0.24)];
        const crown = layered(s > 0 ? [292, 322] : [218, 248], 0.74, (a) => ({ tilt: (a < 270 ? -1 : 1) * 34, to: 1 + m + 0.14 * g, width: 0.3 }), (q, w) => rooted(q, -0.84, w));
        const temples = ([-1, 1] as const).map((t): Lock => ({ at: [t * 0.8, -0.62], angle: 90 - t * 14, length: 0.38 * g, width: 0.26, bend: -t * 0.1, under: true }));
        return { back: null, front: { caps: [frontCap(m, -0.84, px, 196, 344)], locks: [...temples, ...crown, ...other, ...sweep] } };
      }
      // From the side: the sweep runs forward over the forehead to points above the brow; the crown and the back lie back.
      const sweep = [strand([0.04 + 0.1 * p, -0.94], [0.86, -0.57], 0.46, { bend: -0.16, shine: true }), strand([0.3 + 0.06 * p, -0.86], [0.7, -0.58], 0.34, { bend: -0.14 })];
      const back = layered([266, 238, 210, 182], 0.64, () => ({ tilt: -46 + 6 * j(), to: 1 + m + (0.26 + 0.04 * j()) * g, width: 0.4, bend: 0.12 }));
      return { back: null, front: { caps: [sideCap(m)], locks: [...back, ...edges(0.75 * g), ...sweep] } };
    }
    case 'spiky': {
      if (!side) {
        const top = around([194, 214, 236, 258, 282, 304, 326, 346], 0.74, (_, i) => ({ tilt: 8 * j(), length: (0.6 + 0.1 * j()) * g, width: 0.38, bend: 0.08 * j(), stiff: 1.25, shine: i === 1 || i === 2 }), inCap);
        const front = fringe([-0.34, -0.06, 0.24], -0.8, -0.6, 0.28, 0.3, rng).map((l): Lock => ({ ...l, bend: 0, stiff: 1.25 }));
        return { back: null, front: { caps: [frontCap(m, TOP, null)], locks: [...top, ...front] } };
      }
      const top = layered([282, 258, 234, 210, 186, 164, 146], 0.6, () => ({ tilt: -34 + 8 * j(), to: 1 + m + (0.4 + 0.06 * j()) * g, width: 0.42, bend: 0.06 * j(), stiff: 1.25 }), temple);
      const over: Lock = { at: [0.3, -0.8], angle: 234, length: 0.64 * g, width: 0.36, stiff: 1.25, shine: true };
      return { back: null, front: { caps: [sideCap(m)], locks: [...top, ...edges(g), over, strand([0.36, -0.78], [0.64, -0.56], 0.3, { stiff: 1.25 })] } };
    }
    case 'shaggy': {
      if (!side) {
        // A mop: layered points all round the crown swept out to the sides, a ragged fringe, points over the ears, and
        // behind the head clumps that show beside the cheeks and above the crown.
        const behind: Vec2[] = [...arc([0, 0], 1 + m, 150, 390, 24)];
        const clumps = ([-1, 1] as const).flatMap((s): Lock[] => [
          { at: [s * 0.62, -0.42], angle: 90 - s * 34, length: 0.78 * g, width: 0.46, bend: -s * 0.12, shine: s < 0 },
          { at: [s * 0.68, -0.14], angle: 90 - s * 20, length: 0.64 * g, width: 0.42, bend: -s * 0.1 },
          { at: [s * 0.6, 0.1], angle: 90 - s * 8, length: 0.48 * g, width: 0.36 },
        ]);
        const bumps = around([218, 270, 322], 0.88, (a) => ({ tilt: (a - 270) * 0.3, length: 0.34 * g, width: 0.4 }));
        const crown = around([198, 220, 242, 264, 288, 312, 336], 0.84, (a, i) => ({ tilt: (a < 270 ? -1 : 1) * 24 + 10 * j(), length: (0.42 + 0.06 * j()) * g, width: 0.34, bend: (a < 270 ? -1 : 1) * 0.18, shine: i === 1 || i === 2 }), inCap);
        const ears = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.84, -0.5], angle: 90 - s * 22, length: 0.5 * g, width: 0.3, bend: -s * 0.2 }));
        return {
          back: { caps: [behind], locks: [...clumps, ...bumps] },
          front: { caps: [frontCap(m, TOP, null)], locks: [...crown, ...ears, ...fringe([-0.48, -0.24, 0, 0.24, 0.48], -0.8, -0.6, 0.26, 0.16, rng)] },
        };
      }
      // From the side: points round the crown and down the back to the nape, a fringe of points and a lock over the ear.
      const crown = layered([280, 254, 228, 202, 176, 150], 0.6, () => ({ tilt: -50 + 8 * j(), to: 1 + m + (0.3 + 0.05 * j()) * g, width: 0.44, bend: 0.16 }), temple);
      const over: Lock[] = [{ at: [0.24, -0.86], angle: 206, length: 0.5 * g, width: 0.32, bend: 0.16, shine: true }, { at: [-0.46, -0.64], angle: 138, length: 0.46 * g, width: 0.3, bend: 0.12 }];
      const front = [strand([0.08, -0.94], [0.34, -0.66], 0.26, { bend: -0.12 }), strand([0.22, -0.9], [0.52, -0.6], 0.26, { bend: -0.14 }), strand([0.4, -0.8], [0.68, -0.56], 0.24, { bend: -0.14 })];
      return { back: null, front: { caps: [sideCap(m, 136)], locks: [...crown, ...edges(1.1 * g), ...over, ...front] } };
    }
    case 'bob': {
      if (!side) {
        // Behind the head, clumps that hang beside the cheeks to the jaw, round-ended at different lengths, and bumps
        // above the crown. Over the head, the cap with a streak of shine, a fringe of points and a lock at each temple.
        const behind: Vec2[] = [...arc([0, 0], 1 + m, 160, 380, 22), [0.55, 0.3], [-0.55, 0.3]];
        const clumps = ([-1, 1] as const).flatMap((s): Lock[] => [
          { at: [s * 0.66, -0.36], angle: 90 - s * 22, length: 0.92 * g, width: 0.5, end: 'round', bend: -s * 0.06, shine: s < 0 },
          { at: [s * 0.6, -0.2], angle: 90 - s * 9, length: 0.84 * g, width: 0.44, end: 'round' },
        ]);
        const bumps = around([236, 304], 0.9, (a) => ({ tilt: a < 270 ? -14 : 14, length: 0.36 * g, width: 0.36, end: 'round' as const }));
        const temples = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.84, -0.48], angle: 90 - s * 6, length: 0.5 * g, width: 0.3, bend: s * 0.1 }));
        const flyaway: Lock = { at: toward([0, 0], 262, 0.88), angle: 248, length: 0.24 * g, width: 0.2, bend: 0.3 };
        return {
          back: { caps: [behind], locks: [...clumps, ...bumps] },
          front: { caps: [frontCap(m, TOP, null, 186, 354)], locks: [flyaway, ...temples, ...fringe([-0.5, -0.25, 0, 0.25, 0.5].map((x) => x + 0.1 * p), -0.8, -0.6, 0.26, 0.06, rng)], shines: [arcShine(1 + m - 0.1, 222, 258, 0.1)] },
        };
      }
      // From the side: a cap over the top and the back, clumps that hang from it to the jaw at different lengths, a
      // lock in front of the ear, a bump at the crown, and a fringe of points.
      const cap = [...arc([0, 0], 1 + m, 304, 170, 14), [-0.84, 0.12] as Vec2, [-0.42, 0.2] as Vec2, [-0.16, 0.18] as Vec2, [-0.1, -0.08] as Vec2, [-0.06, -0.38] as Vec2, [0.06, -0.5] as Vec2, [0.26, -0.59] as Vec2, [0.42, -0.68] as Vec2, [0.56, -0.79] as Vec2];
      const clumps: Lock[] = [
        { at: [-0.78, -0.3], angle: 100, length: 0.78 * g, width: 0.5, end: 'round', shine: true },
        { at: [-0.54, -0.1], angle: 96, length: 0.66 * g, width: 0.48, end: 'round' },
        { at: [-0.3, -0.02], angle: 93, length: 0.56 * g, width: 0.36, end: 'round' },
        { at: [-0.16, -0.24], angle: 96, length: 0.6 * g, width: 0.22 },
      ];
      const crown = [...layered([236, 200], 0.74, () => ({ tilt: -40, to: 1 + m + 0.1 * g, width: 0.4, end: 'round' as const })), { at: toward([0, 0], 250, 0.9), angle: 226, length: 0.22 * g, width: 0.18, bend: 0.3 }];
      return { back: null, front: { caps: [cap], locks: [...crown, ...clumps, strand([0.3, -0.88], [0.6, -0.58], 0.26), strand([0.46, -0.8], [0.74, -0.56], 0.22)], shines: [arcShine(1 + m - 0.1, 222, 262, 0.1)] } };
    }
    case 'ponytail':
    case 'bun': {
      if (!side) {
        // Hair drawn back from the face: a sleek cap with its parting and a streak of shine, a short fringe of points
        // beside the parting, a wisp at each temple and a flyaway at the crown.
        const wisps = ([-1, 1] as const).map((s): Lock => ({ at: [s * 0.86, -0.48], angle: 90 + s * 6, length: 0.46 * g, width: 0.17, bend: -s * 0.12, stiff: 1.3 }));
        const points = fringe([-0.42, -0.16, 0.14, 0.4].filter((x) => Math.abs(x - px) >= 0.16), -0.84, -0.6, 0.2, 0.1, rng);
        const flyaway: Lock = { at: toward([0, 0], 250, 0.88), angle: 236, length: 0.22 * g, width: 0.16, bend: 0.3 };
        const front: Mass = { caps: [frontCap(sleek, TOP, px)], locks: [flyaway, ...wisps, ...points], shines: [arcShine(1 + sleek - 0.09, px >= 0 ? 214 : 284, px >= 0 ? 252 : 322, 0.09)] };
        if (style === 'bun') {
          const knot: Vec2 = [0, -0.8];
          return { back: { caps: [], locks: [{ at: knot, angle: -90, length: 0.68 * g, width: 0.38, end: 'ball', stiff: 1.6, shine: true }, { at: [0.14, -0.9], angle: -30, length: 0.3 * g, width: 0.14, bend: 0.3 }] }, front };
        }
        // A high tail of two strands: out of the crown to one side, then hanging beside the head.
        const s = p < 0 ? -1 : 1;
        const knot: Vec2 = [s * 0.42, -0.84];
        const tail: Lock = { at: knot, angle: s > 0 ? -30 : 210, length: 0.5 * g, width: 0.4, end: 'round', then: { from: 0.74, angle: s * 90, length: 1.4 * g, width: 0.44, bend: s * 0.12, end: 'tail', shine: true } };
        const strand2: Lock = { at: [knot[0] + s * 0.04, knot[1] + 0.06], angle: s > 0 ? -16 : 196, length: 0.42 * g, width: 0.3, end: 'round', then: { from: 0.7, angle: s * 92, length: 1.16 * g, width: 0.3, bend: s * 0.24, end: 'tail' } };
        return { back: { caps: [arc(knot, 0.2, 0, 360, 10).slice(0, -1)], locks: [tail, strand2] }, front };
      }
      const cap = sideCap(sleek);
      const flyaway: Lock = { at: toward([0, 0], 262, 0.88), angle: 236, length: 0.22 * g, width: 0.16, bend: 0.3 };
      const points = [strand([0.34, -0.86], [0.56, -0.62], 0.2), strand([0.46, -0.8], [0.68, -0.6], 0.16)];
      if (style === 'bun') {
        return {
          back: null,
          front: {
            caps: [cap],
            locks: [
              { at: [-0.58, -0.66], angle: 222, length: 0.64 * g, width: 0.38, end: 'ball', stiff: 1.6, shine: true },
              { at: [-0.62, 0.46], angle: 112, length: 0.32 * g, width: 0.15, bend: 0.15 },
              flyaway,
              ...points,
            ],
          },
        };
      }
      const knot: Vec2 = [-0.84, -0.52];
      const tail: Lock = { at: knot, angle: 158, length: 0.44 * g, width: 0.4, end: 'round', then: { from: 0.74, angle: -56, length: 1.36 * g, width: 0.44, bend: -0.1, end: 'tail', shine: true } };
      const strand2: Lock = { at: [knot[0] + 0.02, knot[1] + 0.08], angle: 168, length: 0.38 * g, width: 0.3, end: 'round', then: { from: 0.7, angle: -66, length: 1.12 * g, width: 0.3, bend: -0.22, end: 'tail' } };
      return { back: null, front: { caps: [cap, arc(knot, 0.2, 0, 360, 10).slice(0, -1)], locks: [tail, strand2, flyaway, ...points] } };
    }
    case 'cowlick': {
      // Short hair with a fringe of little points, and one tuft at the crown that will not lie down.
      const cm = 0.03 + 0.05 * v;
      if (!side) {
        const tuft: Lock = { at: [0.18 + 0.2 * p, -0.86], angle: -76, length: 0.56 * g, width: 0.27, bend: 0.3, shine: true };
        const crown = around([214, 326], 0.86, (a) => ({ tilt: a < 270 ? -20 : 20, length: 0.22 * g, width: 0.22 }), inCap);
        return { back: null, front: { caps: [frontCap(cm, TOP, null)], locks: [...crown, ...fringe([-0.5, -0.25, 0, 0.25, 0.5], -0.8, -0.6, 0.22, 0.1, rng), tuft] } };
      }
      const front = [strand([0.38, -0.8], [0.6, -0.6], 0.22, { bend: -0.15 }), strand([0.22, -0.88], [0.46, -0.64], 0.22, { bend: -0.15 })];
      const tuft: Lock = { at: [-0.12, -0.88], angle: -112, length: 0.56 * g, width: 0.27, bend: 0.3, shine: true };
      const back = layered([226, 192, 160], 0.7, () => ({ tilt: -50, to: 1 + cm + 0.12 * g, width: 0.34 }));
      return { back: null, front: { caps: [sideCap(cm)], locks: [...back, ...front, ...edges(0.8 * g), tuft] } };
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

/** The middle line of a lock bowed by `bend`, at a share s of its length, and the unit normal to it there (toward +y). */
function spineOf(length: number, bend: number): { spine: (s: number) => Vec2; normal: (s: number) => Vec2 } {
  return {
    spine: (s) => [length * s, 2 * bend * length * s * (1 - s)],
    normal: (s) => {
      const dx = length;
      const dy = 2 * bend * length * (1 - 2 * s);
      const d = Math.hypot(dx, dy);
      return [-dy / d, dx / d];
    },
  };
}

/** The outline of a lock in its own space: its root at the origin and its tip at (length, 0). */
export function lockOutline(length: number, width: number, bend: number, end: End): Vec2[] {
  const { spine, normal } = spineOf(length, bend);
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

/** Where the shine is: toward the light of a shot by default, from the top left (y down). */
const SHINE_FROM: Vec2 = [-Math.SQRT1_2, -Math.SQRT1_2];

/**
 * A streak of shine along a lock in its own space: a sliver from a seventh of its length to about two thirds, off its
 * middle line on the side `side` (+1: +y), as wide as a fifth of the lock there.
 */
function lockShine(length: number, width: number, bend: number, end: End, side: number): Vec2[] {
  const { spine, normal } = spineOf(length, bend);
  const shape = profile(end, length, width);
  const halfAt = (s: number): number => {
    const k = shape.findIndex(([q]) => q > s);
    if (k <= 0) return k === 0 ? shape[0]![1] : 0;
    const [s0, h0] = shape[k - 1]!;
    const [s1, h1] = shape[k]!;
    return h0 + ((h1 - h0) * (s - s0)) / (s1 - s0);
  };
  const from = 0.14;
  const to = end === 'point' || end === 'tail' ? 0.62 : 0.7;
  const n = 10;
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    const h = halfAt(s);
    const c = spine(s);
    const nn = normal(s);
    const mid = 0.42 * h * side;
    const half = 0.2 * h * Math.sin((Math.PI * i) / n) ** 0.8;
    outer.push([c[0] + nn[0] * (mid + half), c[1] + nn[1] * (mid + half)]);
    inner.push([c[0] + nn[0] * (mid - half), c[1] + nn[1] * (mid - half)]);
  }
  return [...outer, ...inner.slice(1, -1).reverse()];
}

/** A streak of shine along points of a cap: a sliver `width` wide at its middle, tapering to its ends. */
function capShine(c: CapShine): Vec2[] {
  const n = c.spine.length - 1;
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  c.spine.forEach((q, i) => {
    const a = c.spine[Math.max(0, i - 1)]!;
    const b = c.spine[Math.min(n, i + 1)]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nn: Vec2 = [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
    const half = (c.width / 2) * Math.sin((Math.PI * i) / n) ** 0.8;
    outer.push([q[0] + nn[0] * half, q[1] + nn[1] * half]);
    inner.push([q[0] - nn[0] * half, q[1] - nn[1] * half]);
  });
  return [...outer, ...inner.slice(1, -1).reverse()];
}

const mirrorLock = (l: Lock): Lock => ({
  ...l,
  at: [-l.at[0], l.at[1]],
  angle: 180 - l.angle,
  ...(l.bend === undefined ? {} : { bend: -l.bend }),
  ...(l.then ? { then: { ...l.then, angle: -l.then.angle, ...(l.then.bend === undefined ? {} : { bend: -l.then.bend }) } } : {}),
});
const mirrorMass = (m: Mass | null): Mass | null =>
  m === null ? null : { caps: m.caps.map((c) => c.map((q): Vec2 => [-q[0], q[1]]).reverse()), shines: (m.shines ?? []).map((c) => ({ ...c, spine: c.spine.map((q): Vec2 => [-q[0], q[1]]) })), locks: m.locks.map(mirrorLock) };

/**
 * A head of hair: one or two masses, each outlined as one silhouette, of locks that swing on springs. Mount `back`
 * before the head and `front` after it and its face, in the head's space (its centre, radius `r`); figure({ hair })
 * does that itself. Styles: 'tufts' (short and messy), 'swept' (a fringe swept from the parting over the forehead),
 * 'spiky', 'shaggy' (a mop of layered points), 'bob' (to the jaw, with a fringe of points), 'ponytail', 'bun', 'cowlick'
 * (short, with one tuft standing up). Locks under the cap break its outline, the fringe keeps above the brows, and
 * streaks of shine run along the lit side. 'lines': a few strokes of ink from the crown (`strands`, 3 to 6), in the
 * colour of the ink and as wide as the outline, that take the face's state (strandsTo()); it has no back.
 *
 *   const h = hair({ id: 'hero-hair', r: 120, style: 'bob', color: 'dark.plum' });
 *   group({ id: 'hero-head', children: [h.back!, circle({ id: 'hero-ball', r: 120, fill: 'light.cream' }), ...faceNodes, h.front!] })
 */
export function hair(o: HairOptions): Hair {
  const where = `hair("${o?.id}")`;
  checkKeys(where, o, ['id', 'r', 'view', 'ink', 'lit', 'style', 'color', 'volume', 'parting', 'spring', 'breeze', 'seed', 'strands', 'weight']);
  if (typeof o.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(o.id)) fail(where, `id must be a string of letters, digits, "_", "." or "-", starting with a letter; got ${JSON.stringify(o.id)}`);
  const r = num(where, 'r', o.r, 4, 4000);
  const view = o.view ?? 'front';
  if (!VIEWS.includes(view)) fail(where, `view must be one of ${VIEWS.join(', ')}, got ${JSON.stringify(view)}`);
  if (o.lit !== undefined && typeof o.lit !== 'boolean') fail(where, `lit must be true or false, got ${JSON.stringify(o.lit)}`);
  if (o.weight !== undefined && o.style !== 'lines') fail(where, `weight is the width of the strands of line hair (style 'lines'), not of '${o.style}'`);
  const weight = o.weight === undefined ? undefined : num(where, 'weight', o.weight, 0.5, 0.16 * r);
  return hairOf(where, o.id, r, view, o.ink ?? true, o.lit ?? true, o, { ...(weight === undefined ? {} : { weight }) });
}

/** The keys of a HairLook: what figure({ hair }) takes. */
export const HAIR_LOOK_KEYS = ['style', 'color', 'volume', 'parting', 'spring', 'breeze', 'seed', 'strands'] as const;

/**
 * A head of hair for a head of radius r, checked; what hair() and figure({ hair }) both build. `mount`: the size the
 * figure is drawn at (line hair keeps the outline's width on screen), the strands' width given, and the nodes of the
 * face mounted beside it, which its expressions and marks move.
 */
export function hairOf(where: string, id: string, r: number, view: View, ink: Ink, lit: boolean, look: HairLook, mount: { scale?: number; weight?: number; face?: readonly SceneNode[] } = {}): Hair {
  if (look === null || typeof look !== 'object') fail(where, `hair must be { style, color, ... }, got ${JSON.stringify(look)}`);
  if (!HAIR_STYLES.includes(look.style)) fail(where, `hair style must be one of ${HAIR_STYLES.join(', ')}, got ${JSON.stringify(look.style)}`);
  if (typeof look.color !== 'string' || look.color.length === 0) fail(where, `hair color must be a colour of the palette, got ${JSON.stringify(look.color)}`);
  const volume = look.volume === undefined ? 1 : num(where, 'hair volume', look.volume, HAIR_VOLUME.least, HAIR_VOLUME.most);
  const parting = look.parting === undefined ? (look.style === 'swept' ? 0.4 : look.style === 'lines' ? -0.5 : 0) : num(where, 'hair parting', look.parting, -1, 1);
  const breeze = look.breeze === undefined ? 0 : num(where, 'hair breeze', look.breeze, 0, 1);
  const seed = look.seed === undefined ? 1 : num(where, 'hair seed', look.seed, -1e9, 1e9);
  let base: SpringParams;
  try {
    base = springParams(look.spring ?? HAIR_SPRING);
  } catch (e) {
    fail(where, `hair spring: ${(e as Error).message}`);
  }
  if (look.spring !== undefined && typeof look.spring === 'object' && look.spring !== null) checkKeys(`${where} hair spring`, look.spring, ['f', 'z', 'r']);

  if (look.strands !== undefined && look.style !== 'lines') fail(where, `hair strands is the count of line hair's strands (style 'lines'), not of '${look.style}'`);
  if (look.style === 'lines') {
    const n = look.strands ?? HAIR_STRANDS.default;
    if (!Number.isInteger(n) || n < HAIR_STRANDS.least || n > HAIR_STRANDS.most) {
      fail(where, `hair strands must be a whole number from ${HAIR_STRANDS.least} to ${HAIR_STRANDS.most}: a few lines, never a single curl; got ${JSON.stringify(look.strands)}`);
    }
    const inkWidth = typeof ink === 'object' && ink.width !== undefined ? ink.width : INK_DEFAULTS.width;
    const scale = typeof mount.scale === 'number' && mount.scale > 0 ? mount.scale : 1;
    const lines = lineHair({ id, r, view, color: look.color, strands: n, volume, parting, weight: mount.weight ?? (STRAND_WEIGHT * inkWidth) / scale, spring: base, wind: breeze * BREEZE * r, seed });
    const made: Hair = { id, style: look.style, view, back: null, front: lines.front, locks: lines.locks };
    lines.bind(made, mount.face ?? []);
    return made;
  }

  const rng = new Rng(seed, `hair:${look.style}`);
  const side = view !== 'front';
  // Seen from the left, the hair is the hair seen from the right, mirrored with the head.
  let shape = styleShape(look.style, side, volume, parting, rng.stream('shape'));
  if (view === 'left') shape = { back: mirrorMass(shape.back), front: mirrorMass(shape.front) };
  const springs = rng.stream('springs');
  const locks: string[] = [];
  const wind = breeze * BREEZE * r;

  /** A lock: a group at its root, turned toward its tip, that sways; `at` in units of the head's radius, `world` its direction in the head. */
  const lockNode = (lid: string, l: Omit<Lock, 'at' | 'then'> & { then?: Lock['then'] }, at: Vec2, rotation: number, world: number): GroupNode => {
    const length = l.length * r;
    const width = l.width * r;
    // A longer lock swings slower; each its own a little, from the seed.
    const f = base.f * Math.min(1.4, Math.max(0.7, (0.6 / l.length) ** 0.4)) * (l.stiff ?? 1) * (1 + 0.08 * springs.range(-1, 1));
    const z = base.z * (1 + 0.1 * springs.range(-1, 1));
    const spring = { f: Math.round(f * 1000) / 1000, z: Math.round(z * 1000) / 1000, r: base.r };
    locks.push(lid);
    const children: SceneNode[] = [region({ id: `${lid}-shape`, points: lockOutline(length, width, l.bend ?? 0, l.end ?? 'point'), smooth: l.end === 'point' || l.end === 'tail' || l.end === undefined ? 0.75 : 1, fill: look.color, lit })];
    if (l.shine) {
      // On the side of the lock toward the light: its local +y is (-sin, cos) of its direction.
      const toLight = -Math.sin(world * RAD) * SHINE_FROM[0] + Math.cos(world * RAD) * SHINE_FROM[1];
      children.push(region({ id: `${lid}-shine`, points: lockShine(length, width, l.bend ?? 0, l.end ?? 'point', toLight >= 0 ? 1 : -1), smooth: 1, fill: look.color, lit: false, shine: true }));
    }
    // A tail's second part hangs on the first, rooted inside it.
    if (l.then) children.push(lockNode(`${lid}-end`, l.then, [l.then.from * l.length, 0], l.then.angle, world + l.then.angle));
    return group({ id: lid, at: [at[0] * r, at[1] * r], rotation, sway: { tip: [length, 0], spring, ...(wind > 0 ? { breeze: wind } : {}) }, children });
  };

  const massNode = (mass: 'back' | 'front', m: Mass | null): GroupNode | null => {
    if (m === null) return null;
    const mid = `${id}-${mass}`;
    const caps = m.caps.map((c, i) => region({ id: m.caps.length === 1 ? `${mid}-cap` : `${mid}-cap-${i + 1}`, points: c.map((q): Vec2 => [q[0] * r, q[1] * r]), smooth: 0.85, fill: look.color, lit }));
    const shines = (m.shines ?? []).map((c, i) => region({ id: `${mid}-shine-${i + 1}`, points: capShine(c).map((q): Vec2 => [q[0] * r, q[1] * r]), smooth: 1, fill: look.color, lit: false, shine: true }));
    const ls = m.locks.map((l, i) => lockNode(`${mid}-${i + 1}`, l, l.at, l.angle, l.angle));
    const under = ls.filter((_, i) => m.locks[i]!.under);
    const over = ls.filter((_, i) => !m.locks[i]!.under);
    return group({ id: mid, ...(ink === undefined ? {} : { ink }), children: [...under, ...caps, ...shines, ...over] });
  };
  return { id, style: look.style, view, back: massNode('back', shape.back), front: massNode('front', shape.front), locks };
}
