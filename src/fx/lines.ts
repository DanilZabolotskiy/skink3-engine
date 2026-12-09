// Lines of motion: speed lines, radial (a rush toward the viewer, a push in) or parallel (a dash across the frame),
// and impact lines, a short burst of lines out of a point. Each is an emitter of tapered lines (`shape: 'line'`), so
// it is baked and judged as particles are; any option of an emitter given here wins over the settings of the kind.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, emitter, fail, num, vec } from '../scene/build.ts';
import type { EmitterNode } from '../scene/types.ts';

type EmitterOptions = Parameters<typeof emitter>[0];

/** The half-size of the frame a line of speed has to cross, in units: from the middle to a corner, and a little more. */
const FRAME_REACH = 1200;

export interface SpeedLinesOptions {
  id: string;
  colors: readonly ColorRef[];
  /** 'radial' (default): out of a middle, as on a rush or a push in; 'parallel': side by side across the frame. */
  kind?: 'radial' | 'parallel';
  /** Radial: the middle; default [0, 0]. Parallel: the middle of the frame they cross; default [0, 0]. */
  at?: Vec2;
  /** Radial: units about the middle kept clear of lines; default 320. */
  clear?: number;
  /** Parallel: the way they run, 0 (to the right), 90 (down), 180 or -90; default 0. */
  direction?: number;
  /** Lines a second; default 50. keyed by rateTo, so they can ride a push in. */
  rate?: number;
  /** Half the width of a line at its head, in units, [min, max] or one number; default [1.6, 3.2]. */
  size?: Vec2 | number;
  /** Units a second, [min, max] or one number; default [2200, 3000]. */
  speed?: Vec2 | number;
  /** Seconds of their way a line is long; default 0.09. */
  length?: number;
  /** Seconds before frame 0, so the lines are there at the start; default 0. */
  prewarm?: number;
  /** Seconds of the shot between which they run; default the whole shot. */
  from?: number;
  until?: number;
  /** 0..1: their opacity as one picture, keyed by fadeTo; default 1. */
  opacity?: number;
  /** 0..1: they glow; default 0. */
  glow?: number;
}

/**
 * Speed lines: tapered lines that rush out of a middle (radial) or across the frame side by side (parallel). Put
 * them in a layer of the frame (`parallax: 0`) to hold them on screen while the camera moves, and key their rate
 * with `rateTo` to start and stop them with a push in.
 */
export function speedLines(o: SpeedLinesOptions): EmitterNode {
  const where = `speedLines("${o?.id}")`;
  checkKeys(where, o, ['id', 'colors', 'kind', 'at', 'clear', 'direction', 'rate', 'size', 'speed', 'length', 'prewarm', 'from', 'until', 'opacity', 'glow']);
  const kind = o.kind ?? 'radial';
  if (kind !== 'radial' && kind !== 'parallel') fail(where, `kind must be "radial" or "parallel", got ${JSON.stringify(o.kind)}`);
  const at = o.at === undefined ? ([0, 0] as Vec2) : vec(where, 'at', o.at);
  const speed = o.speed ?? [2200, 3000];
  const slowest = typeof speed === 'number' ? speed : speed[0];
  const common: Omit<EmitterOptions, 'life'> = {
    id: o.id,
    colors: o.colors,
    rate: o.rate ?? 50,
    size: o.size ?? [1.6, 3.2],
    speed,
    streak: o.length ?? 0.09,
    shape: 'line',
    sizing: 'steady',
    drag: 0,
    ...(o.prewarm === undefined ? {} : { prewarm: o.prewarm }),
    ...(o.from === undefined ? {} : { from: o.from }),
    ...(o.until === undefined ? {} : { until: o.until }),
    ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
    ...(o.glow === undefined ? {} : { glow: o.glow }),
  };
  if (kind === 'radial') {
    if (o.direction !== undefined) fail(where, 'radial lines run out of their middle: leave direction out (it is for parallel lines)');
    const clear = o.clear === undefined ? 320 : num(where, 'clear', o.clear, 0, 2000);
    // A line lives as long as it takes its slowest to leave the frame from where it is born.
    return emitter({ ...common, at, ring: [clear, clear * 1.3 + 40], life: Math.max(0.1, (FRAME_REACH - clear) / Math.max(1, slowest)) });
  }
  if (o.clear !== undefined) fail(where, 'clear is the middle kept free of radial lines: leave it out for parallel lines');
  const direction = o.direction === undefined ? 0 : num(where, 'direction', o.direction, -360, 360);
  const across = ((direction % 360) + 360) % 360;
  if (across % 90 !== 0) fail(where, `parallel lines run along an edge of the frame: direction 0, 90, 180 or -90, got ${direction}`);
  // Born along the edge they come from, over the whole of it, and gone past the far one.
  const sideways = across === 90 || across === 270;
  const back = across === 0 || across === 90 ? -1 : 1;
  const start: Vec2 = sideways ? [at[0], at[1] + back * 640] : [at[0] + back * 1060, at[1]];
  return emitter({ ...common, at: start, area: sideways ? [2000, 20] : [20, 1160], direction, spread: 0, life: Math.max(0.1, 2300 / Math.max(1, slowest)) });
}

export interface ImpactOptions {
  id: string;
  colors: readonly ColorRef[];
  /** Where it strikes, in the layer; default [0, 0]. */
  at?: Vec2;
  /** Seconds of the shot it strikes at, or a list of them. */
  time: number | readonly number[];
  /** Lines in a burst; default 10. */
  count?: number;
  /** Units from the point to the farthest the lines reach; default 150. */
  reach?: number;
  /** Half the width of a line at its head, [min, max] or one number; default [2.5, 4.5]. */
  size?: Vec2 | number;
  /** Degrees the middle of the burst points to (0: right, 90: down, -90: up), with spread; default -90. */
  direction?: number;
  /** Degrees of the round the lines fill, about direction; default 360, the full ring. */
  spread?: number;
  /** The y of a ground line in the layer, at or below `at`: no line reaches below it. */
  ground?: number;
  /** 0..1: they glow; default 0. */
  glow?: number;
}

/**
 * The part [from, to] in degrees of a round that two arcs [from, to] share, or the number of parts they share when it
 * is not one.
 */
function shared(a: Vec2, b: Vec2): Vec2 | number {
  const parts: Vec2[] = [];
  for (const k of [-360, 0, 360]) {
    const lo = Math.max(a[0], b[0] + k);
    const hi = Math.min(a[1], b[1] + k);
    if (hi > lo + 1e-9) parts.push([lo, hi]);
  }
  return parts.length === 1 ? parts[0]! : parts.length;
}

/**
 * Impact lines: at each `time`, a short burst of tapered lines out of a point, spread evenly round it, or over the arc
 * `spread` round `direction`, that shoot out and are gone in about a quarter of a second. With a `ground`, the lines
 * that would reach below it are left out of the arc: a strike on the ground throws its lines up and to the sides.
 */
export function impact(o: ImpactOptions): EmitterNode {
  const where = `impact("${o?.id}")`;
  checkKeys(where, o, ['id', 'colors', 'at', 'time', 'count', 'reach', 'size', 'direction', 'spread', 'ground', 'glow']);
  const times = typeof o.time === 'number' ? [o.time] : Array.isArray(o.time) && o.time.length > 0 ? o.time : fail(where, 'time must be the seconds it strikes at, or a list of them');
  const count = o.count === undefined ? 10 : num(where, 'count', o.count, 2, 64);
  const reach = o.reach === undefined ? 150 : num(where, 'reach', o.reach, 10, 2000);
  const at = o.at === undefined ? ([0, 0] as Vec2) : vec(where, 'at', o.at);
  const size = o.size ?? ([2.5, 4.5] as Vec2);
  const spread = o.spread === undefined ? 360 : num(where, 'spread', o.spread, 1, 360);
  if (o.direction !== undefined && spread >= 360) fail(where, 'a full ring points nowhere: give spread, the degrees of the round the lines fill about direction');
  const direction = o.direction === undefined ? -90 : num(where, 'direction', o.direction, -3600, 3600);
  // The arc of the round they fill, [from, to] in degrees; the full ring without one.
  let arc: Vec2 | null = spread < 360 ? [direction - spread / 2, direction + spread / 2] : null;
  if (o.ground !== undefined) {
    const ground = num(where, 'ground', o.ground, -1e5, 1e5);
    if (ground < at[1]) fail(where, `the ground (y ${ground}) is above where it strikes (y ${at[1]}): give the y of a ground at or below at`);
    // A line runs straight out along its radius to the reach; its head is as wide as the widest, and that stays above too.
    const widest = typeof size === 'number' ? size : size[1];
    const below = Math.max(-1, Math.min(1, (ground - at[1] - widest) / reach));
    if (below < 1) {
      // Clear of the ground: the radii up to that far below the level of the point, on both sides, round the top.
      const tilt = (Math.asin(below) * 180) / Math.PI;
      const clear: Vec2 = [-180 - tilt, tilt];
      const from = arc === null ? clear : shared(turnedNear(arc, clear[0]), clear);
      if (typeof from === 'number') {
        fail(where, from === 0 ? `every line of the arc (direction ${direction}, spread ${spread}) would reach the ground: turn it up` : `the ground cuts the arc (direction ${direction}, spread ${spread}) in two: narrow the spread`);
      }
      arc = from;
    }
  }
  if (arc && arc[1] - arc[0] < 1) fail(where, `the ground leaves less than a degree of the arc (direction ${direction}, spread ${spread}): turn it up`);
  // The lines start a third of the way out, shoot out and slow to a stop near the reach as they shrink away.
  return emitter({
    id: o.id,
    colors: o.colors,
    at,
    bursts: times.map((t, i) => ({ at: num(where, `time[${i}]`, t, 0, 3600), count })),
    ring: [reach * 0.3, reach * 0.4],
    ...(arc ? { arc: arc[1] - arc[0], direction: (arc[0] + arc[1]) / 2 } : {}),
    speed: [reach * 4.2, reach * 5],
    drag: 9,
    life: [0.22, 0.28],
    size,
    sizing: 'spark',
    streak: 0.05,
    shape: 'line',
    ...(o.glow === undefined ? {} : { glow: o.glow }),
  });
}

/** An arc [from, to] in degrees turned by whole rounds so that it starts at or after `start` and before a round more. */
function turnedNear(arc: Vec2, start: number): Vec2 {
  const k = Math.floor((arc[0] - start) / 360);
  return [arc[0] - k * 360, arc[1] - k * 360];
}
