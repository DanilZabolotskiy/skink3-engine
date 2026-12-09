// Bokeh: soft discs of light, as a lens out of focus draws the lights behind or in front of what it is focused on.
// A field of them lies in a rect; each disc is placed by the seed, drifts slowly along a heading with a gentle wander,
// breathes in brightness, and fades out before it leaves the rect at one side to come back at the other. Where a disc
// is at a moment is a pure function of the field and the moment: nothing is baked.

import type { CanvasRenderingContext2D } from 'skia-canvas';
import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { withAlpha } from '../look/color.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, num, rect, type ShapeOptions } from '../scene/build.ts';
import type { ShapeNode } from '../scene/types.ts';

/** A field of discs of light: how many, how large, in what colours, how bright, how they drift. */
export interface BokehSpec {
  /** The rect the discs lie in, units: [w, h] about the node's place. */
  readonly area: Vec2;
  readonly count: number;
  /** The radius of a disc, units: [least, most]. */
  readonly size: Vec2;
  readonly colors: readonly ColorRef[];
  /** How opaque a disc is at its brightest: [least, most], 0..1. */
  readonly alpha: Vec2;
  /** Units per second the discs drift, on average, along `heading` (degrees, clockwise, 0 to the right). */
  readonly drift: number;
  readonly heading: number;
  /** Units: how far each wanders about its way. */
  readonly wander: number;
  /** 0..1: how far a disc dims at the low of its slow breath. */
  readonly twinkle: number;
  /** 0..1: how much brighter its rim is than its middle. */
  readonly ring: number;
  /** 0..1: the share of its radius over which its edge fades out. */
  readonly edge: number;
  readonly seed: number;
}

/** The most discs a field holds. */
export const BOKEH_MAX = 400;

/** What a field is when only its rect and colours are given. */
export const BOKEH_DEFAULTS = { count: 24, size: [18, 60] as Vec2, alpha: [0.25, 0.6] as Vec2, drift: 8, heading: -90, wander: 12, twinkle: 0.3, ring: 0.35, edge: 0.2, seed: 1 } as const;

/**
 * A field of soft discs of light (bokeh) in a rect `w` by `h` around its place: `count` discs of `colors` (palette
 * references), radii in `size`, at most as opaque as `alpha`, drifting `drift` units a second along `heading` with a
 * `wander`, dimming by `twinkle` as they breathe; `ring` brightens a rim, `edge` softens it. The discs lie over what is
 * drawn before them as light does (screen). The node moves, scales, fades and is blurred by its layer as any shape; the
 * rect itself is not drawn. Put it in a near or a far layer whose blur gives the softness the lens would.
 *
 *   bokeh({ id: 'lights', w: 1920, h: 1080, colors: ['light.cream', 'accent.amber'] })
 */
export function bokeh(o: {
  id: string;
  w: number;
  h: number;
  colors: readonly ColorRef[];
  count?: number;
  size?: number | Vec2;
  alpha?: number | Vec2;
  drift?: number;
  heading?: number;
  wander?: number;
  twinkle?: number;
  ring?: number;
  edge?: number;
  seed?: number;
  at?: ShapeOptions['at'];
  depth?: number;
  rotation?: number;
  scale?: number;
  opacity?: number;
  clipTo?: string | readonly string[];
}): ShapeNode {
  const where = `bokeh("${o?.id}")`;
  checkKeys(where, o, ['id', 'w', 'h', 'colors', 'count', 'size', 'alpha', 'drift', 'heading', 'wander', 'twinkle', 'ring', 'edge', 'seed', 'at', 'depth', 'rotation', 'scale', 'opacity', 'clipTo']);
  if (!Array.isArray(o.colors) || o.colors.length === 0 || o.colors.length > 8) fail(where, `colors must be a list of 1 to 8 palette references, got ${JSON.stringify(o.colors)}`);
  const range = (name: string, value: unknown, fallback: Vec2, min: number, max: number): Vec2 => {
    const v = value === undefined ? fallback : typeof value === 'number' ? [value, value] : value;
    if (!Array.isArray(v) || v.length !== 2) fail(where, `${name} must be a number or [least, most], got ${JSON.stringify(value)}`);
    const lo = num(where, `${name}[0]`, v[0], min, max);
    const hi = num(where, `${name}[1]`, v[1], min, max);
    if (lo > hi) fail(where, `${name}: the least, ${lo}, is more than the most, ${hi}`);
    return [lo, hi];
  };
  const d = BOKEH_DEFAULTS;
  const spec: BokehSpec = {
    area: [num(where, 'w', o.w, 1, 1e6), num(where, 'h', o.h, 1, 1e6)],
    count: Math.round(num(where, 'count', o.count ?? d.count, 1, BOKEH_MAX)),
    size: range('size', o.size, d.size, 0.5, 2000),
    colors: o.colors,
    alpha: range('alpha', o.alpha, d.alpha, 0, 1),
    drift: num(where, 'drift', o.drift ?? d.drift, 0, 2000),
    heading: num(where, 'heading', o.heading ?? d.heading, -3600, 3600),
    wander: num(where, 'wander', o.wander ?? d.wander, 0, 2000),
    twinkle: num(where, 'twinkle', o.twinkle ?? d.twinkle, 0, 1),
    ring: num(where, 'ring', o.ring ?? d.ring, 0, 1),
    edge: num(where, 'edge', o.edge ?? d.edge, 0.02, 1),
    seed: Math.round(num(where, 'seed', o.seed ?? d.seed, -1e9, 1e9)),
  };
  const node = rect({
    id: o.id,
    w: o.w,
    h: o.h,
    radius: 0,
    fill: o.colors[0]!,
    lit: false,
    ...(o.at === undefined ? {} : { at: o.at }),
    ...(o.depth === undefined ? {} : { depth: o.depth }),
    ...(o.rotation === undefined ? {} : { rotation: o.rotation }),
    ...(o.scale === undefined ? {} : { scale: o.scale }),
    ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
    ...(o.clipTo === undefined ? {} : { clipTo: o.clipTo }),
  });
  return { ...node, bokeh: spec };
}

/** What each disc is, worked out once from the seed. */
interface Disc {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly alpha: number;
  readonly color: number;
  readonly vx: number;
  readonly vy: number;
  readonly wx: number;
  readonly wy: number;
  readonly px: number;
  readonly py: number;
  readonly breath: number;
  readonly pb: number;
}

const discsOf = new WeakMap<BokehSpec, readonly Disc[]>();

function discs(spec: BokehSpec): readonly Disc[] {
  const [w, h] = spec.area;
  const kept = discsOf.get(spec);
  if (kept) return kept;
  const rng = new Rng(spec.seed, 'bokeh');
  const out: Disc[] = [];
  for (let i = 0; i < spec.count; i++) {
    const heading = ((spec.heading + rng.range(-25, 25)) * Math.PI) / 180;
    const speed = spec.drift * rng.range(0.6, 1.4);
    out.push({
      x: rng.range(-w / 2, w / 2),
      y: rng.range(-h / 2, h / 2),
      r: rng.range(spec.size[0], spec.size[1]),
      alpha: rng.range(spec.alpha[0], spec.alpha[1]),
      color: rng.int(0, spec.colors.length - 1),
      vx: Math.cos(heading) * speed,
      vy: Math.sin(heading) * speed,
      wx: (2 * Math.PI) / rng.range(5, 9),
      wy: (2 * Math.PI) / rng.range(6, 11),
      px: rng.range(0, 2 * Math.PI),
      py: rng.range(0, 2 * Math.PI),
      breath: (2 * Math.PI) / rng.range(3, 7),
      pb: rng.range(0, 2 * Math.PI),
    });
  }
  discsOf.set(spec, out);
  return out;
}

/** A disc where it is at a moment: its middle in the rect's own units, its radius, its opacity and the index of its colour. */
export interface DiscAt {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly alpha: number;
  readonly color: number;
}

/** Into [lo, lo + span). */
function wrap(v: number, lo: number, span: number): number {
  const u = (v - lo) % span;
  return lo + (u < 0 ? u + span : u);
}

function smooth(u: number): number {
  const x = Math.max(0, Math.min(1, u));
  return x * x * (3 - 2 * x);
}

/**
 * The discs of a field at `t` seconds, in the rect's own units. A disc that drifts out at one side comes back at the
 * other; it fades out over its own diameter before it reaches the wrap, so it is never seen to jump.
 */
export function bokehAt(spec: BokehSpec, t: number): DiscAt[] {
  const [w, h] = spec.area;
  const out: DiscAt[] = [];
  for (const d of discs(spec)) {
    const spanX = w + 2 * d.r;
    const spanY = h + 2 * d.r;
    const x = wrap(d.x + d.vx * t + spec.wander * Math.sin(d.wx * t + d.px), -w / 2 - d.r, spanX);
    const y = wrap(d.y + d.vy * t + spec.wander * 0.7 * Math.sin(d.wy * t + d.py), -h / 2 - d.r, spanY);
    // How far it is from the line where it wraps, along each axis, against its diameter.
    const fade = smooth(Math.min(x + w / 2 + d.r, w / 2 + d.r - x) / (2 * d.r)) * smooth(Math.min(y + h / 2 + d.r, h / 2 + d.r - y) / (2 * d.r));
    const breath = 1 - spec.twinkle * (0.5 + 0.5 * Math.sin(d.breath * t + d.pb));
    const alpha = d.alpha * fade * breath;
    if (alpha > 1 / 512) out.push({ x, y, r: d.r, alpha, color: d.color });
  }
  return out;
}

/**
 * Draws a field of discs at its place, each a radial gradient: its middle a little dimmer than its rim, its edge fading
 * out. `ctx` is in the space of the layer; `tone` gives the colour of a palette colour as the layer paints it.
 */
export function drawBokeh(
  ctx: CanvasRenderingContext2D,
  spec: BokehSpec,
  xf: { readonly x: number; readonly y: number; readonly rot: number; readonly scale: number },
  t: number,
  colors: readonly string[],
  tone: (hex: string) => string,
): void {
  const tones = colors.map(tone);
  const rim = 1 - spec.edge;
  ctx.save();
  ctx.translate(xf.x, xf.y);
  ctx.rotate(xf.rot);
  ctx.scale(xf.scale, xf.scale);
  ctx.globalCompositeOperation = 'screen';
  for (const d of bokehAt(spec, t)) {
    const c = tones[d.color]!;
    const g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r);
    g.addColorStop(0, withAlpha(c, d.alpha * (1 - 0.5 * spec.ring)));
    g.addColorStop(Math.max(0, rim * 0.8), withAlpha(c, d.alpha * (1 - 0.3 * spec.ring)));
    g.addColorStop(rim, withAlpha(c, d.alpha));
    g.addColorStop(1, withAlpha(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
