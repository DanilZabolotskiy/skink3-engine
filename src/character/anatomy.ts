// The profiles of the parts of a body: how wide each part is at each share of its length, and how muscle and fat
// change that. A figure's limbs are tubes of one width with no flesh, and swell where muscles are as it gains them;
// a person's are drawn from life: a shoulder, a biceps, a narrower elbow, a forearm, a wrist; a thigh, a knee, a
// calf, an ankle; hips, a waist, a chest and shoulders. Shares of length run from the root (shoulder, hip, pelvis)
// to the end; widths are shares of the part's width.

import type { ProfileSpec } from './profile.ts';

/**
 * A figure's arm from the front: one width with no flesh. Muscle swells it as a body builder's: a round deltoid at
 * the shoulder, a notch under it, the biceps, a narrow elbow, the forearm thick below the elbow and a slim wrist.
 */
export const FIGURE_ARM: ProfileSpec = {
  controls: [
    [0, [1, 1.05, 0.15]],
    [0.07, [1, 1.2, 0.2]],
    [0.17, [1, 0.62, 0.22]],
    [0.3, [1, 0.95, 0.25]],
    [0.43, [1, 0.42, 0.15]],
    [0.52, [1, 0.16, 0.1]],
    [0.62, [1, 0.72, 0.1]],
    [0.74, [1, 0.5, 0.08]],
    [0.88, [1, 0.14, 0.05]],
    [1, [1, 0.06, 0]],
  ],
  start: 1,
  end: 1,
};

/**
 * A figure's arm from the side, its back first: the deltoid round on both sides of the shoulder; behind, the triceps
 * high on the upper arm and a point at the elbow; in front, the biceps peaking in the middle of the upper arm, the
 * crease of the elbow and the forearm's bulge just below it.
 */
export const FIGURE_ARM_SIDE: ProfileSpec = {
  controls: [
    [0, [1, 0.72, 0.15]],
    [0.08, [1, 0.82, 0.2], [1, 0.86, 0.2]],
    [0.2, [1, 0.78, 0.22], [1, 0.36, 0.22]],
    [0.33, [1, 0.56, 0.25], [1, 1.55, 0.25]],
    [0.45, [1, 0.28, 0.15], [1, 0.62, 0.15]],
    [0.53, [1, 0.14, 0.1], [1, 0.3, 0.1]],
    [0.63, [1, 0.44, 0.1], [1, 0.88, 0.1]],
    [0.77, [1, 0.18, 0.08], [1, 0.36, 0.08]],
    [0.9, [1, 0.06, 0.05], [1, 0.1, 0.05]],
    [1, [1, 0.04, 0]],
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

/** How far a figure's torso runs past its top, a share of its height: a dome under the head, which muscle fills into the trapezius. */
export const FIGURE_TORSO_TOP = 0.055;

/**
 * A figure's torso, from the front or from the side (its front first), from the pelvis up: a rounded box with no
 * flesh, its top a dome under the head. Muscle makes a V of it from the front: a narrow waist, lats that flare up to
 * broad shoulders, and the trapezius sloping from under the head; from the side it brings the chest forward and
 * rounds the upper back. Fat rounds the belly. `w` and `h` are the box's (its depth from the side), `radius` its
 * corners'; the spine runs from `radius` over the pelvis to FIGURE_TORSO_TOP of `h` over the top.
 */
export function figureTorso(front: boolean, w: number, h: number, radius: number): ProfileSpec {
  const r = Math.min(radius, h / 2 - 1, w / 2);
  const y0 = r;
  const y1 = h * (1 + FIGURE_TORSO_TOP);
  // The terms by height, shares of `h` from the pelvis: [height, muscle, fat] (each side's, from the side).
  const front_: readonly (readonly [number, number, number])[] = [
    [0, -0.12, 0.1],
    [0.46, -0.15, 0.18],
    [0.56, 0.17, 0.15],
    [0.64, 0.46, 0.12],
    [0.69, 0.6, 0.1],
    [0.78, 0.72, 0.08],
    [0.83, 0.74, 0.06],
    [0.89, 0.7, 0.04],
    [0.94, 0.62, 0.02],
    [1, 0.6, 0.01],
    [1.1, 0.62, 0],
  ];
  const chest: readonly (readonly [number, number, number])[] = [
    [0, -0.04, 0.15],
    [0.46, -0.04, 0.32],
    [0.56, 0.24, 0.18],
    [0.66, 0.6, 0.1],
    [0.76, 0.66, 0.06],
    [0.88, 0.46, 0.02],
    [1, 0.26, 0],
    [1.1, 0.14, 0],
  ];
  const backs: readonly (readonly [number, number, number])[] = [
    [0, 0, 0.05],
    [0.5, 0.06, 0.04],
    [0.7, 0.24, 0.03],
    [0.86, 0.38, 0.02],
    [1, 0.46, 0],
    [1.1, 0.4, 0],
  ];
  const at = (table: readonly (readonly [number, number, number])[], k: number): [number, number] => {
    let i = 0;
    while (i < table.length - 2 && table[i + 1]![0] < k) i++;
    const a = table[i]!;
    const b = table[i + 1]!;
    const f = Math.min(1, Math.max(0, (k - a[0]) / (b[0] - a[0])));
    return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };
  // The box with its corners rounded, as a share of its half-width at each height; over its top, a dome.
  const half = w / 2;
  const box = (y: number): number => {
    if (y <= h - r) return 1;
    if (y <= h) return (half - r + Math.sqrt(Math.max(0, r * r - (y - (h - r)) ** 2))) / half;
    const top = (half - r) / half;
    return top + (0.12 - top) * ((y - h) / (y1 - h));
  };
  const n = 15;
  const controls: [number, [number, number, number], [number, number, number]?][] = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const y = y0 + (y1 - y0) * u;
    const base = box(y);
    if (front) {
      const [m, f] = at(front_, y / h);
      controls.push([u, [base, m, f]]);
    } else {
      const [mc, fc] = at(chest, y / h);
      const [mb, fb] = at(backs, y / h);
      controls.push([u, [base, mc, fc], [base, mb, fb]]);
    }
  }
  return { controls, start: 0, end: 0, corner: [r / w, (0.02 * h) / w] };
}

/**
 * A person's arm from the front, from the shoulder to the wrist; the elbow at `elbow` of its length. Its deltoid caps
 * the shoulder, a notch under it, then the biceps, a narrower elbow, the forearm and the wrist; muscle swells each.
 */
export function humanArm(elbow: number): ProfileSpec {
  return {
    controls: [
      [0, [1.0, 0.42, 0.2]],
      [0.07, [1.04, 0.52, 0.22]],
      [0.19, [0.93, 0.2, 0.26]],
      [0.33, [0.86, 0.46, 0.3]],
      [elbow - 0.06, [0.74, 0.14, 0.16]],
      [elbow, [0.68, 0.04, 0.12]],
      [elbow + 0.1, [0.78, 0.36, 0.12]],
      [0.9, [0.56, 0.08, 0.05]],
      [1, [0.52, 0.05, 0.04]],
    ],
    start: 0.45,
    end: 0.7,
  };
}

/**
 * A person's arm from the side, its back first: the deltoid round over the shoulder; behind, the triceps high on the
 * upper arm and the point of the elbow; in front, the biceps peaking in the middle of the upper arm, the crease of the
 * elbow and the forearm swelling below it.
 */
export function humanArmSide(elbow: number): ProfileSpec {
  return {
    controls: [
      [0, [1.0, 0.36, 0.2]],
      [0.08, [1.02, 0.44, 0.22], [1.02, 0.44, 0.22]],
      [0.2, [0.98, 0.4, 0.26], [0.86, 0.12, 0.26]],
      [0.34, [0.84, 0.26, 0.3], [0.9, 0.62, 0.3]],
      [elbow - 0.06, [0.76, 0.1, 0.16], [0.72, 0.2, 0.16]],
      [elbow, [0.72, 0.04, 0.12], [0.64, 0.06, 0.12]],
      [elbow + 0.1, [0.74, 0.2, 0.12], [0.82, 0.42, 0.12]],
      [0.9, [0.56, 0.06, 0.05], [0.56, 0.08, 0.05]],
      [1, [0.52, 0.05, 0.04]],
    ],
    start: 0.45,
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

/** A person's torso from the front: hips (`hips` of the shoulders' width), a waist, a chest and shoulders that slope into the neck; muscle narrows the waist, broadens the chest and the shoulders and raises the trapezius. */
export function humanTorsoFront(m: TorsoMarks, hips: number, neck: number): ProfileSpec {
  return {
    controls: [
      [0, [0.8 * hips, 0, 0.12]],
      [m.hip, [0.9 * hips, 0, 0.2]],
      [m.waist, [0.72, -0.12, 0.34]],
      [m.chest, [0.82, 0.16, 0.2]],
      [m.armpit, [0.94, 0.26, 0.1]],
      [m.shoulder, [0.9, 0.28, 0.04]],
      [m.shoulder + (1 - m.shoulder) * 0.55, [0.6, 0.3, 0.02]],
      [1, [neck, 0.12, 0.02]],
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
