// A standee: a flat character (a figure(), a person(), any drawing) that stands in the space of a perspective layer
// as a card that always faces the camera, its feet on the ground at its place, with a soft shadow where it stands. As
// the camera goes round it, its views step from the front to three quarters and to the side, each past its angle:
// each drawing is swapped in as an animator turns a cartoon: the card squashes in x to its narrowest, the drawing is
// swapped there, and it springs back with a slight overshoot. Nothing in the character is changed; it is held in
// groups of the standee.

import { DEG, type Vec3 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import type { ColorRef } from '../look/palette.ts';
import { scaleTo, type ScaleToKey } from '../motion/intents.ts';
import { hide, show, type SwapKey } from '../motion/swap.ts';
import { checkKeys, circle, fail, group, num } from './build.ts';
import { eyeOf, type PerspSpec } from './space.ts';
import type { GroupNode, SceneNode } from './types.ts';

/**
 * The defaults of a standee: the angles of the camera round it past which its three quarters and its side are shown
 * (the side past `side`, or past `sideWithQuarter` where the standee has three quarters on that side), its shadow, and
 * its turn: the frames of a swap of its views (two fifths to squash, the rest to spring back), how narrow it gets, and
 * the overshoot.
 */
export const STANDEE_DEFAULTS = {
  quarter: 10,
  side: 15,
  sideWithQuarter: 35,
  shadow: { opacity: 0.45, soft: 14 },
  turn: { frames: 7, narrow: 0.3, overshoot: 0.12 },
} as const;

/** The angle back toward the front the camera must come, past the angle of a view, before the view before it is shown again. */
const HYSTERESIS = 1;

export interface StandeeOptions {
  readonly id: string;
  /** `[x, y, z]`: where it stands on the ground of the layer's space; each view is drawn with its feet at [0, 0]. */
  readonly at: Vec3;
  /** The character seen from the front: shown while the camera is within `quarter` (or `side`) degrees of straight in front of it. */
  readonly front: SceneNode;
  /** The character turned to the right of the screen: shown once the camera has gone round it to the left (perspectiveTo's turn grows) past `side` degrees. */
  readonly right?: SceneNode;
  /** The character turned to the left of the screen: shown once the camera has gone round it to the right past `side` degrees. */
  readonly left?: SceneNode;
  /** The character turned three quarters to the right of the screen: shown from `quarter` degrees round to the left until the side. */
  readonly frontRight?: SceneNode;
  /** The character turned three quarters to the left of the screen: shown from `quarter` degrees round to the right until the side. */
  readonly frontLeft?: SceneNode;
  /** Degrees: how far round the camera goes before three quarters are shown (1 to 78). Default 10. */
  readonly quarter?: number;
  /** Degrees: how far round the camera goes before the side is shown (1 to 80; with three quarters, at least 2 past `quarter`). Default 15, or 35 on a side with three quarters. */
  readonly side?: number;
  /** The camera of the layer at each moment, and when it stops moving: what perspectiveMoves() gives. */
  readonly camera: { at(t: number): PerspSpec; readonly end: number };
  /** A soft shadow on the ground, a disc of radius `r` lying under it. Left out: none. */
  readonly shadow?: { readonly color: ColorRef; readonly r: number; readonly opacity?: number; readonly soft?: number };
  /**
   * The cartoon turn at a swap of views: over `frames` frames (6 to 30) the card squashes in x to `narrow` of its width
   * (0.05 to 0.9) in two fifths of them (at least three), the drawing is swapped at the narrowest, and it springs back
   * with `overshoot` (0 to 0.4) over the rest. false: a bare swap on a frame.
   */
  readonly turn?: false | { readonly frames?: number; readonly narrow?: number; readonly overshoot?: number };
}

export interface Standee {
  /** The card: list it in the perspective layer. Its views are its children `<id>.front`, `<id>.front-right`, `<id>.right`, `<id>.front-left` and `<id>.left`. */
  readonly node: GroupNode;
  /** The shadow, a group in the plane of the ground at its feet, drawn just before the card: list it in the layer too. null without a shadow. */
  readonly ground: GroupNode | null;
  /** The swaps of its views as the camera goes round it, and the turns round them: put them among the shot's keys. */
  readonly keys: readonly (SwapKey | ScaleToKey)[];
}

type View = 'front' | 'front-right' | 'right' | 'front-left' | 'left';

/**
 * A character standing in a perspective layer as a card that faces the camera, its feet on the ground at its place at
 * every frame, with views swapped as the camera goes round it:
 *
 *   const hero = standee({ id: 'hero', at: [0, 300, 0], front: frontFigure.node, right: sideFigure.node, camera: moves });
 *   layer({ id: 'set', perspective: SET, children: [..., hero.ground, hero.node] }); keys: [...moves.keys, ...hero.keys]
 *
 * The angle of the camera round it is measured on the ground, from straight in front of it (from -z).
 */
export function standee(o: StandeeOptions): Standee {
  const where = `standee("${String(o?.id)}")`;
  checkKeys(where, o, ['id', 'at', 'front', 'right', 'left', 'frontRight', 'frontLeft', 'quarter', 'side', 'camera', 'shadow', 'turn']);
  if (typeof o.id !== 'string') fail(where, 'id must be a string');
  if (!Array.isArray(o.at) || o.at.length !== 3) fail(where, `at must be [x, y, z], got ${JSON.stringify(o.at)}`);
  const at: Vec3 = [num(where, 'at[0]', o.at[0], -1e6, 1e6), num(where, 'at[1]', o.at[1], -1e6, 1e6), num(where, 'at[2]', o.at[2], -1e6, 1e6)];
  if (!o.front || typeof o.front !== 'object') fail(where, 'front must be the node of the character seen from the front');
  const quarter = o.quarter === undefined ? STANDEE_DEFAULTS.quarter : num(where, 'quarter', o.quarter, 1, 78);
  // The ladder of views on each side, by the angle each is shown past: three quarters, then the side.
  const ladder = (three: SceneNode | undefined, full: SceneNode | undefined, names: readonly [View, View]): [View, number][] => {
    const side = o.side === undefined ? (three ? STANDEE_DEFAULTS.sideWithQuarter : STANDEE_DEFAULTS.side) : num(where, 'side', o.side, 1, 80);
    if (three && full && side < quarter + 2 * HYSTERESIS) fail(where, `side (${side}) must be at least ${2 * HYSTERESIS} degrees past quarter (${quarter}), so that three quarters are shown between them`);
    const steps: [View, number][] = [];
    if (three) steps.push([names[0], quarter]);
    if (full) steps.push([names[1], side]);
    return steps;
  };
  const ladders = [
    { sign: 1, steps: ladder(o.frontRight, o.right, ['front-right', 'right']) },
    { sign: -1, steps: ladder(o.frontLeft, o.left, ['front-left', 'left']) },
  ];
  const camera = o.camera;
  if (!camera || typeof camera.at !== 'function' || typeof camera.end !== 'number' || !Number.isFinite(camera.end)) fail(where, 'camera must be what perspectiveMoves() gives: { at(t), end }');
  let turn: { frames: number; narrow: number; overshoot: number } | null = { ...STANDEE_DEFAULTS.turn };
  if (o.turn === false) turn = null;
  else if (o.turn !== undefined) {
    if (o.turn === null || typeof o.turn !== 'object') fail(where, `turn must be { frames, narrow, overshoot } or false, got ${JSON.stringify(o.turn)}`);
    checkKeys(`${where} turn`, o.turn, ['frames', 'narrow', 'overshoot']);
    const frames = num(where, 'turn.frames', o.turn.frames ?? STANDEE_DEFAULTS.turn.frames, 6, 30);
    if (!Number.isInteger(frames)) fail(where, `turn.frames must be a whole number of frames, got ${frames}`);
    turn = { frames, narrow: num(where, 'turn.narrow', o.turn.narrow ?? STANDEE_DEFAULTS.turn.narrow, 0.05, 0.9), overshoot: num(where, 'turn.overshoot', o.turn.overshoot ?? STANDEE_DEFAULTS.turn.overshoot, 0, 0.4) };
  }

  // The view at each frame, as the camera goes round: the furthest step of the ladder on its side that the camera is
  // past; a step it has shown stays until the camera is back a degree short of its angle.
  const angle = (t: number): number => {
    const pos = eyeOf(camera.at(t)).pos;
    return Math.atan2(at[0] - pos[0], at[2] - pos[2]) / DEG;
  };
  const choose = (a: number, was: View): View => {
    for (const { sign, steps } of ladders) {
      const held = steps.findIndex(([v]) => v === was);
      for (let i = steps.length - 1; i >= 0; i--) {
        const [v, past] = steps[i]!;
        if (sign * a > past || (i <= held && sign * a > past - HYSTERESIS)) return v;
      }
    }
    return 'front';
  };
  const first = choose(angle(0), 'front');
  const keys: (SwapKey | ScaleToKey)[] = [];
  const swaps: number[] = [];
  let shown = first;
  const last = Math.max(0, Math.ceil(camera.end * FPS));
  for (let f = 1; f <= last; f++) {
    const next = choose(angle(f / FPS), shown);
    if (next === shown) continue;
    // A swap shows on the first frame at or after its moment: half a frame before this one.
    const when = (f - 0.5) / FPS;
    keys.push(hide(`${o.id}.${shown}`, { at: when }), show(`${o.id}.${next}`, { at: when }));
    swaps.push(when);
    shown = next;
  }
  if (turn) {
    // It squashes in x toward its feet's vertical, faster and faster, to its narrowest at the swap (two fifths of the
    // frames, at least three), and springs back over the rest, past its width and back, coming to rest softly. Swaps
    // whose turns would overlap make one turn: narrow before the first, back after the last.
    const squash = Math.max(3, Math.round(turn.frames * 0.4));
    const down = squash / FPS;
    const up = (turn.frames - squash) / FPS;
    for (let i = 0; i < swaps.length; ) {
      let j = i;
      while (j + 1 < swaps.length && swaps[j + 1]! - down < swaps[j]! + up) j++;
      const [a, b] = [swaps[i]!, swaps[j]!];
      keys.push(
        scaleTo(o.id, { at: Math.max(0, a - down), to: [turn.narrow, 1], dur: Math.min(down, Math.max(a, 0.05)), profile: 'in' }),
        scaleTo(o.id, { at: b, to: [1, 1], dur: up, overshoot: turn.overshoot }),
      );
      i = j + 1;
    }
  }

  const views: [View, SceneNode][] = [['front', o.front]];
  for (const [v, n] of [['front-right', o.frontRight], ['right', o.right], ['front-left', o.frontLeft], ['left', o.left]] as const) if (n) views.push([v, n]);
  const node = group({ id: o.id, at, children: views.map(([v, n]) => group({ id: `${o.id}.${v}`, opacity: v === first ? 1 : 0, children: [n] })) });

  let ground: GroupNode | null = null;
  if (o.shadow !== undefined) {
    const s = o.shadow;
    if (s === null || typeof s !== 'object') fail(where, `shadow must be { color, r, opacity, soft }, got ${JSON.stringify(s)}`);
    checkKeys(`${where} shadow`, s, ['color', 'r', 'opacity', 'soft']);
    const r = num(where, 'shadow.r', s.r, 1, 1e5);
    // A hair behind the card in the draw order of the layer, so that the card stands on its shadow.
    ground = group({
      id: `${o.id}.ground`,
      at,
      plane: 'floor',
      depth: 1,
      children: [circle({ id: `${o.id}.shadow`, r, fill: s.color, opacity: s.opacity ?? STANDEE_DEFAULTS.shadow.opacity, soft: s.soft ?? STANDEE_DEFAULTS.shadow.soft })],
    });
  }
  return { node, ground, keys };
}
