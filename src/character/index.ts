// Characters built from parts: a figure with a torso, a head, limbs, hands (gloves
// or mittens) and shoes, and the moves that animate it. See docs/CHARACTERS.md.

export { figure, pose, figureIds, type Figure, type FigureIds } from './figure.ts';
export { walk } from './walk.ts';
export { person, viewTo, idle, TOPS, BOTTOMS, BREATH, type Person, type PersonOptions, type PersonIds, type Top, type Bottom, type IdleOptions } from './person.ts';
export { crowd, type Crowd, type CrowdOptions } from './crowd.ts';
export { buildTo } from './build-to.ts';
export { BODY_TYPES, JAWS, type BodyType, type Jaw, type Physique } from './physique.ts';
export type { PersonFace } from './person-head.ts';
export type { Flesh } from './profile.ts';
export { hair, HAIR_STYLES, HAIR_SPRING, hairRamp, type Hair, type HairStyle, type HairLook, type HairOptions } from './hair.ts';
export { strandsTo, STRAND_STATES, HAIR_STRANDS, EXPRESSION_STRANDS, type StrandState } from './strands.ts';
export { grip } from './grip.ts';
export { POSES, type PoseSpec, type ArmPose, type LegPose } from './poses.ts';
export { BUILD, type Build, type View, type Side } from './body.ts';
export { limb, type Ink } from './limb.ts';
export { mitten, MITTEN_POSES, HAND_POSES, type Mitten, type MittenPose, type HandPose } from './hands.ts';
export { glove, HAND_KINDS, type Glove, type HandKind } from './glove.ts';
export { shoe } from './feet.ts';
export { reach, type Reach, type Bend } from './ik.ts';
