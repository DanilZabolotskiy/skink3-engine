// A face: brows, eyes and a mouth (with its teeth and tongue), and the marks of a feeling round them, as plain nodes in
// one group that a scene puts on any head: a circle, a blob, the head of a figure. Everything is placed and sized by
// the radius of that head, so one face fits a head of any size. The brows and the mouth are regions whose outlines
// are worked out from a few numbers (mouth.ts, expressions.ts), so an expression and a voice (talk.ts) change them
// point for point. The eyes are toon eyes, regions too (toon.ts), which expressions, blinks and looks draw anew
// (lids.ts), or the engine's eyes, which blink together because they share the face as parent. The creases of strain
// and the marks (emanata.ts) wait hidden until they are called. The colours are the scene's.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { checkKeys, eye, fail, group, num, region, SceneError, vec } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { markNodes, type Marks } from './emanata.ts';
import { browPoints, creaseOutline, EXPRESSIONS, expressionSpec, eyeStates, mouthFormOf, type ExpressionSpec } from './expressions.ts';
import { planEyes } from './lids.ts';
import { mouthParts, planMouth, type MouthPlace } from './mouth.ts';
import { eyeParts, TOON_DESIGNS, TOON_EYES, type EyePart, type ToonDesign, type ToonEye } from './toon.ts';

/**
 * The kinds of eyes a face can have: toon eyes (oval, almond, egg: toon.ts), or the engine's eye with a pupil (round),
 * an ink dot, a big eye with an iris and glints.
 */
export const EYE_KINDS = ['oval', 'almond', 'egg', 'round', 'dot', 'big'] as const;
export type EyeKind = (typeof EYE_KINDS)[number];

/**
 * Where the parts of a face sit, in units of a head of radius 100, by the kind of its eyes: the radius of an eye (of a
 * toon eye, about half its height), how far each eye is from the middle, how far the eyes are below it (above 0:
 * below), the gap from the top of an eye to its brow, how far the middle of the mouth is below the middle of the face.
 * The size of a brow is BROW_SIZE (expressions.ts).
 */
export const FACE_LAYOUT: Readonly<Record<EyeKind, { eye: number; apart: number; eyeY: number; browGap: number; mouth: number }>> = {
  oval: { eye: 17, apart: 34, eyeY: -2, browGap: 12, mouth: 40 },
  almond: { eye: 14.5, apart: 35, eyeY: -2, browGap: 14, mouth: 40 },
  egg: { eye: 17.5, apart: 33, eyeY: -3, browGap: 11, mouth: 40 },
  round: { eye: 15, apart: 33, eyeY: -6, browGap: 12, mouth: 44 },
  dot: { eye: 7.5, apart: 30, eyeY: -4, browGap: 15, mouth: 44 },
  big: { eye: 23, apart: 38, eyeY: -2, browGap: 11, mouth: 44 },
};

/** The ways a face can look out of its head: at us (front), or in profile toward the right or the left of the stage. */
export const FACE_VIEWS = ['front', 'right', 'left'] as const;
export type FaceView = (typeof FACE_VIEWS)[number];

/**
 * A face in profile, in units of a head of radius 100: how far ahead of the middle of the face its one eye is, and its
 * mouth; and how far the middle of the face may be moved (at) in profile.
 */
export const SIDE_FACE = { eye: 50, mouth: 44, at: 20 } as const;

/** The way to the light that the glints of toon eyes face, on the stage: up and to the left. */
export const TOON_LIGHT: Vec2 = [-0.6, -0.8];

export interface FaceOptions {
  /** The id of the face's group; its parts are `<id>-brow-l`, `<id>-eye-l`, `<id>-mouth` and so on. */
  id: string;
  /** The radius of the head it sits on: every part is placed and sized by it. */
  r: number;
  /** The colour of the brows, the mouth, the pupils and the rims. */
  ink: ColorRef;
  /** The colour of the whites, the teeth and the glints. Needed by all eyes but dot; without it the mouth has no teeth. */
  white?: ColorRef;
  /** The kind of eyes (oval). */
  eyes?: EyeKind;
  /** The colour of the iris of almond and big eyes (which need it), and of the shine low in an oval eye (none without it). */
  iris?: ColorRef;
  /** A ring of ink round each white of round and big eyes. Left out: none. Toon eyes have the rim of their design. */
  rim?: boolean;
  /** The colour of the inside of the mouth. Left out: the ink. */
  mouth?: ColorRef;
  /** The colour of the tongue. Left out: the mouth has none. */
  tongue?: ColorRef;
  /** The expression it has at the start (neutral). */
  expression?: string;
  /** More named expressions, or other sets for the names it has. */
  expressions?: Readonly<Record<string, ExpressionSpec>>;
  /** The middle of the face on the head, in the head's units ([0, 0]): moved aside, the face looks turned that way. */
  at?: Vec2;
  /**
   * Which way it looks (front). In profile ('right', 'left') one eye shows, toward the front of the head, with its brow
   * and its crease, their inner ends toward the front, and the mouth under it; the far ones are kept hidden.
   */
  view?: FaceView;
  /** A node the engine's eyes look at (toon eyes look where look() turns them). */
  lookAt?: string;
  /** The engine's eyes blink now and then (true). Toon eyes blink when told: blink(face, { at }) or blink(face, { from, to }). */
  blink?: boolean;
  /** The marks of a feeling it can show (emote): each is made only when it is given its colour. */
  blush?: ColorRef;
  sweat?: ColorRef;
  tears?: ColorRef;
  anger?: ColorRef;
  shock?: ColorRef;
}

/** A face's mouth, as talk() and expression() need it. */
export interface Mouth extends MouthPlace {
  readonly id: string;
  readonly teeth: string | null;
  readonly lowerTeeth: string | null;
  readonly tongue: string | null;
  /** The seed of the forms a voice picks. */
  readonly seed: string;
}

/** A face: its group, to put on a head, and what its intents need. */
export interface Face {
  readonly id: string;
  /** The group of the face: a child of the head, at its middle. */
  readonly node: GroupNode;
  /** The radius of the head. */
  readonly r: number;
  readonly eyes: EyeKind;
  /** Which way it looks. In profile the eye, brow and crease that show are the left ones toward the right, the right ones toward the left. */
  readonly view: FaceView;
  readonly mouth: Mouth;
  readonly brows: readonly [string, string];
  /** The middles of the brows at rest, in the face's group. */
  readonly browAt: readonly [Vec2, Vec2];
  readonly eyeIds: readonly [string, string];
  /** The middles of the eyes in the face's group, and their radius. */
  readonly eyeAt: readonly [Vec2, Vec2];
  readonly eyeR: number;
  /** The size the eyes were made at (the `wide` of the first expression): a drive of their size is a factor of it. */
  readonly wide: number;
  /** The expressions it knows, by name. */
  readonly expressions: Readonly<Record<string, ExpressionSpec>>;
  /** The marks it can show, with what emote() needs of each. */
  readonly marks: Marks;
  /** The creases of strain between the brows, [left, right]: shown by an expression with creases, hidden by others. */
  readonly creases: readonly [string, string];
  /** Toon eyes, as blink(), look() and expression() draw them; null for the engine's eyes. */
  readonly toon: ToonEyes | null;
}

/** What a face's toon eyes are: their design, units of the stage per unit of it, the light, the ids of each eye's parts. */
export interface ToonEyes {
  readonly kind: ToonEye;
  readonly design: ToonDesign;
  readonly k: number;
  readonly light: Vec2;
  readonly parts: readonly [Partial<Record<EyePart, string>>, Partial<Record<EyePart, string>>];
}

/**
 * A face for a head of radius r. Put its `node` among the head's children, at the head's middle; give its colours as
 * palette keys. Its intents: expression(face, name, { at }), talk(face.mouth, { at, envelope }), emote(face, mark, { at }).
 *
 *   const f = face({ id: 'hero-face', r: 120, ink: 'deep.ink', white: 'light.snow', blush: 'light.rose' });
 *   circle({ id: 'hero-head', r: 120, fill: 'light.snow', children: [f.node] })
 */
export function face(o: FaceOptions): Face {
  const where = `face("${o?.id}")`;
  checkKeys(where, o, ['id', 'r', 'ink', 'white', 'eyes', 'iris', 'rim', 'mouth', 'tongue', 'expression', 'expressions', 'at', 'view', 'lookAt', 'blink', 'blush', 'sweat', 'tears', 'anger', 'shock']);
  if (typeof o.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]*$/.test(o.id)) fail(where, `id must be a string of letters, digits, "_", "." or "-", starting with a letter; got ${JSON.stringify(o.id)}`);
  const r = num(where, 'r', o.r, 4, 4000);
  const kind = o.eyes ?? 'oval';
  if (!EYE_KINDS.includes(kind)) fail(where, `eyes must be one of ${EYE_KINDS.join(', ')}; got ${JSON.stringify(kind)}`);
  const toon = (TOON_EYES as readonly string[]).includes(kind) ? TOON_DESIGNS[kind as ToonEye] : null;
  if (kind !== 'dot' && o.white === undefined) fail(where, `${kind} eyes need white: the colour of the whites, a palette key`);
  if ((kind === 'big' || kind === 'almond') && o.iris === undefined) fail(where, `${kind} eyes need iris: the colour of the iris, a palette key`);
  if (kind !== 'big' && kind !== 'almond' && kind !== 'oval' && o.iris !== undefined) fail(where, `iris is the colour of an almond, oval or big eye; ${kind} eyes have none: leave iris out`);
  if (o.rim !== undefined && typeof o.rim !== 'boolean') fail(where, 'rim must be true or false');
  if (kind === 'dot' && o.rim) fail(where, 'a dot eye is all ink already: leave rim out');
  if (toon && o.rim !== undefined) fail(where, `${kind} eyes have the rim of their design: leave rim out`);
  if (toon && o.lookAt !== undefined) fail(where, `${kind} eyes look where look(face, { at, to }) turns them: leave lookAt out`);
  if (toon && o.blink !== undefined) fail(where, `${kind} eyes blink when told, with blink(face, { at }) or blink(face, { from, to }): leave the option blink out`);
  const view = o.view ?? 'front';
  if (!FACE_VIEWS.includes(view)) fail(where, `view must be one of ${FACE_VIEWS.join(', ')}; got ${JSON.stringify(view)}`);
  const profile = view !== 'front';
  const at = o.at === undefined ? ([0, 0] as Vec2) : vec(where, 'at', o.at);
  const atMost = profile ? SIDE_FACE.at / 100 : 0.6;
  if (Math.hypot(at[0], at[1]) > atMost * r) {
    fail(where, `at moves the face ${Math.hypot(at[0], at[1]).toFixed(0)} units off the middle of the head; at most ${atMost} r (${(atMost * r).toFixed(0)})${profile ? ': in profile the face sits toward the front of the head already' : ''}`);
  }
  const expressions: Record<string, ExpressionSpec> = { ...EXPRESSIONS };
  if (o.expressions !== undefined) {
    if (o.expressions === null || typeof o.expressions !== 'object' || Array.isArray(o.expressions)) fail(where, 'expressions must be an object of named expressions');
    for (const [name, spec] of Object.entries(o.expressions)) expressions[name] = expressionSpec(`${where}: expressions.${name}`, spec);
  }
  const first = o.expression ?? 'neutral';
  const start = expressions[first];
  if (start === undefined) fail(where, `expression "${first}" is not one it knows (${Object.keys(expressions).join(', ')})`);

  const k = r / 100;
  const lay = FACE_LAYOUT[kind];
  // In profile toward the right the left eye's drawing shows (its inner corner on the right, toward the front), and
  // toward the left the right eye's; the far eye, brow and crease lie hidden on the near ones.
  const ahead = view === 'left' ? -1 : 1;
  const near: 0 | 1 = view === 'left' ? 1 : 0;
  const side: Vec2 = [at[0] + ahead * SIDE_FACE.eye * k, at[1] + lay.eyeY * k];
  const eyeAt: [Vec2, Vec2] = profile
    ? [side, side]
    : [
        [at[0] - lay.apart * k, at[1] + lay.eyeY * k],
        [at[0] + lay.apart * k, at[1] + lay.eyeY * k],
      ];
  const browY = at[1] + (lay.eyeY - lay.eye - lay.browGap) * k;
  const browAt: [Vec2, Vec2] = [
    [eyeAt[0][0], browY],
    [eyeAt[1][0], browY],
  ];
  const eyeR = lay.eye * k;
  const ids = { browL: `${o.id}-brow-l`, browR: `${o.id}-brow-r`, eyeL: `${o.id}-eye-l`, eyeR: `${o.id}-eye-r`, mouth: `${o.id}-mouth`, creaseL: `${o.id}-crease-l`, creaseR: `${o.id}-crease-r` };
  const mouth: Mouth = {
    id: ids.mouth,
    scale: k,
    at: [at[0] + (profile ? ahead * SIDE_FACE.mouth * k : 0), at[1] + lay.mouth * k],
    teeth: o.white !== undefined ? `${o.id}-teeth` : null,
    lowerTeeth: o.white !== undefined ? `${o.id}-teeth-low` : null,
    tongue: o.tongue !== undefined ? `${o.id}-tongue` : null,
    seed: o.id,
  };
  planMouth(mouth, mouthFormOf(start));
  const wide = start.wide ?? 1;
  const [browL, browR] = browPoints({ r, eyes: kind, browAt }, start);
  const lids = start.eyes ?? 1;
  const eyeOf = (id: string, side: 0 | 1): SceneNode =>
    eye({
      id,
      at: eyeAt[side],
      r: eyeR,
      // A dot eye is the engine's eye in ink alone: it blinks and closes as any eye does.
      white: kind === 'dot' ? o.ink : o.white!,
      pupil: o.ink,
      ...(kind === 'big' ? { iris: o.iris! } : {}),
      ...(o.rim ? { rim: o.ink } : {}),
      ...(o.lookAt === undefined ? {} : { lookAt: o.lookAt }),
      blink: o.blink ?? true,
      open: lids,
      ...(wide === 1 ? {} : { scale: wide }),
    });
  // A toon eye: a group at its place, of regions in the state of the first expression; the iris and its glints are cut
  // by the white, so that the lids, which draw the white, hide them.
  const toonParts: [Partial<Record<EyePart, string>>, Partial<Record<EyePart, string>>] = [{}, {}];
  const toonEye = (id: string, side: 0 | 1): SceneNode => {
    const pts = eyeParts(toon!, eyeStates(start)[side], k, side, TOON_LIGHT);
    const named = toonParts[side];
    const part = (p: EyePart, fill: ColorRef, more: { clipTo?: string; children?: SceneNode[] } = {}): SceneNode[] => {
      const points = pts[p];
      if (points === null) return [];
      named[p] = `${id}-${p}`;
      return [region({ id: named[p], points, fill, lit: false, ...more })];
    };
    const white = `${id}-white`;
    const inIris = [
      ...(o.iris !== undefined ? part('shine', o.iris, { clipTo: white }) : []),
      ...part('pupil', o.ink, { clipTo: white }),
      ...part('glint', o.white!, { clipTo: white }),
      ...part('spark', o.white!, { clipTo: white }),
    ];
    return group({
      id,
      at: eyeAt[side],
      children: [
        ...part('rim', o.ink),
        ...part('white', o.white!),
        ...part('iris', toon!.irisFill === 'iris' ? o.iris! : o.ink, { clipTo: white, children: inIris }),
        ...part('lid', o.ink),
        ...part('lash', o.ink),
        ...part('lower', o.ink),
      ],
    });
  };
  // A crease sits a little inside the inner end of its brow; in profile, in front of it.
  const creaseTop = (side: -1 | 1): Vec2 => [eyeAt[side === -1 ? 0 : 1][0] - side * 0.7 * lay.apart * k, browY + 3 * k];
  const parts = mouthParts(mouth, mouthFormOf(start));
  const inside: SceneNode[] = [];
  if (mouth.tongue) inside.push(region({ id: mouth.tongue, points: parts.tongue, fill: o.tongue!, lit: false, clipTo: ids.mouth }));
  if (mouth.teeth) inside.push(region({ id: mouth.teeth, points: parts.teeth, fill: o.white!, lit: false, clipTo: ids.mouth }));
  if (mouth.lowerTeeth) inside.push(region({ id: mouth.lowerTeeth, points: parts.lowerTeeth, fill: o.white!, lit: false, clipTo: ids.mouth }));

  let node: GroupNode;
  let marks: ReturnType<typeof markNodes>;
  try {
    marks = markNodes(o, { r, at, eyeAt, eyeR, view });
    // Each side's eye, brow and crease, [left, right].
    const sides = ([0, 1] as const).map((s) => [
      toon ? toonEye(s === 0 ? ids.eyeL : ids.eyeR, s) : eyeOf(s === 0 ? ids.eyeL : ids.eyeR, s),
      region({ id: s === 0 ? ids.browL : ids.browR, points: s === 0 ? browL : browR, fill: o.ink, lit: false }),
      region({ id: s === 0 ? ids.creaseL : ids.creaseR, points: creaseOutline(s === 0 ? -1 : 1, k, creaseTop(s === 0 ? -1 : 1)), fill: o.ink, lit: false, opacity: start.creases ? 1 : 0 }),
    ]);
    // In profile the far side stays in the face, so that expressions, blinks and looks find its parts, in a group
    // that is never shown: what they show of it stays hidden.
    const drawn = profile
      ? [group({ id: `${o.id}-far`, opacity: 0, children: sides[1 - near]! }), ...sides[near]!]
      : [sides[0]![0]!, sides[1]![0]!, sides[0]![1]!, sides[1]![1]!, sides[0]![2]!, sides[1]![2]!];
    node = group({
      id: o.id,
      children: [...marks.behind, ...drawn, region({ id: ids.mouth, points: parts.mouth, fill: o.mouth ?? o.ink, lit: false, children: inside }), ...marks.front],
    });
  } catch (e) {
    if (e instanceof SceneError) fail(where, e.message);
    throw e;
  }
  const made: Face = {
    id: o.id,
    node,
    r,
    eyes: kind,
    view,
    mouth,
    brows: [ids.browL, ids.browR],
    browAt,
    eyeIds: [ids.eyeL, ids.eyeR],
    eyeAt,
    eyeR,
    wide,
    expressions,
    marks: marks.marks,
    creases: [ids.creaseL, ids.creaseR],
    toon: toon ? { kind: kind as ToonEye, design: toon, k, light: TOON_LIGHT, parts: toonParts } : null,
  };
  if (toon) planEyes(made, eyeStates(start));
  return made;
}
