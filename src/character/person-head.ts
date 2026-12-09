// The head of a person: a skull with the jaw of its shape, ears and a nose, a beard, a face (face()) and hair (hair()),
// seen from the front or from a side. Every part is rigid: it is drawn once and only carried and turned with the head,
// and a face changes only as its expressions draw it. The head's space has its origin at the top of the neck, the pivot
// of the head, `0.84 hh` under the crown.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, fail, group, region, stroke } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import type { View } from './body.ts';
import { face as makeFace, type Face, type FaceOptions } from './face.ts';
import { hairOf, HAIR_LOOK_KEYS, type Hair, type HairLook } from './hair.ts';
import type { Ink } from './limb.ts';
import type { Jaw, Physique } from './physique.ts';
import { outlinedIds } from './stable.ts';

/** How far the crown is above the pivot of the head, in head heights. */
export const CROWN = 0.84;

/** The radius of the head a person's face is made for, in head heights: its eyes and mouth are sized by it. */
export const FACE_R = 0.36;
/** The same from the side. */
export const SIDE_FACE_R = 0.3;

/** The face of a person: face()'s options but its id, size and place, which the head gives. */
export type PersonFace = Omit<FaceOptions, 'id' | 'r' | 'at'>;

const FACE_KEYS = ['ink', 'white', 'eyes', 'iris', 'rim', 'mouth', 'tongue', 'expression', 'expressions', 'lookAt', 'blink', 'blush', 'sweat', 'tears', 'anger', 'shock'] as const;

/** The width of the jaw at its angle and at the chin, shares of the skull's width. */
const JAW_SHAPE: Readonly<Record<Jaw, { angle: number; chin: number; forward: number }>> = {
  round: { angle: 0.8, chin: 0.36, forward: 0.37 },
  square: { angle: 0.92, chin: 0.54, forward: 0.4 },
  pointed: { angle: 0.72, chin: 0.22, forward: 0.36 },
  wide: { angle: 0.98, chin: 0.6, forward: 0.4 },
};

export interface HeadLook {
  readonly skin: ColorRef;
  /** The colour of the lines in the head (the nose, the ears): the ink's. */
  readonly line: ColorRef;
  readonly hair: HairLook | null;
  readonly beard: ColorRef | null;
  readonly face: PersonFace | null;
  readonly ink: Ink;
  readonly lit: boolean;
  /** Far away: no nose and no lines in the ears, and ink dots for eyes. */
  readonly far: boolean;
}

export interface Head {
  /** The children of the head's group, back to front. */
  readonly children: SceneNode[];
  /** The hair behind the body, in the head's space, or null: list it in a group carried as the head is, behind the body. */
  readonly back: GroupNode | null;
  readonly face: Face | null;
  readonly hair: Hair | null;
  /** The ids of its rigid parts. */
  readonly rigid: string[];
}

/** Points of an ellipse round `c`, `n` of them, from angle a0 to a1 (radians, clockwise on the screen from +x). */
const arc = (c: Vec2, rx: number, ry: number, a0: number, a1: number, n: number): Vec2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / (n - 1);
    return [c[0] + rx * Math.cos(a), c[1] + ry * Math.sin(a)] as Vec2;
  });

/** The head of a person `id` of a physique, seen in a view. */
export function personHead(where: string, id: string, ph: Physique, view: View, look: HeadLook): Head {
  const hh = ph.hh;
  const front = view === 'front';
  const f = view === 'left' ? -1 : 1;
  /** A height on the head, from the crown (0) to the chin (1), in the head's space. */
  const y = (v: number): number => (v - CROWN) * hh;
  const rx = ph.head / 2;
  const jaw = JAW_SHAPE[ph.jaw];
  const children: SceneNode[] = [];
  const rigid: string[] = [];
  const shape = (node: SceneNode): SceneNode => {
    rigid.push(node.id);
    return node;
  };
  const skin = { fill: look.skin, lit: look.lit } as const;
  const lineW = Math.max(1.2, 0.022 * hh);

  if (front) {
    // Ears behind the skull, joined to it in one outline.
    for (const s of [-1, 1] as const) {
      const c: Vec2 = [s * (rx + 0.015 * hh), y(0.52)];
      children.push(shape(region({ id: `${id}-ear-${s < 0 ? 'l' : 'r'}`, points: arc(c, 0.075 * hh, 0.13 * hh, 0, Math.PI * 2, 13).slice(0, 12), ...skin, smooth: 1 })));
    }
    // The skull: the cranium round on top, the cheekbones, the jaw of its shape and the chin.
    const right: Vec2[] = [
      ...arc([0, y(0.45)], rx, 0.45 * hh, -Math.PI / 2, 0, 6).slice(1),
      [0.98 * rx, y(0.6)],
      [jaw.angle * rx, y(0.84)],
      [jaw.chin * rx, y(0.97)],
    ];
    const skull: Vec2[] = [[0, y(0)], ...right, [0, y(1)], ...right.slice().reverse().map((q): Vec2 => [-q[0], q[1]])];
    children.push(shape(region({ id: `${id}-skull`, points: skull, ...skin, smooth: 1 })));
    if (!look.far) {
      for (const s of [-1, 1] as const) {
        const c: Vec2 = [s * (rx + 0.03 * hh), y(0.52)];
        children.push(shape(stroke({ id: `${id}-ear-${s < 0 ? 'l' : 'r'}-line`, points: arc(c, 0.035 * hh, 0.075 * hh, -Math.PI / 2, Math.PI / 2, 5).map((q): Vec2 => [c[0] + (q[0] - c[0]) * -s, q[1]]), color: look.line, width: lineW * 0.8, ink: false, opacity: 0.7 })));
      }
      children.push(shape(stroke({ id: `${id}-nose`, points: [[0.04 * hh, y(0.55)], [0.065 * hh, y(0.665)], [0.005 * hh, y(0.7)]], color: look.line, width: lineW, ink: false, opacity: 0.85 })));
    }
  } else {
    // The skull in profile, facing right (mirrored to face left): the back of the cranium, the brow, the nose, the
    // lips, the chin and the line of the jaw back to the nape.
    const k = ph.head / 0.74 / hh;
    const profile: Vec2[] = [
      [0.12, 0],
      [0.31, 0.1],
      [0.38, 0.3],
      [0.4, 0.4],
      [0.39, 0.46],
      [0.49, 0.6],
      [0.46, 0.645],
      [0.41, 0.665],
      [0.42, 0.72],
      [0.4, 0.78],
      [jaw.forward, 0.9],
      [0.28, 1.0],
      [0.1, 0.97],
      [-0.06 - 0.04 * (jaw.angle - 0.8), 0.84],
      [-0.2, 0.8],
      [-0.36, 0.62],
      [-0.41, 0.42],
      [-0.35, 0.2],
      [-0.15, 0.03],
    ];
    children.push(shape(region({ id: `${id}-skull`, points: profile.map(([x, v]): Vec2 => [f * x * k * hh, y(v)]), ...skin, smooth: 0.8 })));
    // The ear, drawn on the skull with a line round its back and a fold inside: an outline of its own would close
    // into a dark blot on a small head.
    const ec: Vec2 = [-0.08 * f * hh, y(0.53)];
    const flip = (q: Vec2): Vec2 => [ec[0] - (q[0] - ec[0]) * f, q[1]];
    children.push(shape(stroke({ id: `${id}-ear`, points: arc(ec, 0.07 * hh, 0.12 * hh, -Math.PI * 0.62, Math.PI * 0.62, 9).map(flip), color: look.line, width: lineW, ink: false })));
    if (!look.far) children.push(shape(stroke({ id: `${id}-ear-line`, points: arc(ec, 0.03 * hh, 0.065 * hh, -Math.PI / 2, Math.PI / 2, 5).map(flip), color: look.line, width: lineW * 0.8, ink: false, opacity: 0.7 })));
  }

  // The beard over the jaw, in the head's own outline, with a line where it meets the skin. (A group with an outline of
  // its own here would start a new silhouette, and everything drawn after it, the eyes and the mouth, would be
  // outlined at the body's width.)
  if (look.beard) {
    const sideBeard = ([[-0.02, 0.6], [0.0, 0.86], [0.28, 1.05], [jaw.forward + 0.04, 0.92], [0.4, 0.84], [0.2, 0.82], [0.08, 0.66]] as Vec2[]).map(([x, v]): Vec2 => [f * x * hh, y(v)]);
    const outer: Vec2[] = [[0.97 * rx, y(0.66)], [(jaw.angle + 0.04) * rx, y(0.88)], [(jaw.chin + 0.05) * rx, y(1.02)]];
    const inner: Vec2[] = [[0.34 * rx, y(0.86)], [0.68 * rx, y(0.82)], [0.84 * rx, y(0.7)]];
    const mirror = (q: Vec2): Vec2 => [-q[0], q[1]];
    const pts: Vec2[] = front ? [...outer, [0, y(1.05)], ...outer.slice().reverse().map(mirror), ...inner.slice().reverse().map(mirror), [0, y(0.84)], ...inner] : sideBeard;
    const edge: Vec2[] = front ? [outer[0]!, ...inner.slice().reverse(), [0, y(0.84)], ...inner.map(mirror), mirror(outer[0]!)] : [...sideBeard.slice(4), sideBeard[0]!];
    children.push(shape(region({ id: `${id}-beard`, points: pts, fill: look.beard, lit: look.lit, smooth: 0.8 })));
    children.push(shape(stroke({ id: `${id}-beard-edge`, points: edge, color: look.line, width: lineW * 1.3, ink: false })));
  }

  // The face, in the middle of the head; from the side, toward the front, with the far eye and brow left out.
  let face: Face | null = null;
  if (look.face) {
    checkKeys(`${where} face`, look.face, FACE_KEYS);
    // Far away, dot eyes, which have no iris.
    const o: PersonFace = look.far ? (({ iris: _, ...rest }) => ({ ...rest, eyes: 'dot' as const }))(look.face) : look.face;
    // From the side the face is drawn a little smaller, toward the front of the head: one eye, one brow, the mouth near the lips.
    const r = (front ? FACE_R : SIDE_FACE_R) * hh;
    face = makeFace({ ...o, id: `${id}-face`, r, ...(front ? {} : { at: [0.55 * r * f, 0] as Vec2 }) });
    let node: GroupNode = face.node;
    if (!front) {
      // The eye toward the back of the head is the far one: the near eye sits near the bridge of the nose.
      const back = f === 1 ? 0 : 1;
      const far = new Set([face.eyeIds[back], face.brows[back], face.creases[back]]);
      const hide = (n: SceneNode): SceneNode => {
        if (far.has(n.id)) return { ...n, opacity: 0 } as SceneNode;
        return n.type === 'group' ? ({ ...n, children: n.children.map(hide) } as SceneNode) : n;
      };
      node = hide(node) as GroupNode;
      // The face stays the same object, which the plans of its eyes and mouth are kept by: only its drawing changes.
      (face as { node: GroupNode }).node = node;
    }
    // The face sits on the middle of the head, half way down from the crown.
    children.push(group({ id: `${id}-face-on`, at: [front ? 0 : 0.05 * f * hh, y(0.53)], children: [node] }));
  }

  // The hair, on the cranium.
  let hair: Hair | null = null;
  let back: GroupNode | null = null;
  if (look.hair) {
    if (typeof look.hair !== 'object') fail(where, 'hair must be { style, color, ... } or null');
    checkKeys(`${where} hair`, look.hair, HAIR_LOOK_KEYS);
    // From the side the cranium is deeper than it is wide: the hair is laid on a larger round, a little forward.
    hair = hairOf(where, `${id}-hair`, front ? 1.06 * rx : 0.6 * ph.head, view, look.ink, look.lit, look.hair);
    const at: Vec2 = front ? [0, y(0.44)] : [0.02 * f * hh, y(0.4)];
    if (hair.front) children.push(group({ id: `${id}-hair-on`, at, children: [hair.front] }));
    if (hair.back) back = group({ id: `${id}-hair-under`, at, children: [hair.back] });
    if (hair.front) rigid.push(...outlinedIds(hair.front));
    if (hair.back) rigid.push(...outlinedIds(hair.back));
  }
  return { children, back, face, hair, rigid };
}
