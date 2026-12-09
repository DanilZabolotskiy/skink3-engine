// The frame the camera shows a layer at a moment, as a rect of that layer: where a plate painted for that moment
// lies, so that it covers exactly what the camera saw then, and a margin around it (plateFit). In a perspective layer,
// the rect of a plane that the camera sees through a stretch of the shot (planeFit) and where a rect of a plane is
// drawn at a moment (planeCorners). The layout guide of
// the same moment (render/guide.ts) is drawn through the same rect, so a picture painted on the guide lines up with
// the shot when it is laid there.

import { cameraAt, layerView, type LayerView } from '../camera/camera.ts';
import type { Vec2, Vec3 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { checkKeys, fail, num } from './build.ts';
import { compileShot, type CompiledShot } from './compile.ts';
import { eyeOf, NEAR_SHARE, perspAt, PLANES, project, type Eye, type PlaneAxes } from './space.ts';
import { STAGE_H, STAGE_W, type ShotSpec } from './types.ts';

/** The defaults of plateFit and of the layout guide: a plate 4 % wider and taller than the frame, room for a shake. */
export const PLATE_FIT_DEFAULTS = { margin: 0.04 } as const;

/** The largest margin: a plate three times as wide as the frame. */
export const PLATE_FIT_MAX_MARGIN = 2;

export interface PlateFitOptions {
  /** The id of the layer the plate is listed in. */
  readonly layer: string;
  /** Seconds: the moment whose frame the plate covers (the frame of the shot nearest to it). */
  readonly at: number;
  /**
   * How much larger than the frame the plate is, as a share of it: 0.04 is 4 % wider and taller, 2 % past each edge
   * (`PLATE_FIT_DEFAULTS`).
   */
  readonly margin?: number;
}

/** A rect of a layer, centred at `at`, in the layer's units: what `image()` takes as its place and size. */
export interface PlateFit {
  readonly at: Vec2;
  readonly w: number;
  readonly h: number;
}

const compiled = new WeakMap<ShotSpec, CompiledShot>();

/** The compiled shot of a spec, compiled once. */
export function compiledOf(shot: ShotSpec | CompiledShot): CompiledShot {
  if ('cameraNoise' in shot) return shot;
  let c = compiled.get(shot);
  if (!c) {
    c = compileShot(shot);
    compiled.set(shot, c);
  }
  return c;
}

/** The frame of the shot at a moment, which must lie in it. */
export function fitFrame(c: CompiledShot, at: unknown, where: string): number {
  if (typeof at !== 'number' || !Number.isFinite(at)) fail(where, `at must be a number of seconds, got ${JSON.stringify(at)}`);
  const frame = Math.round(at * FPS);
  if (frame < 0 || frame >= c.frames) fail(where, `at ${at} s is outside the shot "${c.spec.id}" (0..${((c.frames - 1) / FPS).toFixed(3)} s)`);
  return frame;
}

/** A margin, checked: a share of the frame, 0..PLATE_FIT_MAX_MARGIN. */
export function fitMargin(margin: unknown, where: string): number {
  return margin === undefined ? PLATE_FIT_DEFAULTS.margin : num(where, 'margin', margin, 0, PLATE_FIT_MAX_MARGIN);
}

/** The index of a layer of the shot, by its id. */
export function fitLayer(c: CompiledShot, id: unknown, where: string): number {
  const li = c.layers.findIndex((l) => l.spec.id === id);
  if (li < 0) fail(where, `no layer ${JSON.stringify(id)} in the shot "${c.spec.id}" (layers: ${c.layers.map((l) => l.spec.id).join(', ')})`);
  return li;
}

/**
 * The rect of the layer the camera shows at a frame, grown by the margin around its centre: where the camera looks,
 * with the parallax of the layer, the push-in, the camera keys and the zoom keys and the wander, as `layerView` has
 * them, without a shake (the margin is its room). Its proportions are the frame's.
 */
export function layerRect(c: CompiledShot, li: number, frame: number, margin: number): PlateFit {
  const camera = cameraAt(c.spec.camera, c.cameraNoise, frame, c.frames, c.cameraTrack);
  const v = layerView(camera, c.layers[li]!.parallax);
  const grow = 1 + margin;
  return {
    at: [(STAGE_W / 2 - v.tx) / v.zoom, (STAGE_H / 2 - v.ty) / v.zoom],
    w: (STAGE_W / v.zoom) * grow,
    h: (STAGE_H / v.zoom) * grow,
  };
}

/**
 * Where a plate lies that covers exactly the frame the camera showed a layer at a moment, and a margin around it:
 * `image({ id, src, ...plateFit(shot, { layer: 'far', at: 2 }) })`. The plate is listed directly in that layer (its
 * place is in the layer's units). The shot is any shot with the same camera, keys and layers, without its plates if
 * they need the fit: the layout shot its guide is drawn from (`skink3 guide`, `plateGuide`), with the same moment
 * and margin, so that the picture painted on the guide lines up with the shot. A perspective layer is refused.
 */
export function plateFit(shot: ShotSpec | CompiledShot, o: PlateFitOptions): PlateFit {
  const where = 'plateFit';
  checkKeys(where, o, ['layer', 'at', 'margin']);
  const c = compiledOf(shot);
  const li = fitLayer(c, o.layer, where);
  if (c.layers[li]!.spec.perspective !== undefined) fail(where, `layer "${o.layer}" is a perspective layer; a plate lies in a flat layer`);
  return layerRect(c, li, fitFrame(c, o.at, where), fitMargin(o.margin, where));
}

// ---------------------------------------------------------------------------------------------------------------
// A plate in a plane of a perspective layer: the rect of the plane that the camera sees through a stretch of the shot
// (planeFit), and where the corners of a rect of a plane are drawn at a moment (planeCorners), for the guide it is
// painted on.

/** The plane a fit or the corners are asked of: a name of a plane, or two axes of the space, as a group's `plane`. */
export type FitPlane = 'floor' | 'wall' | 'side' | { readonly x: Vec3; readonly y: Vec3 };

export interface PlaneFitOptions {
  /** The id of the perspective layer the plane lies in. */
  readonly layer: string;
  /** The place of the group that lies in the plane, `[x, y, z]`: the plate is its child, at the rect's `at`. */
  readonly place: readonly number[];
  /** The plane, as the group's `plane` names it: 'wall' unless given. */
  readonly plane?: FitPlane;
  /** Seconds: the stretch of the shot whose frames the rect covers; left out, from its first frame to its last. */
  readonly from?: number;
  readonly to?: number;
  /** How much larger than what the camera sees the rect is, as a share of it (`PLATE_FIT_DEFAULTS`): room for a shake. */
  readonly margin?: number;
  /**
   * `[x0, y0, x1, y1]` in the units of the plane, from its place: the rect covers what is seen inside these and never
   * reaches past them; what is seen past them does not widen it. Needed where the camera sees the plane to its horizon
   * (a floor, a ground): what lies beyond is another plate's, a far wall's.
   */
  readonly bounds?: readonly [number, number, number, number];
}

/** The defaults of planeFit. */
export const PLANE_FIT_DEFAULTS = { plane: 'wall', margin: 0.04 } as const;

/** The points of the frame planeFit looks through, across and down. */
const FIT_GRID: readonly [number, number] = [33, 19];

function planeAxes(plane: unknown, where: string): PlaneAxes {
  if (plane === undefined) return PLANES[PLANE_FIT_DEFAULTS.plane];
  if (plane === 'floor' || plane === 'wall' || plane === 'side') return PLANES[plane];
  const p = plane as { x?: unknown; y?: unknown };
  const unit = (name: string, v: unknown): Vec3 => {
    if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) fail(where, `plane.${name} must be [x, y, z], got ${JSON.stringify(v)}`);
    const len = Math.hypot(v[0], v[1], v[2]);
    if (!(len > 1e-9)) fail(where, `plane.${name} must not be [0, 0, 0]`);
    return [v[0] / len, v[1] / len, v[2] / len];
  };
  if (p === null || typeof p !== 'object') fail(where, `plane must be 'floor', 'wall', 'side' or { x, y }, got ${JSON.stringify(plane)}`);
  const x = unit('x', p.x);
  const y = unit('y', p.y);
  if (Math.abs(x[0] * y[0] + x[1] * y[1] + x[2] * y[2]) > 1e-6) fail(where, 'plane.x and plane.y must be at right angles');
  return { x, y };
}

function placeOf(v: unknown, where: string): Vec3 {
  if (!Array.isArray(v) || (v.length !== 2 && v.length !== 3) || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) fail(where, `place must be [x, y, z], got ${JSON.stringify(v)}`);
  return [v[0], v[1], v.length === 3 ? v[2] : 0];
}

/** A perspective layer of the shot, by its id. */
function perspectiveLayer(c: CompiledShot, id: unknown, where: string): number {
  const li = fitLayer(c, id, where);
  if (c.layers[li]!.spec.perspective === undefined || !c.layers[li]!.persp) fail(where, `layer "${String(id)}" is a flat layer; a plane lies in a perspective layer (plateFit fits a flat one)`);
  return li;
}

/** The camera of a perspective layer at a frame, and the view of its picture that the camera of the shot gives. */
function eyeAndView(c: CompiledShot, li: number, frame: number): { eye: Eye; view: LayerView } {
  const camera = cameraAt(c.spec.camera, c.cameraNoise, frame, c.frames, c.cameraTrack);
  return { eye: eyeOf(perspAt(c.layers[li]!.persp!, frame / FPS)), view: layerView(camera, c.layers[li]!.parallax) };
}

/**
 * The rect of a plane of a perspective layer that the camera sees through a stretch of the shot, grown by a margin:
 * `image({ id, src, ...planeFit(shot, { layer: 'set', place: [0, 0, 900] }) })` listed in
 * `group({ at: [0, 0, 900], plane: 'wall', ... })` covers every frame of every move of the camera of the layer and of
 * the shot, so that no edge of its picture shows. `at` is the middle of the rect, from the place, in the units of the
 * plane; the group is not turned or scaled. A plane the camera sees to its horizon needs `bounds`.
 */
export function planeFit(shot: ShotSpec | CompiledShot, o: PlaneFitOptions): PlateFit {
  const where = 'planeFit';
  checkKeys(where, o, ['layer', 'place', 'plane', 'from', 'to', 'margin', 'bounds']);
  const c = compiledOf(shot);
  const li = perspectiveLayer(c, o.layer, where);
  const origin = placeOf(o.place, where);
  const axes = planeAxes(o.plane, where);
  const margin = fitMargin(o.margin, where);
  const first = o.from === undefined ? 0 : fitFrame(c, o.from, where);
  const last = o.to === undefined ? c.frames - 1 : fitFrame(c, o.to, where);
  if (last < first) fail(where, `to (${o.to} s) is before from (${o.from} s)`);
  let bounds: readonly [number, number, number, number] | null = null;
  if (o.bounds !== undefined) {
    const b = o.bounds as unknown;
    if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => typeof n === 'number' && Number.isFinite(n)) || !(b[2] > b[0] && b[3] > b[1])) fail(where, `bounds must be [x0, y0, x1, y1] with x1 > x0 and y1 > y0, got ${JSON.stringify(b)}`);
    bounds = b as [number, number, number, number];
  }
  const normal = cross(axes.y, axes.x);
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  const take = (u: number, v: number): void => {
    u0 = Math.min(u0, u);
    v0 = Math.min(v0, v);
    u1 = Math.max(u1, u);
    v1 = Math.max(v1, v);
  };
  const [nx, ny] = FIT_GRID;
  for (let f = first; f <= last; f++) {
    const { eye, view } = eyeAndView(c, li, f);
    const o2: Vec3 = [origin[0] - eye.pos[0], origin[1] - eye.pos[1], origin[2] - eye.pos[2]];
    const reach = dot(o2, normal);
    // Where the ray of the camera through a point of the frame (0 to 1 across and down) meets the plane, in its units;
    // null above its horizon, or along it.
    const hitAt = (fx: number, fy: number): Vec2 | null => {
      // A point of the frame, back through the view of the shot onto the picture of the layer, and the ray of the camera through it.
      const lx = (fx * STAGE_W - view.tx) / view.zoom;
      const ly = (fy * STAGE_H - view.ty) / view.zoom;
      const dir: Vec3 = [eye.fwd[0] * eye.lens + eye.right[0] * lx + eye.down[0] * ly, eye.fwd[1] * eye.lens + eye.right[1] * lx + eye.down[1] * ly, eye.fwd[2] * eye.lens + eye.right[2] * lx + eye.down[2] * ly];
      const along = dot(dir, normal);
      const t = Math.abs(along) > 1e-12 ? reach / along : -1;
      if (!(t * eye.lens > eye.lens * NEAR_SHARE)) return null;
      const hit: Vec3 = [dir[0] * t - o2[0], dir[1] * t - o2[1], dir[2] * t - o2[2]];
      return [dot(hit, axes.x), dot(hit, axes.y)];
    };
    const inside = (h: Vec2 | null): h is Vec2 => h !== null && (!bounds || (h[0] >= bounds[0] && h[0] <= bounds[2] && h[1] >= bounds[1] && h[1] <= bounds[3]));
    const grid: (Vec2 | null)[] = [];
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const h = hitAt(i / (nx - 1), j / (ny - 1));
        // The ray runs above the horizon of the plane, or along it: the plane reaches to the edge of what is seen.
        if (h === null && !bounds) fail(where, `the camera of layer "${String(o.layer)}" sees the plane through [${origin.join(', ')}] to its horizon at ${(f / FPS).toFixed(3)} s; give bounds: [x0, y0, x1, y1], where another plate takes over`);
        grid.push(inside(h) ? h : null);
        if (inside(h)) take(h[0], h[1]);
      }
    }
    if (!bounds) continue;
    // Where the bounds (or the horizon) cross the frame between two points of the grid, one in and one out: found
    // along the frame between them, so that the rect reaches the edge of the bounds and no farther.
    const edge = (ai: number, aj: number, bi: number, bj: number): void => {
      let lo = 0;
      let hi = 1;
      let last: Vec2 = grid[aj * nx + ai]!;
      for (let k = 0; k < 24; k++) {
        const m = (lo + hi) / 2;
        const h = hitAt((ai + (bi - ai) * m) / (nx - 1), (aj + (bj - aj) * m) / (ny - 1));
        if (inside(h)) {
          lo = m;
          last = h;
        } else hi = m;
      }
      take(last[0], last[1]);
    };
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = grid[j * nx + i];
        for (const [bi, bj] of [[i + 1, j], [i, j + 1]] as const) {
          if (bi >= nx || bj >= ny) continue;
          const b = grid[bj * nx + bi];
          if (a && !b) edge(i, j, bi, bj);
          else if (!a && b) edge(bi, bj, i, j);
        }
      }
    }
  }
  if (!(u1 > u0 && v1 > v0)) fail(where, `the camera of layer "${String(o.layer)}" sees nothing of the plane through [${origin.join(', ')}] from ${(first / FPS).toFixed(3)} to ${(last / FPS).toFixed(3)} s`);
  const grow = 1 + margin;
  return { at: [(u0 + u1) / 2, (v0 + v1) / 2], w: (u1 - u0) * grow, h: (v1 - v0) * grow };
}

export interface PlaneCornersOptions {
  readonly layer: string;
  /** Seconds: the moment (the frame of the shot nearest to it). */
  readonly at: number;
  readonly place: readonly number[];
  readonly plane?: FitPlane;
  /** The rect in the plane, as planeFit gives it: its middle from the place, and its size, in the units of the plane. */
  readonly rect: PlateFit;
}

/**
 * Where the corners of a rect of a plane are drawn at a moment, in units of the frame (0 to 1920 across, 0 to 1080
 * down): its corner at the least x and y of the plane first, then the corner along x, the far one and the one along y.
 * A picture painted on the frame of that moment (a still of a layout shot) is laid on the rect by these four points:
 * the plane's picture of the frame, back in the plane, at the rect's own proportions.
 */
export function planeCorners(shot: ShotSpec | CompiledShot, o: PlaneCornersOptions): Vec2[] {
  const where = 'planeCorners';
  checkKeys(where, o, ['layer', 'at', 'place', 'plane', 'rect']);
  const c = compiledOf(shot);
  const li = perspectiveLayer(c, o.layer, where);
  const origin = placeOf(o.place, where);
  const axes = planeAxes(o.plane, where);
  const r = o.rect as PlateFit;
  if (!r || !Array.isArray(r.at) || !(r.w > 0) || !(r.h > 0)) fail(where, `rect must be { at: [x, y], w, h }, as planeFit gives it, got ${JSON.stringify(o.rect)}`);
  const frame = fitFrame(c, o.at, where);
  const { eye, view } = eyeAndView(c, li, frame);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([su, sv]) => {
    const u = r.at[0] + (su! * r.w) / 2;
    const v = r.at[1] + (sv! * r.h) / 2;
    const p = project(eye, [origin[0] + axes.x[0] * u + axes.y[0] * v, origin[1] + axes.x[1] * u + axes.y[1] * v, origin[2] + axes.x[2] * u + axes.y[2] * v]);
    if (!(p.k > 0)) fail(where, `the corner [${u.toFixed(1)}, ${v.toFixed(1)}] of the rect lies behind the camera of layer "${String(o.layer)}" at ${(frame / FPS).toFixed(3)} s; a picture of that frame cannot hold it`);
    return [p.x * view.zoom + view.tx, p.y * view.zoom + view.ty] as Vec2;
  });
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
