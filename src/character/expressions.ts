// Expressions: named sets of brows, eyes and a mouth that a face switches between at once, as a drawn character
// changes its face from one drawing to the next. A switch takes no time: on the first frame at or after its moment
// the brows and the mouth have their new outlines (swaps, which the motion review takes as drawings that change and
// not as jumps), and the lids and the size of the eyes are there a few frames later.

import type { Vec2 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { IntentError, openTo, scaleTo, type Key } from '../motion/intents.ts';
import { swap } from '../motion/swap.ts';
import { checkKeys, fail, num } from '../scene/build.ts';
import type { EyeKind, Face } from './face.ts';
import { MOUTH_FORMS, MOUTH_SHAPES, mouthParts, mouthPlan, type MouthForm, type MouthPlace, type MouthShape } from './mouth.ts';

/** A form of a brow, in units of a head of radius 100. */
export interface BrowForm {
  /** How far it is raised above its rest (below 0: lowered). */
  readonly lift: number;
  /** Degrees it is turned about its middle: above 0 its inner end comes down (a frown), below 0 it goes up (a worry). */
  readonly tilt: number;
  /** How far its middle bows up above its ends (below 0: down). */
  readonly arch: number;
}

/** A named set: the brows (one form for both, mirrored, or [left, right]), the lids of the eyes, their size, the mouth. */
export interface ExpressionSpec {
  readonly brows: BrowForm | readonly [BrowForm, BrowForm];
  /** How far the lids are open, 0.1..1, for both eyes or [left, right] (1). */
  readonly eyes?: number | readonly [number, number];
  /** The size of the eyes, a factor (1): above 1 eyes wide with surprise. */
  readonly wide?: number;
  /** A named form of the mouth, or a form of its own. */
  readonly mouth: MouthShape | MouthForm;
}

const brow = (lift: number, tilt: number, arch: number): BrowForm => ({ lift, tilt, arch });

/** The expressions every face knows. A face may add more, or change these, with its option `expressions`. */
export const EXPRESSIONS: Readonly<Record<string, ExpressionSpec>> = {
  neutral: { brows: brow(0, 0, 3), mouth: 'closed' },
  happy: { brows: brow(5, -6, 7), eyes: 0.85, mouth: 'smile' },
  sad: { brows: brow(2, -20, 2), eyes: 0.75, mouth: 'frown' },
  angry: { brows: brow(-5, 24, -1), eyes: 0.72, mouth: 'grimace' },
  surprised: { brows: brow(12, -4, 9), wide: 1.18, mouth: 'O' },
  scared: { brows: brow(9, -22, 3), wide: 1.1, mouth: 'wide' },
  doubtful: { brows: [brow(-3, 10, 0), brow(10, -8, 8)], eyes: [0.7, 1], mouth: 'small' },
  shouting: { brows: brow(-3, 30, -2), eyes: 0.85, mouth: 'shout' },
};

/** Points along each edge of a brow: its outline has twice as many. */
export const BROW_POINTS = 8;

/** The size of a brow, in units of a head of radius 100, by the kind of the eyes under it: its length and its width. */
export const BROW_SIZE: Readonly<Record<EyeKind, { length: number; width: number }>> = {
  round: { length: 34, width: 7.5 },
  dot: { length: 30, width: 7 },
  big: { length: 40, width: 7.5 },
};

/**
 * The outline of a brow of the form f, `scale` units to a unit of the form, around the middle `at` it has at rest;
 * side -1 the left brow, 1 the right (its mirror). Clockwise on the stage, 2 * BROW_POINTS points.
 */
export function browOutline(f: BrowForm, side: -1 | 1, length: number, width: number, scale: number, at: Vec2): Vec2[] {
  // The left brow runs from its outer end (left) to its inner end (right).
  const tilt = (f.tilt * Math.PI) / 180;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  const upper: Vec2[] = [];
  const lower: Vec2[] = [];
  for (let i = 0; i < BROW_POINTS; i++) {
    const u = i / (BROW_POINTS - 1);
    const x = (u - 0.5) * length;
    const y = -f.arch * Math.sin(Math.PI * u);
    // Thicker toward the inner end than at the outer one.
    const half = (width / 2) * (0.5 + 0.5 * Math.pow(Math.sin(Math.PI * (0.15 + 0.8 * u)), 0.7));
    // The upper normal of the line, whose slope is -arch * pi * cos(pi u) / length.
    const dy = (-f.arch * Math.PI * Math.cos(Math.PI * u)) / length;
    const n = Math.hypot(1, dy);
    for (const [list, k] of [[upper, 1], [lower, -1]] as const) {
      const px = x + (dy / n) * half * k;
      const py = y - (1 / n) * half * k;
      // Turned about its middle (a tilt above 0 brings the inner end down), then raised.
      list.push([at[0] + (px * c - py * s) * scale, at[1] + (px * s + py * c - f.lift) * scale]);
    }
  }
  // Clockwise on the stage: the upper edge from left to right, then the lower edge back.
  const left = [...upper, ...lower.reverse()];
  if (side === -1) return left;
  // The right brow is the mirror of a left one; mirrored, its points run the other way round, so they are turned back.
  return left.map(([x, y]) => [2 * at[0] - x, y] as Vec2).reverse();
}

/** The forms of the two brows of an expression: [left, right]. */
export function browForms(spec: ExpressionSpec): readonly [BrowForm, BrowForm] {
  return Array.isArray(spec.brows) ? (spec.brows as readonly [BrowForm, BrowForm]) : [spec.brows as BrowForm, spec.brows as BrowForm];
}

/** The points of the two brows of a face for an expression. */
export function browPoints(f: Pick<Face, 'r' | 'eyes' | 'browAt'>, spec: ExpressionSpec): readonly [Vec2[], Vec2[]] {
  const size = BROW_SIZE[f.eyes];
  const [l, r] = browForms(spec);
  const k = f.r / 100;
  return [browOutline(l, -1, size.length, size.width, k, f.browAt[0]), browOutline(r, 1, size.length, size.width, k, f.browAt[1])];
}

/** The form of the mouth of an expression. */
export function mouthFormOf(spec: ExpressionSpec): MouthForm {
  return typeof spec.mouth === 'string' ? MOUTH_FORMS[spec.mouth] : spec.mouth;
}

function browSpec(where: string, value: unknown): BrowForm {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(where, 'a brow is { lift, tilt, arch }');
  checkKeys(where, value, ['lift', 'tilt', 'arch']);
  const b = value as Record<string, unknown>;
  return { lift: num(where, 'lift', b['lift'], -30, 30), tilt: num(where, 'tilt', b['tilt'], -60, 60), arch: num(where, 'arch', b['arch'], -20, 20) };
}

/** A form of a mouth as a scene gives it, checked. */
export function mouthFormSpec(where: string, value: unknown): MouthForm {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(where, `mouth must be one of ${MOUTH_SHAPES.join(', ')} or a form { w, lift, up, down, full, teeth?, lower?, tongue? }`);
  checkKeys(where, value, ['w', 'lift', 'up', 'down', 'full', 'teeth', 'lower', 'tongue']);
  const f = value as Record<string, unknown>;
  const share = (name: string): number => (f[name] === undefined ? 0 : num(where, `mouth.${name}`, f[name], 0, 1));
  const out: MouthForm = {
    w: num(where, 'mouth.w', f['w'], 2, 40),
    lift: num(where, 'mouth.lift', f['lift'], -20, 20),
    up: num(where, 'mouth.up', f['up'], 0.5, 40),
    down: num(where, 'mouth.down', f['down'], 0.5, 40),
    full: num(where, 'mouth.full', f['full'], 0.2, 3),
    teeth: share('teeth'),
    lower: share('lower'),
    tongue: share('tongue'),
  };
  if (out.teeth + out.lower > 1) fail(where, 'mouth: the upper and the lower teeth fill more than the whole opening (teeth + lower above 1)');
  return out;
}

/** An expression as a scene gives it, checked. */
export function expressionSpec(where: string, value: unknown): ExpressionSpec {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(where, 'an expression is { brows, eyes?, wide?, mouth }');
  checkKeys(where, value, ['brows', 'eyes', 'wide', 'mouth']);
  const e = value as Record<string, unknown>;
  let brows: BrowForm | readonly [BrowForm, BrowForm];
  if (Array.isArray(e['brows'])) {
    if (e['brows'].length !== 2) fail(where, 'brows is one form for both, or [left, right]');
    brows = [browSpec(`${where}: brows[0]`, e['brows'][0]), browSpec(`${where}: brows[1]`, e['brows'][1])];
  } else brows = browSpec(`${where}: brows`, e['brows']);
  let eyes: number | readonly [number, number] | undefined;
  if (Array.isArray(e['eyes'])) {
    if (e['eyes'].length !== 2) fail(where, 'eyes is one opening for both, or [left, right]');
    eyes = [num(where, 'eyes[0]', e['eyes'][0], 0.1, 1), num(where, 'eyes[1]', e['eyes'][1], 0.1, 1)];
  } else if (e['eyes'] !== undefined) eyes = num(where, 'eyes', e['eyes'], 0.1, 1);
  let mouth: MouthShape | MouthForm;
  if (typeof e['mouth'] === 'string') {
    if (!MOUTH_SHAPES.includes(e['mouth'] as MouthShape)) fail(where, `mouth "${e['mouth']}" is not one of ${MOUTH_SHAPES.join(', ')}`);
    mouth = e['mouth'] as MouthShape;
  } else mouth = mouthFormSpec(`${where}: mouth`, e['mouth']);
  return {
    brows,
    ...(eyes === undefined ? {} : { eyes }),
    ...(e['wide'] === undefined ? {} : { wide: num(where, 'wide', e['wide'], 0.5, 1.6) }),
    mouth,
  };
}

/** How long a change of the lids and of the size of the eyes takes. */
const EYES_SECONDS = 3 / FPS;

/** The swaps that set a mouth, its teeth and its tongue to a form at a moment. */
export function mouthSwaps(m: MouthPlace & { id: string; teeth: string | null; lowerTeeth: string | null; tongue: string | null }, form: MouthForm, at: number): Key[] {
  const parts = mouthParts(m, form);
  const keys: Key[] = [swap(m.id, { at, points: parts.mouth })];
  if (m.teeth) keys.push(swap(m.teeth, { at, points: parts.teeth }));
  if (m.lowerTeeth) keys.push(swap(m.lowerTeeth, { at, points: parts.lowerTeeth }));
  if (m.tongue) keys.push(swap(m.tongue, { at, points: parts.tongue }));
  return keys;
}

/**
 * Switch a face to a named expression at a moment, at once: its brows, its eyes and its mouth. The face keeps it
 * until the next switch. `mouth: false` leaves the mouth to what else sets it (a talk that runs over the moment).
 *
 *   ...expression(f, 'surprised', { at: 2.4 }),
 */
export function expression(f: Face, name: string, opts: { at: number; mouth?: boolean }): Key[] {
  const w = `expression("${f?.id}", "${name}")`;
  if (f === null || typeof f !== 'object' || typeof f.id !== 'string' || !f.expressions) throw new IntentError(`${w}: the first argument is a face, what face() returns`);
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at }`);
  for (const key of Object.keys(opts)) if (key !== 'at' && key !== 'mouth') throw new IntentError(`${w}: unknown option "${key}" (allowed: at, mouth)`);
  const spec = Object.hasOwn(f.expressions, name) ? f.expressions[name] : undefined;
  if (spec === undefined) throw new IntentError(`${w}: the face knows no expression "${name}"; it knows ${Object.keys(f.expressions).join(', ')}`);
  if (typeof opts.at !== 'number' || !Number.isFinite(opts.at)) throw new IntentError(`${w}: at must be a number of seconds`);
  if (opts.mouth !== undefined && typeof opts.mouth !== 'boolean') throw new IntentError(`${w}: mouth must be true or false`);
  const at = opts.at;
  const [bl, br] = browPoints(f, spec);
  const keys: Key[] = [swap(f.brows[0], { at, points: bl }), swap(f.brows[1], { at, points: br })];
  const lids = spec.eyes ?? 1;
  const wide = (spec.wide ?? 1) / f.wide;
  f.eyeIds.forEach((id, side) => {
    keys.push(openTo(id, { at, to: typeof lids === 'number' ? lids : lids[side]!, dur: EYES_SECONDS, overshoot: 0, sound: false }));
    keys.push(scaleTo(id, { at, to: wide, dur: EYES_SECONDS, profile: 'out', sound: false }));
  });
  if (opts.mouth !== false) {
    const form = mouthFormOf(spec);
    const plan = mouthPlan(f.mouth);
    if (plan) {
      // A talk follows the expressions given before it; one given after it would change a mouth the talk has drawn.
      const drawn = plan.talks.find((s) => at <= s.to + 1e-9);
      if (drawn) {
        throw new IntentError(
          `${w}: it changes the mouth at ${at} s, and a talk given before it runs until ${drawn.to.toFixed(3)} s; give a face's expressions before its talks, which follow them, or leave the mouth out (mouth: false)`,
        );
      }
      plan.changes.push({ at, form });
    }
    keys.push(...mouthSwaps(f.mouth, form, at));
  }
  return keys;
}
