// Toon eyes: an eye as a cartoon draws it, out of a few regions whose outlines are worked out from a handful of numbers.
// The opening is the white; an iris (with a pupil, a shine and two glints) lies in it, cut by it; a thick upper lid of
// ink runs along its top edge and flicks out past its outer corner; a thin lower lid may run under it. The lids are
// lines that move: the upper one comes down (open), tilts (its inner end down in anger, up in sorrow), the lower one
// rises (a squint, a smile), and the opening is what lies between them, so the same numbers draw an eye wide open, cut
// across in anger, a crescent of joy, and shut as a line. Every outline has the same number of points in every state,
// so a state swaps for any other at once. The numbers are in units of a head of radius 100; a face scales them.

import type { Vec2 } from '../core/math.ts';

/** The designs of toon eyes: a dark oval; an iris on a white almond; a dark pupil on a white egg. */
export const TOON_EYES = ['oval', 'almond', 'egg'] as const;
export type ToonEye = (typeof TOON_EYES)[number];

/** The drawing of a toon eye, in units of a head of radius 100. */
export interface ToonDesign {
  /** Half the width of the opening, from its middle to a corner. */
  readonly w: number;
  /** How far the top edge bows up from the line between the corners, and how far the bottom edge bows down. */
  readonly top: number;
  readonly bottom: number;
  /** How full the opening is toward its corners: 1 an oval, below 1 fuller, above 1 pointed. */
  readonly full: number;
  /** How far below the middle the outer corner and the inner corner are (below 0: above). */
  readonly corners: readonly [number, number];
  /** The half width and half height of the iris, as shares of the half width and half height of the opening. */
  readonly iris: readonly [number, number];
  /** How far below the middle of the opening the middle of the iris is, as a share of its half height. */
  readonly irisY: number;
  /** The fill of the iris: the ink (a dark eye), or the face's iris colour. */
  readonly irisFill: 'ink' | 'iris';
  /** The pupil, as a share of the iris; 0: none. */
  readonly pupil: number;
  /** A lighter crescent low in the iris, in the face's iris colour. */
  readonly shine: boolean;
  /** The radius of the big glint and of the small one, as shares of the half width of the iris. */
  readonly glint: number;
  readonly spark: number;
  /** The thickness of the upper lid line, and its share at the inner corner. */
  readonly lid: number;
  readonly inner: number;
  /** How far the flick of the upper lid runs past its root, and its angle above the level, in degrees, on a lid that does not tilt. */
  readonly flick: number;
  readonly flickAngle: number;
  /** The thickness of the lower lid line (0: none), and the stretch of the bottom edge it runs along, outer corner 0. */
  readonly lower: number;
  readonly lowerSpan: readonly [number, number];
  /** The thickness of a ring of ink all round the opening; 0: none. */
  readonly rim: number;
  /** How far the iris goes for a look, as a share of the half width of the opening. */
  readonly travel: number;
  /** How much a lid that cuts across the opening bows up at its middle. */
  readonly arch: number;
  /** The eye is drawn this many times the size its other numbers give. */
  readonly size: number;
}

/** The three designs. */
export const TOON_DESIGNS: Readonly<Record<ToonEye, ToonDesign>> = {
  // A tall dark oval under a heavy lid that runs on a little past it, a shine low in it and two glints: it reads at any size.
  oval: {
    w: 11.5, top: 15.5, bottom: 14, full: 0.9, corners: [0, 0],
    iris: [1.06, 1.06], irisY: 0, irisFill: 'ink', pupil: 0, shine: true, glint: 0.34, spark: 0.15,
    lid: 4.6, inner: 0.45, flick: 4.5, flickAngle: 24, lower: 0, lowerSpan: [0, 1], rim: 1.1, travel: 0.16, arch: 3, size: 1.14,
  },
  // A white almond with a big iris, a pupil and two glints, a heavy lid with a long flick and a thin lower lid.
  almond: {
    w: 14, top: 15, bottom: 10.5, full: 1, corners: [-1.5, 1.2],
    iris: [0.68, 1.02], irisY: 0.12, irisFill: 'iris', pupil: 0.5, shine: false, glint: 0.36, spark: 0.15,
    lid: 4.4, inner: 0.35, flick: 7.5, flickAngle: 22, lower: 1.5, lowerSpan: [0.08, 0.72], rim: 0, travel: 0.3, arch: 3.5, size: 1.1,
  },
  // A white egg with a round dark pupil, a heavy lid with a short flick and a ring: where it looks reads from afar.
  egg: {
    w: 12.5, top: 17, bottom: 14.5, full: 0.85, corners: [0, 0],
    iris: [0.62, 0.52], irisY: 0.18, irisFill: 'ink', pupil: 0, shine: false, glint: 0.38, spark: 0.16,
    lid: 4.2, inner: 0.5, flick: 3.5, flickAngle: 30, lower: 0, lowerSpan: [0, 1], rim: 1.5, travel: 0.4, arch: 3, size: 1.1,
  },
};

/** The state of a toon eye's lids and iris. */
export interface EyeState {
  /** How far the upper lid is open at the middle of the eye: 1 open, 0 shut. */
  readonly open: number;
  /** Degrees the upper lid is turned: above 0 its inner end comes down (anger), below 0 it goes up (sorrow). */
  readonly tilt: number;
  /** How far the lower lid rises at the middle: 0 not at all, 1 to make a crescent of a smile. */
  readonly squint: number;
  /** The size of the opening and the iris, a factor. */
  readonly wide: number;
  /** The size of the iris, a factor: below 1 the pupils shrink in a shock. */
  readonly pupils: number;
}

export const OPEN_STATE: EyeState = { open: 1, tilt: 0, squint: 0, wide: 1, pupils: 1 };

/** Points along each edge of the opening, corner to corner: the white has 2 * EDGE of them. */
export const EDGE = 12;
/** The least height of an opening that is shut: a sliver under the lid, so that it stays a region. */
const SLIVER = 0.45;
/** How far apart two edges that meet are joined round, without a kink. */
const BLEND = 2.5;
/** How far the lid runs into the opening under its line, so that no light seam shows between them. */
const TUCK = 0.7;
/** Points along each side of the flick. */
const FLICK = 4;
/** The point of the top edge, from the outer corner, where the flick has its root. */
const FLICK_ROOT = 2;
/** Points round an iris, a pupil, a glint. */
const ROUND = 20;

/** The larger and the smaller of two numbers, joined smoothly within `r` of each other: an edge without a kink. */
const smax = (a: number, b: number, r: number): number => {
  const h = Math.max(r - Math.abs(a - b), 0) / r;
  return Math.max(a, b) + (h * h * r) / 4;
};
const smin = (a: number, b: number, r: number): number => -smax(-a, -b, r);

const smooth01 = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The shares along an edge, outer corner (0) to inner corner (1), closer together at the corners. */
const SHARES = Array.from({ length: EDGE + 1 }, (_, i) => i / EDGE);

/** The lines of an eye's opening in a state, unscaled, its outline grown by `grow` all round (a ring round it). */
function eyeLines(d: ToonDesign, s: EyeState, grow: number) {
  const k = s.wide;
  const g = grow * k;
  const W = d.w * k + g;
  const T = d.top * k + g;
  const B = d.bottom * k + g;
  const [c0, c1] = [d.corners[0] * k, d.corners[1] * k];
  const midTop = (c0 + c1) / 2 - T;
  const midBottom = (c0 + c1) / 2 + B;
  const H = midBottom - midTop - 2 * g;
  // A lid nearly shut lies level, whatever its tilt: the eye shuts along its bottom edge.
  const tilt = Math.tan((s.tilt * Math.PI) / 180) * smooth01(0, 0.35, s.open);
  const arch = d.arch * k;
  // Grown (a ring round the opening), the lids lie as far out as the edges: H is the height of the opening itself.
  const lidAt = (x: number): number => midTop + (1 - s.open) * H + arch * (x / W) ** 2 + tilt * x;
  // The lower lid rises as an arch: most at the middle, less toward the corners.
  const lowAt = (x: number): number => midBottom - s.squint * 0.78 * H + s.squint * 0.5 * H * (x / W) ** 2;
  /** Along the outline, outer corner (0) to inner corner (1): where it is, its corner line, its bow, its bottom edge. */
  const at = (u: number): { x: number; yc: number; bow: number; b: number } => {
    const x = -W * Math.cos(Math.PI * u);
    const yc = c0 + (c1 - c0) * u;
    const bow = Math.pow(Math.sin(Math.PI * u), d.full);
    return { x, yc, bow, b: smin(yc + B * bow, lowAt(x), BLEND * k) };
  };
  return { k, g, T, lidAt, at };
}

/** Steps along the outline in which the span of an opening is looked for. */
const SPAN_STEPS = 48;
/** How deep an opening is, in units of the design, at which a lid that cuts a corner off cuts it off whole. */
const CUT_DEPTH = 3;
/** The share of the outline a shut eye leaves out at each corner: its arc ends before the bottom edge turns steep. */
const SHUT_CUT = 0.15;
/** The share of the outline a lid cuts off at which a ring round the opening closes on the corner the lid leaves. */
const RING_CLOSE = 0.12;

/**
 * The stretch of the outline, outer corner 0 to inner corner 1, that an eye in a state shows (from, to), and how far a
 * lid cuts its corners off (cut, 0 for an eye shut): where its upper lid lies
 * above its bottom edge. A lid that comes down past a corner cuts the corner off, as a drawn lid cuts across the eye:
 * the opening then ends where the lid meets the bottom edge, and the lid line ends with it, instead of running up the
 * steep bottom edge to the corner as a thin spike. A lid shut, or nearly, shuts the eye along its bottom edge, an arc
 * that ends before the edge turns steep toward the corners.
 */
export function eyeSpan(d: ToonDesign, s: EyeState): { from: number; to: number; cut: number } {
  const { k, lidAt, at } = eyeLines(d, s, 0);
  const depth = (u: number): number => {
    const p = at(u);
    return p.b - lidAt(p.x);
  };
  const ds = Array.from({ length: SPAN_STEPS + 1 }, (_, i) => depth(i / SPAN_STEPS));
  const deepest = Math.max(...ds);
  const cut = smooth01(0.5 * SLIVER, CUT_DEPTH, deepest / k);
  if (cut === 0) return { from: SHUT_CUT, to: 1 - SHUT_CUT, cut };
  // Where the depth crosses 0, between two steps, by halving.
  const cross = (lo: number, hi: number): number => {
    const rising = depth(lo) < depth(hi);
    for (let n = 0; n < 24; n++) {
      const m = (lo + hi) / 2;
      if (depth(m) > 0 === rising) hi = m;
      else lo = m;
    }
    return (lo + hi) / 2;
  };
  const first = ds.findIndex((v) => v > 0);
  const last = ds.length - 1 - [...ds].reverse().findIndex((v) => v > 0);
  const from = first === 0 ? 0 : cross((first - 1) / SPAN_STEPS, first / SPAN_STEPS);
  const to = last === SPAN_STEPS ? 1 : cross(last / SPAN_STEPS, (last + 1) / SPAN_STEPS);
  return { from: cut * from + (1 - cut) * SHUT_CUT, to: 1 - cut * (1 - to) - (1 - cut) * SHUT_CUT, cut };
}

/**
 * The visible edges of the opening of a left eye (outer corner on the left) in a state, unscaled: the top edge and the
 * bottom edge at each share of its span (eyeSpan), corner to corner. Where the lids meet, the top edge lies a sliver
 * above the bottom one.
 */
export function eyeEdges(d: ToonDesign, s: EyeState, grow = 0, shares: readonly number[] = SHARES): { top: Vec2[]; bottom: Vec2[] } {
  const { from, to, cut } = eyeSpan(d, s);
  const top: Vec2[] = [];
  const bottom: Vec2[] = [];
  const edges = (lines: ReturnType<typeof eyeLines>, v: number): [Vec2, Vec2] => {
    const { k, g, T, lidAt, at } = lines;
    const { x, yc, bow, b } = at(from + (to - from) * v);
    // Where the lids meet, a grown edge keeps its two sides apart by what it grew; at the corners they meet in a point.
    const gap = SLIVER * k + 2 * g * Math.sqrt(Math.sin(Math.PI * v));
    const t = smin(smax(yc - T * bow, lidAt(x), BLEND * k), b - gap, BLEND * k);
    return [
      [x, t],
      [x, Math.max(b, t + gap)],
    ];
  };
  const grown = eyeLines(d, s, grow);
  const plain = grow === 0 ? grown : eyeLines(d, s, 0);
  // A ring round the opening closes on a corner that a lid cuts off, where the lid line ends, instead of running on
  // past it as a tooth; the more the lid cuts off, the closer.
  const close = (v: number): number => (grow === 0 ? 0 : cut * (v === 0 ? smooth01(0, RING_CLOSE, from) : v === 1 ? smooth01(0, RING_CLOSE, 1 - to) : 0));
  for (const v of shares) {
    const [t, b] = edges(grown, v);
    const c = close(v);
    if (c > 0) {
      const [pt, pb] = edges(plain, v);
      top.push([t[0] + (pt[0] - t[0]) * c, t[1] + (pt[1] - t[1]) * c]);
      bottom.push([b[0] + (pb[0] - b[0]) * c, b[1] + (pb[1] - b[1]) * c]);
    } else {
      top.push(t);
      bottom.push(b);
    }
  }
  return { top, bottom };
}

/** Signed area, above 0 for a clockwise outline on the stage (y down). */
function area(points: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

const clockwise = (points: Vec2[]): Vec2[] => (area(points) >= 0 ? points : points.reverse());

/** The outlines of a left eye's lids and white in a state, unscaled: what a face swaps. */
export interface EyeOutlines {
  readonly white: Vec2[];
  readonly rim: Vec2[] | null;
  readonly lid: Vec2[];
  readonly lash: Vec2[];
  readonly lower: Vec2[] | null;
}

/** The outlines of a left eye in a state (outer corner on the left), unscaled. */
export function leftEye(d: ToonDesign, s: EyeState): EyeOutlines {
  const { top, bottom } = eyeEdges(d, s);
  const k = s.wide;
  const white = clockwise([...top, ...bottom.slice(1, -1).reverse()]);
  const ring = d.rim > 0 ? eyeEdges(d, s, d.rim) : null;
  const rim = ring ? clockwise([...ring.top, ...ring.bottom.slice(1, -1).reverse()]) : null;

  // The upper lid: a band from the top edge up, thickest from the outer corner past the middle, thin at the inner corner,
  // tucked a little under the edge, and a flick out past the outer corner. Both its sides lie straight above the edge,
  // so the band never folds, whatever the lids do; where the edge is steep it thins, as a stroke of a brush does.
  const over = top.map((p, i) => [p[0], p[1] - d.lid * k * (d.inner + (1 - d.inner) * (1 - smooth01(0.45, 1, SHARES[i]!)))] as Vec2);
  const under = top.map((p, i) => [p[0], Math.min(p[1] + TUCK * k * Math.sqrt(Math.sin(Math.PI * SHARES[i]!)), bottom[i]![1])] as Vec2);
  const lid = clockwise([...under, ...over.reverse()]);

  // The flick of the lid past the outer corner: a lash of its own, its root buried in the lid over the upper outer part
  // of the eye, running out and up, bending up as it thins.
  const r = FLICK_ROOT;
  // A lid that tilts raises its outer end, and the flick with it; a lid nearly shut lies level.
  const rise = d.flickAngle + 0.5 * s.tilt * smooth01(0, 0.35, s.open);
  const a = (rise * Math.PI) / 180;
  const along: Vec2 = [-Math.cos(a), -Math.sin(a)];
  const across: Vec2 = [-along[1], along[0]];
  const root: Vec2 = [top[r]![0], top[r]![1] - 0.5 * d.lid * k];
  const length = d.flick * k + 0.45 * d.lid * k;
  const side = (sgn: 1 | -1): Vec2[] =>
    Array.from({ length: FLICK + 1 }, (_, i) => {
      const t = -0.35 + (1.35 * i) / FLICK;
      const half = 0.5 * d.lid * k * (t <= 0 ? 1 : Math.pow(1 - t, 0.75));
      const bend = 0.22 * length * Math.max(t, 0) ** 2;
      const x = root[0] + along[0] * t * length + across[0] * (sgn * half + bend);
      const y = root[1] + along[1] * t * length + across[1] * (sgn * half + bend);
      return [x, y] as Vec2;
    });
  const upper = side(1);
  const lowerSide = side(-1);
  // The two sides meet at the tip: one point for both.
  const lash = clockwise([...upper.slice(0, -1), [(upper[FLICK]![0] + lowerSide[FLICK]![0]) / 2, (upper[FLICK]![1] + lowerSide[FLICK]![1]) / 2], ...lowerSide.slice(0, -1).reverse()]);

  // The lower lid: a thin band a little under a stretch of the bottom edge, thinning toward its ends.
  let lower: Vec2[] | null = null;
  if (d.lower > 0) {
    const [s0, s1] = d.lowerSpan;
    const n = EDGE / 2;
    const shares = Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
    const edge = eyeEdges(d, s, 0, shares).bottom;
    const near = edge.map(([x, y]) => [x, y + 0.6 * k] as Vec2);
    const outer = near.map(([x, y], i) => [x, y + d.lower * k * (0.25 + 0.75 * Math.sin((Math.PI * i) / n))] as Vec2);
    lower = clockwise([...near, ...outer.reverse()]);
  }
  return { white, rim, lid, lash, lower };
}

/** An oval of ROUND points round `at`, clockwise. */
export function ovalPoints(at: Vec2, rx: number, ry: number, n = ROUND): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [at[0] + rx * Math.cos(a), at[1] + ry * Math.sin(a)] as Vec2;
  });
}

/** The parts of an iris in a state, unscaled, round the middle of the eye; `light` is the way to the light, on the stage. */
export interface IrisOutlines {
  readonly iris: Vec2[];
  readonly pupil: Vec2[] | null;
  readonly shine: Vec2[] | null;
  readonly glint: Vec2[];
  readonly spark: Vec2[];
}

export function irisOf(d: ToonDesign, s: EyeState, light: Vec2): IrisOutlines {
  const k = s.wide;
  const half = ((d.top + d.bottom) / 2) * k;
  const rx = d.iris[0] * d.w * k * s.pupils;
  const ry = d.iris[1] * half * s.pupils;
  const at: Vec2 = [0, ((d.corners[0] + d.corners[1]) / 2 + (d.bottom - d.top) / 2) * k + d.irisY * half];
  const iris = ovalPoints(at, rx, ry);
  const pupil = d.pupil > 0 ? ovalPoints(at, rx * d.pupil, ry * d.pupil) : null;
  let shine: Vec2[] | null = null;
  if (d.shine) {
    // A crescent along the bottom of the iris: the outer arc just inside it, the inner arc higher and flatter.
    const outer: Vec2[] = [];
    const inner: Vec2[] = [];
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (0.12 + 0.76 * (i / n));
      outer.push([at[0] + rx * 0.84 * Math.cos(a), at[1] + ry * 0.84 * Math.sin(a)]);
    }
    for (let i = n; i >= 0; i--) {
      const a = Math.PI * (0.12 + 0.76 * (i / n));
      inner.push([at[0] + rx * 0.62 * Math.cos(a), at[1] + ry * 0.36 + ry * 0.28 * Math.sin(a)]);
    }
    shine = clockwise([...outer, ...inner.slice(1, -1)]);
  }
  const l = Math.hypot(light[0], light[1]) || 1;
  const lx = light[0] / l;
  const ly = light[1] / l;
  const g = d.glint * rx;
  const sp = d.spark * rx;
  const glint = ovalPoints([at[0] + lx * rx * 0.42, at[1] + ly * ry * 0.48], g, g * 1.08, 14);
  const spark = ovalPoints([at[0] - lx * rx * 0.46, at[1] - ly * ry * 0.46], sp, sp, 10);
  return { iris, pupil, shine, glint, spark };
}

/** A left eye's outlines mirrored into a right eye's, about the eye's middle, each still clockwise. */
export function mirrored(points: readonly Vec2[]): Vec2[] {
  return points.map(([x, y]) => [-x, y] as Vec2).reverse();
}

/** Scaled by k. */
export const scaled = (points: readonly Vec2[], k: number): Vec2[] => points.map(([x, y]) => [x * k, y * k] as Vec2);

/** The parts of a toon eye, by name: the regions a face makes for each eye. */
export const EYE_PARTS = ['rim', 'white', 'iris', 'shine', 'pupil', 'glint', 'spark', 'lid', 'lash', 'lower'] as const;
export type EyePart = (typeof EYE_PARTS)[number];

/**
 * Every outline of a toon eye in a state, `scale` units of the stage to a unit of a head of radius 100, in the space of the eye's group (its middle at 0): side 0 the left
 * eye on the stage (its outer corner on the left), 1 the right one, its mirror. The iris and its glints are not
 * mirrored: the light falls on both eyes the same way. A part the design has none of is null.
 */
export function eyeParts(d: ToonDesign, s: EyeState, scale: number, side: 0 | 1, light: Vec2): Record<EyePart, Vec2[] | null> {
  const k = scale * d.size;
  const e = leftEye(d, s);
  const i = irisOf(d, s, light);
  const lids = (p: readonly Vec2[] | null): Vec2[] | null => (p === null ? null : scaled(side === 0 ? p : mirrored(p), k));
  const round = (p: readonly Vec2[] | null): Vec2[] | null => (p === null ? null : scaled(p, k));
  return {
    rim: lids(e.rim),
    white: lids(e.white),
    iris: round(i.iris),
    shine: round(i.shine),
    pupil: round(i.pupil),
    glint: round(i.glint),
    spark: round(i.spark),
    lid: lids(e.lid),
    lash: lids(e.lash),
    lower: lids(e.lower),
  };
}
