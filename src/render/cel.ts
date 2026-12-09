// The drawing of the cel light (src/look/cel.ts): the shadow of a lit shape over its fill.
//
// The shadow is not cut out of the outline by an operation on paths. The shape is the clip, and the shadow is a box
// round it with the shape shifted toward the light taken out of it by the even-odd rule. So it reaches past the edge
// of the shape, and that edge stays as sharp as the fill's however soft the terminator is: a soft terminator is that
// fill blurred, by a width given in the shape's units and drawn in pixels of the canvas.

import { Path2D, type CanvasGradient, type CanvasRenderingContext2D } from 'skia-canvas';
import type { Vec2 } from '../core/math.ts';
import { CEL, type CelLook } from '../look/cel.ts';
import { shapeExtent, type ShapeSpec } from '../shape/geometry.ts';
import { framePath } from './fresh.ts';

/** A terminator narrower than this many pixels is drawn hard: a blur of less than a pixel shows nothing. */
const HARD_PX = 0.6;

/** The edge a blur makes runs from about -2.5 to 2.5 of its radius: an edge this wide is a blur of a fifth of it. */
const RADII_PER_EDGE = 5;

/**
 * Fills the cel shadow of a shape whose fill has just been drawn, the canvas in the shape's own space: `path` is its
 * outline there, `lightLocal` the direction toward the light in that space, `tone` the shadow colour as the layer
 * paints it (a gradient of such tones on a shape filled with a gradient). The canvas comes back as it was.
 */
export function fillCelShadow(ctx: CanvasRenderingContext2D, shape: ShapeSpec, path: Path2D, lightLocal: Vec2, look: CelLook, tone: string | CanvasGradient): void {
  const spec = CEL[look.kind];
  const { inner } = shapeExtent(shape);
  const shift = spec.reach * inner;
  const edge = (look.edge ?? spec.edge) * inner;
  // How many pixels a unit of the shape is on the canvas.
  const m = ctx.getTransform();
  const blur = edge * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
  const b = path.bounds;
  const margin = shift + 2 * edge + 2;
  const shadow = new Path2D();
  shadow.rect(b.left - margin, b.top - margin, b.width + 2 * margin, b.height + 2 * margin);
  shadow.addPath(path.transform(1, 0, 0, 1, lightLocal[0] * shift, lightLocal[1] * shift));
  ctx.save();
  ctx.clip(framePath(path));
  ctx.fillStyle = tone;
  if (blur >= HARD_PX) ctx.filter = `blur(${(blur / RADII_PER_EDGE).toFixed(3)}px)`;
  ctx.fill(framePath(shadow), 'evenodd');
  ctx.restore();
}
