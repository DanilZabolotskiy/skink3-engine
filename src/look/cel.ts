// Cel light: the default look of a lit shape. Two tones, as a cartoon is painted: the fill where the light falls and
// one shadow tone on the side away from it, parted by a terminator that is hard or soft. No rim and no highlight
// stroke unless a shape asks for one.
//
//   lit part  = the shape shifted toward the light, inside the shape
//   shadow    = the rest of the shape: the shape minus the lit part
//
// The drawing is in src/render/cel.ts.
//
// The shadow tone is derived from the fill and leans toward the palette's shadow hue (its `tones`), as the glossy
// light's shadows do; the direction is the shot's light. A softer variant for set pieces (walls, floors, props) has a
// gentler tone and a wider terminator.

import { angleDiffDeg, clamp01 } from '../core/math.ts';
import { hexToHsv, hsvToRgb, SHADOW_HUE, toHex } from './color.ts';

/** The kinds of the automatic light: cel for figures and things (the default), set for set pieces, gloss for the old glossy light. */
export const LIGHT_KINDS = ['cel', 'set', 'gloss'] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];

/**
 * How each kind of cel light is drawn, in shares of the shape's inner radius (the radius of the largest circle in it):
 * `reach`, how far the lit part is shifted toward the light, so the shadow is that deep where it is deepest; `edge`, how
 * wide the terminator is (0 a hard one), the width of the blur across it; `depth`, how dark the shadow tone is (1 the
 * full cel shadow, less a gentler one).
 */
export const CEL = {
  cel: { reach: 0.42, edge: 0.12, depth: 1 },
  set: { reach: 0.6, edge: 0.6, depth: 0.55 },
} as const;

/** The widest a terminator may be, in shares of the inner radius. */
export const CEL_MAX_EDGE = 2;

/** Moves a hue toward a target hue by at most `maxDeg` degrees along the short way. */
function hueToward(h: number, target: number, maxDeg: number): number {
  const d = angleDiffDeg(h, target);
  return (h + Math.max(-maxDeg, Math.min(maxDeg, d)) + 360) % 360;
}

/**
 * The cel shadow tone of a colour: darker by a quarter or so, a little more saturated, its hue leaning toward `toward`
 * (degrees; null: it keeps its hue). `depth` 1 is the shadow of a figure; less is a gentler one, as a set piece has. A
 * near-white lavender (229, 225, 235) gives a soft lavender shadow (148, 136, 168).
 */
export function celTone(hex: string, depth = 1, toward: number | null = SHADOW_HUE): string {
  const c = hexToHsv(hex);
  const d = clamp01(depth);
  // A grey takes the shadow hue; with none it stays grey.
  const grey = c.s < 1e-6;
  return toHex(hsvToRgb({
    h: toward === null || grey ? (toward ?? c.h) : hueToward(c.h, toward, 18 * d),
    s: grey && toward === null ? 0 : clamp01(c.s + (1 - c.s) * 0.15 * d + c.s * 0.1 * d),
    v: c.v * (1 - 0.28 * d),
  }));
}

/** What a lit shape asks of its cel light: its kind, and a terminator of its own width (`edge`) or the kind's. */
export interface CelLook {
  readonly kind: 'cel' | 'set';
  readonly edge?: number;
}
