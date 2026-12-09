// The grade of a picture (a plate, image()): its colours moved toward the colours of the palette near them, made more
// or less saturated, lighter or darker, of more or less contrast, and tinted toward a colour of the palette. It is
// worked in CIELAB (D65), so lightness and colour change apart. A grade is a pure function of a colour. A picture is
// graded through a table of that function, a cube of GRADE_STEPS a side read with trilinear interpolation, so a picture
// of millions of pixels costs one table and one pass, and the same bytes give the same pixels.

import { parseHex, toHex } from './color.ts';

/** A grade, its colours resolved (#RRGGBB). */
export interface Grade {
  /** Times the colourfulness (the distance from grey in the a*b* plane): 0 grey, 1 as it is. */
  readonly saturation: number;
  /** Times the lightness (L*): below 1 darker. */
  readonly lightness: number;
  /** Times the distance of the lightness from the middle (L* 50): below 1 flatter. */
  readonly contrast: number;
  /** Every colour's a*b* moved `amount` of the way to those of `hex`; its lightness is kept. Null: no tint. */
  readonly tint: { readonly hex: string; readonly amount: number } | null;
  /** Every colour moved `amount` of the way to the colours of `hexes` near it. Null: none. */
  readonly toward: { readonly hexes: readonly string[]; readonly amount: number } | null;
}

/** The grade that changes nothing. */
export const GRADE_NONE: Grade = { saturation: 1, lightness: 1, contrast: 1, tint: null, toward: null };

/**
 * How near (in CIELAB, lightness counted at half) a colour of the palette has to be to pull a colour of the picture
 * toward it: the width of the soft choice among them. A colour between two of them goes toward both, so a smooth
 * sky stays smooth.
 */
export const GRADE_REACH = 16;

/** Steps of the table of a grade, a side. */
export const GRADE_STEPS = 33;

const XN = 0.95047;
const ZN = 1.08883;

const lin = (u: number): number => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const gam = (u: number): number => (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055);
const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const finv = (t: number): number => {
  const c = t * t * t;
  return c > 0.008856 ? c : (t - 16 / 116) / 7.787;
};
const unit = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** sRGB (0..1 a channel) to CIELAB, into `out` as [L*, a*, b*]. */
export function rgbToLab(r: number, g: number, b: number, out: Float64Array | number[]): void {
  const lr = lin(r);
  const lg = lin(g);
  const lb = lin(b);
  const fx = f((0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / XN);
  const fy = f(0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb);
  const fz = f((0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / ZN);
  out[0] = 116 * fy - 16;
  out[1] = 500 * (fx - fy);
  out[2] = 200 * (fy - fz);
}

/** CIELAB to sRGB (0..1 a channel, clipped to the gamut), into `out`. */
export function labToRgb(l: number, a: number, b: number, out: Float64Array | number[]): void {
  const fy = (l + 16) / 116;
  const x = XN * finv(fy + a / 500);
  const y = finv(fy);
  const z = ZN * finv(fy - b / 200);
  out[0] = gam(unit(3.2404542 * x - 1.5371385 * y - 0.4985314 * z));
  out[1] = gam(unit(-0.969266 * x + 1.8760108 * y + 0.041556 * z));
  out[2] = gam(unit(0.0556434 * x - 0.2040259 * y + 1.0572252 * z));
}

/** The colours of a grade in CIELAB, worked out once. */
interface Prepared {
  readonly grade: Grade;
  readonly toward: Float64Array | null;
  readonly tint: Float64Array | null;
}

function prepare(grade: Grade): Prepared {
  const lab = (hex: string): Float64Array => {
    const c = parseHex(hex);
    const out = new Float64Array(3);
    rgbToLab(c.r / 255, c.g / 255, c.b / 255, out);
    return out;
  };
  let toward: Float64Array | null = null;
  if (grade.toward && grade.toward.amount > 0 && grade.toward.hexes.length > 0) {
    toward = new Float64Array(grade.toward.hexes.length * 3);
    grade.toward.hexes.forEach((h, k) => toward!.set(lab(h), 3 * k));
  }
  return { grade, toward, tint: grade.tint && grade.tint.amount > 0 ? lab(grade.tint.hex) : null };
}

/** Grades one colour in CIELAB, in place. */
function gradeLab(p: Prepared, lab: Float64Array): void {
  const g = p.grade;
  let l = lab[0]!;
  let a = lab[1]!;
  let b = lab[2]!;
  if (p.toward) {
    // A soft choice of the colours of the palette near this one: the nearest weighs most, the others by how much
    // farther they are, so where two are about as near the colour goes between them and no edge appears.
    const n = p.toward.length / 3;
    const d2 = new Float64Array(n);
    let least = Infinity;
    for (let k = 0; k < n; k++) {
      const dl = 0.5 * (p.toward[3 * k]! - l);
      const da = p.toward[3 * k + 1]! - a;
      const db = p.toward[3 * k + 2]! - b;
      d2[k] = dl * dl + da * da + db * db;
      if (d2[k]! < least) least = d2[k]!;
    }
    let sw = 0;
    let tl = 0;
    let ta = 0;
    let tb = 0;
    for (let k = 0; k < n; k++) {
      const w = Math.exp(-(d2[k]! - least) / (2 * GRADE_REACH * GRADE_REACH));
      sw += w;
      tl += w * p.toward[3 * k]!;
      ta += w * p.toward[3 * k + 1]!;
      tb += w * p.toward[3 * k + 2]!;
    }
    const t = g.toward!.amount;
    l += t * (tl / sw - l);
    a += t * (ta / sw - a);
    b += t * (tb / sw - b);
  }
  l = (50 + (l - 50) * g.contrast) * g.lightness;
  a *= g.saturation;
  b *= g.saturation;
  if (p.tint) {
    const t = g.tint!.amount;
    a += t * (p.tint[1]! - a);
    b += t * (p.tint[2]! - b);
  }
  lab[0] = l < 0 ? 0 : l > 100 ? 100 : l;
  lab[1] = a;
  lab[2] = b;
}

/** True when the grade changes no colour. */
export function gradeIsNone(grade: Grade): boolean {
  return grade.saturation === 1 && grade.lightness === 1 && grade.contrast === 1 && !(grade.tint && grade.tint.amount > 0) && !(grade.toward && grade.toward.amount > 0);
}

/** A colour (#RRGGBB) graded. */
export function gradeHex(grade: Grade, hex: string): string {
  const c = parseHex(hex);
  const lab = new Float64Array(3);
  rgbToLab(c.r / 255, c.g / 255, c.b / 255, lab);
  gradeLab(prepare(grade), lab);
  const rgb = new Float64Array(3);
  labToRgb(lab[0]!, lab[1]!, lab[2]!, rgb);
  return toHex({ r: rgb[0]! * 255, g: rgb[1]! * 255, b: rgb[2]! * 255 });
}

/**
 * A colour of a picture toned by the atmosphere of its layer: moved `amount` of the way to the atmosphere's colour in
 * CIELAB, on a straight line, so it grows paler and greyer on the way. A palette colour is toned round the colour wheel
 * instead (atmosphereTone); a picture holds every hue, and a turn round the wheel would part two neighbours that lie
 * either side of the hue opposite the atmosphere's, one turning one way and one the other.
 */
export function atmosphereLab(hex: string, atmosphere: string, amount: number): string {
  if (amount <= 0) return hex;
  const a = Math.min(1, amount);
  const c = parseHex(hex);
  const t = parseHex(atmosphere);
  const lab = new Float64Array(3);
  const to = new Float64Array(3);
  rgbToLab(c.r / 255, c.g / 255, c.b / 255, lab);
  rgbToLab(t.r / 255, t.g / 255, t.b / 255, to);
  const rgb = new Float64Array(3);
  labToRgb(lab[0]! + (to[0]! - lab[0]!) * a, lab[1]! + (to[1]! - lab[1]!) * a, lab[2]! + (to[2]! - lab[2]!) * a, rgb);
  return toHex({ r: rgb[0]! * 255, g: rgb[1]! * 255, b: rgb[2]! * 255 });
}

/**
 * The table of a grade: GRADE_STEPS³ colours, 3 numbers (0..255) each, for the colours of the sRGB cube at even steps,
 * red slowest. `after`, when given, is applied to every graded colour (the atmosphere of a far layer).
 */
export function gradeTable(grade: Grade, after?: (hex: string) => string): Float32Array {
  const n = GRADE_STEPS;
  const out = new Float32Array(n * n * n * 3);
  const p = prepare(grade);
  const none = gradeIsNone(grade);
  const lab = new Float64Array(3);
  const rgb = new Float64Array(3);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      for (let k = 0; k < n; k++) {
        const r = i / (n - 1);
        const g = j / (n - 1);
        const b = k / (n - 1);
        if (none) {
          rgb[0] = r;
          rgb[1] = g;
          rgb[2] = b;
        } else {
          rgbToLab(r, g, b, lab);
          gradeLab(p, lab);
          labToRgb(lab[0]!, lab[1]!, lab[2]!, rgb);
        }
        if (after) {
          const c = parseHex(after(toHex({ r: rgb[0]! * 255, g: rgb[1]! * 255, b: rgb[2]! * 255 })));
          out[o++] = c.r;
          out[o++] = c.g;
          out[o++] = c.b;
        } else {
          out[o++] = rgb[0]! * 255;
          out[o++] = rgb[1]! * 255;
          out[o++] = rgb[2]! * 255;
        }
      }
    }
  }
  return out;
}

/**
 * Grades RGBA pixels (4 bytes a pixel, not premultiplied) through a table (gradeTable), into `out`; the opacity of each
 * pixel is kept. Trilinear: a colour between the steps of the table gets the blend of the eight around it.
 */
export function gradePixels(table: Float32Array, src: Uint8Array | Uint8ClampedArray, out: Uint8ClampedArray): void {
  const n = GRADE_STEPS;
  const s = (n - 1) / 255;
  const si = n * n * 3;
  const sj = n * 3;
  for (let q = 0; q < src.length; q += 4) {
    const x = src[q]! * s;
    const y = src[q + 1]! * s;
    const z = src[q + 2]! * s;
    const i = x >= n - 1 ? n - 2 : Math.floor(x);
    const j = y >= n - 1 ? n - 2 : Math.floor(y);
    const k = z >= n - 1 ? n - 2 : Math.floor(z);
    const fx = x - i;
    const fy = y - j;
    const fz = z - k;
    const b0 = i * si + j * sj + k * 3;
    for (let c = 0; c < 3; c++) {
      const p000 = table[b0 + c]!;
      const p001 = table[b0 + 3 + c]!;
      const p010 = table[b0 + sj + c]!;
      const p011 = table[b0 + sj + 3 + c]!;
      const p100 = table[b0 + si + c]!;
      const p101 = table[b0 + si + 3 + c]!;
      const p110 = table[b0 + si + sj + c]!;
      const p111 = table[b0 + si + sj + 3 + c]!;
      const c00 = p000 + (p001 - p000) * fz;
      const c01 = p010 + (p011 - p010) * fz;
      const c10 = p100 + (p101 - p100) * fz;
      const c11 = p110 + (p111 - p110) * fz;
      const c0 = c00 + (c01 - c00) * fy;
      const c1 = c10 + (c11 - c10) * fy;
      out[q + c] = c0 + (c1 - c0) * fx;
    }
    out[q + 3] = src[q + 3]!;
  }
}

/**
 * The mean colour (#RRGGBB) of RGBA pixels under a grade, weighed by their opacity, from a grid of at most 64 by 64 of
 * them: the one colour that stands for a picture where a review needs one. A picture with nothing opaque in it gives
 * its first pixel.
 */
export function meanColour(width: number, height: number, data: Uint8Array | Uint8ClampedArray, grade: Grade): string {
  const sx = Math.max(1, Math.floor(width / 64));
  const sy = Math.max(1, Math.floor(height / 64));
  let r = 0;
  let g = 0;
  let b = 0;
  let w = 0;
  for (let y = Math.floor(sy / 2); y < height; y += sy) {
    for (let x = Math.floor(sx / 2); x < width; x += sx) {
      const q = 4 * (y * width + x);
      const a = data[q + 3]! / 255;
      r += lin(data[q]! / 255) * a;
      g += lin(data[q + 1]! / 255) * a;
      b += lin(data[q + 2]! / 255) * a;
      w += a;
    }
  }
  const mean = w > 0 ? toHex({ r: gam(r / w) * 255, g: gam(g / w) * 255, b: gam(b / w) * 255 }) : toHex({ r: data[0]!, g: data[1]!, b: data[2]! });
  return gradeIsNone(grade) ? mean : gradeHex(grade, mean);
}

/** A key that names a grade exactly: two grades with the same key grade every colour the same. */
export function gradeKey(grade: Grade): string {
  return JSON.stringify([grade.saturation, grade.lightness, grade.contrast, grade.tint, grade.toward]);
}
