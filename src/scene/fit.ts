// The frame the camera shows a layer at a moment, as a rect of that layer: where a plate painted for that moment
// lies, so that it covers exactly what the camera saw then, and a margin around it (plateFit). The layout guide of
// the same moment (render/guide.ts) is drawn through the same rect, so a picture painted on the guide lines up with
// the shot when it is laid there.

import { cameraAt, layerView } from '../camera/camera.ts';
import type { Vec2 } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import { checkKeys, fail, num } from './build.ts';
import { compileShot, type CompiledShot } from './compile.ts';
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
