// A stylised fire: flat tongues of flame in three nested layers (the outer flame, a middle one and a core), whose
// tips flicker, lean and curl, with small licks that break off the top and fly up. It is made of what the engine
// already draws: three regions whose outlines a drive key runs, and an emitter of licks, in one group. So it is
// plain data, frame n of it is a pure function of the shot, and the reviews judge it as they judge any outline.

import type { Vec2 } from '../core/math.ts';
import { Noise } from '../core/noise.ts';
import { FPS } from '../core/time.ts';
import type { ColorRef } from '../look/palette.ts';
import { drive, type DriveKey } from '../motion/intents.ts';
import { checkKeys, emitter, fail, group, num, region, vec } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';

/** What `fire()` gives: the nodes to list in a layer (its licks, then its flames), and the keys that make it burn. */
export interface Fire {
  /** The licks (an emitter is listed in a layer itself) and the group of the flames, in the order they are drawn. */
  readonly nodes: readonly SceneNode[];
  /** The group of the flames: place, scale, fade or pop it by its id, the id of the fire. */
  readonly node: GroupNode;
  readonly timeline: readonly DriveKey[];
}

/** Points along the top of each flame, and along its round foot. */
const TOP = 64;
const FOOT = 14;

/** The three flames, outer to core: their width and height as shares of the fire's. */
const LAYERS: readonly { readonly w: number; readonly h: number }[] = [
  { w: 1, h: 1 },
  { w: 0.7, h: 0.68 },
  { w: 0.42, h: 0.4 },
];

export interface FireOptions {
  id: string;
  /** Outer flame, middle flame, core: palette references, the outer the darkest as a rule. */
  colors: readonly [ColorRef, ColorRef, ColorRef];
  /** Seconds it burns, from `from`. */
  dur: number;
  /** The middle of its base, in the layer or its parent; default [0, 0]. */
  at?: Vec2;
  /** Seconds of the shot it starts burning at; default 0. Before then it stands as it is at its start. */
  from?: number;
  /** Units across its base; default 160. */
  width?: number;
  /** Units from its base to its tallest tip; default 260. */
  height?: number;
  /** Tongues of flame across it, 2 to 9; default 5. */
  tongues?: number;
  /** How fast it flickers: changes of its tongues a second, 0.5 to 6; default 2.4. */
  flicker?: number;
  /** 0..1: the halo of the flames; default 0.6. */
  glow?: number;
  /** Licks of flame that break off its tips and fly up, a second; 0: none; default 5. */
  licks?: number;
  /** Seed of its flicker; default 1. */
  seed?: number;
}

/**
 * A fire: a group of three nested flames, an emitter of licks that rides on it, and the keys that make it burn for
 * `dur` seconds from `from`. Spread `nodes` into a layer and `timeline` into the shot's timeline. The group (the id
 * of the fire) can be placed, scaled, faded and popped as any group; the flames are flat (`lit: false`) and glow.
 */
export function fire(o: FireOptions): Fire {
  const where = `fire("${o?.id}")`;
  checkKeys(where, o, ['id', 'colors', 'dur', 'at', 'from', 'width', 'height', 'tongues', 'flicker', 'glow', 'licks', 'seed']);
  if (typeof o.id !== 'string' || o.id.length === 0) fail(where, 'id must be a name');
  if (!Array.isArray(o.colors) || o.colors.length !== 3) fail(where, 'colors must be [outer, middle, core]: three palette references');
  const dur = num(where, 'dur', o.dur, 1 / FPS, 3600);
  const from = o.from === undefined ? 0 : num(where, 'from', o.from, 0, 3600);
  const width = o.width === undefined ? 160 : num(where, 'width', o.width, 4, 4000);
  const height = o.height === undefined ? 260 : num(where, 'height', o.height, 4, 4000);
  const tongues = o.tongues === undefined ? 5 : num(where, 'tongues', o.tongues, 2, 9);
  if (!Number.isInteger(tongues)) fail(where, `tongues must be a whole number, got ${tongues}`);
  const flicker = o.flicker === undefined ? 2.4 : num(where, 'flicker', o.flicker, 0.5, 6);
  const glow = o.glow === undefined ? 0.6 : num(where, 'glow', o.glow, 0, 1);
  const licks = o.licks === undefined ? 5 : num(where, 'licks', o.licks, 0, 60);
  const seed = o.seed === undefined ? 1 : num(where, 'seed', o.seed, 0, 2 ** 31);
  const at = o.at === undefined ? ([0, 0] as Vec2) : vec(where, 'at', o.at);
  const outline = flameOutline(width, height, tongues, flicker, seed);
  const flames = LAYERS.map((_, k) =>
    region({ id: `${o.id}.flame${k}`, fill: o.colors[k]!, points: outline(k, 0), smooth: 0.6, lit: false, glow: k === 1 ? 0 : glow }),
  );
  // The licks ride on the flames and are drawn behind them: they come out of them.
  const behind = licks > 0
      ? [
          emitter({
            id: `${o.id}.licks`, attach: o.id, at: [0, -height * 0.55], area: [width * 0.6, height * 0.25], rate: licks, from, until: from + dur,
            colors: [o.colors[0], o.colors[1]], shape: 'leaf', orient: true, size: [width * 0.05, width * 0.1], life: [0.3, 0.5],
            direction: -90, spread: 30, speed: [height * 0.7, height * 1.2], drag: 1.4, sizing: 'spark', glow,
          }),
        ]
      : [];
  const timeline = LAYERS.map((_, k) => drive(`${o.id}.flame${k}`, { at: from, dur, by: (t) => ({ points: outline(k, t) }) }));
  const node = group({ id: o.id, at, children: flames });
  return { nodes: [...behind, node], node, timeline };
}

/**
 * The outline of the flames of one fire: `(layer, seconds)` gives the points of a flame, the top from its left foot
 * to its right one and then its round foot back, around the middle of its base at [0, 0], y up negative.
 */
function flameOutline(width: number, height: number, tongues: number, flicker: number, seed: number): (layer: number, t: number) => Vec2[] {
  const noise = new Noise(seed, 'fire');
  // Where each tongue stands across the fire, -1..1, a little off an even spacing, and how wide its foot is.
  const centres = Array.from({ length: tongues }, (_, j) => -0.72 + (1.44 * j) / (tongues - 1) + 0.12 * noise.n1(j * 3.7 + 0.5));
  const reach = 2.1 / (tongues - 1);
  return (layer, t) => {
    const { w, h } = LAYERS[layer]!;
    const halfW = (width / 2) * w;
    const tall = height * h;
    const foot = halfW * 0.42;
    // Each tongue: its height (the middle ones the tallest) and its lean now. A tongue of an inner flame follows the
    // one around it, a little behind, so the flames flicker together and do not cross.
    const tips = centres.map((c, j) => {
      const s = t * flicker - layer * 0.08;
      const n = 0.5 + 0.5 * noise.n2(s, j * 7.31 + 0.17);
      const quick = noise.n2(s * 2.3 + 11.1, j * 3.17);
      return { c, height: tall * (1 - 0.45 * c * c) * (0.4 + 0.6 * n + 0.08 * quick), lean: noise.n2(s * 0.7 + 40.3, j * 5.9) + 0.5 * c };
    });
    const pts: Vec2[] = [];
    for (let i = 0; i < TOP; i++) {
      const u = -1 + (2 * i) / (TOP - 1);
      // The body: a low dome over the whole foot.
      let y = tall * 0.34 * Math.pow(Math.max(0, 1 - u * u), 0.6);
      let lean = 0;
      let weights = 0;
      for (const tip of tips) {
        const d = Math.abs(u - tip.c) / reach;
        // A tongue: sharp at its tip, its sides curving in toward it.
        if (d < 1) y = Math.max(y, tip.height * Math.pow(1 - d, 1.3));
        const wgt = Math.exp(-d * d * 2);
        lean += tip.lean * wgt;
        weights += wgt;
      }
      lean /= weights;
      // The higher a point, the nearer the middle it is drawn in (the fire narrows as it rises) and the farther its
      // lean takes it: the tips curl, the foot stays.
      const k = y / tall;
      pts.push([u * halfW * (1 - 0.3 * k) + lean * halfW * 0.45 * k * k, -y]);
    }
    for (let i = 1; i < FOOT; i++) {
      const a = Math.PI * (i / FOOT);
      pts.push([halfW * Math.cos(a), foot * Math.sin(a)]);
    }
    return pts;
  };
}
