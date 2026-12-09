// Slides: a node that stands on the ground, and moves while it should not. A
// drive key may mark windows in which its node is planted (a figure's walk
// marks a shoe's steps on the ground this way); in each such window the node
// must keep its place in its layer, whatever its parents do. The review takes
// the place at the first frame of the window and reports the farthest the node
// gets from it while it is seen.

import { FPS } from '../core/time.ts';
import type { Key } from '../motion/intents.ts';
import { finding, type Finding } from './detect.ts';
import { visibleAt, type MotionSeries } from './series.ts';
import { T } from './thresholds.ts';

/** A drive key that marks windows in which its node stands on the ground: seconds from the start of the key. */
interface Planted {
  readonly kind: 'drive';
  readonly target: string;
  readonly at: number;
  readonly planted: readonly (readonly [number, number])[];
}

const isPlanted = (k: Key): k is Key & Planted => k.kind === 'drive' && Array.isArray((k as Partial<Planted>).planted);

/** The windows of planted nodes in which they move. */
export function detectSlides(series: MotionSeries): Finding[] {
  const c = series.shot;
  const out: Finding[] = [];
  for (const key of (c.spec.timeline ?? []) as Key[]) {
    if (!key || typeof key !== 'object' || !isPlanted(key)) continue;
    const node = c.byId.get(key.target);
    const s = node ? series.placed[node.index] : null;
    if (!s) continue;
    for (const [a, b] of key.planted) {
      const f0 = Math.max(0, Math.ceil((key.at + a) * FPS - 1e-6));
      const f1 = Math.min(series.frames - 1, Math.floor((key.at + b) * FPS + 1e-6));
      let x0 = NaN;
      let y0 = NaN;
      let worst = 0;
      let at = f0;
      for (let f = f0; f <= f1; f++) {
        if (!visibleAt(s, f)) continue;
        if (Number.isNaN(x0)) {
          x0 = s.x[f]!;
          y0 = s.y[f]!;
          continue;
        }
        const d = Math.hypot(s.x[f]! - x0, s.y[f]! - y0);
        if (d > worst) {
          worst = d;
          at = f;
        }
      }
      if (worst > T.slide) {
        out.push(finding('slide', key.target, 'position', f0, f1, worst, T.slide, 'units', `planted from frame ${f0} to ${f1}, it moves ${worst.toFixed(2)} units by frame ${at}`));
      }
    }
  }
  return out;
}
