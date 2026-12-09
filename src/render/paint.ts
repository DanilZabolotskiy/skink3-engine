// Gradients on the canvas: a gradient of a shape or of a stroke, made in the node's own units, its stops in the tones
// of a kind of the automatic light (the fill itself, a shadow, the rim, the highlight) as the layer paints them. The
// canvas reads a gradient's points in the space it is in when it fills or strokes, so one made here is drawn in the
// node's own units however the context is moved before the fill.

import type { CanvasGradient, CanvasRenderingContext2D } from 'skia-canvas';
import type { Vec2 } from '../core/math.ts';
import { withAlpha } from '../look/color.ts';
import { GRADIENT_ANGLE, type PaintGradient } from '../scene/gradient.ts';
import type { PathSpec } from '../motion/paths.ts';
import type { ShapeSpec } from '../shape/geometry.ts';
import { shapePath } from '../shape/path.ts';

/** A box in the node's own units: its least and its most x and y. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const boxes = new WeakMap<ShapeSpec, Box>();

/** The box of the outline of a shape, in its own units. */
export function shapeBox(shape: ShapeSpec): Box {
  let box = boxes.get(shape);
  if (!box) {
    const b = shapePath(shape).bounds;
    box = { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom };
    boxes.set(shape, box);
  }
  return box;
}

/** The box of the points of a line, in its own units. */
export function pathBox(path: PathSpec): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of path.points) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

/**
 * Where a gradient runs, in the node's own units: a linear one from a point to a point, a radial one from a middle out
 * to a radius. What the gradient leaves out comes from the box: a linear one runs across it at its angle, through its
 * middle, from edge to edge; a radial one from its middle out to its farthest side. `ends` is where a linear one runs on
 * a line with no angle of its own: from its first point to its last.
 */
export function gradientGeometry(g: PaintGradient, box: Box, ends?: readonly [Vec2, Vec2]): { from: Vec2; to: Vec2 } | { center: Vec2; r: number } {
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  if (g.kind === 'radial') {
    const center = g.center ?? [cx, cy];
    // Out to the farthest side of the box: a circle's own edge, a rect's longer half.
    const r = g.r ?? Math.max(Math.abs(box.x0 - center[0]), Math.abs(box.x1 - center[0]), Math.abs(box.y0 - center[1]), Math.abs(box.y1 - center[1]), 1e-3);
    return { center, r };
  }
  if (g.from && g.to) return { from: g.from, to: g.to };
  if (ends && g.angle === undefined && Math.hypot(ends[1][0] - ends[0][0], ends[1][1] - ends[0][1]) > 1e-6) return { from: ends[0], to: ends[1] };
  const a = ((g.angle ?? GRADIENT_ANGLE) * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const half = Math.max(1e-3, (Math.abs(ux) * (box.x1 - box.x0) + Math.abs(uy) * (box.y1 - box.y0)) / 2);
  return { from: [cx - ux * half, cy - uy * half], to: [cx + ux * half, cy + uy * half] };
}

/**
 * The gradient as the canvas draws it: its geometry from `gradientGeometry`, every stop the tone `tone` gives its
 * colour, at its own opacity.
 */
export function canvasGradient(ctx: CanvasRenderingContext2D, g: PaintGradient, box: Box, tone: (hex: string) => string, ends?: readonly [Vec2, Vec2]): CanvasGradient {
  const at = gradientGeometry(g, box, ends);
  const made = 'r' in at ? ctx.createRadialGradient(at.center[0], at.center[1], 0, at.center[0], at.center[1], at.r) : ctx.createLinearGradient(at.from[0], at.from[1], at.to[0], at.to[1]);
  for (let i = 0; i < g.offsets.length; i++) {
    const c = tone(g.colors[i]!);
    made.addColorStop(Math.max(0, Math.min(1, g.offsets[i]!)), g.alphas[i]! >= 1 ? c : withAlpha(c, g.alphas[i]!));
  }
  return made;
}
