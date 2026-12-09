// The lids and the look of a face's toon eyes: what an expression sets them to, a blink, and where the irises look.
// A toon eye is regions (toon.ts), so each of these is a swap of their outlines, as a drawn eye is a new drawing on the
// frame it changes. A blink is a few drawings over six frames, the eye shut on three, and then the eye as it was, so a
// blink must know what the eye was: a face keeps a plan of the eyes its expressions give it, and a blink reads it. The
// expressions of a face are therefore given before its blinks, as its talks are given after them.

import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { FPS } from '../core/time.ts';
import { blink as blinkEye, IntentError, moveTo, type Key } from '../motion/intents.ts';
import { swap } from '../motion/swap.ts';
import type { Face } from './face.ts';
import { EYE_PARTS, eyeParts, type EyeState } from './toon.ts';

/** What a face's eyes have been given: each switch of an expression (its moment and the state of each eye), each blink. */
export interface EyePlan {
  readonly first: readonly [EyeState, EyeState];
  readonly changes: { at: number; states: readonly [EyeState, EyeState] }[];
  /** The frames each blink draws, its first to the frame the eye is back. */
  readonly blinks: { from: number; to: number }[];
}

const plans = new WeakMap<object, EyePlan>();

/** Start the plan of a face's eyes, in the states of its first expression. */
export function planEyes(f: object, first: readonly [EyeState, EyeState]): void {
  plans.set(f, { first, changes: [], blinks: [] });
}

export function eyePlan(f: object): EyePlan | undefined {
  return plans.get(f);
}

/** The frame a moment falls on: the first frame at or after it. */
export const frameOf = (at: number): number => Math.ceil(at * FPS - 1e-6);

/** The states of a face's eyes at a frame, by its plan. */
export function statesAt(plan: EyePlan, frame: number): readonly [EyeState, EyeState] {
  let states = plan.first;
  let when = -Infinity;
  for (const c of plan.changes) {
    const f = frameOf(c.at);
    if (f <= frame && f >= when) {
      states = c.states;
      when = f;
    }
  }
  return states;
}

/** The swaps that draw a face's toon eyes in two states at a moment. */
export function eyeSwaps(f: Face, states: readonly [EyeState, EyeState], at: number, only?: readonly string[]): Key[] {
  const t = f.toon;
  if (!t) return [];
  const keys: Key[] = [];
  for (const side of [0, 1] as const) {
    const pts = eyeParts(t.design, states[side], t.k, side, t.light);
    for (const part of EYE_PARTS) {
      const id = t.parts[side][part];
      const p = pts[part];
      if (id === undefined || p === null || (only && !only.includes(part))) continue;
      keys.push(swap(id, { at, points: p }));
    }
  }
  return keys;
}

/** The share of its opening an eye has on each frame of a blink, from its first frame; on the next frame it is as it was. */
export const BLINK_SHARES = [0.5, 0, 0, 0, 0.4, 0.75] as const;

/** The parts a blink draws anew: the iris and its glints are cut by the white and need not change. */
const LID_PARTS = ['rim', 'white', 'lid', 'lash', 'lower'] as const;

/** How long a face waits between blinks of its own, seconds, by default. */
export const BLINK_EVERY: readonly [number, number] = [3, 6];

function check(w: string, f: Face): void {
  if (f === null || typeof f !== 'object' || typeof f.id !== 'string' || !f.eyeIds) throw new IntentError(`${w}: the first argument is a face, what face() returns, or the id of an eye`);
}

/** One blink of a face's toon eyes from the frame f0, by its plan, recorded in it. */
function blinkAt(w: string, f: Face, plan: EyePlan, f0: number): Key[] {
  const last = f0 + BLINK_SHARES.length;
  const switching = plan.changes.find((c) => frameOf(c.at) > f0 && frameOf(c.at) <= last);
  if (switching) throw new IntentError(`${w}: the face's expression switches its eyes at ${switching.at} s, inside the blink (frames ${f0} to ${last}); blink before it or after it`);
  const over = plan.blinks.find((b) => b.from <= last && f0 <= b.to);
  if (over) throw new IntentError(`${w}: it runs over another blink of the face (frames ${over.from} to ${over.to})`);
  const keys: Key[] = [];
  BLINK_SHARES.forEach((share, i) => {
    const states = statesAt(plan, f0 + i).map((s) => ({ ...s, open: s.open * share })) as unknown as [EyeState, EyeState];
    keys.push(...eyeSwaps(f, states, (f0 + i) / FPS, LID_PARTS));
  });
  keys.push(...eyeSwaps(f, statesAt(plan, last), last / FPS, LID_PARTS));
  plan.blinks.push({ from: f0, to: last });
  return keys;
}

/**
 * A blink. Of the id of an engine `eye`: as the engine's blink(). Of a face: both its eyes. Toon eyes shut over two
 * frames, stay shut three and open over two, in the lids of the expression they have: give a face's expressions before
 * its blinks. With `from` and `to` instead of `at`, the face blinks now and then between them, every 3 to 6 seconds
 * (`every`), on a schedule seeded by its id, leaving out a blink that would fall on a switch of its expression.
 *
 *   ...blink(f, { at: 2.2 }),
 *   ...blink(f, { from: 0, to: 12 }),
 */
export function blink(target: string, opts: { at: number; sound?: string | false }): Key;
export function blink(target: Face, opts: { at: number } | { from: number; to: number; every?: readonly [number, number] }): Key[];
export function blink(target: string | Face, opts: Record<string, unknown>): Key | Key[] {
  if (typeof target === 'string') return blinkEye(target, opts as { at: number; sound?: string | false });
  const w = `blink("${(target as Face | null)?.id}")`;
  check(w, target);
  const f = target;
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at } or { from, to }`);
  const series = opts['from'] !== undefined || opts['to'] !== undefined;
  const allowed = series ? ['from', 'to', 'every'] : ['at'];
  for (const key of Object.keys(opts)) if (!allowed.includes(key)) throw new IntentError(`${w}: unknown option "${key}" (allowed: ${series ? 'from, to, every' : 'at'}; a series takes from and to, one blink at)`);
  const time = (name: string): number => {
    const v = opts[name];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new IntentError(`${w}: ${name} must be a number of seconds`);
    return v;
  };
  if (!f.toon) {
    // Engine eyes blink by themselves; one blink more is the engine's.
    if (series) throw new IntentError(`${w}: a face of ${f.eyes} eyes blinks by itself now and then (its option blink); give one blink with { at }`);
    return f.eyeIds.map((id) => blinkEye(id, { at: time('at') }));
  }
  const plan = eyePlan(f);
  if (!plan) throw new IntentError(`${w}: the face has no plan of its eyes; make it with face()`);
  if (!series) return blinkAt(w, f, plan, frameOf(time('at')));
  const from = time('from');
  const to = time('to');
  if (to <= from) throw new IntentError(`${w}: to (${to}) must be after from (${from})`);
  let every = BLINK_EVERY;
  if (opts['every'] !== undefined) {
    const e = opts['every'];
    if (!Array.isArray(e) || e.length !== 2 || !e.every((v) => typeof v === 'number' && Number.isFinite(v)) || e[0] < 0.5 || e[1] < e[0] || e[1] > 60) {
      throw new IntentError(`${w}: every is [least, most] seconds between blinks, 0.5 to 60, least first; got ${JSON.stringify(e)}`);
    }
    every = [e[0], e[1]];
  }
  const rng = new Rng(f.mouth.seed, `blink:${from}`);
  const keys: Key[] = [];
  // The first blink comes within the first wait, so that a short shot blinks too.
  let t = from + rng.range(0.4, every[0]);
  while (t < to) {
    const f0 = frameOf(t);
    const last = f0 + BLINK_SHARES.length;
    const clear = !plan.changes.some((c) => frameOf(c.at) > f0 - 6 && frameOf(c.at) <= last + 6) && !plan.blinks.some((b) => b.from <= last + 6 && f0 - 6 <= b.to);
    if (clear && last / FPS <= to) keys.push(...blinkAt(w, f, plan, f0));
    t += rng.range(every[0], every[1]);
  }
  return keys;
}

/** How long a look takes by default, seconds: the eyes dart. */
export const LOOK_SECONDS = 0.12;

/**
 * Turn the irises of a face's toon eyes to look one way: `to` is [x, y] on the face, each -1 to 1 and at most 1 long, 1
 * as far as the design lets an iris go; [0, 0] straight ahead. The look lasts until the next.
 *
 *   look(f, { at: 1.5, to: [1, 0.2] }),        // right, a little down
 */
export function look(f: Face, opts: { at: number; to: Vec2; dur?: number }): Key[] {
  const w = `look("${(f as Face | null)?.id}")`;
  check(w, f);
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at, to }`);
  for (const key of Object.keys(opts)) if (!['at', 'to', 'dur'].includes(key)) throw new IntentError(`${w}: unknown option "${key}" (allowed: at, to, dur)`);
  const t = f.toon;
  if (!t) throw new IntentError(`${w}: a face of ${f.eyes} eyes looks at a node with its option lookAt; look() turns toon eyes`);
  const to = opts.to;
  if (!Array.isArray(to) || to.length !== 2 || !to.every((v) => typeof v === 'number' && Number.isFinite(v))) throw new IntentError(`${w}: to must be [x, y]`);
  if (Math.hypot(to[0], to[1]) > 1 + 1e-9) throw new IntentError(`${w}: to is ${Math.hypot(to[0], to[1]).toFixed(2)} long; at most 1, as far as the iris goes`);
  const reach = t.design.travel * t.design.w * t.design.size * t.k;
  const dur = opts.dur ?? LOOK_SECONDS;
  return [0, 1].map((side) => moveTo(t.parts[side as 0 | 1].iris!, { at: opts.at, to: [to[0] * reach, to[1] * reach * 0.7], dur, anticipation: 0, overshoot: 0 }));
}
