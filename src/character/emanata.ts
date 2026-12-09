// The marks of a feeling round a face, as a comic draws them: a blush on the cheeks, a drop of sweat that slides down
// the temple, tears that run from the eyes, the throbbing cross of anger, lines of shock round the head. A face makes
// the ones it is given a colour for, hidden; emote() shows one for a while and takes it away again, by drives of its
// group (its place, size and opacity) and, for tears and shock lines, of their outlines. All of it is placed by the
// radius of the head.

import type { Vec2 } from '../core/math.ts';
import type { ColorRef } from '../look/palette.ts';
import { drive, IntentError, type Driven, type Key } from '../motion/intents.ts';
import { hide, show } from '../motion/swap.ts';
import { group, region, stroke } from '../scene/build.ts';
import type { SceneNode } from '../scene/types.ts';
import type { Face } from './face.ts';
import { markStrands } from './strands.ts';

/** The marks a face can show. */
export const MARKS = ['blush', 'sweat', 'tears', 'anger', 'shock'] as const;
export type Mark = (typeof MARKS)[number];

/** How long each mark is shown when emote() is given no dur, in seconds. */
export const MARK_SECONDS: Readonly<Record<Mark, number>> = { blush: 2, sweat: 1.4, tears: 2.4, anger: 1.5, shock: 0.8 };

/** What emote() needs of the marks of a face: the id of each group, and the geometry of what moves in it. */
export interface Marks {
  readonly blush?: { readonly id: string };
  readonly sweat?: { readonly id: string; readonly from: Vec2; readonly to: Vec2 };
  readonly tears?: { readonly id: string; readonly streams: readonly [string, string]; readonly tops: readonly [Vec2, Vec2]; readonly length: number; readonly width: number };
  readonly anger?: { readonly id: string; readonly size: number };
  readonly shock?: { readonly id: string; readonly lines: readonly { readonly id: string; readonly from: Vec2; readonly to: Vec2 }[] };
}

/** Points along each side of a tear: its outline has twice as many and a round end. */
const TEAR_POINTS = 7;
const TEAR_END = 7;

/** The outline of a tear `length` long from `top` down, `width` wide: a stream that swells into a drop at its end. Clockwise. */
export function tearOutline(top: Vec2, length: number, width: number): Vec2[] {
  const l = Math.max(length, width * 0.2);
  const right: Vec2[] = [];
  const left: Vec2[] = [];
  for (let i = 0; i < TEAR_POINTS; i++) {
    const s = i / (TEAR_POINTS - 1);
    const y = s * l;
    const half = (width / 2) * (0.7 + 0.3 * s);
    // A slight wave down the cheek.
    const x = width * 0.18 * Math.sin(s * Math.PI * 1.5);
    right.push([top[0] + x + half, top[1] + y]);
    left.push([top[0] + x - half, top[1] + y]);
  }
  const endX = top[0] + width * 0.18 * Math.sin(Math.PI * 1.5);
  const endR = width * 0.62;
  const end: Vec2[] = [];
  // Round the end: from the right side down and round to the left, clockwise on the stage.
  for (let i = 1; i < TEAR_END; i++) {
    const a = (i / TEAR_END) * Math.PI;
    end.push([endX + endR * Math.cos(a), top[1] + l + endR * Math.sin(a)]);
  }
  return [...right, ...end, ...left.reverse()];
}

/** A drop of radius R with its point up, around its round end's middle. Clockwise. */
function dropOutline(R: number): Vec2[] {
  const out: Vec2[] = [[0, -2.2 * R]];
  for (let i = 0; i <= 10; i++) {
    const a = ((-55 + (290 * i) / 10) * Math.PI) / 180;
    out.push([R * Math.cos(a), R * Math.sin(a)]);
  }
  return out;
}

/** An oval of 16 points, clockwise. */
function oval(at: Vec2, rx: number, ry: number): Vec2[] {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * 2 * Math.PI;
    return [at[0] + rx * Math.cos(a), at[1] + ry * Math.sin(a)] as Vec2;
  });
}

/** The angles of the lines of shock, degrees clockwise from the right: an arc over the head. */
const SHOCK_ANGLES = [-160, -133, -106, -74, -47, -20];

/**
 * The nodes of the marks a face is given colours for: those drawn behind its eyes (the blush, the tears) and those in
 * front of everything (the sweat, the anger, the shock), all hidden, and what emote() needs of them.
 */
export function markNodes(
  o: { id: string; ink: ColorRef; blush?: ColorRef; sweat?: ColorRef; tears?: ColorRef; anger?: ColorRef; shock?: ColorRef },
  g: { r: number; at: Vec2; eyeAt: readonly [Vec2, Vec2]; eyeR: number; view: 'front' | 'right' | 'left' },
): { behind: SceneNode[]; front: SceneNode[]; marks: Marks } {
  const { r, eyeAt, eyeR } = g;
  const k = r / 100;
  // In profile the cheek and the tear of the far side are kept hidden, and toward the left the temple's marks are on
  // the left, the front of the head.
  const far = g.view === 'right' ? 1 : g.view === 'left' ? 0 : -1;
  const hid = (side: 0 | 1): { opacity?: number } => (side === far ? { opacity: 0 } : {});
  const ahead = g.view === 'left' ? -1 : 1;
  const behind: SceneNode[] = [];
  const front: SceneNode[] = [];
  const marks: { -readonly [M in keyof Marks]: Marks[M] } = {};
  if (o.blush !== undefined) {
    const id = `${o.id}-blush`;
    const cheek = (side: -1 | 1, e: Vec2): Vec2 => [e[0] + side * 20 * k, e[1] + eyeR + 13 * k];
    behind.push(
      group({
        id,
        opacity: 0,
        children: [
          region({ id: `${id}-l`, points: oval(cheek(-1, eyeAt[0]), 14 * k, 8.5 * k), fill: o.blush, lit: false, soft: 3 * k, ...hid(0) }),
          region({ id: `${id}-r`, points: oval(cheek(1, eyeAt[1]), 14 * k, 8.5 * k), fill: o.blush, lit: false, soft: 3 * k, ...hid(1) }),
        ],
      }),
    );
    marks.blush = { id };
  }
  if (o.tears !== undefined) {
    const id = `${o.id}-tears`;
    const width = 5.5 * k;
    const tops: [Vec2, Vec2] = [
      [eyeAt[0][0] - eyeR * 0.3, eyeAt[0][1] + eyeR * 0.8],
      [eyeAt[1][0] + eyeR * 0.3, eyeAt[1][1] + eyeR * 0.8],
    ];
    const streams: [string, string] = [`${id}-l`, `${id}-r`];
    behind.push(
      group({
        id,
        opacity: 0,
        children: streams.map((s, side) => region({ id: s, points: tearOutline(tops[side]!, 0, width), fill: o.tears!, lit: false, ...hid(side as 0 | 1) })),
      }),
    );
    marks.tears = { id, streams, tops, length: 42 * k, width };
  }
  if (o.sweat !== undefined) {
    const id = `${o.id}-sweat`;
    const R = 6.5 * k;
    const ink = 2.2 * k;
    const from: Vec2 = [ahead * 66 * k, -52 * k];
    front.push(
      group({
        id,
        at: from,
        opacity: 0,
        children: [
          region({ id: `${id}-ink`, points: dropOutline(R + ink).map(([x, y]) => [x, y + ink * 0.4] as Vec2), fill: o.ink, lit: false }),
          region({ id: `${id}-drop`, points: dropOutline(R), fill: o.sweat, lit: false }),
        ],
      }),
    );
    marks.sweat = { id, from, to: [ahead * 80 * k, -12 * k] };
  }
  if (o.anger !== undefined) {
    const id = `${o.id}-anger`;
    const s = 15 * k;
    const gap = 0.22 * s;
    // Four bows, one in each corner of a square, bent toward its middle: the cross of a vein that throbs.
    const bows = [0, 90, 180, 270].map((turn, q) => {
      const a = (turn * Math.PI) / 180;
      const rot = ([x, y]: Vec2): Vec2 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
      return stroke({ id: `${id}-${q}`, points: [rot([gap, s]), rot([gap + 0.2 * s, gap + 0.2 * s]), rot([s, gap])], color: o.anger!, width: 4.2 * k, smooth: 1 });
    });
    front.push(group({ id, at: [g.at[0] + ahead * 52 * k, g.at[1] - 60 * k], opacity: 0, children: bows }));
    marks.anger = { id, size: s };
  }
  if (o.shock !== undefined) {
    const id = `${o.id}-shock`;
    const lines = SHOCK_ANGLES.map((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const d: Vec2 = [Math.cos(a), Math.sin(a)];
      return { id: `${id}-${i}`, from: [d[0] * 112 * k, d[1] * 112 * k] as Vec2, to: [d[0] * 138 * k, d[1] * 138 * k] as Vec2 };
    });
    front.push(
      group({
        id,
        opacity: 0,
        children: lines.map((l) => stroke({ id: l.id, points: [l.from, l.to], color: o.shock!, width: 4.5 * k, smooth: 0 })),
      }),
    );
    marks.shock = { id, lines };
  }
  return { behind, front, marks };
}

const smooth = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * (3 - 2 * x);
};

/** Opacity that comes up over `inn` seconds and goes down over the last `out` of `dur`. */
const shown = (t: number, dur: number, inn: number, out: number): number => smooth(t / inn) * (1 - smooth((t - (dur - out)) / out));

/** A pop from nothing: it starts and ends gently, a little past 1 near its end, and settles at 1. */
const pop = (u: number): number => {
  if (u >= 1) return 1;
  const x = Math.max(0, u);
  return smooth(x) * (1 + 0.25 * Math.sin(Math.PI * x));
};

/**
 * Show a mark of a feeling on a face for `dur` seconds from `at`: 'blush' (the cheeks colour), 'sweat' (a drop comes
 * up at the temple and slides down), 'tears' (they run from both eyes), 'anger' (the cross pops up and throbs),
 * 'shock' (lines shoot out round the head). It comes and goes by itself; the face must have been given the mark's
 * colour. Two showings of one mark may not overlap. On a figure with line hair, 'shock' springs its strands up in
 * place of the lines (no colour needed), and 'anger' bristles them too; after the mark they go back to the state the
 * expressions given before it left them in.
 *
 *   ...emote(f, 'sweat', { at: 1.2 }),
 */
export function emote(f: Face, mark: Mark, opts: { at: number; dur?: number }): Key[] {
  const w = `emote("${f?.id}", "${mark}")`;
  if (f === null || typeof f !== 'object' || !f.marks) throw new IntentError(`${w}: the first argument is a face, what face() returns`);
  if (!MARKS.includes(mark)) throw new IntentError(`${w}: the mark is one of ${MARKS.join(', ')}`);
  if (opts === null || typeof opts !== 'object') throw new IntentError(`${w}: expected an options object { at, dur? }`);
  for (const key of Object.keys(opts)) if (key !== 'at' && key !== 'dur') throw new IntentError(`${w}: unknown option "${key}" (allowed: at, dur)`);
  if (typeof opts.at !== 'number' || !Number.isFinite(opts.at)) throw new IntentError(`${w}: at must be a number of seconds`);
  const dur = opts.dur ?? MARK_SECONDS[mark];
  if (typeof dur !== 'number' || !(dur >= 0.4 && dur <= 600)) throw new IntentError(`${w}: dur must be a number of seconds in 0.4..600, got ${JSON.stringify(dur)}`);
  const at = opts.at;
  const by = (fn: (t: number) => Driven) => ({ at, dur, by: fn });
  switch (mark) {
    case 'blush': {
      const m = f.marks.blush;
      if (!m) throw new IntentError(`${w}: the face has no blush; give face() a blush colour`);
      return [drive(m.id, by((t) => ({ opacity: shown(t, dur, 0.15, 0.4) })))];
    }
    case 'sweat': {
      const m = f.marks.sweat;
      if (!m) throw new IntentError(`${w}: the face has no sweat; give face() a sweat colour`);
      // It swells out of the skin, waits a moment, then slides down faster and faster, and is gone at the end.
      const slide = Math.max(0.3, dur - 0.35);
      return [
        drive(
          m.id,
          by((t) => {
            const u = Math.min(1, Math.max(0, (t - 0.35) / slide));
            const e = u * u;
            return {
              at: [m.from[0] + (m.to[0] - m.from[0]) * e, m.from[1] + (m.to[1] - m.from[1]) * e],
              scale: Math.max(0.01, pop(t / 0.25)),
              opacity: shown(t, dur, 0.1, 0.3),
            };
          }),
        ),
      ];
    }
    case 'tears': {
      const m = f.marks.tears;
      if (!m) throw new IntentError(`${w}: the face has no tears; give face() a tears colour`);
      const grow = Math.min(0.6, dur / 3);
      return [
        drive(m.id, by((t) => ({ opacity: shown(t, dur, 0.12, 0.35) }))),
        ...m.streams.map((id, side) =>
          drive(id, by((t) => ({ points: tearOutline(m.tops[side]!, m.length * (1 - Math.pow(1 - Math.min(1, t / grow), 2)), m.width) }))),
        ),
      ];
    }
    case 'anger': {
      const m = f.marks.anger;
      const strands = markStrands(f.node, 'anger', at, dur);
      if (!m && strands) return strands;
      if (!m) throw new IntentError(`${w}: the face has no anger; give face() an anger colour`);
      // It is there at once, as a comic draws it: it pops up, throbs twice a second, and shrinks away at the end.
      return [
        ...(strands ?? []),
        show(m.id, { at }),
        drive(
          m.id,
          by((t) => {
            const throb = 1 + 0.1 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 2 * Math.max(0, t - 0.25)));
            const end = 1 - smooth((t - (dur - 0.18)) / 0.18);
            return { scale: Math.max(0.01, pop(t / 0.28) * throb * end) };
          }),
        ),
        hide(m.id, { at: at + dur }),
      ];
    }
    case 'shock': {
      // Line hair stands on end in place of the lines.
      const strands = markStrands(f.node, 'shock', at, dur);
      if (strands) return strands;
      const m = f.marks.shock;
      if (!m) throw new IntentError(`${w}: the face has no shock; give face() a shock colour`);
      // The lines are there at once: each shoots out from its inner end, holds, and at the end runs off outward.
      const out = Math.min(0.15, dur / 4);
      return [
        show(m.id, { at }),
        hide(m.id, { at: at + dur }),
        ...m.lines.map((l) =>
          drive(
            l.id,
            by((t) => {
              const head = 1 - Math.pow(1 - Math.min(1, t / 0.12), 3);
              const tail = smooth((t - (dur - out)) / out) * 0.95;
              const p = (s: number): Vec2 => [l.from[0] + (l.to[0] - l.from[0]) * s, l.from[1] + (l.to[1] - l.from[1]) * s];
              return { points: [p(tail), p(Math.max(head, tail + 0.05))] };
            }),
          ),
        ),
      ];
    }
  }
}
