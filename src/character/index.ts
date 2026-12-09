// Characters built from parts: a figure with a torso, a head, limbs, mittens and
// shoes, and the moves that animate it. See docs/CHARACTERS.md.

export { figure, pose, figureIds, type Figure, type FigureIds } from './figure.ts';
export { walk } from './walk.ts';
export { hair, HAIR_STYLES, HAIR_SPRING, type Hair, type HairStyle, type HairLook, type HairOptions } from './hair.ts';
export { grip } from './grip.ts';
export { POSES, type PoseSpec, type ArmPose, type LegPose } from './poses.ts';
export { BUILD, type Build, type View, type Side } from './body.ts';
export { limb, type Ink } from './limb.ts';
export { mitten, MITTEN_POSES, type Mitten, type MittenPose } from './hands.ts';
export { shoe } from './feet.ts';
export { reach, type Reach, type Bend } from './ik.ts';
