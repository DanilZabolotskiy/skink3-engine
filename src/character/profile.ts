// Flesh on bones. A limb, a neck or a torso is one outline swept along a smooth curve through its joints (shoulder,
// elbow, wrist; hip, knee, ankle; the spine), at a width fixed for each share of its length: the shoulder, the bulge
// of a biceps or a calf, the narrower elbow or knee, the wrist or the ankle. The curve bends; the widths do not, so
// an elbow bends like a drawn arm and nothing swims. The widths are a function of the body's flesh (muscle, fat), and
// a change of flesh is the only thing that changes them. Everything here is a pure function of numbers.

import { DEG, type Vec2 } from '../core/math.ts';

/** How much muscle and fat a body carries: 0 none, 1 a lot (up to 1.5). */
export interface Flesh {
  readonly muscle: number;
  readonly fat: number;
}

export const NO_FLESH: Flesh = { muscle: 0, fat: 0 };

/** The most of either a body may carry. */
export const FLESH_MAX = 1.5;

/** A half-width: a share of the part's width, as base + muscle * m + fat * f. */
export type Term = number | readonly [number, number?, number?];

/** A control of a profile: its share of the length (0 at the root, 1 at the end), its half-width on its first side, and on its other (the first when left out). */
export type Control = readonly [number, Term, Term?];

/** A profile: half-widths along the length, and how deep its ends are rounded. */
export interface ProfileSpec {
  readonly controls: readonly Control[];
  /** Depth of the round end at the root and at the end, a share of the half-width there: 1 a half circle, 0 flat. */
  readonly start: number;
  readonly end: number;
  /**
   * A rounded box's ends instead of round ones: they stand this share of the part's width past the last stations, with
   * corners as round. One number for both ends, or [root, end] (0: that end round).
   */
  readonly corner?: number | readonly [number, number];
}

/** Points of each end of a swept outline between its two sides. */
export const CAP = 6;

const term = (t: Term, flesh: Flesh): number => (typeof t === 'number' ? t : t[0] + (t[1] ?? 0) * flesh.muscle + (t[2] ?? 0) * flesh.fat);

/**
 * A smooth curve through (xs, ys) that never overshoots between two of them (Fritsch and Butland): flat at a bulge
 * and at the ends, so a profile has no ripple of its own.
 */
export function monotone(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length;
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs[n - 1]!) return ys[n - 1]!;
  let k = 0;
  while (k < n - 2 && x > xs[k + 1]!) k++;
  const slope = (i: number): number => (ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!);
  const tangent = (i: number): number => {
    if (i === 0 || i === n - 1) return 0;
    const d0 = slope(i - 1);
    const d1 = slope(i);
    if (d0 * d1 <= 0) return 0;
    const h0 = xs[i]! - xs[i - 1]!;
    const h1 = xs[i + 1]! - xs[i]!;
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
  };
  const h = xs[k + 1]! - xs[k]!;
  const s = (x - xs[k]!) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * ys[k]! + (s3 - 2 * s2 + s) * h * tangent(k) + (-2 * s3 + 3 * s2) * ys[k + 1]! + (s3 - s2) * h * tangent(k + 1);
}

/** The half-widths of a profile on each side at shares `us` of its length, for a part `width` units wide. */
export function halfWidths(spec: ProfileSpec, width: number, flesh: Flesh, us: readonly number[]): { a: number[]; b: number[] } {
  const xs = spec.controls.map((c) => c[0]);
  const ya = spec.controls.map((c) => (width / 2) * term(c[1], flesh));
  const yb = spec.controls.map((c) => (width / 2) * term(c[2] ?? c[1], flesh));
  return { a: us.map((u) => monotone(xs, ya, u)), b: us.map((u) => monotone(xs, yb, u)) };
}

/** `n` shares evenly spaced from `from` to `to`. */
export function shares(n: number, from = 0, to = 1): number[] {
  return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
}

/** A curve sampled at stations evenly spaced along its length: the points and the unit tangents there. */
export interface Path {
  readonly c: readonly Vec2[];
  readonly t: readonly Vec2[];
  readonly length: number;
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const len = (a: Vec2): number => Math.hypot(a[0], a[1]);
const unit = (a: Vec2): Vec2 => {
  const l = len(a);
  return l > 1e-12 ? [a[0] / l, a[1] / l] : [0, 1];
};
const rot = (a: Vec2, rad: number): Vec2 => [a[0] * Math.cos(rad) - a[1] * Math.sin(rad), a[0] * Math.sin(rad) + a[1] * Math.cos(rad)];

/**
 * The curve of a limb through its root, its joint and its end: straight along each bone and, about the joint, an arc
 * of radius at least `round` (less only where it would take more than `most` of a bone), so the bend is blended,
 * never a hinge. With two points it is the straight line between them. Sampled at `n` stations evenly by length.
 */
export function chainPath(points: readonly Vec2[], round: number, n: number, most = 0.45): Path {
  const a = points[0]!;
  const z = points[points.length - 1]!;
  const b = points.length === 3 ? points[1]! : null;
  type Piece = { length: number; at: (s: number) => [Vec2, Vec2] };
  const pieces: Piece[] = [];
  const straight = (p: Vec2, q: Vec2): void => {
    const d = unit(sub(q, p));
    const l = len(sub(q, p));
    if (l > 1e-9) pieces.push({ length: l, at: (s) => [[p[0] + d[0] * s, p[1] + d[1] * s], d] });
  };
  const l1 = b ? len(sub(b, a)) : 0;
  const l2 = b ? len(sub(z, b)) : 0;
  const d1 = b ? unit(sub(b, a)) : unit(sub(z, a));
  const d2 = b ? unit(sub(z, b)) : d1;
  const cos = Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1]));
  const theta = Math.acos(cos);
  if (!b || l1 < 1e-6 || l2 < 1e-6 || theta < 1e-4) {
    if (b && (l1 < 1e-6 || l2 < 1e-6)) straight(a, z);
    else if (b) {
      straight(a, b);
      straight(b, z);
    } else straight(a, z);
  } else {
    const half = Math.tan(theta / 2);
    const t = Math.min(round * half, most * l1, most * l2);
    const r = t / half;
    const p1: Vec2 = [b[0] - d1[0] * t, b[1] - d1[1] * t];
    const p2: Vec2 = [b[0] + d2[0] * t, b[1] + d2[1] * t];
    // The centre lies off the first bone toward the side the second turns to.
    const side = unit([d2[0] - d1[0] * cos, d2[1] - d1[1] * cos]);
    const o: Vec2 = [p1[0] + side[0] * r, p1[1] + side[1] * r];
    const sign = d1[0] * d2[1] - d1[1] * d2[0] >= 0 ? 1 : -1;
    const from = sub(p1, o);
    straight(a, p1);
    pieces.push({ length: r * theta, at: (s) => [[o[0] + rot(from, (sign * s) / r)[0], o[1] + rot(from, (sign * s) / r)[1]], rot(d1, (sign * s) / r)] });
    straight(p2, z);
  }
  const total = pieces.reduce((sum, p) => sum + p.length, 0);
  const c: Vec2[] = [];
  const tg: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    let s = (total * i) / (n - 1);
    let k = 0;
    while (k < pieces.length - 1 && s > pieces[k]!.length) {
      s -= pieces[k]!.length;
      k++;
    }
    if (pieces.length === 0) {
      c.push(a);
      tg.push(d1);
      continue;
    }
    const [p, d] = pieces[k]!.at(Math.min(s, pieces[k]!.length));
    c.push(p);
    tg.push(d);
  }
  return { c, t: tg, length: total };
}

/** How many times its widest half-width near the joint the radius of a bend is, at least, on its inside. */
export const BEND_INSIDE = 1.5;

/** How much of each bone the curve of a sharp bend may take, to keep that radius. */
export const BEND_MOST = 0.6;

/**
 * The curve of a limb swept with half-widths `a` and `b`: as chainPath, with the radius of its bend `share` of the
 * limb's width at the joint, and at least BEND_INSIDE times the widest half-width on the inside of the bend near the
 * joint, so that the inside keeps its points apart and its outline never folds over itself.
 */
export function limbPath(points: readonly Vec2[], a: readonly number[], b: readonly number[], share: number, n: number, joint = Math.floor(n / 2)): Path {
  let round = share * (a[joint]! + b[joint]!);
  if (points.length === 3) {
    const [p, q, r] = points as [Vec2, Vec2, Vec2];
    const cross = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    // The first side lies on the inside of a bend that turns against the normal.
    const inside = cross < 0 ? a : b;
    const near = Math.max(1, Math.round(n / 6));
    let most = 0;
    for (let i = Math.max(0, joint - near); i <= Math.min(n - 1, joint + near); i++) most = Math.max(most, inside[i]!);
    round = Math.max(round, BEND_INSIDE * most);
  }
  return chainPath(points, round, n, BEND_MOST);
}

/**
 * A spine: a smooth curve from `bottom` to `top`, leaving the bottom at `lean0` degrees from straight up and reaching
 * the top at `lean1`, sampled at `n` stations evenly by length.
 */
export function spinePath(bottom: Vec2, top: Vec2, lean0: number, lean1: number, n: number): Path {
  const l = len(sub(top, bottom));
  const up0 = rot([0, -1], lean0 * DEG);
  const up1 = rot([0, -1], lean1 * DEG);
  const p0 = bottom;
  const p1: Vec2 = [bottom[0] + (up0[0] * l) / 3, bottom[1] + (up0[1] * l) / 3];
  const p2: Vec2 = [top[0] - (up1[0] * l) / 3, top[1] - (up1[1] * l) / 3];
  const p3 = top;
  const at = (u: number): Vec2 => {
    const v = 1 - u;
    return [
      v * v * v * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u * u * u * p3[0],
      v * v * v * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u * u * u * p3[1],
    ];
  };
  const tan = (u: number): Vec2 => {
    const v = 1 - u;
    return unit([
      3 * v * v * (p1[0] - p0[0]) + 6 * v * u * (p2[0] - p1[0]) + 3 * u * u * (p3[0] - p2[0]),
      3 * v * v * (p1[1] - p0[1]) + 6 * v * u * (p2[1] - p1[1]) + 3 * u * u * (p3[1] - p2[1]),
    ]);
  };
  const DENSE = 96;
  const us: number[] = [0];
  const acc: number[] = [0];
  let prev = at(0);
  for (let i = 1; i <= DENSE; i++) {
    const u = i / DENSE;
    const q = at(u);
    us.push(u);
    acc.push(acc[i - 1]! + len(sub(q, prev)));
    prev = q;
  }
  const total = acc[DENSE]!;
  const c: Vec2[] = [];
  const tg: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const s = (total * i) / (n - 1);
    let k = 0;
    while (k < DENSE - 1 && acc[k + 1]! < s) k++;
    const f = acc[k + 1]! > acc[k]! ? (s - acc[k]!) / (acc[k + 1]! - acc[k]!) : 0;
    const u = us[k]! + (us[k + 1]! - us[k]!) * Math.min(1, Math.max(0, f));
    c.push(at(u));
    tg.push(tan(u));
  }
  return { c, t: tg, length: total };
}

/**
 * The normal of a station: its tangent turned a quarter, the side its first half-widths lie on: the right of a limb
 * that runs down the screen, the left of a spine that runs up it. So every swept outline runs clockwise on screen, as
 * a region keeps its points.
 */
const normal = (t: Vec2): Vec2 => [t[1], -t[0]];

/**
 * The outline swept along a path with half-widths a (on the side of the normal) and b at each station, and its two
 * ends: [the first side root to end, the end, the other side end to root, the root], 2 n + 2 CAP points.
 */
export function sweep(path: Path, a: readonly number[], b: readonly number[], spec: Pick<ProfileSpec, 'start' | 'end' | 'corner'>, width: number): Vec2[] {
  const n = path.c.length;
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const c = path.c[i]!;
    const nv = normal(path.t[i]!);
    left.push([c[0] + nv[0] * a[i]!, c[1] + nv[1] * a[i]!]);
    right.push([c[0] - nv[0] * b[i]!, c[1] - nv[1] * b[i]!]);
  }
  const cap = (i: number, dir: 1 | -1, depthShare: number): Vec2[] => {
    const c = path.c[i]!;
    const t = path.t[i]!;
    const nv = normal(t);
    const ha = a[i]!;
    const hb = b[i]!;
    // A rounded box's end stands `corner` units past its last station; a round end, a share of its half-widths.
    const share = spec.corner === undefined ? 0 : typeof spec.corner === 'number' ? spec.corner : spec.corner[dir === 1 ? 1 : 0];
    const box = share * width;
    const depth = box > 0 ? box : depthShare * ((ha + hb) / 2);
    const corner = Math.min(box, ha, hb);
    // A dense run round the end from its first side to its other, then CAP points evenly along it.
    const dense: Vec2[] = [];
    const at = (x: number, y: number): Vec2 => [c[0] + nv[0] * x + t[0] * y * dir, c[1] + nv[1] * x + t[1] * y * dir];
    if (corner > 0) {
      for (let k = 0; k <= 16; k++) {
        const phi = (k / 16) * (Math.PI / 2);
        dense.push(at(ha - corner + corner * Math.cos(phi), depth - corner + corner * Math.sin(phi)));
      }
      for (let k = 0; k <= 16; k++) {
        const phi = Math.PI / 2 + (k / 16) * (Math.PI / 2);
        dense.push(at(-(hb - corner) + corner * Math.cos(phi), depth - corner + corner * Math.sin(phi)));
      }
    } else {
      for (let k = 0; k <= 32; k++) {
        const phi = (k / 32) * Math.PI;
        const cs = Math.cos(phi);
        dense.push(at(cs >= 0 ? ha * cs : hb * cs, depth * Math.sin(phi)));
      }
    }
    const acc = [0];
    for (let k = 1; k < dense.length; k++) acc.push(acc[k - 1]! + len(sub(dense[k]!, dense[k - 1]!)));
    const total = acc[acc.length - 1]!;
    const out: Vec2[] = [];
    for (let j = 1; j <= CAP; j++) {
      const s = (total * j) / (CAP + 1);
      let k = 0;
      while (k < dense.length - 2 && acc[k + 1]! < s) k++;
      const f = acc[k + 1]! > acc[k]! ? (s - acc[k]!) / (acc[k + 1]! - acc[k]!) : 0;
      out.push([dense[k]![0] + (dense[k + 1]![0] - dense[k]![0]) * f, dense[k]![1] + (dense[k + 1]![1] - dense[k]![1]) * f]);
    }
    return out;
  };
  const end = cap(n - 1, 1, spec.end);
  // The root's end runs from the other side back to the first, behind the root.
  const start = cap(0, -1, spec.start).reverse();
  return [...left, ...end, ...right.reverse(), ...start];
}

/** Where the first and the other side of station i lie in a swept outline of n stations. */
export function sides(n: number, i: number): { a: number; b: number } {
  return { a: i, b: 2 * n + CAP - 1 - i };
}

/** The width of a swept outline at each of its n stations: from its first side across to its other. */
export function sweptWidths(points: readonly Vec2[], n: number): number[] {
  return Array.from({ length: n }, (_, i) => {
    const s = sides(n, i);
    return len(sub(points[s.a]!, points[s.b]!));
  });
}

/** A point of a swept outline of n stations: at station s (fractional), the share `across` of the way from its first side to its other. */
export function sweptPoint(points: readonly Vec2[], n: number, s: number, across: number): Vec2 {
  const i0 = Math.max(0, Math.min(n - 1, Math.floor(s)));
  const i1 = Math.min(n - 1, i0 + 1);
  const f = Math.max(0, Math.min(1, s - i0));
  const pa = (i: number): Vec2 => points[sides(n, i).a]!;
  const pb = (i: number): Vec2 => points[sides(n, i).b]!;
  const a: Vec2 = [pa(i0)[0] + (pa(i1)[0] - pa(i0)[0]) * f, pa(i0)[1] + (pa(i1)[1] - pa(i0)[1]) * f];
  const b: Vec2 = [pb(i0)[0] + (pb(i1)[0] - pb(i0)[0]) * f, pb(i0)[1] + (pb(i1)[1] - pb(i0)[1]) * f];
  return [a[0] + (b[0] - a[0]) * across, a[1] + (b[1] - a[1]) * across];
}

/**
 * A run of points along a swept outline, from share u0 to u1 of its length, `off` of the way from its centre to its
 * first side (-1 the other side): a line drawn on the part (a crease of a muscle), riding the curve as it bends.
 */
export function alongPath(path: Path, a: readonly number[], b: readonly number[], u0: number, u1: number, off: (u: number) => number, n: number): Vec2[] {
  const m = path.c.length;
  const out: Vec2[] = [];
  for (let j = 0; j < n; j++) {
    const u = u0 + ((u1 - u0) * j) / (n - 1);
    const s = u * (m - 1);
    const i0 = Math.min(m - 2, Math.floor(s));
    const f = s - i0;
    const c: Vec2 = [path.c[i0]![0] + (path.c[i0 + 1]![0] - path.c[i0]![0]) * f, path.c[i0]![1] + (path.c[i0 + 1]![1] - path.c[i0]![1]) * f];
    const t = unit([path.t[i0]![0] + (path.t[i0 + 1]![0] - path.t[i0]![0]) * f, path.t[i0]![1] + (path.t[i0 + 1]![1] - path.t[i0]![1]) * f]);
    const nv = normal(t);
    const k = off(u);
    const half = k >= 0 ? a[i0]! + (a[i0 + 1]! - a[i0]!) * f : b[i0]! + (b[i0 + 1]! - b[i0]!) * f;
    out.push([c[0] + nv[0] * half * k, c[1] + nv[1] * half * k]);
  }
  return out;
}

/** Shares of a path between u0 and u1 as a path of its own, with n stations (the run of a sleeve or a trouser leg). */
export function subPath(path: Path, u0: number, u1: number, n: number): Path {
  const m = path.c.length;
  const c: Vec2[] = [];
  const t: Vec2[] = [];
  for (let j = 0; j < n; j++) {
    const u = u0 + ((u1 - u0) * j) / (n - 1);
    const s = u * (m - 1);
    const i0 = Math.min(m - 2, Math.floor(s));
    const f = s - i0;
    c.push([path.c[i0]![0] + (path.c[i0 + 1]![0] - path.c[i0]![0]) * f, path.c[i0]![1] + (path.c[i0 + 1]![1] - path.c[i0]![1]) * f]);
    t.push(unit([path.t[i0]![0] + (path.t[i0 + 1]![0] - path.t[i0]![0]) * f, path.t[i0]![1] + (path.t[i0 + 1]![1] - path.t[i0]![1]) * f]));
  }
  return { c, t, length: path.length * (u1 - u0) };
}

/** Linear blend of two fleshes. */
export function mixFlesh(a: Flesh, b: Flesh, u: number): Flesh {
  return { muscle: a.muscle + (b.muscle - a.muscle) * u, fat: a.fat + (b.fat - a.fat) * u };
}

/** The ease of a change of flesh: smooth at both ends (smootherstep), so the widths change as a smooth function of time. */
export function fleshEase(u: number): number {
  const x = Math.max(0, Math.min(1, u));
  return x * x * x * (x * (6 * x - 15) + 10);
}
