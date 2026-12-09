// The mouth of a face: one region whose outline takes any of a few named forms and every form between them, so that
// an expression changes it and a voice opens and shuts it as one shape, point for point. A form is a handful of
// numbers (how wide, how far the corners rise, how far each lip bows away from the line between the corners, how full
// the opening is, how much of it the teeth and the tongue fill), and the outline, the teeth and the tongue are worked
// out from it at every sample, always with the same number of points, the same way round.
//
// The numbers are in units of a head of radius 100; a face scales them to its own.

import type { Vec2 } from '../core/math.ts';

/** The named forms of a mouth. */
export const MOUTH_SHAPES = ['closed', 'small', 'wide', 'O', 'smile', 'frown', 'grimace', 'shout'] as const;
export type MouthShape = (typeof MOUTH_SHAPES)[number];

/** A form of a mouth, in units of a head of radius 100. */
export interface MouthForm {
  /** Half the width, from the middle to a corner. */
  readonly w: number;
  /** How far the corners stand above the middle of the line between them: up is a smile, below 0 a frown. */
  readonly lift: number;
  /** How far the upper lip bows up from that line at the middle. */
  readonly up: number;
  /** How far the lower lip bows down from it at the middle. */
  readonly down: number;
  /** How full the opening is toward the corners: below 1 boxy, 1 an oval, above 1 pointed at the corners. */
  readonly full: number;
  /** The share of the opening the upper teeth fill, from the upper lip down. */
  readonly teeth: number;
  /** The share the lower teeth fill, from the lower lip up. */
  readonly lower: number;
  /** The share the tongue fills, from the lower lip up, at the middle. */
  readonly tongue: number;
}

const form = (w: number, lift: number, up: number, down: number, full: number, teeth = 0, lower = 0, tongue = 0): MouthForm => ({ w, lift, up, down, full, teeth, lower, tongue });

/**
 * The named forms. A mouth is small at rest and opens into shapes clear at a glance. A closed mouth and a frown are a
 * line: their lips lie a line's width apart.
 */
export const MOUTH_FORMS: Readonly<Record<MouthShape, MouthForm>> = {
  closed: form(10, 0, 2.4, 2.4, 0.3),
  small: form(8, 1, 3, 6, 0.9, 0, 0, 0.25),
  wide: form(16, 0, 6, 18, 0.75, 0.2, 0, 0.32),
  O: form(7.5, 0, 8.5, 9.5, 1, 0, 0, 0.22),
  smile: form(17, 7, 1.5, 13, 0.8, 0.3, 0, 0.3),
  frown: form(11, -6, 2.4, 2.4, 0.35),
  grimace: form(20, -1, 7.5, 7.5, 0.3, 0.45, 0.4),
  shout: form(17, -2, 10, 21, 0.7, 0.17, 0, 0.36),
};

/** Points along each lip between the corners: the outline has twice as many. */
export const LIP_POINTS = 12;

/** How far the bands of the teeth and the tongue reach past the lips, out of the mouth, where its clip hides them. */
const OVER = 3;

/** The blend of two forms, t of the way from a to b. */
export function mixForms(a: MouthForm, b: MouthForm, t: number): MouthForm {
  const m = (x: number, y: number): number => x + (y - x) * t;
  return { w: m(a.w, b.w), lift: m(a.lift, b.lift), up: m(a.up, b.up), down: m(a.down, b.down), full: m(a.full, b.full), teeth: m(a.teeth, b.teeth), lower: m(a.lower, b.lower), tongue: m(a.tongue, b.tongue) };
}

/** Where the lips of a form are at the share u (0 the left corner, 1 the right): x, the upper lip and the lower lip. */
function lipsAt(f: MouthForm, u: number): { x: number; top: number; bottom: number } {
  const x = -f.w * Math.cos(Math.PI * u);
  const across = x / Math.max(f.w, 1e-9);
  const middle = -f.lift * across * across;
  const bow = Math.pow(Math.sin(Math.PI * u), f.full);
  return { x, top: middle - f.up * bow, bottom: middle + f.down * bow };
}

/** The shares of the lip points between the corners. */
const SHARES = Array.from({ length: LIP_POINTS - 1 }, (_, i) => (i + 1) / LIP_POINTS);

/**
 * The outline of a form, clockwise on the stage (y down), `scale` units to a unit of the form, around `at`: the left
 * corner, the upper lip to the right, the right corner, the lower lip back. 2 * LIP_POINTS points.
 */
export function mouthOutline(f: MouthForm, scale: number, at: Vec2 = [0, 0]): Vec2[] {
  const p = (x: number, y: number): Vec2 => [at[0] + x * scale, at[1] + y * scale];
  const left = lipsAt(f, 0);
  const right = lipsAt(f, 1);
  const out: Vec2[] = [p(left.x, left.top)];
  for (const u of SHARES) {
    const l = lipsAt(f, u);
    out.push(p(l.x, l.top));
  }
  out.push(p(right.x, right.top));
  for (let i = SHARES.length - 1; i >= 0; i--) {
    const l = lipsAt(f, SHARES[i]!);
    out.push(p(l.x, l.bottom));
  }
  return out;
}

/** The shares of a band, corner to corner: LIP_POINTS + 1 points along each of its edges. */
const BAND = Array.from({ length: LIP_POINTS + 1 }, (_, i) => i / LIP_POINTS);

/**
 * A band along one lip, as the mouth clips it: from OVER units outside that lip to `share` of the opening inside it,
 * at every place across (scaled at the middle by `hump`, 0 flat: 1 a hump that falls to the corners). Clockwise.
 */
function band(f: MouthForm, which: 'top' | 'bottom', share: number, hump: number, scale: number, at: Vec2): Vec2[] {
  const p = (x: number, y: number): Vec2 => [at[0] + x * scale, at[1] + y * scale];
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  const w = Math.max(f.w, 1e-9);
  for (const u of BAND) {
    const l = lipsAt(f, u);
    const gap = l.bottom - l.top;
    const k = share * (1 - hump + hump * Math.sin(Math.PI * u));
    // Past the corners the band runs on a little, so the clip, not the band, makes the corner.
    const x = l.x * (1 + (OVER / w) * Math.abs(Math.cos(Math.PI * u)));
    if (which === 'top') {
      outer.push(p(x, l.top - OVER));
      inner.push(p(x, l.top + k * gap));
    } else {
      outer.push(p(x, l.bottom + OVER));
      inner.push(p(x, l.bottom - k * gap));
    }
  }
  // Clockwise on the stage: along the top edge to the right, back along the bottom edge.
  return which === 'top' ? [...outer, ...inner.reverse()] : [...inner, ...outer.reverse()];
}

/** The upper teeth of a form: a band from the upper lip down. Clockwise, 2 * (LIP_POINTS + 1) points. */
export function teethOutline(f: MouthForm, scale: number, at: Vec2 = [0, 0]): Vec2[] {
  return band(f, 'top', f.teeth, 0, scale, at);
}

/** The lower teeth of a form: a band from the lower lip up. */
export function lowerTeethOutline(f: MouthForm, scale: number, at: Vec2 = [0, 0]): Vec2[] {
  return band(f, 'bottom', f.lower, 0, scale, at);
}

/** The tongue of a form: a hump from the lower lip up. */
export function tongueOutline(f: MouthForm, scale: number, at: Vec2 = [0, 0]): Vec2[] {
  return band(f, 'bottom', f.tongue, 0.6, scale, at);
}

/** The area of a closed outline, positive when it runs clockwise on the stage (y down). */
export function outlineArea(points: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) a += points[j]![0] * points[i]![1] - points[i]![0] * points[j]![1];
  return a / 2;
}

/** The area of the opening of a form, in its own units. */
export function formArea(f: MouthForm): number {
  return outlineArea(mouthOutline(f, 1));
}

/**
 * The form `f` with its lips moved apart or together, in the ratio they have, so that its opening has the area
 * `area` (in its own units). The area of the outline is the gap between its lips summed across, so it is in step
 * with that gap: one scale gives it exactly.
 */
export function withArea(f: MouthForm, area: number): MouthForm {
  const now = formArea(f);
  if (now <= 1e-9) return f;
  const k = Math.max(0, area) / now;
  return { ...f, up: f.up * k, down: f.down * k };
}

/** Where a mouth is drawn: units of the stage per unit of a form, and its middle. */
export interface MouthPlace {
  readonly scale: number;
  readonly at: Vec2;
}

/** The points of a mouth's parts for a form: its outline, its upper and lower teeth and its tongue. */
export function mouthParts(m: MouthPlace, f: MouthForm): { mouth: Vec2[]; teeth: Vec2[]; lowerTeeth: Vec2[]; tongue: Vec2[] } {
  return {
    mouth: mouthOutline(f, m.scale, m.at),
    teeth: teethOutline(f, m.scale, m.at),
    lowerTeeth: lowerTeethOutline(f, m.scale, m.at),
    tongue: tongueOutline(f, m.scale, m.at),
  };
}

/**
 * What a face's mouth is given in a shot, for talk() to follow: the form it is made with, the forms its expressions
 * set (from the first frame at or after each moment), and the frames of its talks so far.
 */
export interface MouthPlan {
  readonly first: MouthForm;
  readonly changes: { readonly at: number; readonly form: MouthForm }[];
  readonly talks: { readonly from: number; readonly to: number }[];
}

/** The plans of the mouths of faces, by the mouth: what face() makes, expression() and talk() add to. */
const PLANS = new WeakMap<object, MouthPlan>();

/** Start the plan of a face's mouth. */
export function planMouth(mouth: object, first: MouthForm): void {
  PLANS.set(mouth, { first, changes: [], talks: [] });
}

/** The plan of a mouth, or undefined for a mouth that no face made. */
export function mouthPlan(mouth: object): MouthPlan | undefined {
  return PLANS.get(mouth);
}

/** The form a mouth's expressions give it at a frame: the last change that has come by then, or the first form. */
export function planFormAt(plan: MouthPlan, frame: number, fps: number): MouthForm {
  let best: { at: number; form: MouthForm } | null = null;
  for (const c of plan.changes) {
    // A change shows on the first frame at or after its moment; of two at one moment, the later given.
    if (Math.ceil(c.at * fps - 1e-6) <= frame && (!best || c.at >= best.at)) best = c;
  }
  return best ? best.form : plan.first;
}
