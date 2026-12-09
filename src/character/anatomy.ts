// The profiles of the parts of a body: how wide each part is at each share of its length, and how muscle and fat
// change that. A figure's limbs are tubes of one width with no flesh, and swell where muscles are as it gains them;
// a person's are drawn from life: a shoulder, a biceps, a narrower elbow, a forearm, a wrist; a thigh, a knee, a
// calf, an ankle; hips, a waist, a chest and shoulders. Shares of length run from the root (shoulder, hip, pelvis)
// to the end; widths are shares of the part's width.

import type { ProfileSpec } from './profile.ts';

/** A figure's arm: one width with no flesh; muscle swells the shoulder, the biceps and the forearm. */
export const FIGURE_ARM: ProfileSpec = {
  controls: [
    [0, [1, 0.55, 0.15]],
    [0.1, [1, 0.85, 0.2]],
    [0.25, [1, 1.05, 0.25]],
    [0.42, [1, 0.45, 0.15]],
    [0.52, [1, 0.12, 0.1]],
    [0.68, [1, 0.7, 0.1]],
    [0.88, [1, 0.22, 0.05]],
    [1, [1, 0.1, 0]],
  ],
  start: 1,
  end: 1,
};

/** A figure's leg from the front: one width with no flesh; muscle swells the thigh and the calf. */
export const FIGURE_LEG_FRONT: ProfileSpec = {
  controls: [
    [0, [1, 0.4, 0.2]],
    [0.25, [1, 0.7, 0.3]],
    [0.5, [1, 0.12, 0.1]],
    [0.7, [1, 0.55, 0.1]],
    [0.9, [1, 0.1, 0.05]],
    [1, 1],
  ],
  start: 1,
  end: 1,
};

/** A figure's leg from the side, its back first: the calf swells behind, the thigh in front. Its ends are as wide on both sides, so its joints sit in their middles. */
export const FIGURE_LEG_SIDE: ProfileSpec = {
  controls: [
    [0, [1, 0.35, 0.2]],
    [0.25, [1, 0.45, 0.3], [1, 0.85, 0.3]],
    [0.5, [1, 0.12, 0.1], [1, 0.08, 0.1]],
    [0.7, [1, 0.9, 0.12], [1, 0.22, 0.08]],
    [0.9, [1, 0.12, 0.05], [1, 0.06, 0.05]],
    [1, 1],
  ],
  start: 1,
  end: 1,
};

/** A figure's torso from the front, from the pelvis up: a box with no flesh; muscle widens the chest and shoulders and narrows the waist. */
export const FIGURE_TORSO_FRONT: ProfileSpec = {
  controls: [
    [0, [1, -0.06, 0.1]],
    [0.3, [1, -0.14, 0.18]],
    [0.62, [1, 0.34, 0.12]],
    [0.84, [1, 0.42, 0.05]],
    [1, [1, 0.22, 0]],
  ],
  start: 0,
  end: 0,
};

/** A figure's torso from the side, its front first: muscle brings the chest forward. */
export const FIGURE_TORSO_SIDE: ProfileSpec = {
  controls: [
    [0, [1, 0, 0.15], [1, 0, 0.05]],
    [0.35, [1, -0.03, 0.3], [1, 0.02, 0.02]],
    [0.72, [1, 0.32, 0.1], [1, 0.12, 0]],
    [1, [1, 0.24, 0], [1, 0.16, 0]],
  ],
  start: 0,
  end: 0,
};

/** A person's arm, from the shoulder to the wrist; the elbow at `elbow` of its length. */
export function humanArm(elbow: number): ProfileSpec {
  return {
    controls: [
      [0, [1.02, 0.3, 0.2]],
      [0.13, [1.0, 0.36, 0.22]],
      [0.34, [0.86, 0.4, 0.3]],
      [elbow - 0.06, [0.74, 0.12, 0.16]],
      [elbow, [0.68, 0.05, 0.12]],
      [elbow + 0.1, [0.76, 0.3, 0.12]],
      [0.9, [0.56, 0.08, 0.05]],
      [1, [0.52, 0.06, 0.04]],
    ],
    start: 0.55,
    end: 0.7,
  };
}

/** A person's leg from the front, from the hip to the ankle; the knee at `knee` of its length. */
export function humanLegFront(knee: number): ProfileSpec {
  return {
    controls: [
      [0, [1, 0.15, 0.35]],
      [0.2, [0.96, 0.24, 0.35]],
      [knee - 0.08, [0.78, 0.12, 0.2]],
      [knee, [0.66, 0.04, 0.12]],
      [knee + 0.15, [0.74, 0.24, 0.14]],
      [0.88, [0.48, 0.05, 0.06]],
      [1, [0.42, 0.03, 0.04]],
    ],
    start: 1,
    end: 0.6,
  };
}

/** A person's leg from the side, its back half first: the buttock and the calf behind, the thigh in front; its ends as wide on both sides. */
export function humanLegSide(knee: number): ProfileSpec {
  return {
    controls: [
      [0, [0.97, 0.08, 0.3]],
      [0.2, [0.86, 0.1, 0.25], [1.02, 0.3, 0.35]],
      [knee - 0.08, [0.72, 0.08, 0.16], [0.8, 0.12, 0.18]],
      [knee, [0.62, 0.04, 0.1], [0.72, 0.04, 0.1]],
      [knee + 0.15, [0.86, 0.34, 0.16], [0.6, 0.08, 0.08]],
      [0.88, [0.46, 0.06, 0.06], [0.48, 0.03, 0.05]],
      [1, [0.42, 0.03, 0.04]],
    ],
    start: 1,
    end: 0.6,
  };
}

/** Where a person's torso changes along its length, as shares of it from the crotch up. */
export interface TorsoMarks {
  readonly hip: number;
  readonly waist: number;
  readonly chest: number;
  readonly armpit: number;
  readonly shoulder: number;
}

/** A person's torso from the front: hips (`hips` of the shoulders' width), a waist, a chest and shoulders that slope into the neck. */
export function humanTorsoFront(m: TorsoMarks, hips: number, neck: number): ProfileSpec {
  return {
    controls: [
      [0, [0.8 * hips, 0, 0.12]],
      [m.hip, [0.9 * hips, 0, 0.2]],
      [m.waist, [0.72, -0.06, 0.34]],
      [m.chest, [0.82, 0.1, 0.2]],
      [m.armpit, [0.94, 0.14, 0.1]],
      [m.shoulder, [0.9, 0.12, 0.04]],
      [m.shoulder + (1 - m.shoulder) * 0.55, [0.6, 0.12, 0.02]],
      [1, [neck, 0.06, 0.02]],
    ],
    start: 0.55,
    end: 0.4,
    // A flat seat between the legs, which the hips of the clothes cover.
    corner: [0.03, 0],
  };
}

/** A person's torso from the side, its front first: a belly, a chest (and a bust), the buttocks and a flat back. */
export function humanTorsoSide(m: TorsoMarks, bust: number, neck: number): ProfileSpec {
  return {
    controls: [
      [0, [0.7, 0, 0.15], [0.92, 0.05, 0.25]],
      [m.hip, [0.76, 0, 0.3], [1, 0.05, 0.25]],
      [m.waist, [0.72, 0, 0.75], [0.7, 0, 0.1]],
      [m.chest, [0.86 + 0.24 * bust, 0.2, 0.25], [0.8, 0.06, 0.08]],
      [m.armpit, [0.82 + 0.12 * bust, 0.14, 0.12], [0.86, 0.1, 0.05]],
      [m.shoulder, [0.72, 0.06, 0.04], [0.78, 0.06, 0.04]],
      [1, [neck, 0.04, 0.02], [neck, 0.04, 0.02]],
    ],
    start: 0.5,
    end: 0.4,
    corner: [0.03, 0],
  };
}

/** A person's neck: nearly one width, a little wider where it meets the shoulders. */
export const HUMAN_NECK: ProfileSpec = {
  controls: [
    [0, [1.08, 0.1, 0.1]],
    [0.5, [0.95, 0.08, 0.08]],
    [1, [0.92, 0.06, 0.06]],
  ],
  start: 0.8,
  end: 0.9,
};
