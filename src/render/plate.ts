// How a raster plate (image()) is drawn: the part of its picture that lies in its rect at the frame, graded in the
// palette of the shot and toned by the atmosphere of its layer, a change of its grade under way faded or swept over it,
// kept inside its mask or cut away there; in a flat layer, or through the plane of a perspective layer it lies in. The graded pixels are worked out on the CPU and kept for the next frames, so
// the same bytes, grade and atmosphere give the same pixels; the GPU only scales them into place.

import { Canvas, ImageData, Path2D, type CanvasRenderingContext2D } from 'skia-canvas';
import { withAlpha } from '../look/color.ts';
import { atmosphereLab, gradeIsNone, gradeKey, gradePixels, gradeTable, type Grade } from '../look/grade.ts';
import type { ShapeItem } from '../scene/evaluate.ts';
import { pictureRect, type Picture } from '../scene/plate.ts';
import type { ShapeNode } from '../scene/types.ts';
import { placedPath, type Paint } from './draw.ts';

/** The most bytes of graded pictures kept for the frames to come; at least the two of a change under way are kept. */
const KEEP_BYTES = 320 * 1024 * 1024;

const kept = new Map<string, ImageData>();
let keptBytes = 0;

/** A picture under a grade, toned by an atmosphere: worked out once, kept while it is used. */
export function gradedPicture(picture: Picture, grade: Grade, atmosphere: { readonly color: string; readonly amount: number }): ImageData {
  const toned = atmosphere.amount > 0;
  const key = `${picture.sha256}|${gradeKey(grade)}|${toned ? `${atmosphere.color}:${atmosphere.amount}` : '-'}`;
  const hit = kept.get(key);
  if (hit) {
    kept.delete(key);
    kept.set(key, hit);
    return hit;
  }
  const out = new Uint8ClampedArray(picture.width * picture.height * 4);
  if (gradeIsNone(grade) && !toned) out.set(picture.data);
  else gradePixels(gradeTable(grade, toned ? (hex) => atmosphereLab(hex, atmosphere.color, atmosphere.amount) : undefined), picture.data, out);
  const image = new ImageData(out, picture.width, picture.height);
  kept.set(key, image);
  keptBytes += out.length;
  for (const [k, v] of kept) {
    if (keptBytes <= KEEP_BYTES || kept.size <= 2) break;
    kept.delete(k);
    keptBytes -= v.data.length;
  }
  return image;
}

type Rect = readonly [number, number, number, number];

/** Draws `image`, which covers `pic`, inside `into`, both in the current space. */
function drawPart(ctx: CanvasRenderingContext2D, image: ImageData, pic: Rect, into: Rect): void {
  const s = (pic[2] - pic[0]) / image.width;
  ctx.drawImage(image, (into[0] - pic[0]) / s, (into[1] - pic[1]) / s, (into[2] - into[0]) / s, (into[3] - into[1]) / s, into[0], into[1], into[2] - into[0], into[3] - into[1]);
}

/**
 * Draws a plate. `open` gives a blank canvas of a size, as large as the target's pixels are, for a picture that is put
 * together before it is drawn (a mask, a sweep, a plate that is not opaque while its grade changes).
 */
export function drawPlate(ctx: CanvasRenderingContext2D, item: ShapeItem, paint: Paint, open: (w: number, h: number) => Canvas): void {
  const spec = (item.node.node as ShapeNode).image!;
  const track = item.node.plate!;
  const at = item.plate!;
  const { xf } = item;
  const alpha = Math.min(1, Math.max(0, item.alpha));
  if (alpha <= 0) return;
  const rect: Rect = [-spec.w / 2, -spec.h / 2, spec.w / 2, spec.h / 2];
  const pic = pictureRect(spec, at.time);
  const into: Rect = [Math.max(rect[0], pic[0]), Math.max(rect[1], pic[1]), Math.min(rect[2], pic[2]), Math.min(rect[3], pic[3])];
  if (into[2] - into[0] <= 1e-6 || into[3] - into[1] <= 1e-6) return;
  const from = gradedPicture(spec.picture, track.states[at.from]!, paint.atmosphere);
  const to = at.p > 0 ? gradedPicture(spec.picture, track.states[at.to]!, paint.atmosphere) : null;
  const local = (c: CanvasRenderingContext2D): void => {
    c.translate(xf.x, xf.y);
    c.rotate(xf.rot);
    c.scale(xf.scale, xf.scale);
  };
  const smooth = (c: CanvasRenderingContext2D): void => {
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
  };

  // A plate that is opaque, whole, and changes its grade all at once, if at all: straight into the target.
  if (!spec.mask && (to === null || (at.sweep === null && alpha >= 0.999))) {
    ctx.save();
    local(ctx);
    smooth(ctx);
    const outer = ctx.globalAlpha;
    ctx.globalAlpha = outer * alpha;
    drawPart(ctx, from, pic, into);
    if (to) {
      ctx.globalAlpha = outer * alpha * at.p;
      drawPart(ctx, to, pic, into);
    }
    ctx.restore();
    return;
  }

  // Else it is put together on a canvas of its own, over the part of the target it covers, and drawn there. In a plane
  // of a perspective layer the transform of the target is a perspective: a point of the layer is drawn at
  // ((m11 x + m21 y + m41) / w, (m12 x + m22 y + m42) / w), w = m14 x + m24 y + m44.
  const m = ctx.getTransform();
  const persp = m.m14 !== 0 || m.m24 !== 0 || m.m44 !== 1;
  const cos = Math.cos(xf.rot) * xf.scale;
  const sin = Math.sin(xf.rot) * xf.scale;
  const onCanvas = (px: number, py: number): [number, number, number] => {
    const lx = xf.x + cos * px - sin * py;
    const ly = xf.y + sin * px + cos * py;
    const w = persp ? m.m14 * lx + m.m24 * ly + m.m44 : 1;
    return [(m.a * lx + m.c * ly + m.e) / w, (m.b * lx + m.d * ly + m.f) / w, w];
  };
  // Pixels of the target to a unit of the plate: at its middle, where the target's transform is a perspective.
  let unitPx = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * xf.scale;
  if (persp) {
    const mx = (into[0] + into[2]) / 2;
    const my = (into[1] + into[3]) / 2;
    const [ax, ay, aw] = onCanvas(mx, my);
    const [bx1, by1] = onCanvas(mx + 1, my);
    const [cx1, cy1] = onCanvas(mx, my + 1);
    unitPx = aw > 0 ? Math.sqrt(Math.abs((bx1 - ax) * (cy1 - ay) - (by1 - ay) * (cx1 - ax))) : 0;
  }
  const featherPx = spec.mask ? spec.mask.feather * unitPx : 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let behind = false;
  for (const [px, py] of [[into[0], into[1]], [into[2], into[1]], [into[2], into[3]], [into[0], into[3]]] as const) {
    const [sx, sy, w] = onCanvas(px, py);
    if (!(w > 0)) behind = true;
    x0 = Math.min(x0, sx);
    y0 = Math.min(y0, sy);
    x1 = Math.max(x1, sx);
    y1 = Math.max(y1, sy);
  }
  // A plate that reaches behind the camera of its plane is put together over the whole canvas.
  if (behind) [x0, y0, x1, y1] = [0, 0, ctx.canvas.width, ctx.canvas.height];
  const margin = Math.ceil(featherPx * 3) + 2;
  const bx = Math.max(0, Math.floor(x0) - margin);
  const by = Math.max(0, Math.floor(y0) - margin);
  const bw = Math.min(ctx.canvas.width, Math.ceil(x1) + margin) - bx;
  const bh = Math.min(ctx.canvas.height, Math.ceil(y1) + margin) - by;
  if (bw <= 0 || bh <= 0) return;
  const base = (c: CanvasRenderingContext2D): void => {
    c.setTransform(1, 0, 0, 1, -bx, -by);
    if (persp) c.transform(m);
    else c.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  };
  const solid = withAlpha(item.node.colors['fill']!, 1);

  const own = open(bw, bh);
  const oc = own.getContext('2d');
  base(oc);
  local(oc);
  smooth(oc);
  drawPart(oc, from, pic, into);
  if (to && at.sweep === null) {
    oc.globalAlpha = at.p;
    drawPart(oc, to, pic, into);
    oc.globalAlpha = 1;
  } else if (to) {
    // The new grade, kept behind a soft front that crosses the plate the way of the sweep, in the plate's own space.
    const swept = open(bw, bh);
    const sc = swept.getContext('2d');
    base(sc);
    local(sc);
    smooth(sc);
    drawPart(sc, to, pic, into);
    const rad = (at.sweep! * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const proj = [rect[0] * dx + rect[1] * dy, rect[2] * dx + rect[1] * dy, rect[2] * dx + rect[3] * dy, rect[0] * dx + rect[3] * dy];
    const lo = Math.min(...proj);
    const span = Math.max(...proj) - lo;
    const edge = Math.max(1e-3, at.edge * span);
    const head = lo + at.p * (span + edge);
    const front = sc.createLinearGradient(dx * (head - edge), dy * (head - edge), dx * head, dy * head);
    front.addColorStop(0, solid);
    front.addColorStop(1, withAlpha(item.node.colors['fill']!, 0));
    sc.globalCompositeOperation = 'destination-in';
    sc.fillStyle = front;
    sc.fillRect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]);
    oc.save();
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.drawCanvas(swept, 0, 0);
    oc.restore();
  }
  if (spec.mask) {
    const mask = spec.mask;
    oc.save();
    base(oc);
    let path: Path2D;
    if (mask.points) {
      local(oc);
      path = new Path2D();
      mask.points.forEach(([px, py], k) => (k === 0 ? path.moveTo(px, py) : path.lineTo(px, py)));
      path.closePath();
    } else if (item.plate?.mask) path = placedPath(item.plate.mask);
    else path = new Path2D();
    oc.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
    if (featherPx > 0.05) oc.filter = `blur(${featherPx.toFixed(3)}px)`;
    oc.fillStyle = solid;
    oc.fill(path);
    oc.restore();
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha *= alpha;
  ctx.drawCanvas(own, bx, by);
  ctx.restore();
}
