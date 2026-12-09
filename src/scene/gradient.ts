// Gradients: a fill that runs from colour to colour across a shape, or along a line, in the node's own units. A
// gradient is plain data: its stops are palette references, each with an opacity. `fillTo` and `colorTo` ease one
// gradient into another stop by stop, and a plain colour into a gradient, so a sky can warm up and a wall catch a
// light that comes on. The gradient at a moment is a pure function of its track.

import type { Vec2 } from '../core/math.ts';
import { blendAround, parseHex } from '../look/color.ts';
import { ROLES, type ColorRef } from '../look/palette.ts';
import { profileRamps, rampProgress, type MoveProfile } from '../motion/curves.ts';

/** One stop of a gradient: where it lies (0..1 along the gradient), its palette colour and its opacity (0..1). */
export interface GradientStop {
  readonly at: number;
  readonly color: ColorRef;
  readonly alpha: number;
}

/**
 * A gradient, as a scene gives it. Its geometry is in the node's own units, about its place, so it turns, scales and
 * moves with the node. What is left out is worked out from the outline: a linear one runs across it at `angle`, a
 * radial one from the middle of its box out to its farthest side; on a line a linear one runs from its first point to its last.
 */
export interface GradientSpec {
  readonly kind: 'linear' | 'radial';
  /** Two or more, in order of `at`. */
  readonly stops: readonly GradientStop[];
  /** Linear: where it starts and ends. */
  readonly from?: Vec2;
  readonly to?: Vec2;
  /** Linear without from and to: degrees, clockwise, 0 to the right; 90 runs top to bottom. */
  readonly angle?: number;
  /** Radial: its middle and its radius. */
  readonly center?: Vec2;
  readonly r?: number;
}

/** A stop as a scene writes it: a colour (stops spread evenly), [at, colour] or [at, colour, opacity]. */
export type StopInput = ColorRef | readonly [number, ColorRef] | readonly [number, ColorRef, number];

/** The most stops a gradient takes. */
export const GRADIENT_MAX_STOPS = 16;

/** The angle a linear gradient runs at when it is given none: top to bottom, as a sky. */
export const GRADIENT_ANGLE = 90;

export class GradientError extends Error {}

function bad(where: string, message: string): never {
  throw new GradientError(`${where}: ${message}`);
}

function ref(where: string, value: unknown): ColorRef {
  if (typeof value !== 'string' || !ROLES.some((r) => value.startsWith(`${r}.`))) {
    bad(where, `a stop's colour must be a palette reference "role.name" with role one of ${ROLES.join(', ')}; got ${JSON.stringify(value)}. Raw colour values are not accepted in scenes`);
  }
  return value as ColorRef;
}

function finite(where: string, name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) bad(where, `${name} must be a number in ${min}..${max}, got ${JSON.stringify(value)}`);
  return value;
}

function point(where: string, name: string, value: unknown): Vec2 {
  if (!Array.isArray(value) || value.length !== 2) bad(where, `${name} must be [x, y], got ${JSON.stringify(value)}`);
  return [finite(where, `${name}[0]`, value[0], -1e6, 1e6), finite(where, `${name}[1]`, value[1], -1e6, 1e6)];
}

function stopsOf(where: string, stops: unknown): GradientStop[] {
  if (!Array.isArray(stops) || stops.length < 2 || stops.length > GRADIENT_MAX_STOPS) bad(where, `stops must be a list of 2 to ${GRADIENT_MAX_STOPS} stops, got ${JSON.stringify(stops)}`);
  const n = stops.length;
  const out = stops.map((s: unknown, i): GradientStop => {
    if (typeof s === 'string') return { at: i / (n - 1), color: ref(where, s), alpha: 1 };
    if (!Array.isArray(s) || s.length < 2 || s.length > 3) bad(where, `stop ${i} must be a colour, [at, colour] or [at, colour, opacity], got ${JSON.stringify(s)}`);
    return { at: finite(where, `stop ${i}: at`, s[0], 0, 1), color: ref(where, s[1]), alpha: s.length === 3 ? finite(where, `stop ${i}: opacity`, s[2], 0, 1) : 1 };
  });
  for (let i = 1; i < n; i++) if (out[i]!.at < out[i - 1]!.at) bad(where, `the stops must be in order of where they lie: stop ${i} lies at ${out[i]!.at}, before stop ${i - 1} at ${out[i - 1]!.at}`);
  return out;
}

function only(where: string, opts: object, allowed: readonly string[]): void {
  for (const k of Object.keys(opts)) if (!allowed.includes(k)) bad(where, `unknown option "${k}"; it takes ${allowed.join(', ')}`);
}

/**
 * A linear gradient for the `fill` of a shape or the `color` of a stroke: its stops (palette colours, spread evenly,
 * or [at, colour, opacity?]), and where it runs, in the node's own units: `from` and `to`, or an `angle` across the
 * outline (90, top to bottom; on a stroke, from its first point to its last).
 *
 *   rect({ id: 'sky', w: 1920, h: 700, fill: linear(['light.haze', 'mid.dusk', 'dark.plum']) })
 */
export function linear(stops: readonly StopInput[], opts: { from?: Vec2; to?: Vec2; angle?: number } = {}): GradientSpec {
  const where = 'linear';
  only(where, opts, ['from', 'to', 'angle']);
  if ((opts.from === undefined) !== (opts.to === undefined)) bad(where, 'give both from and to, or neither');
  if (opts.from !== undefined && opts.angle !== undefined) bad(where, 'give from and to, or an angle, not both');
  const from = opts.from === undefined ? undefined : point(where, 'from', opts.from);
  const to = opts.to === undefined ? undefined : point(where, 'to', opts.to);
  if (from && to && from[0] === to[0] && from[1] === to[1]) bad(where, 'from and to are the same point: a gradient needs a length');
  return {
    kind: 'linear',
    stops: stopsOf(where, stops),
    ...(from ? { from, to: to! } : {}),
    ...(opts.angle === undefined ? {} : { angle: finite(where, 'angle', opts.angle, -3600, 3600) }),
  };
}

/**
 * A radial gradient for the `fill` of a shape or the `color` of a stroke: its stops from the middle out, its `center`
 * and its radius `r` in the node's own units (left out: the middle of the outline's box, out to its farthest side).
 *
 *   circle({ id: 'lamp', r: 120, fill: radial([[0, 'light.cream'], [1, 'accent.amber', 0]]) })
 */
export function radial(stops: readonly StopInput[], opts: { center?: Vec2; r?: number } = {}): GradientSpec {
  const where = 'radial';
  only(where, opts, ['center', 'r']);
  return {
    kind: 'radial',
    stops: stopsOf(where, stops),
    ...(opts.center === undefined ? {} : { center: point(where, 'center', opts.center) }),
    ...(opts.r === undefined ? {} : { r: finite(where, 'r', opts.r, 0.01, 1e6) }),
  };
}

/** A gradient checked as linear() or radial() check theirs: one written by hand is held to the same rules. */
export function checkGradient(g: GradientSpec): GradientSpec {
  const stops = Array.isArray(g.stops) ? g.stops.map((s) => (typeof s === 'object' && s !== null && !Array.isArray(s) ? ([s.at, s.color, s.alpha] as const) : s)) : g.stops;
  return g.kind === 'linear'
    ? linear(stops as StopInput[], { ...(g.from === undefined ? {} : { from: g.from }), ...(g.to === undefined ? {} : { to: g.to }), ...(g.angle === undefined ? {} : { angle: g.angle }) })
    : radial(stops as StopInput[], { ...(g.center === undefined ? {} : { center: g.center }), ...(g.r === undefined ? {} : { r: g.r }) });
}

/** Whether a value is a gradient made by linear() or radial(). */
export function isGradient(value: unknown): value is GradientSpec {
  return typeof value === 'object' && value !== null && ((value as GradientSpec).kind === 'linear' || (value as GradientSpec).kind === 'radial') && Array.isArray((value as GradientSpec).stops);
}

/** A gradient with its colours resolved (#RRGGBB): what a frame draws. */
export interface PaintGradient {
  readonly kind: 'linear' | 'radial';
  readonly offsets: readonly number[];
  readonly colors: readonly string[];
  readonly alphas: readonly number[];
  readonly from?: Vec2;
  readonly to?: Vec2;
  /** Linear without from and to: degrees; left out, GRADIENT_ANGLE. */
  readonly angle?: number;
  readonly center?: Vec2;
  readonly r?: number;
}

/** A gradient with its colours resolved by `resolve` (a palette reference to #RRGGBB). */
export function paintGradient(g: GradientSpec, resolve: (ref: ColorRef) => string): PaintGradient {
  return {
    kind: g.kind,
    offsets: g.stops.map((s) => s.at),
    colors: g.stops.map((s) => resolve(s.color)),
    alphas: g.stops.map((s) => s.alpha),
    ...(g.from ? { from: g.from, to: g.to! } : {}),
    ...(g.angle !== undefined ? { angle: g.angle } : {}),
    ...(g.center ? { center: g.center } : {}),
    ...(g.r !== undefined ? { r: g.r } : {}),
  };
}

/** The colour that stands for a gradient where one colour is needed (its light, its glow, the reviews): the stop nearest its middle. */
export function gradientColor<T extends string>(g: { readonly stops: readonly GradientStop[] } | { readonly offsets: readonly number[]; readonly colors: readonly T[] }): T {
  if ('stops' in g) {
    let best = g.stops[0]!;
    for (const s of g.stops) if (Math.abs(s.at - 0.5) < Math.abs(best.at - 0.5)) best = s;
    return best.color as T;
  }
  let k = 0;
  for (let i = 1; i < g.offsets.length; i++) if (Math.abs(g.offsets[i]! - 0.5) < Math.abs(g.offsets[k]! - 0.5)) k = i;
  return g.colors[k]!;
}

/** A plain colour as a gradient of the form of another: every stop that colour, opaque. */
export function uniformLike(g: PaintGradient, hex: string): PaintGradient {
  return { ...g, colors: g.colors.map(() => hex), alphas: g.alphas.map(() => 1) };
}

/**
 * The gradient a change runs to: what `to` leaves out of its geometry it keeps from `from`. Two gradients of different
 * kinds or numbers of stops, or of geometry given one way and the other, cannot run into each other.
 */
export function gradientTarget(where: string, from: PaintGradient, to: PaintGradient): PaintGradient {
  if (from.kind !== to.kind) bad(where, `a ${from.kind} gradient cannot change into a ${to.kind} one; give the key a ${from.kind} gradient`);
  if (from.offsets.length !== to.offsets.length) bad(where, `a gradient of ${from.offsets.length} stops cannot change into one of ${to.offsets.length}; give the key as many stops`);
  const own = to.from !== undefined || to.angle !== undefined || to.center !== undefined || to.r !== undefined;
  if (!own) {
    const { from: f, to: t, angle, center, r } = from;
    return { ...to, ...(f ? { from: f, to: t! } : {}), ...(angle !== undefined ? { angle } : {}), ...(center ? { center } : {}), ...(r !== undefined ? { r } : {}) };
  }
  if ((from.from === undefined) !== (to.from === undefined)) bad(where, 'a linear gradient given by an angle cannot change into one given by from and to, or back; give both the same way');
  if ((from.center === undefined) !== (to.center === undefined) || (from.r === undefined) !== (to.r === undefined)) {
    bad(where, 'a radial gradient with its center or r left out cannot change into one that gives them, or back; give both the same way');
  }
  return to;
}

/** One change of a gradient, from the gradient it had when the change started. */
export interface GradientSeg {
  readonly at: number;
  readonly dur: number;
  readonly profile: Exclude<MoveProfile, 'settle'>;
  readonly ramp: number;
  readonly from: PaintGradient;
  readonly to: PaintGradient;
}

export interface GradientTrack {
  readonly base: PaintGradient;
  readonly segs: readonly GradientSeg[];
}

/** What a key asks for: a gradient, or a plain colour (#RRGGBB) that every stop runs to. */
export interface GradientChange {
  readonly at: number;
  readonly dur: number;
  readonly profile: Exclude<MoveProfile, 'settle'>;
  readonly ramp: number;
  readonly to: PaintGradient | string;
}

function segAt(track: GradientTrack, t: number): GradientSeg | null {
  let seg: GradientSeg | null = null;
  for (const s of track.segs) {
    if (t >= s.at) seg = s;
    else break;
  }
  return seg;
}

function progress(seg: GradientSeg, t: number): number {
  const u = seg.dur > 0 ? (t - seg.at) / seg.dur : 1;
  if (u >= 1) return 1;
  if (u <= 0) return 0;
  const [a, b] = profileRamps(seg.profile, seg.ramp);
  return rampProgress(u, a, b);
}

const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;
const lerp2 = (a: Vec2 | undefined, b: Vec2 | undefined, p: number): Vec2 | undefined => (a && b ? [lerp(a[0], b[0], p), lerp(a[1], b[1], p)] : b);

/** The gradient at time t. Each stop's colour runs round the colour wheel, as a fill does; where it lies, its opacity and the geometry run straight. */
export function sampleGradient(track: GradientTrack, t: number): PaintGradient {
  const seg = segAt(track, t);
  if (!seg) return track.base;
  const p = progress(seg, t);
  if (p >= 1) return seg.to;
  if (p <= 0) return seg.from;
  const { from: a, to: b } = seg;
  return {
    kind: a.kind,
    offsets: a.offsets.map((o, i) => lerp(o, b.offsets[i]!, p)),
    colors: a.colors.map((c, i) => blendAround(c, b.colors[i]!, p)),
    alphas: a.alphas.map((x, i) => lerp(x, b.alphas[i]!, p)),
    ...(b.from ? { from: lerp2(a.from, b.from, p)!, to: lerp2(a.to, b.to, p)! } : {}),
    ...(b.angle !== undefined ? { angle: lerp(a.angle ?? GRADIENT_ANGLE, b.angle, p) } : {}),
    ...(b.center ? { center: lerp2(a.center, b.center, p)! } : {}),
    ...(b.r !== undefined ? { r: lerp(a.r ?? b.r, b.r, p) } : {}),
  };
}

/** The track of a gradient and of the keys that change it. Keys chain: each takes over from the gradient at its moment. */
export function buildGradientTrack(where: string, base: PaintGradient, changes: readonly GradientChange[]): GradientTrack {
  const segs: GradientSeg[] = [];
  for (const k of changes.slice().sort((p, q) => p.at - q.at)) {
    const from = sampleGradient({ base, segs }, k.at);
    const to = typeof k.to === 'string' ? uniformLike(from, k.to) : gradientTarget(`${where} at ${k.at} s`, from, k.to);
    segs.push({ at: k.at, dur: k.dur, profile: k.profile, ramp: k.ramp, from, to });
  }
  return { base, segs };
}

/**
 * How far a gradient changes between two moments, t0 before t1, as a share of the full range of a channel: the largest
 * change of a channel of any stop, or of an opacity, between the two ends of the change under way at t1, times how far
 * the change comes between the two moments.
 */
export function gradientStep(track: GradientTrack, t0: number, t1: number): number {
  const seg = segAt(track, t1);
  if (!seg) return 0;
  let most = 0;
  for (let i = 0; i < seg.from.colors.length; i++) {
    const p = parseHex(seg.from.colors[i]!);
    const q = parseHex(seg.to.colors[i]!);
    most = Math.max(most, Math.abs(p.r - q.r) / 255, Math.abs(p.g - q.g) / 255, Math.abs(p.b - q.b) / 255, Math.abs(seg.from.alphas[i]! - seg.to.alphas[i]!));
  }
  return Math.abs(progress(seg, t1) - progress(seg, Math.max(t0, seg.at))) * most;
}
