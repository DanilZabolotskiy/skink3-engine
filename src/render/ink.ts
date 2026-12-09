// The drawing of outlines (src/look/ink.ts). An outline is the outline of the node stroked twice its width wide, under
// the node's fill: half of the stroke lies under the fill and the other half shows round it. So a shape is as large
// as it was made and its outline lies outside it, and where two outlined shapes of one group overlap, the fill of each
// covers the outline of the other.

import type { CanvasRenderingContext2D } from 'skia-canvas';
import { itemShape, type ShapeItem, type StrokeItem } from '../scene/evaluate.ts';
import { shapePath } from '../shape/path.ts';
import { strokeOutline, type Paint } from './draw.ts';
import { framePath } from './fresh.ts';

/** Draws the outline of a shape or a line that has one (item.ink); nothing for one without. */
export function drawInk(ctx: CanvasRenderingContext2D, item: ShapeItem | StrokeItem, paint: Paint): void {
  const ink = item.ink;
  if (!ink) return;
  if (item.kind === 'stroke') {
    strokeOutline(ctx, item, ink.width, ink.color, paint);
    return;
  }
  const { xf } = item;
  ctx.save();
  ctx.translate(xf.x, xf.y);
  ctx.rotate(xf.rot);
  ctx.scale(xf.scale, xf.scale);
  ctx.strokeStyle = paint.tone('base', ink.color);
  ctx.lineWidth = 2 * ink.width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke(framePath(shapePath(itemShape(item))));
  ctx.restore();
}
