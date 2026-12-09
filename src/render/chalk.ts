// Chalk: a dry line and dry letters on a board. A chalk line is a bundle of
// thin fibres side by side along the path, each broken by short gaps where the
// board shows through, more of them at its edges, so the line is grainy and its
// edges ragged. Chalk letters are their outlines filled with dense, slanted
// streaks broken the same way. Every gap is laid along the line from its first
// point, in the line's own space and seeded by the node, so the grain holds
// still while the line is drawn on and while the camera moves.

import type { CanvasRenderingContext2D, Path2D } from 'skia-canvas';
import { Rng } from '../core/rng.ts';
import type { Vec2 } from '../core/math.ts';
import { pathTable, type PathTable } from '../motion/paths.ts';
import { itemPath, itemWidth, type StrokeItem } from '../scene/evaluate.ts';
import type { ChalkSpec, StrokeNode } from '../scene/types.ts';
import { framePath } from './fresh.ts';

/** Gaps and dashes of one fibre, from its start: [dash, gap, dash, gap, ...] in units. */
function fibreDashes(rng: Rng, length: number, dash: number, gap: number, lead: number): number[] {
  // A dash of no length first, then the gap before the fibre starts: the ends of a chalk line are ragged.
  const out = [0, lead];
  let run = lead;
  // A long line repeats its pattern after this many dashes.
  while (run < length && out.length < 1200) {
    const d = dash * rng.range(0.35, 1.65);
    const g = gap * rng.range(0.35, 1.65);
    out.push(d, g);
    run += d + g;
  }
  return out;
}

/** The points of a path up to a length along it, the last one where it ends. */
function drawnPoints(table: PathTable, upTo: number): Vec2[] {
  const out: Vec2[] = [[table.xs[0]!, table.ys[0]!]];
  for (let i = 1; i < table.cum.length; i++) {
    if (table.cum[i]! <= upTo) {
      const last = out[out.length - 1]!;
      // Samples that coincide give no direction: one of them is enough.
      if (Math.hypot(table.xs[i]! - last[0], table.ys[i]! - last[1]) > 1e-6) out.push([table.xs[i]!, table.ys[i]!]);
      continue;
    }
    const span = table.cum[i]! - table.cum[i - 1]!;
    const u = span > 1e-12 ? (upTo - table.cum[i - 1]!) / span : 0;
    if (u > 1e-6) out.push([table.xs[i - 1]! + (table.xs[i]! - table.xs[i - 1]!) * u, table.ys[i - 1]! + (table.ys[i]! - table.ys[i - 1]!) * u]);
    break;
  }
  return out;
}

/** A polyline moved sideways by `by` units (to its left for a positive one), each point along the mean of its two sides. */
function offsetLine(points: readonly Vec2[], by: number, closed: boolean): Vec2[] {
  const n = points.length;
  if (by === 0 || n < 2) return points.slice();
  return points.map((p, i) => {
    const a = points[i > 0 ? i - 1 : closed ? n - 2 : 0]!;
    const b = points[i < n - 1 ? i + 1 : closed ? 1 : n - 1]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    return l > 1e-9 ? [p[0] - (dy / l) * by, p[1] + (dx / l) * by] : [p[0], p[1]];
  });
}

/**
 * A stroke of chalk, in the stroke style that is set: as far as it is drawn, as fibres. Placed, turned and scaled
 * as its node is.
 */
export function chalkStroke(ctx: CanvasRenderingContext2D, item: StrokeItem, chalk: ChalkSpec): void {
  const node = item.node.node as StrokeNode;
  const path = itemPath(item);
  const table = pathTable(path);
  const upTo = table.length * Math.min(1, item.drawn);
  if (upTo <= 1e-6) return;
  const whole = item.drawn >= 1 - 1e-9;
  const points = drawnPoints(table, upTo);
  if (whole && path.closed && points.length > 2) points.push([points[0]![0], points[0]![1]]);
  if (points.length < 2) return;
  const width = itemWidth(item);
  // The pattern of the gaps is laid by the width the line was given, so a width that is keyed moves none of them.
  const laid = node.width;
  const fibres = Math.max(3, Math.min(12, Math.round(laid / 1.6)));
  const rng = new Rng(chalk.seed, 'chalk');
  const { xf } = item;
  ctx.save();
  ctx.translate(xf.x, xf.y);
  ctx.rotate(xf.rot);
  ctx.scale(xf.scale, xf.scale);
  ctx.lineJoin = 'round';
  const alpha = ctx.globalAlpha;
  // The fibres, across the width; those at the edges are thinner and more broken.
  ctx.lineCap = 'butt';
  for (let f = 0; f < fibres; f++) {
    const r = rng.stream(`fibre${f}`);
    const across = (f + 0.5) / fibres - 0.5;
    const edge = Math.abs(across) * 2;
    const by = across * width * 0.88 + r.range(-0.04, 0.04) * width;
    const line = offsetLine(points, by, whole && path.closed);
    const share = Math.min(0.85, chalk.dry * (0.45 + 0.9 * edge));
    const dash = laid * (1.4 - 0.7 * edge);
    const gap = share > 0 ? (dash * share) / (1 - share) : 0;
    ctx.lineWidth = (width / fibres) * (1.45 - 0.4 * edge);
    ctx.globalAlpha = alpha * r.range(0.8, 1);
    ctx.setLineDash(gap > 0 ? fibreDashes(r, table.length, dash, gap, r.range(0, 0.7) * laid * edge) : []);
    ctx.beginPath();
    ctx.moveTo(line[0]![0], line[0]![1]);
    for (let i = 1; i < line.length; i++) ctx.lineTo(line[i]![0], line[i]![1]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha;
  ctx.restore();
}

/** The angle of the streaks of chalk letters, in radians from the horizontal: rising a little to the right. */
const STREAK_ANGLE = (-20 * Math.PI) / 180;

/**
 * One line of chalk letters in the fill style that is set, as streaks inside its outline `glyphs` (a path centred
 * on x = 0, baseline at y = 0), placed at (x, y). `width` is the width of the line, `size` its font size; `line` is
 * its number in the text, which seeds its grain with the node's.
 */
export function chalkLetters(ctx: CanvasRenderingContext2D, glyphs: Path2D, x: number, y: number, width: number, size: number, chalk: ChalkSpec, line: number): void {
  const rng = new Rng(chalk.seed, `letters${line}`);
  const pitch = Math.max(1, size * 0.018);
  const share = Math.min(0.85, chalk.dry * 0.5);
  const gap = size * 0.015;
  const dash = share > 0 ? (gap * (1 - share)) / share : 0;
  const cos = Math.cos(STREAK_ANGLE);
  const sin = Math.sin(STREAK_ANGLE);
  // The box of the line, with room for swashes, and the streaks that cross it.
  const halfW = width / 2 + size * 0.5;
  const top = -size * 1.2;
  const foot = size * 0.5;
  const reach = Math.hypot(2 * halfW, foot - top);
  ctx.save();
  ctx.translate(x, y);
  ctx.clip(framePath(glyphs));
  ctx.lineCap = 'butt';
  ctx.lineWidth = pitch * 1.35;
  const alpha = ctx.globalAlpha;
  // A thin coat of dust under the streaks: where they break, the board shows through it.
  ctx.globalAlpha = alpha * 0.3 * (1 - chalk.dry);
  ctx.fillRect(-halfW, top, 2 * halfW, foot - top);
  const cy = (top + foot) / 2;
  const count = Math.ceil(reach / pitch);
  for (let k = -count / 2; k <= count / 2; k++) {
    // A streak through the box, across its middle at this offset; its gaps laid from its start.
    const ox = -sin * k * pitch;
    const oy = cy + cos * k * pitch;
    ctx.globalAlpha = alpha * rng.range(0.88, 1);
    ctx.setLineDash(dash > 0 ? fibreDashes(rng, reach, dash, gap, rng.range(0, dash)) : []);
    ctx.beginPath();
    ctx.moveTo(ox - (cos * reach) / 2, oy - (sin * reach) / 2);
    ctx.lineTo(ox + (cos * reach) / 2, oy + (sin * reach) / 2);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = alpha;
  ctx.restore();
}
