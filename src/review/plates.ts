// Plates (image()) as the camera sees them: a frame that shows past the edge of a plate's picture, where the picture
// stops and what is behind it shows, and a picture drawn so large that its pixels are seen. Each is reported for the
// frames it lasts, with the plate's id; the worst frame of the run gives the number. A plate in a plane of a
// perspective layer is followed through the map of its plane at each frame, as it is drawn; an edge of a picture that
// is transparent there (a prop on a keyed matte) shows nothing, and is not an edge that can show.

import { FPS } from '../core/time.ts';
import { pictureRect, type Picture } from '../scene/plate.ts';
import { NEAR_SHARE } from '../scene/space.ts';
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

/** The points across and down a plate in a plane at which the size of its pixels on screen is measured. */
const PLANE_SAMPLES = 8;

/** A pixel of a picture this transparent or more, and every pixel around it within two, is no edge of the picture. */
const CLEAR_ALPHA = 16;

/** Whether the picture is transparent at a point of its rect (`u`, `v` in 0..1 across and down) and two pixels round it. */
function clearAt(picture: Picture, u: number, v: number): boolean {
  const { width, height, data } = picture;
  const cx = Math.min(width - 1, Math.max(0, Math.floor(u * width)));
  const cy = Math.min(height - 1, Math.max(0, Math.floor(v * height)));
  for (let y = Math.max(0, cy - 2); y <= Math.min(height - 1, cy + 2); y++) {
    for (let x = Math.max(0, cx - 2); x <= Math.min(width - 1, cx + 2); x++) if (data[4 * (y * width + x) + 3]! >= CLEAR_ALPHA) return false;
  }
  return true;
}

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
      // A plate in a plane is too large and too far from its place for the circle round its place to say whether it is
      // in the frame: its sides are tested against the frame below.
      const seen = visibleAt(s, f) && (s.planar ? true : (s.flags[f]! & IN_FRAME) !== 0);
      if (!seen || (series.seams !== undefined && series.seams[f] === 1)) {
        edge = close(edge, 'plate-edge');
        up = close(up, 'plate-upsample');
        if (!seen) continue;
      }
      const zoom = view.zoom[f]!;
      const tx = view.tx[f]!;
      const ty = view.ty[f]!;
      const ax = s.axis ? Math.abs(s.axis.sx[f]!) : 1;
      const ay = s.axis ? Math.abs(s.axis.sy[f]!) : 1;
      const pic = pictureRect(spec, f / FPS);
      const part = [Math.max(-spec.w / 2, pic[0]), Math.max(-spec.h / 2, pic[1]), Math.min(spec.w / 2, pic[2]), Math.min(spec.h / 2, pic[3])] as const;
      const planar = s.planar ?? null;
      // In a plane the plate is drawn through the map of the plane: it has no place while the camera cannot see the plane.
      if (planar && planar.map[9 * f + 8] !== 1) {
        edge = close(edge, 'plate-edge');
        up = close(up, 'plate-upsample');
        continue;
      }
      // Where a point of the plate (its own units) is drawn in the layer; null where it lies behind the camera.
      let layerPoint: (px: number, py: number) => Vec2 | null;
      if (planar) {
        const m = planar.map.subarray(9 * f, 9 * f + 8);
        const [fx, fy, frot, fscale] = planar.xf.subarray(4 * f, 4 * f + 4) as unknown as [number, number, number, number];
        const cos = Math.cos(frot) * fscale;
        const sin = Math.sin(frot) * fscale;
        layerPoint = (px, py) => {
          const u = fx + cos * px * ax - sin * py * ay;
          const v = fy + sin * px * ax + cos * py * ay;
          const w = m[6]! * u + m[7]! * v + 1;
          if (!(w > NEAR_SHARE)) return null;
          return [(m[0]! * u + m[2]! * v + m[4]!) / w, (m[1]! * u + m[3]! * v + m[5]!) / w];
        };
      } else {
        const rot = s.rot[f]! * DEG;
        const cos = Math.cos(rot) * s.scale[f]!;
        const sin = Math.sin(rot) * s.scale[f]!;
        const x = s.x[f]!;
        const y = s.y[f]!;
        layerPoint = (px, py) => [x + cos * px * ax - sin * py * ay, y + sin * px * ax + cos * py * ay];
      }

      // Upsampling: frame pixels a pixel of the picture covers, along its longer side on screen.
      let factor = (zoom * s.scale[f]! * Math.max(ax, ay) * (pic[2] - pic[0])) / spec.picture.width;
      if (planar) {
        // In perspective its pixels are drawn larger where the plane is nearer: the largest on screen, a unit along
        // each of the plate's sides at once, wherever the plate is seen.
        factor = 0;
        const perUnit = (pic[2] - pic[0]) / spec.picture.width;
        for (let i = 0; i <= PLANE_SAMPLES; i++) {
          for (let j = 0; j <= PLANE_SAMPLES; j++) {
            const px = part[0] + ((part[2] - part[0]) * i) / PLANE_SAMPLES;
            const py = part[1] + ((part[3] - part[1]) * j) / PLANE_SAMPLES;
            const a = layerPoint(px, py);
            const b = layerPoint(px + 1, py);
            const d = layerPoint(px, py + 1);
            if (!a || !b || !d) continue;
            const X = a[0] * zoom + tx;
            const Y = a[1] * zoom + ty;
            if (X < 0 || Y < 0 || X > STAGE_W || Y > STAGE_H) continue;
            const along = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - a[0], d[1] - a[1])) * zoom;
            factor = Math.max(factor, along * perUnit);
          }
        }
      }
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
          const at = layerPoint(px, py);
          if (!at) continue;
          const [lx, ly] = at;
          const X = lx * zoom + tx;
          const Y = ly * zoom + ty;
          const inside = Math.min(X, STAGE_W - X, Y, STAGE_H - Y);
          if (inside <= T.plateEdgePx) continue;
          if (maskSpec) {
            const kept = rest ? containsPoint(rest, px, py) : regionAt ? regionAt(lx, ly) : true;
            if (kept === maskSpec.invert) continue;
          }
          // A picture that is transparent at its edge there shows nothing past it.
          if (clearAt(spec.picture, (px - pic[0]) / (pic[2] - pic[0]), (py - pic[1]) / (pic[3] - pic[1]))) continue;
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
