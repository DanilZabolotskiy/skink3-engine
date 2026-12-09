// Chalk: a dry line and dry letters on a board. Chalk is drawn a little less
// than opaque, in a fine grain where the board shows through, with rough
// edges and a faint haze of dust round it.
//
// The grain is a tile of the ink whose pixels vary in opacity, laid in the
// node's own space, so it holds still while the node moves, while a line is
// drawn on and while the camera pushes in. Letters are their outlines made
// rough by seeded noise, filled with the grain. A line is a body of grain down
// its middle and fibres along its edges, each pushed sideways by noise along
// the line and broken by small gaps, laid from the line's first point.

import { Canvas, DOMMatrix, Path2D, type CanvasPattern, type CanvasRenderingContext2D } from 'skia-canvas';
import { Rng } from '../core/rng.ts';
import type { Vec2 } from '../core/math.ts';
import { pathTable, type PathTable } from '../motion/paths.ts';
import { itemPath, itemWidth, type StrokeItem } from '../scene/evaluate.ts';
import type { ChalkSpec, StrokeNode } from '../scene/types.ts';
import { framePath } from './fresh.ts';

/** Units: the side of the tile of grain. */
const TILE = 256;
/** The opacity of chalk where it is solid. */
const SOLID = 0.9;
/** Degrees: how much the streaks of the grain rise to the right. */
const STREAK = 18;

const tiles = new Map<string, Canvas>();
const patterns = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasPattern>>();

/** A smooth noise in [0, 1) that wraps round a tile: values on a lattice of `cell` units, eased between them. */
function latticeNoise(rng: Rng, cellX: number, cellY: number): (x: number, y: number) => number {
  const nx = Math.round(TILE / cellX);
  const ny = Math.round(TILE / cellY);
  const v = Array.from({ length: nx * ny }, () => rng.next());
  const ease = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = (x / TILE) * nx;
    const fy = (y / TILE) * ny;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const u = ease(fx - x0);
    const w = ease(fy - y0);
    const at = (i: number, j: number): number => v[(((j % ny) + ny) % ny) * nx + (((i % nx) + nx) % nx)]!;
    return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - w) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * w;
  };
}

/**
 * The tile of grain of an ink: the ink at every pixel, its opacity the grain. A pixel is solid chalk, a speck of
 * board where the chalk missed, or between; `dry` sets how many specks there are.
 */
function grainTile(color: string, dry: number): Canvas {
  const key = `${color}|${dry}`;
  let tile = tiles.get(key);
  if (tile) return tile;
  tile = new Canvas(TILE, TILE, { gpu: false });
  const g = tile.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, TILE, TILE);
  const image = g.getImageData(0, 0, TILE, TILE);
  const rng = new Rng('chalk', 'grain');
  // Streaks along the stroke of the chalk, finer grain on them, and specks of single pixels.
  const streak = latticeNoise(rng.stream('streak'), 16, 3);
  const fine = latticeNoise(rng.stream('fine'), 4, 2);
  const speck = rng.stream('speck');
  // Where the board shows through: below `low` none of the chalk, above `high` all of it.
  const low = 0.15 + dry * 0.5;
  const high = low + 0.2;
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const n = 0.35 * streak(x, y) + 0.3 * fine(x, y) + 0.35 * speck.next();
      const t = Math.min(1, Math.max(0, (n - low) / (high - low)));
      image.data[(y * TILE + x) * 4 + 3] = Math.round(255 * SOLID * t * t * (3 - 2 * t));
    }
  }
  g.putImageData(image, 0, 0);
  tiles.set(key, tile);
  return tile;
}

/** The grain of an ink as a pattern of this canvas, shifted by the seed so that two nodes do not share their specks. */
function grain(ctx: CanvasRenderingContext2D, color: string, chalk: ChalkSpec): CanvasPattern {
  let own = patterns.get(ctx);
  if (!own) {
    own = new Map();
    patterns.set(ctx, own);
  }
  const key = `${color}|${chalk.dry}|${chalk.seed}`;
  let p = own.get(key);
  if (!p) {
    p = ctx.createPattern(grainTile(color, chalk.dry), 'repeat')!;
    const r = new Rng(chalk.seed, 'offset');
    // The streaks rise a little to the right, as a hand drags chalk.
    p.setTransform(new DOMMatrix().rotate(-STREAK).translate(Math.floor(r.range(0, TILE)), Math.floor(r.range(0, TILE))));
    own.set(key, p);
  }
  return p;
}

/** A smooth noise along a line, -1..1, by the length along it: its values are `wave` units apart. */
function alongNoise(rng: Rng, wave: number): (s: number) => number {
  const v: number[] = [];
  return (s) => {
    const f = Math.max(0, s) / wave;
    const i = Math.floor(f);
    while (v.length <= i + 1) v.push(rng.range(-1, 1));
    const u = f - i;
    const e = u * u * (3 - 2 * u);
    return v[i]! * (1 - e) + v[i + 1]! * e;
  };
}

/** Gaps and dashes of one fibre, from its start: [dash, gap, dash, gap, ...] in units. */
function fibreDashes(rng: Rng, length: number, dash: number, gap: number, lead: number): number[] {
  // A dash of no length first, then the gap before the fibre starts: the ends of a chalk line are ragged.
  const out = [0, lead];
  let run = lead;
  // A long line repeats its pattern after this many dashes.
  while (run < length && out.length < 1600) {
    const d = dash * rng.range(0.35, 1.65);
    const g = gap * rng.range(0.35, 1.65);
    out.push(d, g);
    run += d + g;
  }
  return out;
}

/** The points of a path up to a length along it, the last one where it ends, each with its length along the path. */
function drawnPoints(table: PathTable, upTo: number): { points: Vec2[]; at: number[] } {
  const points: Vec2[] = [[table.xs[0]!, table.ys[0]!]];
  const at = [0];
  for (let i = 1; i < table.cum.length; i++) {
    if (table.cum[i]! <= upTo) {
      const last = points[points.length - 1]!;
      // Samples that coincide give no direction: one of them is enough.
      if (Math.hypot(table.xs[i]! - last[0], table.ys[i]! - last[1]) > 1e-6) {
        points.push([table.xs[i]!, table.ys[i]!]);
        at.push(table.cum[i]!);
      }
      continue;
    }
    const span = table.cum[i]! - table.cum[i - 1]!;
    const u = span > 1e-12 ? (upTo - table.cum[i - 1]!) / span : 0;
    if (u > 1e-6) {
      points.push([table.xs[i - 1]! + (table.xs[i]! - table.xs[i - 1]!) * u, table.ys[i - 1]! + (table.ys[i]! - table.ys[i - 1]!) * u]);
      at.push(upTo);
    }
    break;
  }
  return { points, at };
}

/** A polyline moved sideways by `by(s)` units at the length s along it (to its left for a positive one). */
function offsetLine(points: readonly Vec2[], at: readonly number[], by: (s: number) => number, closed: boolean): Vec2[] {
  const n = points.length;
  return points.map((p, i) => {
    const a = points[i > 0 ? i - 1 : closed ? n - 2 : 0]!;
    const b = points[i < n - 1 ? i + 1 : closed ? 1 : n - 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    const d = by(at[i]!);
    return l > 1e-9 ? [p[0] - (dy / l) * d, p[1] + (dx / l) * d] : [p[0], p[1]];
  });
}

/**
 * Adds to `out` the band `half` units to each side of a polyline (with `at`, the length along it of each point) from
 * the length s0 to s1 along it, as one polygon turning the same way as every other band.
 */
function addBand(out: Path2D, points: readonly Vec2[], at: readonly number[], s0: number, s1: number, half: number): void {
  const pick: Vec2[] = [];
  const point = (s: number): Vec2 => {
    let i = 1;
    while (i < at.length - 1 && at[i]! < s) i++;
    const span = at[i]! - at[i - 1]!;
    const u = span > 1e-12 ? Math.min(1, Math.max(0, (s - at[i - 1]!) / span)) : 0;
    return [points[i - 1]![0] + (points[i]![0] - points[i - 1]![0]) * u, points[i - 1]![1] + (points[i]![1] - points[i - 1]![1]) * u];
  };
  pick.push(point(s0));
  for (let i = 0; i < at.length; i++) if (at[i]! > s0 && at[i]! < s1) pick.push(points[i]!);
  pick.push(point(s1));
  const n = pick.length;
  if (n < 2) return;
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = pick[Math.max(0, i - 1)]!;
    const b = pick[Math.min(n - 1, i + 1)]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    if (l < 1e-9) continue;
    const nx = (-dy / l) * half;
    const ny = (dx / l) * half;
    left.push([pick[i]![0] + nx, pick[i]![1] + ny]);
    right.push([pick[i]![0] - nx, pick[i]![1] - ny]);
  }
  if (left.length < 2) return;
  const ring = [...left, ...right.reverse()];
  // Every band turns the same way, so where they overlap the chalk is laid once.
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    area += p[0] * q[1] - q[0] * p[1];
  }
  if (area < 0) ring.reverse();
  out.moveTo(ring[0]![0], ring[0]![1]);
  for (let i = 1; i < ring.length; i++) out.lineTo(ring[i]![0], ring[i]![1]);
  out.closePath();
}

/**
 * A stroke of chalk in `color`, as far as it is drawn: a haze of dust, and a body of grain with ragged fibres along
 * its edges, laid as one shape so that the chalk is never doubled where they overlap. Placed, turned and scaled as
 * its node is.
 */
export function chalkStroke(ctx: CanvasRenderingContext2D, item: StrokeItem, chalk: ChalkSpec, color: string): void {
  const node = item.node.node as StrokeNode;
  const path = itemPath(item);
  const table = pathTable(path);
  const upTo = table.length * Math.min(1, item.drawn);
  if (upTo <= 1e-6) return;
  const whole = item.drawn >= 1 - 1e-9;
  const closed = whole && path.closed;
  const { points, at } = drawnPoints(table, upTo);
  if (closed && points.length > 2) {
    points.push([points[0]![0], points[0]![1]]);
    at.push(table.length);
  }
  if (points.length < 2) return;
  const width = itemWidth(item);
  // The noise and the gaps are laid by the width the line was given, so a width that is keyed moves none of them.
  const laid = node.width;
  const rng = new Rng(chalk.seed, 'chalk');
  const { xf } = item;
  ctx.save();
  ctx.translate(xf.x, xf.y);
  ctx.rotate(xf.rot);
  ctx.scale(xf.scale, xf.scale);
  ctx.lineJoin = 'round';
  const alpha = ctx.globalAlpha;
  // The haze: faint, wide and soft round the line.
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (const [w, a] of [[2.6, 0.035], [1.7, 0.05]] as const) {
    ctx.globalAlpha = alpha * a * (0.5 + chalk.dry);
    ctx.lineWidth = width * w;
    ctx.beginPath();
    ctx.moveTo(points[0]![0], points[0]![1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i]![0], points[i]![1]);
    ctx.stroke();
  }
  ctx.globalAlpha = alpha;
  const shape = new Path2D();
  // The body down the middle, wavering a little.
  const body = alongNoise(rng.stream('body'), Math.max(2, laid * 0.9));
  addBand(shape, offsetLine(points, at, (s) => body(s) * width * 0.04, closed), at, 0, upTo, width * 0.3);
  // The fibres to both sides of it, more broken and more pushed about the nearer they are to the edge.
  const fibres = Math.max(4, Math.min(14, Math.round(laid / 1.4)));
  for (let f = 0; f < fibres; f++) {
    const r = rng.stream(`fibre${f}`);
    const across = (f + 0.5) / fibres - 0.5;
    const edge = Math.abs(across) * 2;
    const wander = alongNoise(r.stream('wander'), Math.max(1.5, laid * r.range(0.35, 0.7)));
    const line = offsetLine(points, at, (s) => across * width * 0.9 + wander(s) * width * (0.03 + 0.08 * edge), closed);
    const half = ((width / fibres) * (1.5 - 0.5 * edge)) / 2;
    const share = Math.min(0.8, chalk.dry * (0.2 + 1.3 * edge * edge));
    const dash = Math.max(0.8, laid * (0.9 - 0.5 * edge));
    const gap = share > 0 ? (dash * share) / (1 - share) : 0;
    if (gap <= 0) {
      addBand(shape, line, at, 0, upTo, half);
      continue;
    }
    // Its dashes, laid from the start of the line, as far as it is drawn; a long line repeats them.
    const pattern = fibreDashes(r, table.length, dash, gap, r.range(0, 0.8) * laid * edge);
    let s = 0;
    for (let k = 0; s < upTo; k = (k + 1) % pattern.length) {
      const step = pattern[k]!;
      if (k % 2 === 0 && step > 0) addBand(shape, line, at, s, Math.min(upTo, s + step), half);
      s += Math.max(step, 1e-3);
    }
  }
  ctx.fillStyle = grain(ctx, color, chalk);
  ctx.fill(framePath(shape));
  ctx.restore();
}

const rough = new WeakMap<Path2D, Map<string, Path2D>>();

/**
 * The outline of letters (a path centred on x = 0, baseline at y = 0, at the font size `size`) made rough: pushed in
 * and out by a fine seeded noise, contour by contour as the letters have them. Cached by the outline and the chalk.
 */
export function chalkOutline(glyphs: Path2D, size: number, chalk: ChalkSpec): Path2D {
  let own = rough.get(glyphs);
  if (!own) {
    own = new Map();
    rough.set(glyphs, own);
  }
  const key = `${size}|${chalk.dry}|${chalk.seed}`;
  let p = own.get(key);
  if (!p) {
    // Two scales of noise: small bites out of the edge, and finer crumbs on them.
    p = glyphs
      .jitter(Math.max(1, size * 0.03), size * (0.006 + 0.01 * chalk.dry), chalk.seed)
      .jitter(Math.max(0.6, size * 0.009), size * (0.004 + 0.006 * chalk.dry), chalk.seed + 1);
    own.set(key, p);
  }
  return p;
}

/**
 * Letters of chalk in `color`, from their rough outline (chalkOutline), where the canvas has them: filled with the
 * grain and hazed with dust. `size` is their font size.
 */
export function chalkFill(ctx: CanvasRenderingContext2D, outline: Path2D, size: number, chalk: ChalkSpec, color: string): void {
  ctx.save();
  const alpha = ctx.globalAlpha;
  // The haze: the outline thickened, faint.
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  for (const [w, a] of [[0.09, 0.03], [0.045, 0.045]] as const) {
    ctx.globalAlpha = alpha * a * (0.5 + chalk.dry);
    ctx.lineWidth = size * w;
    ctx.stroke(framePath(outline));
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = grain(ctx, color, chalk);
  ctx.fill(framePath(outline));
  ctx.restore();
}

/**
 * A few motes of chalk dust where the chalk is at work: at the points `tips` (in the space of the canvas as it is),
 * seeded by `key`. `size` is the font size; `fade` 0..1 how much of them shows.
 */
export function chalkDust(ctx: CanvasRenderingContext2D, tips: readonly Vec2[], size: number, chalk: ChalkSpec, color: string, key: number, fade: number): void {
  if (tips.length === 0 || fade <= 0) return;
  const rng = new Rng(chalk.seed, `dust${key}`);
  const alpha = ctx.globalAlpha;
  ctx.fillStyle = color;
  for (let i = 0; i < 5; i++) {
    const tip = tips[Math.floor(rng.next() * tips.length)]!;
    const r = size * rng.range(0.005, 0.012);
    ctx.globalAlpha = alpha * fade * rng.range(0.2, 0.4);
    ctx.beginPath();
    ctx.arc(tip[0] + size * rng.range(-0.05, 0.05), tip[1] + size * rng.range(0, 0.07), r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = alpha;
}
