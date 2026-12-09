// The physique of a person: the sizes of the parts of a body of a type (an athlete, a slim runner, a woman, an old
// person, a child, a heavy person), at a height and with muscle and fat. Everything is in units of the person, with
// the head's height `hh` as the measure, as artists draw people: an adult about seven and a half heads tall, a child
// about five. Pure numbers.

import { fail, num } from '../scene/build.ts';
import type { TorsoMarks } from './anatomy.ts';
import { FLESH_MAX, type Flesh } from './profile.ts';

/** The kinds of body a person can have. */
export const BODY_TYPES = ['athletic', 'runner', 'woman', 'elderly', 'child', 'heavy'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

/** The shapes of a jaw, from the front: round, square, pointed or wide. */
export const JAWS = ['round', 'square', 'pointed', 'wide'] as const;
export type Jaw = (typeof JAWS)[number];

/** A type of body, in head heights where not said otherwise. */
interface TypeSpec {
  /** Height from the sole to the crown, in units. */
  readonly tall: number;
  /** How many heads tall. */
  readonly heads: number;
  /** The width of the trunk under the arms, and its depth front to back. */
  readonly width: number;
  readonly depth: number;
  /** The hips' width, a share of the trunk's. */
  readonly hips: number;
  /** The width of an arm at the shoulder, of a thigh, of the neck, and of the head. */
  readonly arm: number;
  readonly leg: number;
  readonly neck: number;
  readonly head: number;
  /** The height of the hip joints, a share of the height. */
  readonly legs: number;
  /** The length of an arm from the shoulder to the wrist, a share of the height. */
  readonly arms: number;
  readonly muscle: number;
  readonly fat: number;
  /** A bust, 0 to 1. */
  readonly bust: number;
  /** A stoop: degrees the back leans forward at rest. */
  readonly stoop: number;
  readonly jaw: Jaw;
  /** A hand's length and a shoe's. */
  readonly hand: number;
  readonly foot: number;
}

const TYPES: Readonly<Record<BodyType, TypeSpec>> = {
  athletic: { tall: 650, heads: 7.6, width: 1.62, depth: 1.15, hips: 0.72, arm: 0.42, leg: 0.64, neck: 0.6, head: 0.74, legs: 0.52, arms: 0.33, muscle: 1, fat: 0.15, bust: 0, stoop: 0, jaw: 'square', hand: 0.49, foot: 1.12 },
  runner: { tall: 640, heads: 7.9, width: 1.38, depth: 0.95, hips: 0.8, arm: 0.31, leg: 0.5, neck: 0.44, head: 0.72, legs: 0.535, arms: 0.335, muscle: 0.5, fat: 0, bust: 0, stoop: 0, jaw: 'pointed', hand: 0.47, foot: 1.12 },
  woman: { tall: 600, heads: 7.5, width: 1.3, depth: 0.95, hips: 1.0, arm: 0.29, leg: 0.54, neck: 0.4, head: 0.72, legs: 0.52, arms: 0.33, muscle: 0.1, fat: 0.3, bust: 1, stoop: 0, jaw: 'round', hand: 0.44, foot: 1.02 },
  elderly: { tall: 575, heads: 7.1, width: 1.36, depth: 1.15, hips: 0.95, arm: 0.31, leg: 0.5, neck: 0.46, head: 0.76, legs: 0.5, arms: 0.33, muscle: 0, fat: 0.35, bust: 0.35, stoop: 10, jaw: 'round', hand: 0.45, foot: 1.05 },
  child: { tall: 420, heads: 5.4, width: 1.2, depth: 0.85, hips: 0.88, arm: 0.26, leg: 0.42, neck: 0.36, head: 0.84, legs: 0.47, arms: 0.32, muscle: 0, fat: 0.2, bust: 0, stoop: 0, jaw: 'round', hand: 0.38, foot: 0.95 },
  heavy: { tall: 620, heads: 7.2, width: 1.7, depth: 1.35, hips: 0.95, arm: 0.42, leg: 0.68, neck: 0.6, head: 0.8, legs: 0.5, arms: 0.33, muscle: 0.2, fat: 1, bust: 0.2, stoop: 0, jaw: 'wide', hand: 0.49, foot: 1.12 },
};

/** The sizes of a person's parts, in its units. Heights are above the ground; places of the torso are from its pelvis. */
export interface Physique {
  readonly type: BodyType;
  /** Height and the head's height. */
  readonly tall: number;
  readonly hh: number;
  /** The muscle and fat it has. */
  readonly flesh: Flesh;
  readonly bust: number;
  readonly stoop: number;
  readonly jaw: Jaw;
  /** The height of the hip joints (the pelvis, the pivot of the torso), of the crotch, and of the base of the neck. */
  readonly hipH: number;
  readonly crotchH: number;
  readonly topH: number;
  /** The height of the shoulder joints. */
  readonly shoulderH: number;
  /** Where the torso changes, as shares of its length from the crotch up, and where its hip joints are. */
  readonly marks: TorsoMarks & { readonly joint: number };
  /** The torso: its width under the arms, its depth, the hips' share of its width, and the neck's at its top. */
  readonly torso: { readonly width: number; readonly depth: number; readonly hips: number; readonly neck: number };
  readonly arm: { readonly upper: number; readonly lower: number; readonly width: number };
  readonly leg: { readonly upper: number; readonly lower: number; readonly width: number };
  /** The neck: its width, and its length from the base to the pivot of the head. */
  readonly neck: { readonly width: number; readonly length: number };
  /** The head's width. */
  readonly head: number;
  readonly hand: number;
  readonly shoe: { readonly length: number; readonly height: number; readonly ankle: number };
}

/** The physique of a body of `type`, `height` times its usual height, with the muscle and fat given or its type's. */
export function physique(where: string, type: BodyType, o: { height?: number; muscle?: number; fat?: number; jaw?: Jaw } = {}): Physique {
  if (!(BODY_TYPES as readonly string[]).includes(type)) fail(where, `type must be one of ${BODY_TYPES.join(', ')}, got ${JSON.stringify(type)}`);
  if (o.jaw !== undefined && !(JAWS as readonly string[]).includes(o.jaw)) fail(where, `jaw must be one of ${JAWS.join(', ')}, got ${JSON.stringify(o.jaw)}`);
  const t = TYPES[type];
  const height = o.height === undefined ? 1 : num(where, 'height', o.height, 0.6, 1.5);
  const muscle = o.muscle === undefined ? t.muscle : num(where, 'muscle', o.muscle, 0, FLESH_MAX);
  const fat = o.fat === undefined ? t.fat : num(where, 'fat', o.fat, 0, FLESH_MAX);
  const tall = t.tall * height;
  const hh = tall / t.heads;
  const ankle = 0.3 * hh;
  const hipH = t.legs * tall;
  const crotchH = hipH - 0.065 * tall;
  const topH = tall - 1.2 * hh;
  const shoulderH = tall - 1.55 * hh;
  const spine = topH - crotchH;
  const share = (h: number): number => (h - crotchH) / spine;
  const legLength = hipH - ankle;
  const armLength = t.arms * tall;
  const marks = {
    joint: share(hipH),
    hip: share(hipH + 0.02 * tall),
    waist: share(hipH + 0.42 * (shoulderH - hipH)),
    chest: share(hipH + 0.74 * (shoulderH - hipH)),
    armpit: share(hipH + 0.86 * (shoulderH - hipH)),
    shoulder: share(shoulderH + 0.12 * hh),
  };
  const width = t.width * hh;
  return {
    type,
    tall,
    hh,
    flesh: { muscle, fat },
    bust: t.bust,
    stoop: t.stoop,
    jaw: o.jaw ?? t.jaw,
    hipH,
    crotchH,
    topH,
    shoulderH,
    marks,
    torso: { width, depth: t.depth * hh, hips: t.hips, neck: Math.min(0.9, (1.25 * t.neck) / t.width) },
    arm: { upper: 0.56 * armLength, lower: 0.44 * armLength, width: t.arm * hh },
    leg: { upper: 0.5 * legLength, lower: 0.5 * legLength, width: t.leg * hh },
    neck: { width: t.neck * hh, length: 0.36 * hh },
    head: t.head * hh,
    hand: t.hand * hh,
    shoe: { length: t.foot * hh, height: 0.42 * hh, ankle },
  };
}
