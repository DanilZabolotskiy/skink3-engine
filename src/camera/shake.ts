// A shake of the camera, or of chosen layers: the picture trembles about its
// place on an impact, a rumble or a blast, and dies away. It is a closed-form
// function of time with a fixed seed, so the same shot gives the same pixels,
// and it is an offset on screen laid over whatever the camera does, so the
// motion review judges the camera's own motion without it.

import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { IntentError } from '../motion/intents.ts';

/** The highest frequency of a shake, in Hz. Faster, its steps from frame to frame turn so far that it flickers instead of shaking. */
export const SHAKE_MAX_FREQ = 12;
/** The largest offset of a shake on screen, in units of the stage (px at 1080p). */
export const SHAKE_MAX_AMP = 120;
/** The largest weight of a layer in a shake. */
export const SHAKE_MAX_WEIGHT = 4;
/** How long a shake takes to die out at its end, in seconds at most: it ends at rest, never with a step. */
export const SHAKE_TAIL = 0.25;

/**
 * A shake of the camera at a moment. It has no node: it is a key of the
 * timeline that the camera reads.
 */
export interface ShakeKey {
  readonly kind: 'shake';
  /** A shake has no node. */
  readonly target: null;
  readonly at: number;
  readonly dur: number;
  /** The largest offset of the picture at the shake's start, in units of the stage (px at 1080p), along each axis. */
  readonly amp: number;
  /** How many times a second it trembles, in Hz. */
  readonly freq: number;
  /** How fast it dies away: its size falls by a factor of e every 1 / decay seconds. 0: it holds its size to its tail. */
  readonly decay: number;
  readonly seed: number;
  /**
   * The share of the shake each named layer takes, by layer id: 0 holds a layer still, 1 shakes it by `amp`, more
   * shakes it harder. A layer left out takes 1, and a layer fixed to the frame (parallax 0) takes 0.
   */
  readonly layers?: Readonly<Record<string, number>>;
  readonly sound?: undefined;
}

/** A shake as the camera reads it: the key's numbers, the shape of its tremor, and the weight of every layer by index. */
export interface ShakeSeg {
  readonly at: number;
  readonly dur: number;
  readonly amp: number;
  readonly freq: number;
  readonly decay: number;
  /** Two sines along each axis: their frequencies as ratios of `freq`, their shares of `amp` and their signs. */
  readonly x: readonly [number, number, number, number];
  readonly y: readonly [number, number, number, number];
  readonly weights: readonly number[];
}

const MIN_T = -600;
const MAX_T = 3600;

function fail(what: string): never {
  throw new IntentError(`shake: ${what}`);
}

function number(name: string, value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${name} must be a number in ${min}..${max}, got ${JSON.stringify(value)}`);
  return value;
}

/**
 * Shake the picture at a moment: the camera trembles about its place by up
 * to `amp` units of the stage (px at 1080p) on each axis, `freq` times a
 * second, dying away at `decay` per second, and comes to rest by the end of
 * `dur`. Every layer that moves with the camera shakes by `amp` on screen; a
 * layer fixed to the frame (parallax 0: titles) stays still. `layers` gives
 * chosen layers a weight of their own: `{ ground: 1.6, sky: 0.3, ui: 0 }`.
 * The tremor is a function of time with a fixed seed: the same key gives the
 * same pixels. Shakes that overlap add up.
 *
 *   shake({ at: 2.1, amp: 18 })                                   // an impact: 0.6 s, 8 Hz, dying fast
 *   shake({ at: 4, amp: 5, dur: 3, freq: 6, decay: 0 })          // a rumble that holds, then dies out
 *   shake({ at: 6, amp: 12, layers: { ground: 1.5, far: 0.25 } }) // the ground jolts, the distance barely
 */
export function shake(opts: { at: number; amp: number; dur?: number; freq?: number; decay?: number; seed?: number; layers?: Record<string, number> }): ShakeKey {
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) fail('the argument is an options object, e.g. { at: 2, amp: 18 }');
  const allowed = ['at', 'amp', 'dur', 'freq', 'decay', 'seed', 'layers'];
  for (const key of Object.keys(opts)) if (!allowed.includes(key)) fail(`unknown option "${key}" (allowed: ${allowed.join(', ')})`);
  if (opts.amp === undefined) fail('amp is how far the picture shakes, in units of the stage (px at 1080p), e.g. 18');
  const seed = opts.seed ?? 1;
  if (!Number.isInteger(seed) || seed < 0 || seed > 2 ** 31) fail(`seed must be a whole number in 0..${2 ** 31}, got ${JSON.stringify(seed)}`);
  let layers: Record<string, number> | undefined;
  if (opts.layers !== undefined) {
    if (opts.layers === null || typeof opts.layers !== 'object' || Array.isArray(opts.layers)) fail('layers gives layer ids their weights, e.g. { ground: 1.5, sky: 0.3 }');
    layers = {};
    for (const [id, weight] of Object.entries(opts.layers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      layers[id] = number(`layers.${id}`, weight, 0, SHAKE_MAX_WEIGHT);
    }
    if (Object.keys(layers).length === 0) fail('layers is empty; leave it out to shake every layer that moves with the camera');
  }
  return {
    kind: 'shake',
    target: null,
    at: number('at', opts.at, MIN_T, MAX_T),
    // A shake of no time is a jump: it takes two frames at least, and its tail.
    dur: number('dur', opts.dur ?? 0.6, 0.1, 600),
    amp: number('amp', opts.amp, 0.5, SHAKE_MAX_AMP),
    freq: number('freq', opts.freq ?? 8, 1, SHAKE_MAX_FREQ),
    decay: number('decay', opts.decay ?? 5, 0, 60),
    seed,
    ...(layers ? { layers } : {}),
  };
}

export class ShakeError extends Error {}

/**
 * The shakes of a shot as the camera reads them. `layers` are the layers of
 * the shot in order, with their parallax: the weight of a layer is the one
 * the key gives it, else 1, or 0 for a layer fixed to the frame.
 */
export function buildShakes(keys: readonly ShakeKey[], layers: readonly { readonly id: string; readonly parallax: number }[]): ShakeSeg[] {
  const ids = layers.map((l) => l.id);
  return keys
    .slice()
    .sort((a, b) => a.at - b.at)
    .map((k) => {
      for (const id of Object.keys(k.layers ?? {})) {
        if (!ids.includes(id)) throw new ShakeError(`shake at ${k.at} s names the layer "${id}", which does not exist (layers: ${ids.join(', ')})`);
      }
      // The shape of the tremor: two sines along each axis, at frequencies that never meet, from the key's seed.
      const rng = new Rng(k.seed, 'shake');
      const sign = (): number => (rng.next() < 0.5 ? -1 : 1);
      const x: [number, number, number, number] = [1, rng.range(1.31, 1.47), sign(), rng.range(0.25, 0.35)];
      const y: [number, number, number, number] = [rng.range(0.83, 0.94), rng.range(1.18, 1.27), sign(), rng.range(0.25, 0.35)];
      const weights = layers.map((l) => k.layers?.[l.id] ?? (l.parallax > 0 ? 1 : 0));
      return { at: k.at, dur: k.dur, amp: k.amp, freq: k.freq, decay: k.decay, x, y, weights };
    });
}

/**
 * The size of a shake at `u` seconds after its start, as a share of its amp:
 * it dies away at its rate and, over its last tail, smoothly down to rest.
 */
export function shakeEnvelope(seg: Pick<ShakeSeg, 'dur' | 'decay'>, u: number): number {
  if (u < 0 || u > seg.dur) return 0;
  const tail = Math.min(SHAKE_TAIL, seg.dur / 3);
  const fall = Math.exp(-seg.decay * u);
  const left = seg.dur - u;
  return left >= tail ? fall : fall * 0.5 * (1 - Math.cos((Math.PI * left) / tail));
}

/** One axis of the tremor: two sines that both start at 0, so the picture starts from its place, with a jolt, as on an impact. */
function tremor(shape: readonly [number, number, number, number], freq: number, u: number): number {
  const [r1, r2, sign, share] = shape;
  const w = 2 * Math.PI * freq * u;
  return sign * ((1 - share) * Math.sin(w * r1) + share * Math.sin(w * r2));
}

/** The offset on screen, in units of the stage, of one shake at time t, before the weight of a layer. */
export function shakeAt(seg: ShakeSeg, t: number): Vec2 {
  const u = t - seg.at;
  const size = seg.amp * shakeEnvelope(seg, u);
  if (size === 0) return [0, 0];
  return [size * tremor(seg.x, seg.freq, u), size * tremor(seg.y, seg.freq, u)];
}

/** The offset on screen of every layer at time t, by layer index: what the shakes under way add up to. Null when none is. */
export function shakeOffsets(shakes: readonly ShakeSeg[], layers: number, t: number): Vec2[] | null {
  let out: Vec2[] | null = null;
  for (const seg of shakes) {
    if (t < seg.at || t > seg.at + seg.dur) continue;
    const [dx, dy] = shakeAt(seg, t);
    out ??= Array.from({ length: layers }, (): Vec2 => [0, 0]);
    for (let i = 0; i < layers; i++) {
      const w = seg.weights[i] ?? 0;
      out[i] = [out[i]![0] + w * dx, out[i]![1] + w * dy];
    }
  }
  return out;
}

/** The frames a shake moves the picture on in a shot: from the first frame after its start to the last before its end. */
export function shakeFrames(seg: Pick<ShakeSeg, 'at' | 'dur'>, fps: number, frames: number): { from: number; to: number } | null {
  const from = Math.max(0, Math.floor(seg.at * fps) + 1);
  const to = Math.min(frames - 1, Math.ceil((seg.at + seg.dur) * fps) - 1);
  return from <= to ? { from, to } : null;
}
