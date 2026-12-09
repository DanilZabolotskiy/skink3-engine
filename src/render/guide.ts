// The layout guide of a plate: the frame of a shot at a moment, every layer drawn through the rect that plateFit gives
// for it at that moment and margin, so that a picture painted on the guide and laid with plateFit lines up with the
// shot. Through those rects the guide is the frame the camera showed, unshaken, made smaller about its centre by the
// margin, with the background around it. It is drawn flat: no layer is blurred or toned by its depth and there is no
// vignette, since the plate takes those from its layer and the shot when it is drawn.

import type { Bake } from '../physics/cache.ts';
import { checkKeys, fail } from '../scene/build.ts';
import type { CompiledShot } from '../scene/compile.ts';
import { evaluate, type FrameState, type LayerState } from '../scene/evaluate.ts';
import { fitFrame, fitLayer, fitMargin, layerRect } from '../scene/fit.ts';
import { STAGE_H, STAGE_W } from '../scene/types.ts';
import { displayPlan } from './detail.ts';
import { statePng, type RenderOptions } from './frame.ts';

export interface PlateGuideOptions {
  /** Seconds: the moment (the frame of the shot nearest to it), as plateFit takes it. */
  readonly at: number;
  /** As plateFit takes it (`PLATE_FIT_DEFAULTS`). */
  readonly margin?: number;
  /** The ids of the layers drawn; left out, all of them. */
  readonly layers?: readonly string[];
}

/** The shot as a guide draws it: no layer blurred, its focus pulled or toned by its depth; no vignette. */
function flat(c: CompiledShot): CompiledShot {
  return {
    ...c,
    spec: { ...c.spec, vignette: 0 },
    layers: c.layers.map(({ focus: _pulled, ...l }) => ({ ...l, blur: 0, tint: 0 })),
  };
}

/** The display list of a guide and the shot it is drawn with. */
export function guideState(c: CompiledShot, bake: Bake, o: PlateGuideOptions, lang: string): { shot: CompiledShot; state: FrameState } {
  const where = 'plateGuide';
  checkKeys(where, o, ['at', 'margin', 'layers']);
  const frame = fitFrame(c, o.at, where);
  const margin = fitMargin(o.margin, where);
  let kept: Set<number> | null = null;
  if (o.layers !== undefined) {
    if (!Array.isArray(o.layers) || o.layers.length === 0) fail(where, 'layers must be a list of layer ids');
    kept = new Set(o.layers.map((id) => fitLayer(c, id, where)));
  }
  const shot = flat(c);
  const state = evaluate(shot, bake, frame, lang);
  const layers = state.layers.map((ls, li): LayerState => {
    // The rect of the layer fills the picture.
    const r = layerRect(c, li, frame, margin);
    const zoom = STAGE_W / r.w;
    const view = { zoom, tx: STAGE_W / 2 - r.at[0] * zoom, ty: STAGE_H / 2 - r.at[1] * zoom };
    return kept && !kept.has(li) ? { layer: ls.layer, view, items: [] } : { ...ls, view };
  });
  const background = state.background ? { background: { ...state.background, vignette: 0 } } : {};
  return { shot, state: { ...state, layers, ...background } };
}

/**
 * The layout guide of a plate as PNG bytes, `opts.width` wide, of the frame's proportions: the picture to paint a plate
 * on that `plateFit` lays with the same moment and margin (`skink3 guide`). Draw it from a layout shot: the shot's
 * camera and keys, with what the plate is to hold and without what stays vector.
 */
export function plateGuide(c: CompiledShot, bake: Bake, o: PlateGuideOptions, opts: RenderOptions): Promise<Buffer> {
  const { shot, state } = guideState(displayPlan(c, opts.width).view, bake, o, opts.lang);
  return statePng(shot, state, opts);
}
