// The flesh of a figure: its arms, legs and torso as outlines swept at fixed widths along the curves through their
// joints (profile.ts), widths that change only with its muscle and fat; and what the figure promises about them to
// the review of its geometry (stable.ts).

import type { Vec2 } from '../core/math.ts';
import { FIGURE_ARM, FIGURE_LEG_FRONT, FIGURE_LEG_SIDE, FIGURE_TORSO_FRONT, FIGURE_TORSO_SIDE } from './anatomy.ts';
import type { Build, Rig, View } from './body.ts';
import { chainPath, halfWidths, shares, spinePath, sweep, type Flesh, type ProfileSpec } from './profile.ts';
import type { SweptPart } from './stable.ts';

/** Stations of a figure's limb and of its torso. */
export const LIMB_STATIONS = 15;
export const TORSO_STATIONS = 9;

/** How round a bent elbow or knee is: the radius of its curve, a share of the limb's width there. */
export const BEND_ROUND = 0.6;

/** A side's half-widths, the first side of a limb being the one its normal points to. */
interface Halves {
  readonly a: number[];
  readonly b: number[];
}

export interface FigureFlesh {
  /** Stations of each limb. */
  readonly stations: number;
  arm(points: readonly Vec2[], flesh: Flesh): Vec2[];
  leg(points: readonly Vec2[], flesh: Flesh): Vec2[];
  /** The torso in the space of its group (the pelvis), standing on it. */
  torso(flesh: Flesh): Vec2[];
  /** The swept parts, by the ids given, with the widths the review holds them to. */
  swept(ids: { arm: { l: string; r: string }; leg: { l: string; r: string }; chest: string }): SweptPart[];
}

/** The flesh of a figure of a build, seen in a view. */
export function figureFlesh(build: Build, rig: Rig, view: View): FigureFlesh {
  const front = view === 'front';
  const us = shares(LIMB_STATIONS);
  const ts = shares(TORSO_STATIONS);
  // A leg runs down: its first side is the right of the screen, its back when the figure faces left.
  const legSpec: ProfileSpec = front ? FIGURE_LEG_FRONT : FIGURE_LEG_SIDE;
  const legHalves = (flesh: Flesh): Halves => {
    const h = halfWidths(legSpec, build.leg.width, flesh, us);
    return front || rig.facing === -1 ? h : { a: h.b, b: h.a };
  };
  const armHalves = (flesh: Flesh): Halves => halfWidths(FIGURE_ARM, build.arm.width, flesh, us);
  // The torso: from the side its depth. A spine runs up: its first side is the left of the screen, its front when the
  // figure faces left.
  const { h, radius } = build.torso;
  const tw = front ? build.torso.w : 0.8 * build.torso.w;
  const torsoHalves = (flesh: Flesh): Halves => {
    const hw = halfWidths(front ? FIGURE_TORSO_FRONT : FIGURE_TORSO_SIDE, tw, flesh, ts);
    return front || rig.facing === -1 ? hw : { a: hw.b, b: hw.a };
  };
  const limb = (points: readonly Vec2[], halves: Halves, spec: ProfileSpec, width: number): Vec2[] => {
    const joint = Math.floor(LIMB_STATIONS / 2);
    const round = BEND_ROUND * (halves.a[joint]! + halves.b[joint]!);
    return sweep(chainPath(points, round, LIMB_STATIONS), halves.a, halves.b, spec, width);
  };
  const widths = (halves: Halves): number[] => halves.a.map((v, i) => v + halves.b[i]!);
  // The box of the torso stands on the pelvis: its stations run from `radius` over it to `radius` under its top.
  const spine = spinePath([0, -Math.min(radius, h / 2 - 1)], [0, -h + Math.min(radius, h / 2 - 1)], 0, 0, TORSO_STATIONS);
  const torsoSpec = { ...(front ? FIGURE_TORSO_FRONT : FIGURE_TORSO_SIDE), corner: Math.min(radius, h / 2 - 1) / tw };
  return {
    stations: LIMB_STATIONS,
    arm: (points, flesh) => limb(points, armHalves(flesh), FIGURE_ARM, build.arm.width),
    leg: (points, flesh) => limb(points, legHalves(flesh), legSpec, build.leg.width),
    torso: (flesh) => {
      const hw = torsoHalves(flesh);
      return sweep(spine, hw.a, hw.b, torsoSpec, tw);
    },
    swept: (ids) => [
      { node: ids.arm.l, stations: LIMB_STATIONS, widths: (f) => widths(armHalves(f)) },
      { node: ids.arm.r, stations: LIMB_STATIONS, widths: (f) => widths(armHalves(f)) },
      { node: ids.leg.l, stations: LIMB_STATIONS, widths: (f) => widths(legHalves(f)) },
      { node: ids.leg.r, stations: LIMB_STATIONS, widths: (f) => widths(legHalves(f)) },
      { node: ids.chest, stations: TORSO_STATIONS, widths: (f) => widths(torsoHalves(f)) },
    ],
  };
}
