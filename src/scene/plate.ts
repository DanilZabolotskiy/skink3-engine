// A raster plate (image()) as data: a picture passed in as its pixels, with the digest that enters the scene hash, its
// grade, its mask, its drift, and the keys of its grade over time (gradeTo), resolved for a moment. The engine reads no
// file: a scene reads the bytes of its picture and the engine decodes them (decodePicture), or the scene passes pixels
// it made. Nothing here draws; src/render/plate.ts does.

import { createHash } from 'node:crypto';
import type { Vec2 } from '../core/math.ts';
import { meanColour, type Grade } from '../look/grade.ts';
import { ROLES, type ColorRef } from '../look/palette.ts';
import { profileRamps, rampProgress, type MoveProfile } from '../motion/curves.ts';
import type { Voiced } from '../motion/intents.ts';

/** A picture: RGBA, 4 bytes a pixel, not premultiplied, row by row from its top-left. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
  /** SHA-256 of its size and its pixels: it enters the scene hash, and so the key of the bake cache. */
  readonly sha256: string;
}

/** The most pixels a side of a picture has, and the most pixels it has in all. */
export const PICTURE_MAX_SIDE = 16384;
export const PICTURE_MAX_PIXELS = 40_000_000;

const digests = new WeakMap<object, string>();

/** The pixels a scene passes, checked, with their digest. Throws an Error that says what is wrong. */
export function pictureOf(value: unknown): Picture {
  if (value === null || typeof value !== 'object') throw new Error(`pixels must be { width, height, data }: RGBA, 4 bytes a pixel; got ${JSON.stringify(value)}`);
  const v = value as { width?: unknown; height?: unknown; data?: unknown };
  const side = (name: string, n: unknown): number => {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > PICTURE_MAX_SIDE) throw new Error(`pixels.${name} must be a whole number in 1..${PICTURE_MAX_SIDE}, got ${JSON.stringify(n)}`);
    return n;
  };
  const width = side('width', v.width);
  const height = side('height', v.height);
  if (width * height > PICTURE_MAX_PIXELS) throw new Error(`a picture has at most ${PICTURE_MAX_PIXELS} pixels; this one is ${width} x ${height}`);
  if (!(v.data instanceof Uint8Array || v.data instanceof Uint8ClampedArray)) throw new Error('pixels.data must be a Uint8Array or a Uint8ClampedArray of RGBA bytes');
  const data = v.data;
  if (data.length !== width * height * 4) throw new Error(`pixels.data must hold width x height x 4 = ${width * height * 4} bytes, got ${data.length}`);
  let sha256 = digests.get(data);
  if (sha256 === undefined) {
    sha256 = createHash('sha256').update(`${width}x${height}:`).update(data).digest('hex');
    digests.set(data, sha256);
  }
  return { width, height, data, sha256 };
}

/** A grade as a scene writes it: colours are palette references. */
export interface GradeSpec {
  /** Times the colourfulness: 0 grey, 1 as it is, up to 4. */
  readonly saturation?: number;
  /** Times the lightness: up to 3. */
  readonly lightness?: number;
  /** Times the distance of the lightness from the middle: up to 4. */
  readonly contrast?: number;
  /** A colour of the palette, and how far (0..1) every colour's hue and colourfulness go toward it. */
  readonly tint?: readonly [ColorRef, number];
  /** How far (0..1) every colour goes toward the colours of the palette near it; `colors`: those alone (null: all). */
  readonly toward?: { readonly amount: number; readonly colors: readonly ColorRef[] | null };
}

/** A grade as a scene may write it: `toward` a number is that share toward every colour of the palette. */
export type GradeInput = Omit<GradeSpec, 'toward'> & { readonly toward?: number | { readonly amount: number; readonly colors?: readonly ColorRef[] } };

const GRADE_KEYS = ['saturation', 'lightness', 'contrast', 'tint', 'toward'];

function ref(name: string, value: unknown): ColorRef {
  if (typeof value !== 'string' || !ROLES.some((r) => value.startsWith(`${r}.`))) throw new Error(`${name} must be a palette reference "role.name", got ${JSON.stringify(value)}`);
  return value as ColorRef;
}

function amount(name: string, value: unknown, most: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > most) throw new Error(`${name} must be a number in 0..${most}, got ${JSON.stringify(value)}`);
  return value;
}

/** A grade, checked. Throws an Error that says what is wrong. */
export function checkGrade(value: unknown): GradeSpec {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`a grade is { saturation?, lightness?, contrast?, tint?, toward? }, got ${JSON.stringify(value)}`);
  const v = value as Record<string, unknown>;
  const extra = Object.keys(v).filter((k) => !GRADE_KEYS.includes(k) && v[k] !== undefined);
  if (extra.length > 0) throw new Error(`a grade takes ${GRADE_KEYS.join(', ')}; not ${extra.join(', ')}`);
  const out: { -readonly [K in keyof GradeSpec]: GradeSpec[K] } = {};
  if (v['saturation'] !== undefined) out.saturation = amount('saturation', v['saturation'], 4);
  if (v['lightness'] !== undefined) out.lightness = amount('lightness', v['lightness'], 3);
  if (v['contrast'] !== undefined) out.contrast = amount('contrast', v['contrast'], 4);
  if (v['tint'] !== undefined) {
    const t = v['tint'];
    if (!Array.isArray(t) || t.length !== 2) throw new Error(`tint must be [a palette colour, amount 0..1], got ${JSON.stringify(t)}`);
    out.tint = [ref('tint[0]', t[0]), amount('tint[1]', t[1], 1)];
  }
  if (v['toward'] !== undefined) {
    const t = v['toward'];
    if (typeof t === 'number') out.toward = { amount: amount('toward', t, 1), colors: null };
    else if (t !== null && typeof t === 'object' && !Array.isArray(t)) {
      const o = t as Record<string, unknown>;
      const bad = Object.keys(o).filter((k) => k !== 'amount' && k !== 'colors' && o[k] !== undefined);
      if (bad.length > 0) throw new Error(`toward takes amount and colors; not ${bad.join(', ')}`);
      const colors = o['colors'];
      if (colors !== undefined && (!Array.isArray(colors) || colors.length < 1 || colors.length > 64)) throw new Error(`toward.colors must be a list of 1 to 64 palette colours, got ${JSON.stringify(colors)}`);
      out.toward = { amount: amount('toward.amount', o['amount'], 1), colors: colors === undefined ? null : (colors as unknown[]).map((c, k) => ref(`toward.colors[${k}]`, c)) };
    } else throw new Error(`toward must be an amount 0..1, or { amount, colors? }, got ${JSON.stringify(t)}`);
  }
  return out;
}

/** The grade `to` makes of `from`: what it gives replaces, what it leaves out stays. */
export function mergeGrade(from: GradeSpec, to: GradeSpec): GradeSpec {
  return { ...from, ...to };
}

/** A grade with its palette references resolved: `resolve` names one colour, `all` gives every colour of the palette. */
export function resolveGrade(g: GradeSpec, resolve: (ref: ColorRef, what: string) => string, all: () => readonly string[]): Grade {
  return {
    saturation: g.saturation ?? 1,
    lightness: g.lightness ?? 1,
    contrast: g.contrast ?? 1,
    tint: g.tint ? { hex: resolve(g.tint[0], 'tint'), amount: g.tint[1] } : null,
    toward: g.toward ? { amount: g.toward.amount, hexes: g.toward.colors ? g.toward.colors.map((c, k) => resolve(c, `toward.colors[${k}]`)) : [...all()] } : null,
  };
}

/** A mask of a plate. */
export interface PlateMask {
  /** Id of a shape of the same layer whose outline is the mask, where that shape is at each frame. Null: `points`. */
  readonly region: string | null;
  /** The outline of the mask in the plate's own units, around its place. Null: `region`. */
  readonly points: readonly Vec2[] | null;
  /** True: the plate is cut away inside the outline (a hole); false: it is kept inside the outline only. */
  readonly invert: boolean;
  /** Units: how far the edge of the mask is blurred. 0: sharp. */
  readonly feather: number;
}

/** The most points the outline of a mask has. */
export const PLATE_MASK_MAX_POINTS = 4000;

function maskPoints(value: unknown): Vec2[] {
  if (!Array.isArray(value) || value.length < 3 || value.length > PLATE_MASK_MAX_POINTS) throw new Error(`mask points must be a list of 3 to ${PLATE_MASK_MAX_POINTS} points [x, y]`);
  return value.map((p, k) => {
    if (!Array.isArray(p) || p.length !== 2 || !p.every((c) => typeof c === 'number' && Number.isFinite(c))) throw new Error(`mask point ${k} must be [x, y], got ${JSON.stringify(p)}`);
    return [p[0], p[1]] as Vec2;
  });
}

/** A mask as a scene writes it: the id of a shape, the points of an outline, or { region | points, invert?, feather? }. */
export function checkMask(value: unknown): PlateMask {
  if (typeof value === 'string') {
    if (value.length === 0) throw new Error('mask: the id of a shape must not be empty');
    return { region: value, points: null, invert: false, feather: 0 };
  }
  if (Array.isArray(value)) return { region: null, points: maskPoints(value), invert: false, feather: 0 };
  if (value === null || typeof value !== 'object') throw new Error(`mask must be the id of a shape, a list of points, or { region | points, invert?, feather? }; got ${JSON.stringify(value)}`);
  const o = value as Record<string, unknown>;
  const bad = Object.keys(o).filter((k) => !['region', 'points', 'invert', 'feather'].includes(k) && o[k] !== undefined);
  if (bad.length > 0) throw new Error(`mask takes region, points, invert and feather; not ${bad.join(', ')}`);
  if ((o['region'] === undefined) === (o['points'] === undefined)) throw new Error('mask: give region (the id of a shape) or points, one of them');
  if (o['region'] !== undefined && (typeof o['region'] !== 'string' || o['region'].length === 0)) throw new Error(`mask.region must be the id of a shape, got ${JSON.stringify(o['region'])}`);
  if (o['invert'] !== undefined && typeof o['invert'] !== 'boolean') throw new Error(`mask.invert must be true or false, got ${JSON.stringify(o['invert'])}`);
  return {
    region: o['region'] === undefined ? null : (o['region'] as string),
    points: o['points'] === undefined ? null : maskPoints(o['points']),
    invert: o['invert'] === true,
    feather: o['feather'] === undefined ? 0 : amount('mask.feather', o['feather'], 400),
  };
}

/** A plate: what image() makes of its options. */
export interface PlateSpec {
  readonly picture: Picture;
  /** Units: the size of the rect it is drawn in, centred on its place. */
  readonly w: number;
  readonly h: number;
  /** How much larger than its rect the picture is drawn, 1 or more: 1, it just covers the rect; the rest is room for a drift or a pan. */
  readonly zoom: number;
  /** 0..1 each: which part of a picture larger than its rect lies in it; [0.5, 0.5] its middle, [0, 0] its top-left. */
  readonly align: Vec2;
  /** Units: how far the picture is moved in its rect at 0 s. */
  readonly pan: Vec2;
  /** Units a second: how fast the picture moves in its rect. */
  readonly drift: Vec2;
  /** The grade it has before any gradeTo. */
  readonly grade: GradeSpec;
  /** Null: it fills its rect. */
  readonly mask: PlateMask | null;
}

/** The defaults of a plate. */
export const PLATE_DEFAULTS = { zoom: 1, align: [0.5, 0.5] as Vec2, pan: [0, 0] as Vec2, drift: [0, 0] as Vec2 } as const;

/**
 * The rect the picture covers at the moment t, in the plate's own units around its place: [x0, y0, x1, y1]. The
 * picture keeps its proportions and covers the plate's rect (w by h) `zoom` times over, `align` choosing the part of
 * it that lies there, and is moved by its pan and its drift.
 */
export function pictureRect(spec: PlateSpec, t: number): [number, number, number, number] {
  const { w, h } = spec;
  const p = spec.picture;
  const s = Math.max(w / p.width, h / p.height) * spec.zoom;
  const pw = p.width * s;
  const ph = p.height * s;
  const cx = (pw - w) * (0.5 - spec.align[0]) + spec.pan[0] + spec.drift[0] * t;
  const cy = (ph - h) * (0.5 - spec.align[1]) + spec.pan[1] + spec.drift[1] * t;
  return [cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2];
}

/** Change the grade of a plate over time: a light that changes over it, all at once or sweeping across it. */
export interface GradeToKey extends Voiced {
  readonly kind: 'gradeTo';
  readonly target: string;
  readonly at: number;
  readonly dur: number;
  readonly profile: Exclude<MoveProfile, 'settle'>;
  readonly ramp: number;
  /** What the grade becomes; what it leaves out stays as it was. */
  readonly to: GradeSpec;
  /** Degrees: the way the change sweeps across the plate, in its own space (0: from its left to its right, 90: from its top down). Null: all of it at once. */
  readonly sweep: number | null;
  /** The width of the front of a sweep, a share of the plate's extent along it. */
  readonly edge: number;
}

/** The defaults of a gradeTo. */
export const GRADE_TO_DEFAULTS = { dur: 1.5, edge: 0.3 } as const;

/** One change of the grade: from one of the grades of the track to another. */
export interface PlateSeg {
  readonly at: number;
  readonly dur: number;
  readonly profile: Exclude<MoveProfile, 'settle'>;
  readonly ramp: number;
  readonly from: number;
  readonly to: number;
  readonly sweep: number | null;
  readonly edge: number;
}

/** The grades of a plate over time: every grade it takes, its own first, and the changes between them in order. */
export interface PlateTrack {
  readonly states: readonly Grade[];
  /** The mean colour (#RRGGBB) of the picture under each grade: what the reviews take for the plate. */
  readonly means: readonly string[];
  readonly segs: readonly PlateSeg[];
}

/**
 * The track of a plate from its own grade and its gradeTo keys. Each key starts from the grade the one before it
 * reached; a key that starts before the one before it ends is refused (an Error that says so).
 */
export function plateTrack(spec: PlateSpec, keys: readonly GradeToKey[], resolve: (g: GradeSpec, what: string) => Grade): PlateTrack {
  const sorted = [...keys].sort((a, b) => a.at - b.at);
  const specs: GradeSpec[] = [spec.grade];
  const states: Grade[] = [resolve(spec.grade, 'grade')];
  const segs: PlateSeg[] = [];
  sorted.forEach((k, i) => {
    const before = sorted[i - 1];
    if (before && k.at < before.at + before.dur - 1e-9) throw new Error(`gradeTo at ${k.at} s starts before the one at ${before.at} s ends (at ${before.at + before.dur} s); one change of the grade at a time`);
    const next = mergeGrade(specs[specs.length - 1]!, k.to);
    specs.push(next);
    states.push(resolve(next, `gradeTo at ${k.at} s`));
    segs.push({ at: k.at, dur: k.dur, profile: k.profile, ramp: k.ramp, from: states.length - 2, to: states.length - 1, sweep: k.sweep, edge: k.edge });
  });
  const p = spec.picture;
  return { states, means: states.map((g) => meanColour(p.width, p.height, p.data, g)), segs };
}

/** The grade of a plate at a moment: the change under way from one grade to another, `p` of the way (0..1). */
export interface PlateAt {
  readonly from: number;
  readonly to: number;
  readonly p: number;
  readonly sweep: number | null;
  readonly edge: number;
}

/** Where the track of a plate is at the moment t. */
export function plateAt(track: PlateTrack, t: number): PlateAt {
  let seg: PlateSeg | null = null;
  for (const s of track.segs) {
    if (t >= s.at) seg = s;
    else break;
  }
  if (!seg) return { from: 0, to: 0, p: 0, sweep: null, edge: 0 };
  const u = seg.dur > 0 ? (t - seg.at) / seg.dur : 1;
  if (u >= 1) return { from: seg.to, to: seg.to, p: 0, sweep: null, edge: 0 };
  const [a, b] = profileRamps(seg.profile, seg.ramp);
  return { from: seg.from, to: seg.to, p: rampProgress(Math.max(0, u), a, b), sweep: seg.sweep, edge: seg.edge };
}

/** A plate as the compiled shot holds it: its track, and the node whose outline is its mask (-1: none, or points). */
export interface CompiledPlate extends PlateTrack {
  readonly maskIndex: number;
}
