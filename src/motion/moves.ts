// Moves of the camera of a perspective layer, as a camera crew makes them: a dolly in or out, an orbit round a point,
// a crane up or down and a truck to the side. Each is written as the keys of perspectiveTo that make it: a move alone
// that one key makes exactly is one key, and moves that overlap, or that one key cannot make (an orbit round another
// point than the aim, a crane that keeps its aim), are made of short keys of the camera at its place at each step.
// The camera they give at each moment is the camera the engine draws, through the same track.

import { DEG, type Vec3 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { perspectiveOf } from '../scene/build.ts';
import { buildPerspTrack, eyeOf, perspAt, type PerspChange, type PerspSpec } from '../scene/space.ts';
import { DEFAULT_RAMP, profileRamps, rampProgress, type MoveProfile } from './curves.ts';
import { IntentError, perspectiveTo, type PerspectiveToKey } from './intents.ts';

type Profile = Exclude<MoveProfile, 'settle'>;

/** A move of the camera of a perspective layer, as dolly(), orbit(), crane() and truck() make it. */
export type CameraMove =
  | { readonly kind: 'dolly'; readonly at: number; readonly dur: number; readonly by?: number; readonly to?: number; readonly profile: Profile; readonly ramp: number }
  | { readonly kind: 'orbit'; readonly at: number; readonly dur: number; readonly by: number; readonly around?: Vec3; readonly profile: Profile; readonly ramp: number }
  | { readonly kind: 'crane'; readonly at: number; readonly dur: number; readonly by: number; readonly keep: boolean; readonly profile: Profile; readonly ramp: number }
  | { readonly kind: 'truck'; readonly at: number; readonly dur: number; readonly by: number; readonly profile: Profile; readonly ramp: number };

/** The defaults of the moves: a slow move over a setup of 2.5 to 4 s, easing in and out; a dolly pushes in by 15 % of its distance. */
export const CAMERA_MOVE_DEFAULTS = { dur: 3, profile: 'ease', ramp: DEFAULT_RAMP, push: 0.15, keep: true } as const;

/** The length of the short keys a move is made of, where one key cannot make it: four frames, longer than the shortest key a camera takes. */
const STEP = 4 / FPS;

function fail(where: string, what: string): never {
  throw new IntentError(`${where}: ${what}`);
}

function only(where: string, o: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) fail(where, `the argument is an options object, e.g. { at: 0 }`);
  for (const key of Object.keys(o)) if (!allowed.includes(key)) fail(where, `unknown option "${key}" (allowed: ${allowed.join(', ')})`);
  return o as Record<string, unknown>;
}

function num(where: string, name: string, v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(where, `${name} must be a number in ${min}..${max}, got ${JSON.stringify(v)}`);
  return v;
}

function timing(where: string, o: Record<string, unknown>): { at: number; dur: number; profile: Profile; ramp: number } {
  const profile = o.profile === undefined ? CAMERA_MOVE_DEFAULTS.profile : o.profile;
  if (profile !== 'ease' && profile !== 'in' && profile !== 'out' && profile !== 'steady') fail(where, `profile must be 'ease', 'in', 'out' or 'steady', got ${JSON.stringify(o.profile)}`);
  if (o.ramp !== undefined && profile === 'steady') fail(where, 'ramp applies to the profiles ease, in and out');
  return {
    at: num(where, 'at', o.at, -600, 3600),
    dur: num(where, 'dur', o.dur ?? CAMERA_MOVE_DEFAULTS.dur, 0.1, 600),
    profile,
    ramp: num(where, 'ramp', o.ramp ?? CAMERA_MOVE_DEFAULTS.ramp, 0.02, 0.5),
  };
}

/**
 * Dolly the camera toward its aim (`by`, units; negative backs away) or to a distance from it (`to`). The lens stays,
 * so what is near grows faster than what is far: the depth of the set shows. Left out, both: a push in by 15 % of the
 * distance. Default 3 s, eased.
 */
export function dolly(o: { at: number; dur?: number; by?: number; to?: number; profile?: Profile; ramp?: number }): CameraMove {
  const w = 'dolly';
  const r = only(w, o, ['at', 'dur', 'by', 'to', 'profile', 'ramp']);
  if (r.by !== undefined && r.to !== undefined) fail(w, 'give by (units toward the aim) or to (the distance), not both');
  return {
    kind: 'dolly',
    ...timing(w, r),
    ...(r.by === undefined ? {} : { by: num(w, 'by', r.by, -1e6, 1e6) }),
    ...(r.to === undefined ? {} : { to: num(w, 'to', r.to, 1, 1e6) }),
  };
}

/**
 * Orbit the camera round a point on the vertical through it, by `by` degrees, to the left as the viewer sees it
 * (negative: to the right), still looking where it looked. `around` [x, y, z]: left out, the aim of the camera at the
 * start of the move. Things at different depths slide past each other. Default 3 s, eased.
 */
export function orbit(o: { at: number; by: number; dur?: number; around?: Vec3; profile?: Profile; ramp?: number }): CameraMove {
  const w = 'orbit';
  const r = only(w, o, ['at', 'dur', 'by', 'around', 'profile', 'ramp']);
  let around: Vec3 | undefined;
  if (r.around !== undefined) {
    const a = r.around;
    if (!Array.isArray(a) || a.length !== 3) fail(w, `around must be [x, y, z], got ${JSON.stringify(a)}`);
    around = [num(w, 'around[0]', a[0], -1e6, 1e6), num(w, 'around[1]', a[1], -1e6, 1e6), num(w, 'around[2]', a[2], -1e6, 1e6)];
  }
  return { kind: 'orbit', ...timing(w, r), by: num(w, 'by', r.by, -360, 360), ...(around ? { around } : {}) };
}

/**
 * Crane the camera up by `by` units (negative: down). With `keep` (the default) it keeps its aim and looks down on it
 * more as it rises; `keep: false` raises the aim with it, a pedestal. Default 3 s, eased.
 */
export function crane(o: { at: number; by: number; dur?: number; keep?: boolean; profile?: Profile; ramp?: number }): CameraMove {
  const w = 'crane';
  const r = only(w, o, ['at', 'dur', 'by', 'keep', 'profile', 'ramp']);
  if (r.keep !== undefined && typeof r.keep !== 'boolean') fail(w, `keep must be true or false, got ${JSON.stringify(r.keep)}`);
  return { kind: 'crane', ...timing(w, r), by: num(w, 'by', r.by, -1e6, 1e6), keep: r.keep === undefined ? CAMERA_MOVE_DEFAULTS.keep : (r.keep as boolean) };
}

/** Truck the camera to its right by `by` units (negative: to its left), its aim with it, level. Default 3 s, eased. */
export function truck(o: { at: number; by: number; dur?: number; profile?: Profile; ramp?: number }): CameraMove {
  const w = 'truck';
  const r = only(w, o, ['at', 'dur', 'by', 'profile', 'ramp']);
  return { kind: 'truck', ...timing(w, r), by: num(w, 'by', r.by, -1e6, 1e6) };
}

/** The moves of a layer's camera as keys, and the camera they give at each moment. */
export interface CameraMoves {
  /** The keys of perspectiveTo that make the moves: put them among the shot's keys. */
  readonly keys: readonly PerspectiveToKey[];
  /** The camera of the layer at a moment, as the engine draws it. */
  at(t: number): PerspSpec;
  /** Seconds: when the last move ends. */
  readonly end: number;
}

/** A move made definite: what it changes, from the camera it starts from. */
interface Resolved {
  readonly move: CameraMove;
  /** The camera after the move has run a share p of its way, from the camera c. */
  apply(c: PerspSpec, p: number): PerspSpec;
  /** One key of perspectiveTo makes it exactly, alone: what it changes. */
  readonly exact: Omit<PerspChange, 'at' | 'dur' | 'profile' | 'ramp'> | null;
}

const rotateY = (v: Vec3, a: number): Vec3 => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];

function resolve(m: CameraMove, c: PerspSpec): Resolved {
  switch (m.kind) {
    case 'dolly': {
      const to = m.to ?? c.distance - (m.by ?? c.distance * CAMERA_MOVE_DEFAULTS.push);
      if (!(to >= 1)) fail('dolly', `the camera would come within 1 unit of its aim, or pass it (distance ${c.distance.toFixed(1)}, by ${m.by})`);
      const ratio = to / c.distance;
      return { move: m, apply: (s, p) => ({ ...s, distance: s.distance * ratio ** p }), exact: { distance: to } };
    }
    case 'orbit': {
      const around = m.around ?? c.aim;
      const same = Math.hypot(around[0] - c.aim[0], around[2] - c.aim[2]) < 1e-9;
      return {
        move: m,
        apply: (s, p) => {
          const a = m.by * p * DEG;
          const r = rotateY([s.aim[0] - around[0], s.aim[1] - around[1], s.aim[2] - around[2]], a);
          return { ...s, aim: [around[0] + r[0], around[1] + r[1], around[2] + r[2]], turn: s.turn + m.by * p };
        },
        exact: same ? { turn: c.turn + m.by } : null,
      };
    }
    case 'crane': {
      if (!m.keep) return { move: m, apply: (s, p) => ({ ...s, aim: [s.aim[0], s.aim[1] - m.by * p, s.aim[2]] }), exact: { aim: [c.aim[0], c.aim[1] - m.by, c.aim[2]] } };
      return {
        move: m,
        apply: (s, p) => {
          const pos = eyeOf(s).pos;
          const d: Vec3 = [s.aim[0] - pos[0], s.aim[1] - (pos[1] - m.by * p), s.aim[2] - pos[2]];
          const distance = Math.hypot(d[0], d[1], d[2]);
          if (!(distance >= 1)) fail('crane', 'the camera would pass through its aim');
          const tilt = Math.asin(Math.max(-1, Math.min(1, d[1] / distance))) / DEG;
          if (Math.abs(tilt) > 89) fail('crane', `the camera would look straight ${tilt > 0 ? 'down' : 'up'} on its aim (tilt ${tilt.toFixed(1)}°)`);
          return { ...s, distance, tilt };
        },
        exact: null,
      };
    }
    case 'truck': {
      const right: Vec3 = [Math.cos(c.turn * DEG), 0, -Math.sin(c.turn * DEG)];
      const shift = (s: PerspSpec, k: number): PerspSpec => ({ ...s, aim: [s.aim[0] + right[0] * k, s.aim[1], s.aim[2] + right[2] * k] });
      return { move: m, apply: (s, p) => shift(s, m.by * p), exact: { aim: shift(c, m.by).aim } };
    }
  }
}

/**
 * The keys that move the camera of a perspective layer, for the moves dolly(), orbit(), crane() and truck():
 *
 *   const moves = perspectiveMoves('set', SET, [dolly({ at: 0 }), orbit({ at: 3, by: 15 }), crane({ at: 6, dur: 2, by: 120 })]);
 *   // keys: [...moves.keys]; moves.at(4.5) is the camera of the layer then.
 *
 * `start` is the layer's `perspective`, as given to layer(). A move starts from the camera that the moves before it
 * leave; moves that overlap add up. The layer's other keys of perspectiveTo, if any, are not counted.
 */
export function perspectiveMoves(layerId: string, start: unknown, moves: readonly CameraMove[]): CameraMoves {
  const w = `perspectiveMoves("${String(layerId)}")`;
  if (typeof layerId !== 'string' || layerId.length === 0) fail('perspectiveMoves', 'the first argument is the id of the perspective layer');
  const base = perspectiveOf(w, start);
  if (!Array.isArray(moves)) fail(w, 'the third argument is a list of moves: dolly(), orbit(), crane(), truck()');
  for (const m of moves) {
    if (!m || typeof m !== 'object' || !['dolly', 'orbit', 'crane', 'truck'].includes((m as { kind?: unknown }).kind as string)) fail(w, `a move is made by dolly(), orbit(), crane() or truck(), got ${JSON.stringify(m)}`);
  }
  const sorted = moves.map((m, i) => ({ m, i })).sort((p, q) => p.m.at - q.m.at || p.i - q.i).map((x) => x.m);

  // Each move resolved from the camera the moves before it leave at its start.
  const resolved: Resolved[] = [];
  const ideal = (t: number): PerspSpec => {
    let s: PerspSpec = { ...base };
    for (const r of resolved) {
      if (t <= r.move.at) continue;
      const [a, b] = profileRamps(r.move.profile, r.move.ramp);
      s = r.apply(s, rampProgress(Math.min(1, (t - r.move.at) / r.move.dur), a, b));
    }
    return s;
  };
  for (const m of sorted) resolved.push(resolve(m, ideal(m.at)));

  // Moves that overlap run together; a run of one exact move is its key, any other run is short keys along it.
  const keys: PerspectiveToKey[] = [];
  let i = 0;
  while (i < resolved.length) {
    let j = i + 1;
    let end = resolved[i]!.move.at + resolved[i]!.move.dur;
    while (j < resolved.length && resolved[j]!.move.at < end - 1e-9) {
      end = Math.max(end, resolved[j]!.move.at + resolved[j]!.move.dur);
      j++;
    }
    const run = resolved.slice(i, j);
    const one = run[0]!;
    if (run.length === 1 && one.exact) {
      keys.push(perspectiveTo(layerId, { at: one.move.at, dur: one.move.dur, ...one.exact, profile: one.move.profile, ...(one.move.profile === 'steady' ? {} : { ramp: one.move.ramp }) }));
    } else {
      const from = one.move.at;
      const steps = Math.max(1, Math.floor((end - from) / STEP + 1e-9));
      for (let k = 0; k < steps; k++) {
        const t0 = from + ((end - from) * k) / steps;
        const t1 = k === steps - 1 ? end : from + ((end - from) * (k + 1)) / steps;
        const s = ideal(t1);
        keys.push(perspectiveTo(layerId, { at: t0, dur: t1 - t0, aim: s.aim as Vec3, distance: s.distance, tilt: s.tilt, turn: s.turn, profile: 'steady' }));
      }
    }
    i = j;
  }

  const track = buildPerspTrack(base, keys.map(({ kind: _kind, target: _target, layer: _layer, ...change }) => change));
  const end = resolved.reduce((e, r) => Math.max(e, r.move.at + r.move.dur), 0);
  return { keys, at: (t: number) => perspAt(track, t), end };
}
