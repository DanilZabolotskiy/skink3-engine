// A crowd: rows of seeded people of varied types, heights, builds, skins, clothes and hair, that wait as people do
// (idle: they breathe, shift their weight, blink, and now and then clap or wave). The rows behind are smaller, higher
// and drawn first, and far people take less detail.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import type { Key } from '../motion/intents.ts';
import { checkKeys, fail, group, num, vec } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import { VIEWS, type View } from './body.ts';
import { HAIR_STYLES, type HairStyle } from './hair.ts';
import type { Ink } from './limb.ts';
import type { PersonFace } from './person-head.ts';
import { BOTTOMS, idle, person, TOPS, type Bottom, type Person, type Top } from './person.ts';
import { BODY_TYPES, type BodyType } from './physique.ts';
import type { ArmPose, PoseSpec } from './poses.ts';

export interface CrowdOptions {
  id: string;
  /** How many people, 1 to 200. */
  count: number;
  /** The seed of who stands where and how they look (1). */
  seed?: number;
  /** The ground under the middle of the front row, and how wide each row is, in units of the layer. */
  at?: Vec2;
  width: number;
  /** How many rows (1); each row behind stands `rowGap` units higher (a fifth of the front row's height) and `shrink` times smaller (0.9). */
  rows?: number;
  rowGap?: number;
  shrink?: number;
  /** The scale of the people of the front row (1). */
  scale?: number;
  /** How they are seen (front). */
  view?: View;
  /** The types of body to draw from (all of them). */
  types?: readonly BodyType[];
  /** The colours to draw skins, clothes, shoes (the clothes') and hair from; the last of the hair colours is old people's. */
  skins: readonly ColorRef[];
  clothes: readonly ColorRef[];
  shoes?: readonly ColorRef[];
  hairs: readonly ColorRef[];
  face: PersonFace;
  ink?: Ink;
  lit?: boolean;
  /** Which rows are far, with less detail: from this row back (1: all but the front row); true: all, false: none. */
  far?: boolean | number;
}

/** A crowd: its group (list it in a layer), its people front row first, and the keys that make them wait. */
export interface Crowd {
  readonly id: string;
  readonly node: GroupNode;
  readonly people: readonly Person[];
  /** Every person idles from `from` to `to`, each on its own seed; claps and waves are on average per person. */
  idle(o: { from: number; to: number; claps?: number; waves?: number; sway?: number }): Key[];
}

/** A seeded generator for the looks of a crowd. */
function rng(seed: number): () => number {
  let s = (Math.floor(seed * 2246822519) ^ 0x85ebca6b) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOP_KINDS: readonly Top[] = ['tshirt', 'tshirt', 'tank', 'jacket'];

/**
 * A person's own way of standing at ease, from a random source: the leg it stands on, how far its pelvis shifts over
 * it and how far the other foot rests out, the tilt of its torso and its head, where its hands hang; now and then a
 * hand on the hip.
 */
function restPose(next: () => number, view: View): PoseSpec {
  const side = next() < 0.5 ? 1 : -1;
  const between = (a: number, b: number): number => a + (b - a) * next();
  const head = between(-7, 7);
  if (view === 'front') {
    const shift = between(0.012, 0.04);
    const free = between(0.05, 0.13);
    const stand = between(-0.01, 0.02);
    const akimbo = next() < 0.14 ? (next() < 0.5 ? 'l' : 'r') : null;
    const arm = (s: 'l' | 'r'): ArmPose => (s === akimbo ? { hand: [0, 0.6], mitten: 'fist', bend: -1, turn: 30 } : { hand: [between(0.02, 0.12), between(0.95, 0.975)] });
    const arms = { armL: arm('l'), armR: arm('r') };
    const hips: Vec2 = [shift * side, 0.006];
    // The weight on the right leg for side 1, the left one for -1.
    return {
      hips,
      lean: between(0.8, 2.6) * side,
      head,
      ...arms,
      legL: { foot: [side === 1 ? free : stand, 0] },
      legR: { foot: [side === 1 ? stand : free, 0] },
    };
  }
  const forward = between(0.05, 0.15);
  return {
    hips: [between(-0.025, 0.005), 0.012],
    lean: between(-0.5, 2.5),
    head: between(-2, 7),
    armL: { hand: [between(0, 0.06), between(0.94, 0.965)] },
    armR: { hand: [between(0.04, 0.14), between(0.925, 0.96)] },
    legL: { foot: [side === 1 ? between(-0.05, 0) : forward, 0] },
    legR: { foot: [side === 1 ? forward : between(-0.05, 0), 0] },
  };
}

/** A crowd of seeded people, in rows. */
export function crowd(o: CrowdOptions): Crowd {
  const where = `crowd("${o?.id}")`;
  checkKeys(where, o, ['id', 'count', 'seed', 'at', 'width', 'rows', 'rowGap', 'shrink', 'scale', 'view', 'types', 'skins', 'clothes', 'shoes', 'hairs', 'face', 'ink', 'lit', 'far']);
  if (typeof o.id !== 'string' || o.id.length === 0) fail(where, 'id must be a non-empty string');
  const count = Math.round(num(where, 'count', o.count, 1, 200));
  const seed = num(where, 'seed', o.seed ?? 1, -1e9, 1e9);
  const width = num(where, 'width', o.width, 1, 1e5);
  const rows = Math.round(num(where, 'rows', o.rows ?? 1, 1, 12));
  const scale = num(where, 'scale', o.scale ?? 1, 0.01, 100);
  const shrink = num(where, 'shrink', o.shrink ?? 0.9, 0.3, 1);
  const rowGap = num(where, 'rowGap', o.rowGap ?? 0.2 * 640 * scale, 0, 1e5);
  const view = o.view ?? 'front';
  if (!VIEWS.includes(view)) fail(where, `view must be one of ${VIEWS.join(', ')}, got ${JSON.stringify(view)}`);
  const types = o.types ?? BODY_TYPES;
  if (!Array.isArray(types) || types.length === 0 || types.some((t) => !BODY_TYPES.includes(t))) fail(where, `types must list some of ${BODY_TYPES.join(', ')}`);
  for (const k of ['skins', 'clothes', 'hairs'] as const) {
    if (!Array.isArray(o[k]) || o[k].length === 0) fail(where, `${k} must list at least one colour`);
  }
  const shoes = o.shoes ?? o.clothes;
  const farFrom = o.far === true ? 0 : o.far === false ? Infinity : num(where, 'far', o.far ?? 1, 0, 12);
  const next = rng(seed);
  // The poses from a source of their own, so that the people look as they would without them.
  const nextPose = rng(seed * 7919 + 13);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length) % list.length]!;
  const perRow = Math.ceil(count / rows);
  const people: Person[] = [];
  const rowNodes: SceneNode[][] = [];
  let made = 0;
  for (let r = 0; r < rows && made < count; r++) {
    const n = Math.min(perRow, count - made);
    const k = scale * shrink ** r;
    const step = width / n;
    const nodes: SceneNode[] = [];
    for (let i = 0; i < n; i++, made++) {
      const type = pick(types);
      const x = -width / 2 + step * (i + 0.5) + (r % 2 === 1 ? step / 2 : 0) * (i === n - 1 ? -1 : 1) + (next() - 0.5) * 0.4 * step;
      const bottom: Bottom = type === 'woman' && next() < 0.5 ? 'skirt' : pick(BOTTOMS.filter((b) => b !== 'skirt'));
      const topKind: Top = type === 'athletic' && next() < 0.4 ? 'tank' : pick(TOP_KINDS.filter((t) => TOPS.includes(t)));
      const bald = (type === 'elderly' || type === 'heavy' || type === 'athletic') && next() < 0.25;
      const style: HairStyle = type === 'woman' ? pick<HairStyle>(['bob', 'ponytail', 'bun', 'swept']) : type === 'elderly' && next() < 0.5 ? 'bun' : pick<HairStyle>(HAIR_STYLES.filter((s) => s !== 'bun' && s !== 'ponytail' && s !== 'lines'));
      const hairColor = type === 'elderly' ? o.hairs[o.hairs.length - 1]! : pick(o.hairs);
      const beard = (type === 'athletic' || type === 'heavy' || type === 'elderly') && next() < 0.25;
      const p = person({
        id: `${o.id}-${made + 1}`,
        type,
        view,
        at: [x, -rowGap * r],
        scale: k,
        height: 0.92 + 0.16 * next(),
        muscle: Math.min(1.5, Math.max(0, (type === 'athletic' ? 0.9 : type === 'runner' ? 0.5 : 0.1) + 0.3 * (next() - 0.5))),
        fat: Math.min(1.5, Math.max(0, (type === 'heavy' ? 1 : type === 'athletic' ? 0.15 : 0.15) + 0.3 * (next() - 0.5))),
        skin: pick(o.skins),
        top: { kind: topKind, color: pick(o.clothes) },
        bottom: { kind: bottom, color: pick(o.clothes) },
        shoes: pick(shoes),
        hair: bald ? null : { style, color: hairColor, volume: 0.8 + 0.4 * next(), seed: Math.floor(next() * 1000) },
        ...(beard && !bald ? { beard: pick(o.hairs) } : {}),
        face: o.face,
        ...(o.ink === undefined ? {} : { ink: o.ink }),
        ...(o.lit === undefined ? {} : { lit: o.lit }),
        far: r >= farFrom,
        pose: restPose(nextPose, view),
      });
      people.push(p);
      nodes.push(p.node);
    }
    rowNodes.push(nodes);
  }
  // The rows behind are drawn first.
  const node = group({ id: o.id, ...(o.at === undefined ? {} : { at: vec(where, 'at', o.at) }), children: rowNodes.slice().reverse().flat() });
  return {
    id: o.id,
    node,
    people,
    idle: (w) => {
      checkKeys(`${where}.idle`, w, ['from', 'to', 'claps', 'waves', 'sway']);
      return people.flatMap((p, i) => idle(p, { from: w.from, to: w.to, seed: seed * 1000 + i + 1, claps: w.claps ?? 0, waves: w.waves ?? 0, sway: w.sway ?? 0.5 }));
    },
  };
}
