// Particles of a shape other than a disc: petals, leaves, rects of confetti and shards that turn and flip, soft motes
// of dust and puffs of smoke, and tapered lines along their way.
//
// A shape is drawn from the particle's place, its radius (half its long side) and, for those that turn, its angle
// and its flip as the bake keeps them: the long side lies along the angle, and the flip narrows the short side as the
// particle turns over about its long side. Below 0 its back faces the viewer, and the back is a shade of its colour:
// the light of a flat thing that turns. A particle never narrows to nothing: at the moment it is edge-on it is a sliver.

import { Path2D, type CanvasRenderingContext2D } from 'skia-canvas';
import { TAU } from '../core/math.ts';
import { mix, withAlpha } from '../look/color.ts';
import { PARTICLE_STRIDE, PARTICLE_TAIL_STRIDE, PARTICLE_TURN_STRIDE } from '../physics/cache.ts';
import type { ParticlesItem } from '../scene/evaluate.ts';
import type { EmitterNode, ParticleShape } from '../scene/types.ts';
import type { Paint } from './draw.ts';
import { framePath } from './fresh.ts';

/** The narrowest a particle that flips is drawn, as a share of its width: edge-on it is a sliver, never nothing. */
export const EDGE_ON = 0.12;

/** One step of an outline in the particle's own units: its long side along x, from -1 to 1. */
type Step = readonly ['M' | 'L', number, number] | readonly ['C', number, number, number, number, number, number] | readonly ['Z'];

/** The outlines of the shapes that turn, long side along x, half of it 1. */
const OUTLINES: Readonly<Record<'petal' | 'leaf' | 'rect' | 'shard', readonly Step[]>> = {
  // A blossom petal: narrow where it grew, round and wide at its end, with a notch in the middle of the end.
  petal: [
    ['M', -1, 0],
    ['C', -0.6, -0.5, 0.25, -0.74, 0.9, -0.36],
    ['L', 0.66, 0],
    ['L', 0.9, 0.36],
    ['C', 0.25, 0.74, -0.6, 0.5, -1, 0],
    ['Z'],
  ],
  // A leaf: pointed at both ends, widest a little before its middle.
  leaf: [
    ['M', -1, 0],
    ['C', -0.5, -0.62, 0.35, -0.55, 1, 0],
    ['C', 0.35, 0.55, -0.5, 0.62, -1, 0],
    ['Z'],
  ],
  // A rect of confetti, about twice as long as it is wide.
  rect: [['M', -1, -0.5], ['L', 1, -0.5], ['L', 1, 0.5], ['L', -1, 0.5], ['Z']],
  // A shard: an uneven splinter with a sharp end.
  shard: [['M', 1, 0.04], ['L', -0.3, -0.6], ['L', -0.95, 0.1], ['L', -0.15, 0.52], ['Z']],
};

/** Adds the outline of a particle that turns to a path: placed, turned, and narrowed by its flip. */
function addTurned(p: Path2D, steps: readonly Step[], x: number, y: number, r: number, angle: number, flip: number): void {
  const c = Math.cos(angle) * r;
  const s = Math.sin(angle) * r;
  const w = Math.max(Math.abs(flip), EDGE_ON);
  const X = (u: number, v: number): number => x + c * u - s * v * w;
  const Y = (u: number, v: number): number => y + s * u + c * v * w;
  for (const st of steps) {
    if (st[0] === 'M') p.moveTo(X(st[1], st[2]), Y(st[1], st[2]));
    else if (st[0] === 'L') p.lineTo(X(st[1], st[2]), Y(st[1], st[2]));
    else if (st[0] === 'C') p.bezierCurveTo(X(st[1], st[2]), Y(st[1], st[2]), X(st[3], st[4]), Y(st[3], st[4]), X(st[5], st[6]), Y(st[5], st[6]));
    else p.closePath();
  }
}

/**
 * A tapered line: round at the particle, as wide as its radius, narrowing to a point at the end of its tail. It is
 * wound as a disc is, so that lines that cross in one path fill as one.
 */
function addTaper(p: Path2D, x: number, y: number, dx: number, dy: number, r: number): void {
  const len = Math.hypot(dx, dy);
  if (len < r) {
    p.moveTo(x + r, y);
    p.arc(x, y, r, 0, TAU);
    return;
  }
  const a = Math.atan2(-dy, -dx);
  const h = Math.PI / 2;
  p.moveTo(x + r * Math.cos(a - h), y + r * Math.sin(a - h));
  p.arc(x, y, r, a - h, a + h);
  p.lineTo(x + dx, y + dy);
  p.closePath();
}

/** How the soft shapes fade from their middle to their edge: [share of the radius, opacity]. */
const SOFT_STOPS: Readonly<Record<'dust' | 'puff', readonly (readonly [number, number])[]>> = {
  // A mote: bright in its middle, fading all the way out.
  dust: [[0, 1], [0.3, 0.8], [0.65, 0.3], [1, 0]],
  // A puff: nearly solid over most of it, with a soft rim.
  puff: [[0, 1], [0.5, 0.94], [0.8, 0.5], [1, 0]],
};

/**
 * The particles of an emitter with a shape, faded by `alpha` (the glow pass draws them at their glow). Particles that
 * fade each are filled on their own; the others are batched into one path per colour and side.
 */
export function drawShapedParticles(ctx: CanvasRenderingContext2D, item: ParticlesItem, paint: Paint, alpha: number): void {
  const node = item.node.node as EmitterNode;
  const shape = node.shape as Exclude<ParticleShape, 'disc'>;
  const d = item.data;
  const alphas = item.alphas;
  const colors = item.node.particleColors;
  ctx.save();
  if (shape === 'dust' || shape === 'puff') {
    const stops = SOFT_STOPS[shape];
    const tones = colors.map((c) => paint.tone('base', c));
    for (let i = 0, k = 0; i < d.length; i += PARTICLE_STRIDE, k++) {
      const x = d[i]!;
      const y = d[i + 1]!;
      const r = d[i + 2]!;
      const tone = tones[d[i + 3]!]!;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      for (const [at, o] of stops) g.addColorStop(at, withAlpha(tone, o));
      ctx.globalAlpha = alpha * (alphas ? alphas[k]! : 1);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  if (shape === 'line') {
    const tails = item.tails!;
    const one = (p: Path2D, i: number, j: number): void => addTaper(p, d[i]!, d[i + 1]!, tails[j]!, tails[j + 1]!, d[i + 2]!);
    fillBatched(ctx, item, paint, alpha, () => 0, one);
    ctx.restore();
    return;
  }
  const steps = OUTLINES[shape];
  const turns = item.turns!;
  // The side that faces the viewer: 0 its front, 1 its back.
  const sideOf = (i: number): number => (turns[(i / PARTICLE_STRIDE) * PARTICLE_TURN_STRIDE + 1]! < 0 ? 1 : 0);
  const one = (p: Path2D, i: number): void => {
    const t = (i / PARTICLE_STRIDE) * PARTICLE_TURN_STRIDE;
    addTurned(p, steps, d[i]!, d[i + 1]!, d[i + 2]!, turns[t]!, turns[t + 1]!);
  };
  fillBatched(ctx, item, paint, alpha, sideOf, one);
  ctx.restore();
}

/**
 * Fills the particles of an item with `add`, each in its colour on the side `sideOf` gives (0: its front, in the
 * colour; 1: its back, in a shade toward its first shadow tone). Particles that fade are filled one by one at their opacity.
 */
function fillBatched(
  ctx: CanvasRenderingContext2D,
  item: ParticlesItem,
  paint: Paint,
  alpha: number,
  sideOf: (i: number) => number,
  add: (p: Path2D, i: number, j: number) => void,
): void {
  const d = item.data;
  const colors = item.node.particleColors;
  // The back of a flat thing that turns over is in its shade: half way from its colour to the first shadow tone.
  const tone = (ci: number, side: number): string => (side === 0 ? paint.tone('base', colors[ci]!) : mix(paint.tone('base', colors[ci]!), paint.tone('shadow1', colors[ci]!), 0.55));
  const alphas = item.alphas;
  if (alphas) {
    for (let i = 0, j = 0, k = 0; i < d.length; i += PARTICLE_STRIDE, j += PARTICLE_TAIL_STRIDE, k++) {
      const p = new Path2D();
      add(p, i, j);
      ctx.globalAlpha = alpha * alphas[k]!;
      ctx.fillStyle = tone(d[i + 3]!, sideOf(i));
      ctx.fill(framePath(p));
    }
    return;
  }
  const paths = new Map<number, Path2D>();
  for (let i = 0, j = 0; i < d.length; i += PARTICLE_STRIDE, j += PARTICLE_TAIL_STRIDE) {
    const key = d[i + 3]! * 2 + sideOf(i);
    let p = paths.get(key);
    if (!p) {
      p = new Path2D();
      paths.set(key, p);
    }
    add(p, i, j);
  }
  ctx.globalAlpha = alpha;
  // Fronts and backs of every colour, in the order of the colours: the same for every frame.
  for (const key of [...paths.keys()].sort((a, b) => a - b)) {
    ctx.fillStyle = tone(Math.floor(key / 2), key % 2);
    ctx.fill(framePath(paths.get(key)!));
  }
}
