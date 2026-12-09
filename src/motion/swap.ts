// Instant changes: a drawing that changes on a frame, as an animator's does. A
// node is shown or hidden, its fill or the colour of its line is swapped, or
// its outline is swapped for another, all at once, on the first frame at or
// after the key's moment. The change is intended: the motion review does not
// report it as a jump, while the same step made by a drive still is one.

import type { Vec2 } from '../core/math.ts';
import { IntentError } from './intents.ts';

/**
 * An instant change of a node at a moment. It takes no time: on the first frame
 * at or after `at` the node is shown, hidden, filled, or outlined anew. What a key
 * leaves out stays as it is. It makes no sound of its own (place one with sfx()).
 */
export interface SwapKey {
  readonly kind: 'swap';
  readonly target: string;
  readonly at: number;
  /** show and hide: the opacity of the node from this moment (hide: 0). */
  readonly opacity?: number;
  /** Palette reference: the fill of a shape, or the colour of a line (a stroke or a link), from this moment. */
  readonly fill?: string;
  /** The outline of a region, or the line of a stroke, from this moment: as many points as the node has. */
  readonly points?: readonly Vec2[];
  /** With points: how the new points are joined, 0..1. Left out: as they were. */
  readonly smooth?: number;
  readonly sound?: undefined;
}

const MIN_T = -600;
const MAX_T = 3600;

function fail(where: string, what: string): never {
  throw new IntentError(`${where}: ${what}`);
}

function options(where: string, opts: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) fail(where, 'the second argument is an options object, e.g. { at: 1 }');
  for (const key of Object.keys(opts)) {
    if (!allowed.includes(key)) fail(where, `unknown option "${key}" (allowed: ${allowed.join(', ')})`);
  }
  return opts as Record<string, unknown>;
}

function number(where: string, name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(where, `${name} must be a number in ${min}..${max}, got ${JSON.stringify(value)}`);
  }
  return value;
}

function node(where: string, id: unknown): string {
  if (typeof id !== 'string' || id.length === 0) fail(where, 'the first argument is the id of the node to change');
  return id;
}

/**
 * Swap the fill of a shape (or the colour of a line), or the outline of a
 * region (or the line of a stroke), at once, on the first frame at or after
 * `at`. An expression that changes, a sign that lights, a mouth that opens: a
 * change of drawing, not a motion. Several swaps and keys of the same channel
 * (fillTo, colorTo, reshape) chain in order of time.
 *
 *   swap('lamp', { at: 2, fill: 'accent.amber' })
 *   swap('mouth', { at: 3.5, points: OPEN_MOUTH })        // as many points as the region has
 */
export function swap(id: string, opts: { at: number; fill?: string; points?: readonly Vec2[]; smooth?: number }): SwapKey {
  const w = `swap("${id}")`;
  const o = options(w, opts, ['at', 'fill', 'points', 'smooth']);
  if (o.fill === undefined && o.points === undefined) fail(w, 'give fill, points, or both (show and hide swap whether it is seen)');
  if (o.fill !== undefined && (typeof o.fill !== 'string' || !/^[a-z]+\.\S+$/.test(o.fill))) {
    fail(w, `fill must be a palette reference "role.name" such as "accent.amber", got ${JSON.stringify(o.fill)}. Raw colour values are not accepted in scenes`);
  }
  if (o.smooth !== undefined && o.points === undefined) fail(w, 'smooth joins the new points; give points with it');
  let points: Vec2[] | undefined;
  if (o.points !== undefined) {
    if (!Array.isArray(o.points) || o.points.length < 2) fail(w, 'points must be the new outline: a list of points [x, y], as many as the node has');
    points = (o.points as unknown[]).map((p, i) => {
      if (!Array.isArray(p) || p.length !== 2) fail(w, `points[${i}] must be [x, y]`);
      return [number(w, `points[${i}][0]`, p[0], -1e6, 1e6), number(w, `points[${i}][1]`, p[1], -1e6, 1e6)] as Vec2;
    });
  }
  return {
    kind: 'swap',
    target: node(w, id),
    at: number(w, 'at', o.at, MIN_T, MAX_T),
    ...(o.fill === undefined ? {} : { fill: o.fill as string }),
    ...(points === undefined ? {} : { points }),
    ...(o.smooth === undefined ? {} : { smooth: number(w, 'smooth', o.smooth, 0, 1) }),
  };
}

/**
 * Show a node at once, on the first frame at or after `at`: its opacity becomes
 * `to` (1) on that frame, with everything in it. A fadeTo after it starts from
 * there.
 *
 *   hide('smile', { at: 0 }), show('smile', { at: 2.4 })
 */
export function show(id: string, opts: { at: number; to?: number }): SwapKey {
  const w = `show("${id}")`;
  const o = options(w, opts, ['at', 'to']);
  const to = o.to === undefined ? 1 : number(w, 'to', o.to, 0, 1);
  if (to === 0) fail(w, 'to is the opacity it is shown at, above 0; hide() hides it');
  return { kind: 'swap', target: node(w, id), at: number(w, 'at', o.at, MIN_T, MAX_T), opacity: to };
}

/** Hide a node at once, on the first frame at or after `at`: its opacity becomes 0 on that frame, with everything in it. */
export function hide(id: string, opts: { at: number }): SwapKey {
  const w = `hide("${id}")`;
  const o = options(w, opts, ['at']);
  return { kind: 'swap', target: node(w, id), at: number(w, 'at', o.at, MIN_T, MAX_T), opacity: 0 };
}
