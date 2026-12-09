// A raster plate: a picture as a node (image()), and the decoding of the bytes of a picture file (decodePicture). The
// engine reads no file: a scene reads its picture's bytes and passes them in (`src`), or passes pixels it made
// (`pixels`). A plate is a rect of the picture in a layer: it takes the layer's parallax, the camera, its blur by depth
// and a pull of focus as any node does, and fades, clips and moves as a shape does. In a perspective layer it stands at
// its place facing the camera, or lies in the plane of its group: a painted set of planes in depth. What it is as data is in
// src/scene/plate.ts, how it is drawn in src/render/plate.ts.

import { Image, ImageData } from 'skia-canvas';
import type { Vec2, Vec3 } from '../core/math.ts';
import { checkKeys, fail, num, rect, vec } from '../scene/build.ts';
import { checkGrade, checkMask, pictureOf, PLATE_DEFAULTS, type GradeInput, type Picture, type PlateSpec } from '../scene/plate.ts';
import type { ShapeNode } from '../scene/types.ts';
import type { ColorRef } from '../look/palette.ts';

/** What stands in the fill of a plate: never a colour of the palette. The reviews take the mean colour of its picture. */
export const PLATE_FILL = 'mid.(plate)' as ColorRef;

const decoded = new WeakMap<object, Picture>();

/**
 * The pixels of a picture file (PNG, JPEG or WebP), from its bytes: RGBA, not premultiplied. The same bytes give the
 * same pixels. A scene reads the file itself, e.g. `decodePicture(readFileSync(new URL('./sky.png', import.meta.url)))`.
 */
export function decodePicture(bytes: Uint8Array): Picture {
  if (!(bytes instanceof Uint8Array)) throw new Error('decodePicture: give the bytes of a picture file (a Buffer or a Uint8Array); the engine reads no file, the scene reads it');
  const hit = decoded.get(bytes);
  if (hit) return hit;
  let image: Image;
  try {
    image = new Image(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch (e) {
    throw new Error(`decodePicture: the bytes are no picture that can be decoded (PNG, JPEG or WebP): ${(e as Error).message}`);
  }
  if (!image.complete || !(image.width > 0 && image.height > 0)) throw new Error('decodePicture: the bytes are no picture that can be decoded (PNG, JPEG or WebP)');
  const data = new ImageData(image, { colorType: 'rgba', colorSpace: 'srgb' });
  const picture = pictureOf({ width: data.width, height: data.height, data: data.data });
  decoded.set(bytes, picture);
  return picture;
}

/** The options of image(). */
export interface ImageOptions {
  id: string;
  /** The bytes of a picture file the scene has read (PNG, JPEG or WebP). Or `pixels`. */
  src?: Uint8Array;
  /** Pixels the scene made or decoded: { width, height, data }, RGBA, 4 bytes a pixel. Or `src`. */
  pixels?: { readonly width: number; readonly height: number; readonly data: Uint8Array | Uint8ClampedArray };
  /** The size of the plate, in units. The picture keeps its proportions and covers it. */
  w: number;
  h: number;
  zoom?: number;
  align?: Vec2;
  pan?: Vec2;
  drift?: Vec2;
  grade?: GradeInput;
  mask?: string | readonly Vec2[] | { region?: string; points?: readonly Vec2[]; invert?: boolean; feather?: number };
  /** Its place: `[x, y, z]` for a plate listed directly in a perspective layer, which stands there facing the camera. */
  at?: Vec2 | Vec3;
  depth?: number;
  rotation?: number;
  scale?: number;
  opacity?: number;
  clipTo?: string | readonly string[];
}

/**
 * A raster plate: a picture drawn as a rect `w` by `h` of a layer, under or among the vectors of the shot. The
 * picture keeps its proportions and covers the rect `zoom` times over (`align` picks the part of it that lies there),
 * moved by `pan` and by `drift` units a second; `grade` sets it in the palette of the shot; `mask` keeps it inside an
 * outline, or cuts it away there (`invert`), with a soft edge (`feather`). In a perspective layer it stands at `at`
 * [x, y, z] facing the camera, or lies in the plane of its group (planeFit gives a rect that covers a move); its mask
 * there is points of its own, not a region.
 */
export function image(o: ImageOptions): ShapeNode {
  const where = `image("${o?.id}")`;
  checkKeys(where, o, ['id', 'src', 'pixels', 'w', 'h', 'zoom', 'align', 'pan', 'drift', 'grade', 'mask', 'at', 'depth', 'rotation', 'scale', 'opacity', 'clipTo']);
  if ((o.src === undefined) === (o.pixels === undefined)) fail(where, 'give src (the bytes of a picture file the scene has read) or pixels ({ width, height, data }), one of them');
  if (typeof (o.src as unknown) === 'string') fail(where, 'src is the bytes of the file, not its path: the engine reads no file; read it in the scene, readFileSync(new URL("./picture.png", import.meta.url))');
  const guard = <T>(make: () => T): T => {
    try {
      return make();
    } catch (e) {
      return fail(where, (e as Error).message);
    }
  };
  const picture = guard(() => (o.src !== undefined ? decodePicture(o.src) : pictureOf(o.pixels)));
  const share = (name: string, value: unknown, fallback: Vec2): Vec2 => {
    const v = value === undefined ? fallback : vec(where, name, value);
    num(where, `${name}[0]`, v[0], 0, 1);
    num(where, `${name}[1]`, v[1], 0, 1);
    return v;
  };
  const d = PLATE_DEFAULTS;
  const spec: PlateSpec = {
    picture,
    w: num(where, 'w', o.w, 1, 1e6),
    h: num(where, 'h', o.h, 1, 1e6),
    zoom: num(where, 'zoom', o.zoom ?? d.zoom, 1, 16),
    align: share('align', o.align, d.align),
    pan: o.pan === undefined ? d.pan : vec(where, 'pan', o.pan),
    drift: o.drift === undefined ? d.drift : vec(where, 'drift', o.drift),
    grade: o.grade === undefined ? {} : guard(() => checkGrade(o.grade)),
    mask: o.mask === undefined ? null : guard(() => checkMask(o.mask)),
  };
  const node = rect({
    id: o.id,
    w: spec.w,
    h: spec.h,
    radius: 0,
    fill: 'mid.plate',
    lit: false,
    ...(o.at === undefined ? {} : { at: o.at }),
    ...(o.depth === undefined ? {} : { depth: o.depth }),
    ...(o.rotation === undefined ? {} : { rotation: o.rotation }),
    ...(o.scale === undefined ? {} : { scale: o.scale }),
    ...(o.opacity === undefined ? {} : { opacity: o.opacity }),
    ...(o.clipTo === undefined ? {} : { clipTo: o.clipTo }),
  });
  return { ...node, fill: PLATE_FILL, image: spec };
}
