// Ink: a dark outline round a shape, a line or a whole group, as a cartoon is inked. It is drawn under the fill, so
// it shows outside the outline only, and its width holds on screen: at any zoom of the camera and any size of the
// node it is as many units of the frame wide.
//
// On a group the outlines of all its members are drawn first, under all their fills, so the group reads as one
// silhouette: where an arm overlaps the body inside the group, no line shows between them. A group inside it with
// its own `ink` is a silhouette of its own, outlined where it is drawn, over what was drawn before it: an arm in front
// of the body, with its line.
//
// The default colour is the palette's: the colour it names in `tones.ink`, or one derived from its darkest colour,
// leaning toward its shadow hue, a dark tone and never quite black. The drawing is in src/render/ink.ts.

import { angleDiffDeg, clamp01 } from '../core/math.ts';
import { hexToHsv, hsvToRgb, lightness, SHADOW_HUE, toHex } from './color.ts';
import type { Palette } from './palette.ts';

/** What an outline is when a node says no more than `ink: true`: units of the frame. */
export const INK_DEFAULTS = { width: 6 } as const;

/** The least and the most width of an outline, in units of the frame. */
export const INK_WIDTH = [0.5, 60] as const;

/** An outline, resolved for one node: its width in units of the frame and its colour (#RRGGBB). */
export interface Ink {
  readonly width: number;
  readonly color: string;
  /**
   * The node of the group whose outline pass draws it (its index), or -1: the node is outlined alone, just under
   * itself.
   */
  readonly unit: number;
}

/**
 * The ink a palette draws outlines in when a node names none: the colour of its `tones.ink`, or one derived from its
 * darkest colour (by L*, the first of them on a tie): its hue leaned toward the shadow hue by up to 24 degrees, a
 * colourless one taking that hue, its saturation held between 0.3 and 0.6 and its value between 0.12 and 0.18. With
 * no shadow hue (`tones.shadowHue: null`) it keeps its own hue, and a grey stays grey.
 */
export function paletteInk(palette: Palette): string {
  const named = palette.spec.tones?.ink;
  if (named !== undefined) return palette.colors.get(named)!;
  let darkest = '';
  let least = Infinity;
  for (const hex of palette.colors.values()) {
    const l = lightness(hex);
    if (l < least) {
      least = l;
      darkest = hex;
    }
  }
  const toward = palette.spec.tones?.shadowHue === undefined ? SHADOW_HUE : palette.spec.tones.shadowHue;
  const c = hexToHsv(darkest);
  const grey = c.s < 1e-6;
  const h = toward === null ? c.h : grey ? toward : (c.h + Math.max(-24, Math.min(24, angleDiffDeg(c.h, toward))) + 360) % 360;
  const s = toward === null && grey ? 0 : Math.min(0.6, Math.max(0.3, c.s));
  const v = Math.min(0.18, Math.max(0.12, c.v));
  return toHex(hsvToRgb({ h, s: clamp01(s), v }));
}
