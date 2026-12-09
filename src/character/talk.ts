// A mouth that talks: its opening follows the loudness of a voice, a few numbers a second that a scene reads from the
// voice's own track (envelopeOf makes them from a WAV; the engine reads no file of its own). The loudness is taken at
// every frame, gated below a floor so that breath and room noise leave the mouth shut, smoothed over a few frames,
// and thinned so that the mouth never opens and shuts faster than an eye can follow: two turns of its opening are
// at least MIN_TURN frames apart, and a turn of less than MIN_SWING is no turn. Each syllable (an opening between two
// closings) takes one of a few open forms, never the same twice running, and the forms change where the mouth is
// most nearly shut. The area of the opening is in step with the loudness, whatever the form.

import type { Vec2 } from '../core/math.ts';
import { Rng } from '../core/rng.ts';
import { FPS } from '../core/time.ts';
import { drive, IntentError, type Key } from '../motion/intents.ts';
import type { Face, Mouth } from './face.ts';
import { formArea, mixForms, MOUTH_FORMS, MOUTH_SHAPES, mouthParts, withArea, type MouthForm, type MouthShape } from './mouth.ts';

/** A loudness envelope: `rate` values a second, each 0 (silence) to 1 (the loudest). */
export interface Envelope {
  readonly rate: number;
  readonly samples: readonly number[];
}

/** The open forms a talking mouth takes, one per syllable, in units of a head of radius 100. */
export const TALK_FORMS: Readonly<Record<'ah' | 'oh' | 'ee', MouthForm>> = {
  ah: { w: 19, lift: 0, up: 6, down: 19, full: 0.8, teeth: 0.2, lower: 0, tongue: 0.3 },
  oh: { w: 12, lift: 0, up: 12, down: 15, full: 1, teeth: 0, lower: 0, tongue: 0.2 },
  ee: { w: 22, lift: 1, up: 5, down: 11, full: 0.55, teeth: 0.32, lower: 0.25, tongue: 0 },
};

/** The area of the opening at the loudest, in units of a head of radius 100: every open form is brought to it. */
export const TALK_AREA = 800;
/** The fewest frames between two turns of the opening (shut to open, open to shut): about seven a second at most. */
export const MIN_TURN = 5;
/** The loudness at and below which the mouth is shut (talk's floor when none is given). */
export const TALK_FLOOR = 0.12;

/** The spread of the smoothing, in frames. */
const SMOOTH = 2.0;
/** Frames over which the voice fades in at the start of a talk and out at its end, past the reach of the smoothing. */
const EDGE = 4;
/** Frames on each side of a closing over which one syllable's form turns into the next's. */
const BLEND = 3;

/** The envelope at the moment t (seconds), averaged over a frame round it. */
function loudnessAt(env: Envelope, t: number): number {
  const n = env.samples.length;
  const at = (x: number): number => {
    const i = Math.min(Math.max(x * env.rate, 0), n - 1);
    const lo = Math.floor(i);
    const hi = Math.min(lo + 1, n - 1);
    return env.samples[lo]! + (env.samples[hi]! - env.samples[lo]!) * (i - lo);
  };
  // An envelope finer than the frames is averaged over the frame, not picked at one point of it.
  if (env.rate <= FPS) return at(t);
  let sum = 0;
  for (let k = 0; k < 8; k++) sum += at(t + ((k + 0.5) / 8 - 0.5) / FPS);
  return sum / 8;
}

/** A Gaussian smoothing of a series, `sigma` samples wide, its ends held. */
function smoothSeries(x: readonly number[], sigma: number): number[] {
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((a, b) => a + b, 0);
  return x.map((_, i) => {
    let s = 0;
    for (let k = -reach; k <= reach; k++) s += weights[k + reach]! * x[Math.min(Math.max(i + k, 0), x.length - 1)]!;
    return s / total;
  });
}

const smoothStep = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** A change smaller than this is no change of the way a series runs. */
const STILL = 1e-6;

/** The turns of a series: the last frame before each change of its way, from rising to falling or back, after a hold or not. */
export function turnsOf(x: readonly number[]): number[] {
  const turns: number[] = [];
  let dir = 0;
  for (let i = 1; i < x.length; i++) {
    const step = x[i]! - x[i - 1]!;
    const d = step > STILL ? 1 : step < -STILL ? -1 : 0;
    if (d === 0) continue;
    if (dir !== 0 && d !== dir) turns.push(i - 1);
    dir = d;
  }
  return turns;
}

/** Pairs of turns of a series closer than `gap` frames: [first, second] each. */
export function flickers(x: readonly number[], gap = MIN_TURN): [number, number][] {
  const turns = turnsOf(x);
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < turns.length; k++) if (turns[k + 1]! - turns[k]! < gap) out.push([turns[k]!, turns[k + 1]!]);
  return out;
}

/** Rounds of smoothing steady() gives the places that flicker before it smooths everything. */
const ROUNDS = 64;

/**
 * The series made steady: where two of its turns are closer than `gap` frames (the mouth would open and shut faster
 * than an eye can follow), it is smoothed there again, and again, until no two are; elsewhere it is left as it was.
 * `hold` is applied after every round (what must stay as it is, such as the ends). A series that keeps to it already
 * comes back as it was.
 */
export function steady(x: readonly number[], hold: (y: number[]) => number[] = (y) => y, gap = MIN_TURN): number[] {
  let y = x.slice();
  const n = y.length;
  // The reach of a smoothing round round the turns that are too close, and the frames it fades in and out over.
  const reach = 6;
  const fade = 3;
  for (let round = 0; round < ROUNDS; round++) {
    const bad = flickers(y, gap);
    if (bad.length === 0) return y;
    const smooth = smoothSeries(y, SMOOTH);
    const weight = new Array<number>(n).fill(0);
    for (const [a, b] of bad) {
      for (let i = Math.max(0, a - reach); i <= Math.min(n - 1, b + reach); i++) {
        weight[i] = Math.max(weight[i]!, smoothStep((i - (a - reach) + 1) / fade) * smoothStep((b + reach - i + 1) / fade));
      }
    }
    y = hold(y.map((v, i) => v + weight[i]! * (smooth[i]! - v)));
  }
  // What still flickers after so many rounds is smoothed as a whole, wider and wider, until it does not.
  for (let sigma = SMOOTH; flickers(y, gap).length > 0; sigma *= 1.5) y = hold(smoothSeries(y, sigma));
  return y;
}

/**
 * How far a mouth is open at each frame (0 shut, 1 the widest), from an envelope: `count` frames, evenly over `dur`
 * seconds of the envelope from `from`. Gated below `floor`, smoothed, shut in its silences and at both ends, and
 * made steady.
 */
export function openings(env: Envelope, from: number, dur: number, count: number, floor = TALK_FLOOR): number[] {
  // Shut at both ends: the voice is not heard within the reach of the smoothing of either end, and fades in after it,
  // so that the smoothed opening is exactly 0 at the ends and comes away from them gently.
  const reach = Math.ceil(SMOOTH * 3);
  const raw = Array.from({ length: count }, (_, i) => {
    const e = loudnessAt(env, from + (dur * i) / (count - 1));
    const gated = Math.min(1, Math.max(0, (e - floor) / (1 - floor)));
    return gated * smoothStep((Math.min(i, count - 1 - i) - reach) / EDGE);
  });
  // Smoothed, it is exactly 0 where the voice has been silent for a few frames; what is left of a silence is cut to 0.
  const shut = (y: number[]): number[] => y.map((v) => (v < 1e-3 ? 0 : v));
  return steady(shut(smoothSeries(raw, SMOOTH)), shut);
}

/** The forms of a mouth at each frame for a series of openings: a syllable's form between two closings, the rest when shut. */
export function talkForms(open: readonly number[], rest: MouthForm, seed: string): MouthForm[] {
  // Syllables: split at the closings, the turns from shutting to opening.
  const closings = turnsOf(open).filter((i) => open[i + 1]! > open[i]!);
  // Where the mouth shuts, the next form is there at once; where it only nearly shuts, one form turns into the next.
  const blends = (c: number): boolean => open[c]! > 0.02;
  const rng = new Rng(seed, 'talk');
  const names = Object.keys(TALK_FORMS) as (keyof typeof TALK_FORMS)[];
  const picks: MouthForm[] = [];
  let last = -1;
  for (let k = 0; k <= closings.length; k++) {
    // Any form but the last one.
    let n = rng.int(0, names.length - 1);
    if (n === last) n = (n + 1 + rng.int(0, names.length - 2)) % names.length;
    last = n;
    const f = TALK_FORMS[names[n]!];
    // The corners keep the lift they have at rest: a smile that talks still smiles.
    picks.push({ ...f, lift: f.lift + rest.lift });
  }
  const restArea = formArea(rest);
  const top = Math.max(TALK_AREA, restArea * 1.6);
  return open.map((o, i) => {
    // The syllable of this frame, and how far it has turned into the next one at a closing near it.
    let k = 0;
    while (k < closings.length && i > closings[k]!) k++;
    let f = picks[k]!;
    if (k > 0 && i - closings[k - 1]! <= BLEND && blends(closings[k - 1]!)) f = mixForms(picks[k - 1]!, f, smoothStep(0.5 + (i - closings[k - 1]!) / (2 * BLEND)));
    if (k < closings.length && closings[k]! - i <= BLEND && blends(closings[k]!)) f = mixForms(f, picks[k + 1]!, smoothStep(0.5 - (closings[k]! - i) / (2 * BLEND)));
    if (o <= 0) return rest;
    // Its area is in step with the opening, whatever the form.
    return withArea(mixForms(rest, f, o), restArea + (top - restArea) * o);
  });
}

function checkEnvelope(w: string, env: unknown): Envelope {
  if (env === null || typeof env !== 'object' || Array.isArray(env)) throw new IntentError(`${w}: envelope must be { rate, samples }: values a second, and the loudness 0..1 at each`);
  for (const key of Object.keys(env)) if (key !== 'rate' && key !== 'samples') throw new IntentError(`${w}: envelope has an unknown field "${key}" (allowed: rate, samples)`);
  const e = env as Record<string, unknown>;
  const rate = e['rate'];
  if (typeof rate !== 'number' || !(rate >= 1 && rate <= 48000)) throw new IntentError(`${w}: envelope.rate must be the values a second, 1..48000; got ${JSON.stringify(rate)}`);
  const samples = e['samples'];
  if (!Array.isArray(samples) || samples.length < 2) throw new IntentError(`${w}: envelope.samples must be a list of at least two loudness values 0..1`);
  samples.forEach((v: unknown, i) => {
    if (typeof v !== 'number' || !(v >= 0 && v <= 1)) throw new IntentError(`${w}: envelope.samples[${i}] must be a loudness 0..1; got ${JSON.stringify(v)}`);
  });
  return { rate, samples: samples as number[] };
}

/**
 * Make a mouth talk from `at` for as long as its envelope lasts (or `dur` seconds of it from `from`): it opens with
 * the loudness, takes a new form each syllable and shuts in the silences, to the `rest` form (closed). The mouth is
 * a face's (face.mouth, or the face). While it talks its outline is driven: an expression that changes it in the same
 * shot leaves the mouth out (mouth: false), and a talk's rest is the mouth's form in its silences.
 *
 *   ...talk(f.mouth, { at: 0.5, envelope: { rate: 60, samples: voice } }),
 */
export function talk(
  m: Mouth | Face,
  opts: { at: number; envelope: Envelope; from?: number; dur?: number; rest?: MouthShape | MouthForm; floor?: number },
): Key[] {
  const mouth = m !== null && typeof m === 'object' && 'mouth' in m && typeof m.mouth === 'object' ? (m as Face).mouth : (m as Mouth);
  const w = `talk("${mouth?.id}")`;
  if (mouth === null || typeof mouth !== 'object' || typeof mouth.id !== 'string' || !Array.isArray(mouth.at)) throw new IntentError(`${w}: the first argument is a face's mouth (face.mouth) or the face`);
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at, envelope }`);
  for (const key of Object.keys(opts)) if (!['at', 'envelope', 'from', 'dur', 'rest', 'floor'].includes(key)) throw new IntentError(`${w}: unknown option "${key}" (allowed: at, envelope, from, dur, rest, floor)`);
  if (typeof opts.at !== 'number' || !Number.isFinite(opts.at) || opts.at < 0) throw new IntentError(`${w}: at must be the seconds it starts, 0 or more`);
  const env = checkEnvelope(w, opts.envelope);
  const length = (env.samples.length - 1) / env.rate;
  const from = opts.from ?? 0;
  if (typeof from !== 'number' || !(from >= 0 && from < length)) throw new IntentError(`${w}: from must be seconds into the envelope, 0..${length.toFixed(3)}; got ${JSON.stringify(from)}`);
  const dur = opts.dur ?? length - from;
  if (typeof dur !== 'number' || !(dur >= 2 / FPS) || dur > length - from + 1e-9) {
    throw new IntentError(`${w}: dur must be at least two frames and no longer than the envelope has from ${from} s (${(length - from).toFixed(3)} s); got ${JSON.stringify(dur)}`);
  }
  const floor = opts.floor ?? TALK_FLOOR;
  if (typeof floor !== 'number' || !(floor >= 0 && floor <= 0.8)) throw new IntentError(`${w}: floor must be a loudness 0..0.8 at and below which the mouth is shut; got ${JSON.stringify(floor)}`);
  let rest: MouthForm;
  if (opts.rest === undefined) rest = MOUTH_FORMS.closed;
  else if (typeof opts.rest === 'string') {
    if (!MOUTH_SHAPES.includes(opts.rest)) throw new IntentError(`${w}: rest "${opts.rest}" is not one of ${MOUTH_SHAPES.join(', ')}`);
    rest = MOUTH_FORMS[opts.rest];
  } else if (opts.rest !== null && typeof opts.rest === 'object' && typeof opts.rest.w === 'number') rest = opts.rest;
  else throw new IntentError(`${w}: rest must be a named form of the mouth (${MOUTH_SHAPES.join(', ')}) or a form`);

  const count = Math.max(2, Math.round(dur * FPS) + 1);
  const forms = talkForms(openings(env, from, dur, count, floor), rest, `${mouth.seed}:${opts.at}`);
  const parts = forms.map((f) => mouthParts(mouth, f));
  const track = (id: string | null, pick: (p: (typeof parts)[number]) => Vec2[]): Key[] => (id ? [drive(id, { at: opts.at, dur, samples: { points: parts.map(pick) } })] : []);
  return [...track(mouth.id, (p) => p.mouth), ...track(mouth.teeth, (p) => p.teeth), ...track(mouth.lowerTeeth, (p) => p.lowerTeeth), ...track(mouth.tongue, (p) => p.tongue)];
}

/**
 * The loudness envelope of a sound (a decoded WAV, readWav): `rate` values a second, each the loudness of the sound
 * round its moment in decibels, `range` dB below its loudest part to it mapped to 0..1. A scene reads its voice's
 * file and gives what this returns to talk().
 */
export function envelopeOf(wav: { rate: number; channels: readonly ArrayLike<number>[] }, opts: { rate?: number; range?: number } = {}): Envelope {
  const w = 'envelopeOf()';
  if (wav === null || typeof wav !== 'object' || !(wav.rate > 0) || !Array.isArray(wav.channels) || wav.channels.length === 0) throw new IntentError(`${w}: expected a decoded sound { rate, channels }, what readWav returns`);
  const rate = opts.rate ?? FPS;
  if (typeof rate !== 'number' || !(rate >= 1 && rate <= 1000)) throw new IntentError(`${w}: rate must be values a second, 1..1000`);
  const range = opts.range ?? 40;
  if (typeof range !== 'number' || !(range >= 6 && range <= 120)) throw new IntentError(`${w}: range must be decibels, 6..120`);
  const n = wav.channels[0]!.length;
  const seconds = n / wav.rate;
  const count = Math.max(2, Math.floor(seconds * rate) + 1);
  // Each value is the loudness of a window two steps wide round its moment.
  const half = wav.rate / rate;
  const db: number[] = [];
  for (let i = 0; i < count; i++) {
    const mid = (i / rate) * wav.rate;
    const a = Math.max(0, Math.floor(mid - half));
    const b = Math.min(n, Math.ceil(mid + half));
    let sum = 0;
    for (const ch of wav.channels) for (let j = a; j < b; j++) sum += ch[j]! * ch[j]!;
    const rms = Math.sqrt(sum / Math.max(1, (b - a) * wav.channels.length));
    db.push(20 * Math.log10(Math.max(rms, 1e-9)));
  }
  const top = Math.max(...db);
  return { rate, samples: db.map((d) => Math.round(Math.min(1, Math.max(0, (d - (top - range)) / range)) * 1e4) / 1e4) };
}
