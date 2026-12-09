// A standee: a flat character (a figure(), a person(), any drawing) that stands in the space of a perspective layer
// as a card that always faces the camera, its feet on the ground at its place, with a soft shadow where it stands. As
// the camera goes round it, past an angle it is shown from the side: its drawing of that view is swapped in, on a
// frame, as an animator swaps a drawing. Nothing in the character is changed; it is held in groups of the standee.

import { DEG, type Vec3 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import type { ColorRef } from '../look/palette.ts';
import { hide, show, type SwapKey } from '../motion/swap.ts';
import { checkKeys, circle, fail, group, num } from './build.ts';
import { eyeOf, type PerspSpec } from './space.ts';
import type { GroupNode, SceneNode } from './types.ts';

/** The defaults of a standee: the angle of the camera round it past which its side is shown, and its shadow. */
export const STANDEE_DEFAULTS = { side: 15, shadow: { opacity: 0.45, soft: 14 } } as const;

/** The angle back toward the front the camera must come, past the angle of the side, before the front is shown again. */
const HYSTERESIS = 1;

export interface StandeeOptions {
  readonly id: string;
  /** `[x, y, z]`: where it stands on the ground of the layer's space; each view is drawn with its feet at [0, 0]. */
  readonly at: Vec3;
  /** The character seen from the front: shown while the camera is within `side` degrees of straight in front of it. */
  readonly front: SceneNode;
  /** The character turned to the right of the screen: shown once the camera has gone round it to the left (perspectiveTo's turn grows) past `side` degrees. */
  readonly right?: SceneNode;
  /** The character turned to the left of the screen: shown once the camera has gone round it to the right past `side` degrees. */
  readonly left?: SceneNode;
  /** Degrees: how far round the camera goes before the side is shown (1 to 80). Default 15. */
  readonly side?: number;
  /** The camera of the layer at each moment, and when it stops moving: what perspectiveMoves() gives. */
  readonly camera: { at(t: number): PerspSpec; readonly end: number };
  /** A soft shadow on the ground, a disc of radius `r` lying under it. Left out: none. */
  readonly shadow?: { readonly color: ColorRef; readonly r: number; readonly opacity?: number; readonly soft?: number };
}

export interface Standee {
  /** The card: list it in the perspective layer. Its views are its children `<id>.front`, `<id>.right` and `<id>.left`. */
  readonly node: GroupNode;
  /** The shadow, a group in the plane of the ground at its feet, drawn just before the card: list it in the layer too. null without a shadow. */
  readonly ground: GroupNode | null;
  /** The swaps of its views as the camera goes round it: put them among the shot's keys. */
  readonly keys: readonly SwapKey[];
}

type View = 'front' | 'right' | 'left';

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
  checkKeys(where, o, ['id', 'at', 'front', 'right', 'left', 'side', 'camera', 'shadow']);
  if (typeof o.id !== 'string') fail(where, 'id must be a string');
  if (!Array.isArray(o.at) || o.at.length !== 3) fail(where, `at must be [x, y, z], got ${JSON.stringify(o.at)}`);
  const at: Vec3 = [num(where, 'at[0]', o.at[0], -1e6, 1e6), num(where, 'at[1]', o.at[1], -1e6, 1e6), num(where, 'at[2]', o.at[2], -1e6, 1e6)];
  if (!o.front || typeof o.front !== 'object') fail(where, 'front must be the node of the character seen from the front');
  const side = o.side === undefined ? STANDEE_DEFAULTS.side : num(where, 'side', o.side, 1, 80);
  const camera = o.camera;
  if (!camera || typeof camera.at !== 'function' || typeof camera.end !== 'number' || !Number.isFinite(camera.end)) fail(where, 'camera must be what perspectiveMoves() gives: { at(t), end }');

  // The view at each frame, as the camera goes round: the side once it is past the angle, the front once it is back.
  const angle = (t: number): number => {
    const pos = eyeOf(camera.at(t)).pos;
    return Math.atan2(at[0] - pos[0], at[2] - pos[2]) / DEG;
  };
  const choose = (a: number, was: View): View => {
    if (o.right && (a > side || (was === 'right' && a > side - HYSTERESIS))) return 'right';
    if (o.left && (a < -side || (was === 'left' && a < -side + HYSTERESIS))) return 'left';
    return 'front';
  };
  const first = choose(angle(0), 'front');
  const keys: SwapKey[] = [];
  let shown = first;
  const last = Math.max(0, Math.ceil(camera.end * FPS));
  for (let f = 1; f <= last; f++) {
    const next = choose(angle(f / FPS), shown);
    if (next === shown) continue;
    // A swap shows on the first frame at or after its moment: half a frame before this one.
    const when = (f - 0.5) / FPS;
    keys.push(hide(`${o.id}.${shown}`, { at: when }), show(`${o.id}.${next}`, { at: when }));
    shown = next;
  }

  const views: [View, SceneNode][] = [['front', o.front]];
  if (o.right) views.push(['right', o.right]);
  if (o.left) views.push(['left', o.left]);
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
