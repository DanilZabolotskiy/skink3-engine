// Line hair: a few strokes of ink that grow from the crown, the hair of a minimal character drawn as a comic draws hair
// standing on end. Each strand is a tapered line in the colour of the ink, as wide at its root as the outline, that
// swings on a spring about its root (a group's sway), so it lags a walk and sways in a breeze. It takes the state of
// the face: at rest it leans back with a soft curve, in shock it springs up and fans out past where it settles, in
// strain and anger it bristles into a zigzag and trembles, when happy it bounces, when sad or tired it droops flat.
// expression() and emote() move the strands of a figure's line hair; strandsTo() moves them by itself.

import type { SpringParams } from '../core/dynamics.ts';
import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import type { ColorRef } from '../look/palette.ts';
import { drive, IntentError, reshape, type Key } from '../motion/intents.ts';
import { group, region } from '../scene/build.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import type { View } from './body.ts';

/** The states of line hair. */
export const STRAND_STATES = ['rest', 'shock', 'strain', 'anger', 'happy', 'sad', 'tired'] as const;
export type StrandState = (typeof STRAND_STATES)[number];

/** How many strands line hair has: a few, never a single curl. */
export const HAIR_STRANDS = { least: 3, most: 6, default: 4 } as const;

/** The state of the strands each expression of a face gives; an expression not listed leaves them as they are. */
export const EXPRESSION_STRANDS: Readonly<Record<string, StrandState>> = {
  neutral: 'rest',
  happy: 'happy',
  sad: 'sad',
  angry: 'anger',
  surprised: 'shock',
  scared: 'shock',
  doubtful: 'rest',
  shouting: 'anger',
  strain: 'strain',
};

/** How long strain and anger tremble when nothing says, seconds. */
export const TREMBLE_SECONDS = 1.2;

/** The strands' width at the root, a share of the outline's: a line of the same weight, tapering to its point. */
export const STRAND_WEIGHT = 1.1;

const RAD = Math.PI / 180;
/** Degrees between the roots of two strands, round the middle of the head. */
const SPACING = 11;
/** The steps along a strand. */
const STEPS = 12;
/** Where the roots are, a share of the radius: just inside the outline, so a strand grows out of it. */
const ROOT = 0.98;

/** A strand in one state, in its own space (its root at the origin, +x straight out from the middle of the head). */
interface Pose {
  /** The direction it leaves its root in, degrees from straight out (+ clockwise). */
  readonly turn: number;
  /** How far it turns on along its length, degrees. */
  readonly curl: number;
  /** A share of its length. */
  readonly length: number;
  /** A soft S, a share of its length. */
  readonly wave?: number;
  /** A zigzag: its depth, a share of its length, and its corners. */
  readonly zig?: number;
  readonly kinks?: number;
}

/** The poses a state passes through: the shock's overshoot ('over' past it, 'under' back short of it). */
type Shape = StrandState | 'over' | 'under';

/** A strand's pose in a state: `s` the side it leans to (-1 counter-clockwise, 1 clockwise), `fan` its turn in shock, `len` its length in head radii. */
function poseOf(shape: Shape, s: number, fan: number, len: number): Pose {
  /** Degrees a line turns lying along the head just inside its outline, for a share of its length. */
  const along = (share: number): number => (len * share * 180) / (Math.PI * 0.92);
  switch (shape) {
    case 'rest':
      return { turn: 32 * s, curl: 26 * s, length: 1, wave: 0.05 };
    case 'happy':
      return { turn: 14 * s, curl: 66 * s, length: 1.04 };
    case 'shock':
      return { turn: fan, curl: 0, length: 1.18 };
    case 'over':
      // Flung past, its tip lagging.
      return { turn: fan * 1.45, curl: -0.15 * fan, length: 1.27 };
    case 'under':
      return { turn: fan * 0.8, curl: 0.08 * fan, length: 1.12 };
    case 'strain':
      return { turn: fan * 0.55 + 4 * s, curl: 0, length: 1, zig: 0.09, kinks: 4 };
    case 'anger':
      return { turn: fan * 0.75, curl: 0, length: 1.08, zig: 0.12, kinks: 6 };
    case 'sad':
      // Flat on the head along the inside of its outline, as wet hair lies, clear of the brows however long.
      return { turn: 97 * s, curl: along(1) * s, length: 1 };
    case 'tired':
      return { turn: 101 * s, curl: along(0.94) * s, length: 0.94 };
  }
}

/** The middle line of a strand of length `len` in a pose: STEPS + 1 points from its root. */
function spine(len: number, p: Pose): Vec2[] {
  const L = len * p.length;
  const base: Vec2[] = [[0, 0]];
  const dirs: number[] = [p.turn];
  for (let k = 1; k <= STEPS; k++) {
    const mid = (p.turn + (p.curl * (k - 0.5)) / STEPS) * RAD;
    const q = base[k - 1]!;
    base.push([q[0] + (L / STEPS) * Math.cos(mid), q[1] + (L / STEPS) * Math.sin(mid)]);
    dirs.push(p.turn + (p.curl * k) / STEPS);
  }
  // Off the curve along its normal: a soft S, or a zigzag with sharp corners at even steps.
  const kinks = p.kinks ?? 0;
  const off = (k: number): number => {
    const s = k / STEPS;
    let z = (p.wave ?? 0) * Math.sin(2 * Math.PI * s);
    if (kinks > 0 && p.zig) {
      const u = s * kinks;
      const j = Math.min(kinks - 1, Math.floor(u));
      const at = (i: number): number => (i === 0 ? 0 : i === kinks ? 0.6 * (i % 2 ? 1 : -1) : i % 2 ? 1 : -1);
      z += p.zig * (at(j) + (at(j + 1) - at(j)) * (u - j));
    }
    return z * L;
  };
  return base.map((q, k): Vec2 => {
    const d = dirs[k]! * RAD;
    const z = off(k);
    return [q[0] - Math.sin(d) * z, q[1] + Math.cos(d) * z];
  });
}

/**
 * The outline of a strand: as wide as `width` at its root, round there, and tapering to a point. A zigzag has fewer
 * corners on a line that is wide for its length (a small figure, whose ink is as wide as a big one's), down to two, so
 * its outline never crosses itself.
 */
export function strandOutline(len: number, width: number, pose: Pose): Vec2[] {
  const p = pose.kinks ? { ...pose, kinks: Math.max(2, Math.min(pose.kinks, Math.floor((0.9 * len * pose.length) / width))) } : pose;
  const c = spine(len, p);
  const h0 = width / 2;
  const normal = (k: number): Vec2 => {
    const a = c[Math.max(0, k - 1)]!;
    const b = c[Math.min(STEPS, k + 1)]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  };
  const half = (k: number): number => h0 * (1 - (k / STEPS) ** 3) ** 0.7;
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  for (let k = 0; k < STEPS; k++) {
    const n = normal(k);
    const h = half(k);
    left.push([c[k]![0] + n[0] * h, c[k]![1] + n[1] * h]);
    right.push([c[k]![0] - n[0] * h, c[k]![1] - n[1] * h]);
  }
  const n0 = normal(0);
  const base = Math.atan2(n0[1], n0[0]);
  const root = [3, 2, 1].map((k): Vec2 => [h0 * Math.cos(base + (Math.PI * k) / 4), h0 * Math.sin(base + (Math.PI * k) / 4)]);
  return [...left, c[STEPS]!, ...right.reverse(), ...root];
}

/** A strand's place: its root's angle round the middle (degrees), its length (head radii), its side and its fan. */
interface Strand {
  readonly a: number;
  readonly len: number;
  readonly s: number;
  readonly fan: number;
}

/**
 * Where the strands grow. From the front, a fan at the crown, those left of the parting leaning left and the rest
 * right; from a side (facing +x), a fan just behind the crown, all leaning back, clear of the brow.
 */
function layout(view: View, n: number, volume: number, parting: number, rng: Rng): Strand[] {
  const L = 0.44 * volume ** 0.7;
  const side = view !== 'front';
  const centre = side ? 250 : 270;
  return Array.from({ length: n }, (_, i): Strand => {
    const o = i - (n - 1) / 2;
    const a = centre + o * SPACING;
    const s = side ? -1 : o < (parting * n) / 2 ? -1 : 1;
    const fan = side ? 0.9 * (a - centre) + 17 : 0.9 * (a - centre);
    const len = L * (1 - (0.16 * Math.abs(o)) / Math.max(1, (n - 1) / 2)) * (1 + 0.06 * rng.range(-1, 1));
    return { a, len, s, fan };
  });
}

/** What moves a head of line hair, kept for strandsTo(), expression() and emote(). */
interface Plan {
  readonly id: string;
  readonly lines: readonly string[];
  readonly quivers: readonly string[];
  readonly shapes: Readonly<Record<Shape, readonly (readonly Vec2[])[]>>;
  /** The states given so far: lasting (an expression, strandsTo) or for a while (a mark). */
  readonly states: { at: number; state: StrandState; lasting: boolean }[];
  /** When the strands tremble or bounce: one at a time. */
  readonly busy: [number, number][];
}

const PLANS = new WeakMap<object, Plan>();
/** The line hair mounted on the head beside a face's node. */
const FACES = new WeakMap<object, object>();

/** A head of line hair: what hairOf() mounts as its front. */
export interface LineHair {
  readonly front: GroupNode;
  readonly locks: readonly string[];
  /** Tie the plan to the Hair made of it, and to the face nodes mounted beside it. */
  readonly bind: (hair: object, face: readonly SceneNode[]) => void;
}

/** Line hair for a head of radius r: `weight` the strands' width at the root, in the head's units. */
export function lineHair(o: {
  id: string;
  r: number;
  view: View;
  color: ColorRef;
  strands: number;
  volume: number;
  parting: number;
  weight: number;
  spring: SpringParams;
  wind: number;
  seed: number;
}): LineHair {
  const rng = new Rng(o.seed, 'hair:lines');
  const mirror = o.view === 'left';
  const strands = layout(mirror ? 'right' : o.view, o.strands, o.volume, o.parting, rng.stream('layout'));
  const springs = rng.stream('springs');
  const width = Math.min(o.weight, 0.16 * o.r);
  const shapeOf = (st: Strand, shape: Shape): Vec2[] => {
    const pts = strandOutline(st.len * o.r, width, poseOf(shape, st.s, st.fan, st.len));
    // Seen from the left: the right view mirrored, its own space mirrored with its root's angle.
    return mirror ? pts.map((q): Vec2 => [q[0], -q[1]]) : pts;
  };
  const shapes = {} as Record<Shape, Vec2[][]>;
  for (const shape of [...STRAND_STATES, 'over', 'under'] as const) shapes[shape] = strands.map((st) => shapeOf(st, shape));
  const mid = `${o.id}-front`;
  const ids = strands.map((_, i) => `${mid}-${i + 1}`);
  const children = strands.map((st, i): GroupNode => {
    const a = mirror ? 180 - st.a : st.a;
    const f = o.spring.f * Math.min(1.4, (0.6 / st.len) ** 0.4) * (1 + 0.08 * springs.range(-1, 1));
    const spring = { f: Math.round(f * 1000) / 1000, z: o.spring.z, r: o.spring.r };
    const lid = ids[i]!;
    return group({
      id: lid,
      at: [ROOT * o.r * Math.cos(a * RAD), ROOT * o.r * Math.sin(a * RAD)],
      rotation: a,
      sway: { tip: [st.len * o.r, 0], spring, ...(o.wind > 0 ? { breeze: o.wind } : {}) },
      children: [group({ id: `${lid}-quiver`, children: [region({ id: `${lid}-line`, points: shapes.rest[i]!, smooth: 0.7, fill: o.color, lit: false })] })],
    });
  });
  // Out of the figure's silhouette: lines of ink with no outline of their own.
  const front = group({ id: mid, ink: false, children });
  const plan: Plan = { id: o.id, lines: ids.map((l) => `${l}-line`), quivers: ids.map((l) => `${l}-quiver`), shapes, states: [], busy: [] };
  return {
    front,
    locks: ids,
    bind: (hair, face) => {
      PLANS.set(hair, plan);
      for (const n of face) FACES.set(n, hair);
    },
  };
}

const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Seconds each state takes to reach its shape. */
const REACH: Readonly<Record<Exclude<StrandState, 'shock'>, number>> = { rest: 0.45, happy: 0.25, strain: 0.18, anger: 0.14, sad: 0.6, tired: 0.9 };

/** The rotation of a strand's quiver at t seconds of `dur`: a tremble (strain, anger) or a bounce (happy), ending still. */
function quiver(state: StrandState, i: number, dur: number): ((t: number) => number) | null {
  const end = (t: number): number => 1 - smooth((t - (dur - 0.22)) / 0.22);
  const phase = 1.7 * i;
  if (state === 'strain' || state === 'anger') {
    const [amp, f] = state === 'anger' ? [6.5, 12] : [5, 9];
    return (t) => amp * smooth(t / 0.1) * end(t) * (0.7 * Math.sin(2 * Math.PI * f * t + phase) + 0.3 * Math.sin(2 * Math.PI * f * 1.43 * t + 2 * phase));
  }
  if (state === 'happy') return (t) => 9 * Math.exp(-t / 0.3) * Math.sin(2 * Math.PI * 3 * t + 0.25 * phase) * smooth(t / 0.04) * end(t);
  return null;
}

/** The keys that bring the strands of a plan to a state at a moment; `dur` how long strain and anger tremble. */
function moveStrands(plan: Plan, state: StrandState, at: number, dur: number): Key[] {
  const keys: Key[] = [];
  plan.lines.forEach((line, i) => {
    if (state === 'shock') {
      // Up past where it stands, back a little short, and there: a spring.
      keys.push(reshape(line, { at, dur: 0.1, points: plan.shapes.over[i]! }));
      keys.push(reshape(line, { at: at + 0.1, dur: 0.14, points: plan.shapes.under[i]! }));
      keys.push(reshape(line, { at: at + 0.24, dur: 0.2, points: plan.shapes.shock[i]! }));
    } else keys.push(reshape(line, { at, dur: REACH[state], points: plan.shapes[state][i]! }));
  });
  const long = state === 'happy' ? 0.9 : dur;
  if (quiver(state, 0, long)) {
    // One tremble or bounce at a time: a new one waits for one that runs, and stops before one that comes.
    let from = at;
    let to = at + long;
    for (const [s, e] of plan.busy) if (s <= from + 1e-9 && e > from) from = e;
    for (const [s] of plan.busy) if (s > from && s < to) to = s;
    if (to - from >= 0.3) {
      plan.busy.push([from, to]);
      plan.quivers.forEach((id, i) => {
        const q = quiver(state, i, to - from)!;
        keys.push(drive(id, { at: from, dur: to - from, by: (t) => ({ rotation: q(t) }) }));
      });
    }
  }
  return keys;
}

const TREMBLES = new Set<StrandState>(['strain', 'anger']);

function checkMove(w: string, state: unknown, opts: { at: number; dur?: number }): number {
  if (!STRAND_STATES.includes(state as StrandState)) throw new IntentError(`${w}: the state is one of ${STRAND_STATES.join(', ')}`);
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at, dur? }`);
  for (const key of Object.keys(opts)) if (key !== 'at' && key !== 'dur') throw new IntentError(`${w}: unknown option "${key}" (allowed: at, dur)`);
  if (typeof opts.at !== 'number' || !Number.isFinite(opts.at)) throw new IntentError(`${w}: at must be a number of seconds`);
  if (opts.dur === undefined) return TREMBLE_SECONDS;
  if (!TREMBLES.has(state as StrandState)) throw new IntentError(`${w}: dur is how long strain and anger tremble; ${String(state)} does not`);
  if (typeof opts.dur !== 'number' || !(opts.dur >= 0.3 && opts.dur <= 600)) throw new IntentError(`${w}: dur must be a number of seconds in 0.3..600, got ${JSON.stringify(opts.dur)}`);
  return opts.dur;
}

/**
 * Move line hair (hair style 'lines') to a state at a moment, until the next: 'rest' (leaning back, softly curved),
 * 'shock' (up and fanned out, springing past and settling), 'strain' and 'anger' (a zigzag that trembles, for `dur`
 * seconds, default 1.2), 'happy' (perked up, with a bounce), 'sad' and 'tired' (drooping flat). `of` is a figure
 * with line hair, or the hair hair() made. A face mounted on that figure moves them too, by its expressions and marks.
 *
 *   ...strandsTo(hero, 'shock', { at: 2.4 }),
 */
export function strandsTo(of: { readonly hair: object | null } | object, state: StrandState, opts: { at: number; dur?: number }): Key[] {
  const hair = of !== null && typeof of === 'object' && 'hair' in of ? (of as { hair: object | null }).hair : of;
  const id = hair !== null && typeof hair === 'object' && 'id' in hair ? String((hair as { id: unknown }).id) : '?';
  const w = `strandsTo("${id}", "${String(state)}")`;
  const plan = hair !== null && typeof hair === 'object' ? PLANS.get(hair) : undefined;
  if (!plan) {
    const style = hair !== null && typeof hair === 'object' && 'style' in hair ? `'${String((hair as { style: unknown }).style)}' hair` : 'no hair';
    throw new IntentError(`${w}: it moves line hair (hair style 'lines'), a figure's or what hair() made; this has ${style}`);
  }
  const dur = checkMove(w, state, opts);
  plan.states.push({ at: opts.at, state, lasting: true });
  return moveStrands(plan, state, opts.at, dur);
}

/** The keys that bring the line hair mounted beside a face to the state of an expression; none without line hair or a state. */
export function faceStrands(faceNode: object, expression: string, at: number): Key[] {
  const hair = FACES.get(faceNode);
  const plan = hair && PLANS.get(hair);
  const state = Object.hasOwn(EXPRESSION_STRANDS, expression) ? EXPRESSION_STRANDS[expression] : undefined;
  if (!plan || !state) return [];
  plan.states.push({ at, state, lasting: true });
  return moveStrands(plan, state, at, TREMBLE_SECONDS);
}

/**
 * For a mark of a feeling: the keys that bring the line hair beside a face to a state for `dur` seconds, and back to
 * the state the expressions given before it left them in; null when the face has no line hair. Nothing when they are
 * in that state already; no way back when an expression given before it changes them in that time.
 */
export function markStrands(faceNode: object, state: StrandState, at: number, dur: number): Key[] | null {
  const hair = FACES.get(faceNode);
  const plan = hair && PLANS.get(hair);
  if (!plan) return null;
  const lasting = plan.states.filter((e) => e.lasting);
  const before = lasting.filter((e) => e.at <= at + 1e-9).reduce<{ at: number; state: StrandState } | null>((p, e) => (p === null || e.at >= p.at ? e : p), null);
  const back = before?.state ?? 'rest';
  if (back === state) return [];
  plan.states.push({ at, state, lasting: false });
  const keys = moveStrands(plan, state, at, dur);
  if (!lasting.some((e) => e.at > at + 1e-9 && e.at <= at + dur + 1e-9)) keys.push(...moveStrands(plan, back, at + dur, TREMBLE_SECONDS));
  return keys;
}
