// The flesh of a figure: its arms, legs and torso as outlines swept at fixed widths along the curves through their
// joints (profile.ts), widths that change only with its muscle and fat; the shoulders as points of the torso's
// outline, carried out as muscle widens it; the lines muscle draws on the chest; and what the figure promises about
// them to the review of its geometry (stable.ts).

import type { Vec2 } from '../core/math.ts';
import { FIGURE_ARM, FIGURE_ARM_SIDE, FIGURE_LEG_FRONT, FIGURE_LEG_SIDE, figureTorso, FIGURE_TORSO_TOP } from './anatomy.ts';
import type { Build, Side, View } from './body.ts';
import { halfWidths, limbPath, shares, spinePath, sweep, sweptPoint, type Flesh, type ProfileSpec } from './profile.ts';
import type { SweptPart } from './stable.ts';

/** Stations of a figure's limb and of its torso. */
export const LIMB_STATIONS = 19;
export const TORSO_STATIONS = 15;

/** How round a bent elbow or knee is: the radius of its curve, a share of the limb's width there. */
export const BEND_ROUND = 0.6;

/** The lines of muscle on a figure's chest show from this much muscle, fully from LINES_FULL. */
export const LINES_FROM = 0.4;
export const LINES_FULL = 0.72;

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
  /** A shoulder in the space of the torso: a point of its outline with that flesh. */
  shoulder(flesh: Flesh, side: Side): Vec2;
  /** Where the shoulders sit on the torso's outline: its station, and each side's share of the way across it. */
  readonly shoulders: { readonly station: number; readonly across: { readonly l: number; readonly r: number } };
  /** The width of the wrist with that flesh. */
  wrist(flesh: Flesh): number;
  /** The lines muscle draws on the chest, in the space of the torso, and how strongly they show (0 to 1). */
  lines(flesh: Flesh): { readonly opacity: number; readonly paths: readonly (readonly Vec2[])[] };
  /** The swept parts, by the ids given, with the widths the review holds them to. */
  swept(ids: { arm: { l: string; r: string }; leg: { l: string; r: string }; chest: string }): SweptPart[];
}

const smooth = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

/** The flesh of a figure of a build, seen in a view. */
export function figureFlesh(build: Build, view: View): FigureFlesh {
  const front = view === 'front';
  const facing = view === 'left' ? -1 : 1;
  const us = shares(LIMB_STATIONS);
  const ts = shares(TORSO_STATIONS);
  // A limb runs down: its first side is the right of the screen, its back when the figure faces left. A spine runs
  // up: its first side is the left of the screen, its front when the figure faces left.
  const swap = (h: Halves): Halves => (front || facing === -1 ? h : { a: h.b, b: h.a });
  const legSpec: ProfileSpec = front ? FIGURE_LEG_FRONT : FIGURE_LEG_SIDE;
  const armSpec: ProfileSpec = front ? FIGURE_ARM : FIGURE_ARM_SIDE;
  const legHalves = (flesh: Flesh): Halves => swap(halfWidths(legSpec, build.leg.width, flesh, us));
  const armHalves = (flesh: Flesh): Halves => swap(halfWidths(armSpec, build.arm.width, flesh, us));
  // The torso: from the side its depth.
  const { h, radius } = build.torso;
  const tw = front ? build.torso.w : 0.8 * build.torso.w;
  const r = Math.min(radius, h / 2 - 1, tw / 2);
  const torsoSpec = figureTorso(front, tw, h, radius);
  const torsoHalves = (flesh: Flesh): Halves => swap(halfWidths(torsoSpec, tw, flesh, ts));
  const limb = (points: readonly Vec2[], halves: Halves, spec: ProfileSpec, width: number): Vec2[] => {
    return sweep(limbPath(points, halves.a, halves.b, BEND_ROUND, LIMB_STATIONS), halves.a, halves.b, spec, width);
  };
  const widths = (halves: Halves): number[] => halves.a.map((v, i) => v + halves.b[i]!);
  // The torso stands on the pelvis: its stations run from `r` over it to a little over its top, a dome under the head.
  const top = h * (1 + FIGURE_TORSO_TOP);
  const spine = spinePath([0, -r], [0, -top], 0, 0, TORSO_STATIONS);
  const torso = (flesh: Flesh): Vec2[] => {
    const hw = torsoHalves(flesh);
    return sweep(spine, hw.a, hw.b, torsoSpec, tw);
  };
  const stationAt = (y: number): number => Math.min(TORSO_STATIONS - 1, Math.max(0, ((y - r) / (top - r)) * (TORSO_STATIONS - 1)));
  // The shoulders: from the front at the corners of the torso, from the side the near (r) one in the middle and the
  // far (l) one a little back; 22 % of the torso's height under its top. Each is held as a share of the way across
  // the torso at that height, measured with no flesh, so it moves out as muscle widens the torso.
  const station = stationAt(0.78 * h);
  const bare = torso({ muscle: 0, fat: 0 });
  const ends: [Vec2, Vec2] = [sweptPoint(bare, TORSO_STATIONS, station, 0), sweptPoint(bare, TORSO_STATIONS, station, 1)];
  const acrossAt = (x: number): number => (x - ends[0][0]) / (ends[1][0] - ends[0][0]);
  const half = (ends[1][0] - ends[0][0]) / 2;
  const w = build.torso.w;
  const inset = 0.34 * build.arm.width;
  const across = front
    ? { l: acrossAt(-(half - inset)), r: acrossAt(half - inset) }
    : { l: acrossAt(-0.1 * w * facing), r: acrossAt(0.02 * w * facing) };
  // The lines of the chest: from the front the lower edges of the pecs, and a line down the abdomen with two pairs
  // of short lines across it; from the side the lower edge of the pec. Shares of the torso's height and width.
  const lines = (flesh: Flesh): { opacity: number; paths: Vec2[][] } => {
    const opacity = smooth((flesh.muscle - LINES_FROM) / (LINES_FULL - LINES_FROM));
    const g = 0.55 + 0.45 * Math.min(1, flesh.muscle);
    const pts = torso(flesh);
    const on = (k: number, a: number): Vec2 => sweptPoint(pts, TORSO_STATIONS, stationAt(k * h), a);
    const chest = 0.66;
    if (front) {
      const pec = (s: 1 | -1): Vec2[] =>
        Array.from({ length: 5 }, (_, j): Vec2 => {
          const x = j / 4;
          const k = chest + 0.07 * (1 - x) ** 2 * g - 0.04 * Math.sin(Math.PI * x);
          const a = 0.48 - 0.3 * g * (1 - x);
          return on(k, s === 1 ? a : 1 - a);
        });
      const abs = [0, 0.5, 1].map((x) => on(chest - 0.08 - 0.26 * x * g, 0.5));
      const ab = (k: number, s: 1 | -1): Vec2[] => [on(k + 0.01, s === 1 ? 0.39 : 0.61), on(k, s === 1 ? 0.46 : 0.54)];
      return { opacity, paths: [pec(1), pec(-1), abs, ab(chest - 0.16, 1), ab(chest - 0.16, -1), ab(chest - 0.27, 1), ab(chest - 0.27, -1)] };
    }
    // From the side: the front is the first side when the figure faces left.
    const toFront = (k: number): number => (facing === -1 ? 0.5 - k : 0.5 + k);
    const pec = Array.from({ length: 4 }, (_, j): Vec2 => {
      const x = j / 3;
      return on(chest - 0.05 * Math.sin(Math.PI * x) + 0.05 * (1 - x), toFront(0.08 + 0.4 * x * g));
    });
    return { opacity, paths: [pec] };
  };
  return {
    stations: LIMB_STATIONS,
    arm: (points, flesh) => limb(points, armHalves(flesh), armSpec, build.arm.width),
    leg: (points, flesh) => limb(points, legHalves(flesh), legSpec, build.leg.width),
    torso,
    shoulder: (flesh, side) => sweptPoint(torso(flesh), TORSO_STATIONS, station, across[side]),
    shoulders: { station, across },
    wrist: (flesh) => {
      const hw = armHalves(flesh);
      return hw.a[LIMB_STATIONS - 1]! + hw.b[LIMB_STATIONS - 1]!;
    },
    lines,
    swept: (ids) => [
      { node: ids.arm.l, stations: LIMB_STATIONS, widths: (f) => widths(armHalves(f)) },
      { node: ids.arm.r, stations: LIMB_STATIONS, widths: (f) => widths(armHalves(f)) },
      { node: ids.leg.l, stations: LIMB_STATIONS, widths: (f) => widths(legHalves(f)) },
      { node: ids.leg.r, stations: LIMB_STATIONS, widths: (f) => widths(legHalves(f)) },
      { node: ids.chest, stations: TORSO_STATIONS, widths: (f) => widths(torsoHalves(f)) },
    ],
  };
}
