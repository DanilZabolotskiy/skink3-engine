// Plates (image()) as the camera sees them: a frame that shows past the edge of a plate's picture, where the picture
// stops and what is behind it shows, and a picture drawn so large that its pixels are seen. Each is reported for the
// frames it lasts, with the plate's id; the worst frame of the run gives the number.

import { FPS } from '../core/time.ts';
import { pictureRect } from '../scene/plate.ts';
import { STAGE_H, STAGE_W, type ShapeNode } from '../scene/types.ts';
import { containsPoint, outlineOf } from '../shape/geometry.ts';
import type { Vec2 } from '../core/math.ts';
import { finding, type Finding } from './detect.ts';
import { IN_FRAME, visibleAt, type MotionSeries } from './series.ts';
import { T } from './thresholds.ts';

/** Points tested along each side of the part of a plate its picture covers. */
const SIDE_SAMPLES = 48;

const DEG = Math.PI / 180;
const SIDES = ['top', 'right', 'bottom', 'left'] as const;

interface Run {
  from: number;
  to: number;
  worst: number;
  at: number;
  sides: Set<string>;
}

/** The plates of a shot that show past the edge of their picture, or are drawn more than 1.5 times their size. */
export function detectPlates(series: MotionSeries): Finding[] {
  const out: Finding[] = [];
  for (const s of series.placed) {
    if (!s || s.type !== 'shape') continue;
    const spec = (s.node.node as ShapeNode).image;
    if (!spec || !s.node.plate) continue;
    const view = series.views[s.node.layer]!;
    const maskSpec = spec.mask;
    const region = maskSpec?.region ? series.placed[s.node.plate.maskIndex] ?? null : null;
    const regionOutline = region ? outlineOf((region.node.node as ShapeNode).shape) : null;
    const rest: Vec2[] | null = maskSpec?.points ? maskSpec.points.map((p) => [p[0], p[1]] as Vec2) : null;
    let edge: Run | null = null;
    let up: Run | null = null;
    const close = (run: Run | null, kind: 'plate-edge' | 'plate-upsample'): null => {
      if (!run) return null;
      if (kind === 'plate-edge') {
        const sides = SIDES.filter((x) => run.sides.has(x));
        out.push(finding(kind, s.id, 'plate', run.from, run.to, run.worst, T.plateEdgePx, 'px', `the frame shows past the ${sides.join(', ')} edge of its picture, by up to ${run.worst.toFixed(1)} px at frame ${run.at}`));
      } else {
        out.push(finding(kind, s.id, 'plate', run.from, run.to, run.worst, T.plateUpsample, 'x', `a pixel of its picture covers up to ${run.worst.toFixed(2)} pixels of the frame across, at frame ${run.at}`));
      }
      return null;
    };
    for (let f = 0; f < series.frames; f++) {
      const seen = visibleAt(s, f) && (s.flags[f]! & IN_FRAME) !== 0;
      if (!seen || (series.seams !== undefined && series.seams[f] === 1)) {
        edge = close(edge, 'plate-edge');
        up = close(up, 'plate-upsample');
        if (!seen) continue;
      }
      const zoom = view.zoom[f]!;
      const tx = view.tx[f]!;
      const ty = view.ty[f]!;
      const scale = s.scale[f]!;
      const ax = s.axis ? Math.abs(s.axis.sx[f]!) : 1;
      const ay = s.axis ? Math.abs(s.axis.sy[f]!) : 1;
      const rot = s.rot[f]! * DEG;
      const cos = Math.cos(rot) * scale;
      const sin = Math.sin(rot) * scale;
      const x = s.x[f]!;
      const y = s.y[f]!;
      const pic = pictureRect(spec, f / FPS);
      const part = [Math.max(-spec.w / 2, pic[0]), Math.max(-spec.h / 2, pic[1]), Math.min(spec.w / 2, pic[2]), Math.min(spec.h / 2, pic[3])] as const;

      // Upsampling: frame pixels a pixel of the picture covers, along its longer side on screen.
      const factor = (zoom * scale * Math.max(ax, ay) * (pic[2] - pic[0])) / spec.picture.width;
      if (factor > T.plateUpsample) {
        if (!up) up = { from: f, to: f, worst: factor, at: f, sides: new Set() };
        up.to = f;
        if (factor > up.worst) {
          up.worst = factor;
          up.at = f;
        }
      } else up = close(up, 'plate-upsample');

      // The edge: the sides of the part the picture covers, where they lie inside the frame and are not masked away.
      let worst = 0;
      const sides = new Set<string>();
      const empty = part[2] - part[0] <= 0 || part[3] - part[1] <= 0;
      let regionAt: ((lx: number, ly: number) => boolean) | null = null;
      if (region && regionOutline) {
        const rr = region.rot[f]! * DEG;
        const rs = region.scale[f]!;
        const rx = region.x[f]!;
        const ry = region.y[f]!;
        regionAt = (lx, ly) => {
          const dx = lx - rx;
          const dy = ly - ry;
          const u = (Math.cos(rr) * dx + Math.sin(rr) * dy) / rs;
          const v = (-Math.sin(rr) * dx + Math.cos(rr) * dy) / rs;
          return containsPoint(regionOutline, u, v);
        };
      }
      for (let side = 0; side < 4 && !empty; side++) {
        for (let k = 0; k <= SIDE_SAMPLES; k++) {
          const u = k / SIDE_SAMPLES;
          const px = side === 0 ? part[0] + (part[2] - part[0]) * u : side === 1 ? part[2] : side === 2 ? part[2] - (part[2] - part[0]) * u : part[0];
          const py = side === 0 ? part[1] : side === 1 ? part[1] + (part[3] - part[1]) * u : side === 2 ? part[3] : part[3] - (part[3] - part[1]) * u;
          const lx = x + cos * px * ax - sin * py * ay;
          const ly = y + sin * px * ax + cos * py * ay;
          const X = lx * zoom + tx;
          const Y = ly * zoom + ty;
          const inside = Math.min(X, STAGE_W - X, Y, STAGE_H - Y);
          if (inside <= T.plateEdgePx) continue;
          if (maskSpec) {
            const kept = rest ? containsPoint(rest, px, py) : regionAt ? regionAt(lx, ly) : true;
            if (kept === maskSpec.invert) continue;
          }
          worst = Math.max(worst, inside);
          sides.add(SIDES[side]!);
        }
      }
      if (worst > T.plateEdgePx) {
        if (!edge) edge = { from: f, to: f, worst, at: f, sides };
        edge.to = f;
        for (const x of sides) edge.sides.add(x);
        if (worst > edge.worst) {
          edge.worst = worst;
          edge.at = f;
        }
      } else edge = close(edge, 'plate-edge');
    }
    close(edge, 'plate-edge');
    close(up, 'plate-upsample');
  }
  return out;
}
