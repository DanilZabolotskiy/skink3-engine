// The look of an x-ray (group({ look: 'xray' })): what is in the group is drawn as glowing, translucent bodies with a
// bright rim, each in a light tone of its own colour, added to what lies behind them as light is (screen), so where two
// bodies overlap they glow brighter. The ground the group stands on is the scene's: a deep, dark one makes it read.

import type { CanvasGradient, CanvasRenderingContext2D, Path2D } from 'skia-canvas';
import { lightTone } from '../look/color.ts';

/** The measures of the look, in the units of the layer and as shares of full opacity. */
export const XRAY = {
  /** How opaque a body is. */
  body: 0.3,
  /** How opaque the band of light along the inside of its edge is, at its brightest. */
  band: 0.4,
  /** How deep that band reaches into the body, in units. */
  bandWidth: 14,
  /** The width of the rim, in units. */
  rim: 3,
  /** How far the glow of the rim spreads, in units. */
  glow: 12,
  /** How far the rim's colour is lifted toward the light (lightTone). */
  lift: 0.6,
} as const;

/** How many pixels of the frame one unit of the layer is, where the context is now. `scale` is the node's own scale. */
function pixels(ctx: CanvasRenderingContext2D, scale: number): number {
  const m = ctx.getTransform();
  return Math.hypot(m.a, m.b) / Math.max(1e-6, scale);
}

/**
 * Draws the outline `path` as a body of an x-ray, in the context's space, which is the node's own; `scale` is the
 * node's scale, so the rim keeps its width in units. `body` fills it (a colour or a gradient), `hex` is the colour it
 * stands for, from which the rim is lifted.
 */
export function drawXrayShape(ctx: CanvasRenderingContext2D, path: Path2D, body: string | CanvasGradient, hex: string, scale: number): void {
  const unit = 1 / Math.max(1e-6, scale);
  const alpha = ctx.globalAlpha;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = alpha * XRAY.body;
  ctx.fillStyle = body;
  ctx.fill(path);
  // The band of light inside the edge: three strokes, each narrower and laid over the last, so it brightens outward.
  ctx.save();
  ctx.clip(path);
  ctx.strokeStyle = body;
  ctx.globalAlpha = (alpha * XRAY.band) / 3;
  for (const share of [1, 0.6, 0.28]) {
    ctx.lineWidth = 2 * XRAY.bandWidth * share * unit;
    ctx.stroke(path);
  }
  ctx.restore();
  const rim = lightTone(hex, XRAY.lift);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = rim;
  ctx.shadowColor = rim;
  ctx.shadowBlur = XRAY.glow * pixels(ctx, scale);
  ctx.lineWidth = XRAY.rim * unit;
  ctx.stroke(path);
  ctx.restore();
}

/**
 * Makes the next stroke of the context, which is in the space of the layer, a line of an x-ray: added as light, lifted
 * toward the light, glowing. The caller saves the context before and restores it after.
 */
export function xrayLine(ctx: CanvasRenderingContext2D, hex: string): void {
  const rim = lightTone(hex, XRAY.lift);
  ctx.globalCompositeOperation = 'screen';
  ctx.strokeStyle = rim;
  ctx.shadowColor = rim;
  ctx.shadowBlur = XRAY.glow * pixels(ctx, 1);
}
