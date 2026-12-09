// The order in which a hand writes a letter. A letter's glyph is laid on a
// fine grid, and every cell of its ink gets the distance a pen travels inside
// the ink to reach it from where the letter starts: one end of its longest
// stroke, the one nearer its top left. A letter that has a loop is written
// round it to the left from there, as a hand writes an O, and a letter in
// pieces (a dot, an accent) is written piece by piece, its largest pieces
// first. While the letter is written, what shows is the ink within the pen's
// distance so far, behind a soft front, so a letter grows along its strokes
// and never shows in pieces it would not have.

import { Canvas, Path2D } from 'skia-canvas';

/** The writing distances of a letter: a grid over its box, in the units of its line. */
export interface WritingField {
  /** The top left corner of the grid. */
  readonly x0: number;
  readonly y0: number;
  /** The side of a cell. */
  readonly cell: number;
  readonly w: number;
  readonly h: number;
  /** Per cell, row by row: how far the pen has gone, in cells, when it reaches it; Infinity where it never does. */
  readonly dist: Float64Array;
  /** True for the cells of the ink itself, not of the margin round it. */
  readonly ink: Uint8Array;
  /** The distance of the last of the ink. */
  readonly end: number;
  /** In cells: how long the soft front of the pen is. */
  readonly soft: number;
}

/** About how many cells the longer side of a letter takes. */
const CELLS = 110;

const NEIGHBOURS: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

/** Distances inside `open` from the cells `from` (each at its own start), by a pen moving cell to cell. */
function travel(w: number, h: number, open: Uint8Array, from: readonly number[], start: readonly number[]): Float64Array {
  const dist = new Float64Array(w * h).fill(Infinity);
  // A binary heap of [distance, cell].
  const heap: [number, number][] = [];
  const push = (d: number, c: number): void => {
    heap.push([d, c]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]![0] <= heap[i]![0]) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!];
        i = m;
      }
    }
    return top;
  };
  from.forEach((c, k) => {
    dist[c] = start[k]!;
    push(start[k]!, c);
  });
  while (heap.length > 0) {
    const [d, c] = pop();
    if (d > dist[c]!) continue;
    const x = c % w;
    const y = (c - x) / w;
    for (const [dx, dy, step] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (!open[n] || d + step >= dist[n]!) continue;
      dist[n] = d + step;
      push(d + step, n);
    }
  }
  return dist;
}

/** The cell of `cells` farthest by `dist`; the first of them on a tie. */
function farthest(cells: readonly number[], dist: Float64Array): number {
  let best = cells[0]!;
  for (const c of cells) if (dist[c]! > dist[best]!) best = c;
  return best;
}

/**
 * The writing distances of a letter whose outline is `glyph` (in the units of its line), drawn at the font size
 * `size`. The grid has a margin round the ink wide enough for the rough edge and the haze of chalk. Null for an
 * outline with no ink.
 */
export function writingField(glyph: Path2D, size: number): WritingField | null {
  const b = glyph.bounds;
  const span = Math.max(b.right - b.left, b.bottom - b.top);
  if (!(span > 0)) return null;
  // A small glyph (a dot, a dash) is laid on cells no finer than those of a letter of its size.
  const cell = Math.max(span, 0.25 * size) / CELLS;
  const margin = Math.ceil((0.08 * size) / cell) + 1;
  const w = Math.ceil((b.right - b.left) / cell) + 2 * margin;
  const h = Math.ceil((b.bottom - b.top) / cell) + 2 * margin;
  const x0 = b.left - margin * cell;
  const y0 = b.top - margin * cell;
  const canvas = new Canvas(w, h, { gpu: false });
  const g = canvas.getContext('2d');
  g.scale(1 / cell, 1 / cell);
  g.translate(-x0, -y0);
  // A mask: only its alpha is read, and it never reaches a frame.
  g.fillStyle = 'black';
  g.fill(glyph);
  const alpha = g.getImageData(0, 0, w, h).data;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) ink[i] = alpha[i * 4 + 3]! > 127 ? 1 : 0;

  // The pieces of the ink, and whether the letter has a loop (board that the outside cannot reach).
  const piece = new Int32Array(w * h).fill(-1);
  const pieces: number[][] = [];
  for (let i = 0; i < w * h; i++) {
    if (!ink[i] || piece[i]! >= 0) continue;
    const cells: number[] = [];
    const stack = [i];
    piece[i] = pieces.length;
    while (stack.length > 0) {
      const c = stack.pop()!;
      cells.push(c);
      const x = c % w;
      const y = (c - x) / w;
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (ink[n] && piece[n]! < 0) {
          piece[n] = pieces.length;
          stack.push(n);
        }
      }
    }
    pieces.push(cells);
  }
  if (pieces.length === 0) return null;
  const board = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) board[i] = ink[i] ? 0 : 1;
  const reached = travel(w, h, board, [0], [0]);
  let loop = false;
  for (let i = 0; i < w * h && !loop; i++) if (!ink[i] && !Number.isFinite(reached[i]!)) loop = true;

  // How thick the strokes are: the deepest the ink goes from the board, in cells.
  const depth = travel(w, h, ink, Array.from({ length: w * h }, (_, i) => i).filter((i) => !ink[i]), new Array(w * h).fill(0));
  let thick = 1;
  for (let i = 0; i < w * h; i++) if (ink[i] && depth[i]! > thick && Number.isFinite(depth[i]!)) thick = depth[i]!;
  const soft = Math.max(3, 2 * thick);

  // The pieces in the order a hand writes them: the large ones left to right, then the small ones (dots, accents).
  const largest = Math.max(...pieces.map((p) => p.length));
  const order = pieces
    .map((cells, k) => ({ cells, k, small: cells.length < 0.15 * largest, left: Math.min(...cells.map((c) => c % w)), top: Math.min(...cells.map((c) => Math.floor(c / w))) }))
    .sort((a, b) => Number(a.small) - Number(b.small) || a.left - b.left || a.top - b.top || a.k - b.k);

  const dist = new Float64Array(w * h).fill(Infinity);
  let run = 0;
  for (const { cells } of order) {
    const open = new Uint8Array(w * h);
    for (const c of cells) open[c] = 1;
    // The ends of its longest stroke: the cell farthest from its top, and the cell farthest from that.
    const top = cells.reduce((a, c) => (c < a ? c : a), cells[0]!);
    const a = farthest(cells, travel(w, h, open, [top], [0]));
    const far = travel(w, h, open, [a], [0]);
    const z = farthest(cells, far);
    const score = (c: number): number => Math.floor(c / w) + 0.35 * (c % w);
    const begin = score(a) <= score(z) ? a : z;
    let from = travel(w, h, open, [begin], [0]);
    if (loop) {
      // Round a loop to the left: a short wall just right of the start, down through the stroke.
      const wall = open.slice();
      const bx = begin % w;
      const by = Math.floor(begin / w);
      for (let y = by; y < h && y <= by + Math.ceil(2 * thick) + 1 && open[y * w + bx + 1]; y++) wall[y * w + bx + 1] = 0;
      const round = travel(w, h, wall, [begin], [0]);
      // Unless the wall cuts off part of the piece.
      if (cells.every((c) => !wall[c] || Number.isFinite(round[c]!))) {
        // The wall is written last of what is round it, as the loop closes on it.
        for (const c of cells) {
          if (wall[c]) continue;
          let d = -Infinity;
          for (const n of [c - 1, c + 1]) if (wall[n] && round[n]! > d) d = round[n]!;
          round[c] = Number.isFinite(d) ? d + 1 : 0;
        }
        from = round;
      }
    }
    let most = 0;
    for (const c of cells) {
      dist[c] = run + from[c]!;
      most = Math.max(most, from[c]!);
    }
    // The pen lifts between pieces.
    run += most + soft;
  }
  const end = run - soft;

  // The margin round the ink takes the distance of the ink next to it.
  for (let ring = 0; ring < margin; ring++) {
    const was = dist.slice();
    for (let i = 0; i < w * h; i++) {
      if (Number.isFinite(was[i]!)) continue;
      const x = i % w;
      const y = (i - x) / w;
      let d = Infinity;
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) d = Math.min(d, was[ny * w + nx]!);
      }
      dist[i] = d;
    }
  }
  return { x0, y0, cell, w, h, dist, ink, end, soft };
}

/** How much of a cell shows when a share of its letter is written: 0..1. */
export function shownAt(field: WritingField, share: number, cell: number): number {
  const front = Math.min(1, Math.max(0, share)) * (field.end + field.soft);
  return Math.min(1, Math.max(0, (front - field.dist[cell]!) / field.soft));
}

/** In how many steps the soft front of the pen fades. */
const STEPS = 6;

/**
 * What shows of a letter when a share of it is written: regions of its grid (in the units of its line), each with the
 * opacity it shows at, the whole of it first.
 */
export function writtenBands(field: WritingField, share: number): { alpha: number; region: Path2D }[] {
  const regions = Array.from({ length: STEPS + 1 }, () => null as Path2D | null);
  const { w, h, cell, x0, y0 } = field;
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const level = Math.ceil(shownAt(field, share, y * w + x) * STEPS);
      let e = x + 1;
      while (e < w && Math.ceil(shownAt(field, share, y * w + e) * STEPS) === level) e++;
      if (level > 0) (regions[level] ??= new Path2D()).rect(x0 + x * cell, y0 + y * cell, (e - x) * cell, cell);
      x = e;
    }
  }
  const out: { alpha: number; region: Path2D }[] = [];
  for (let level = STEPS; level > 0; level--) {
    const region = regions[level];
    if (region) out.push({ alpha: (level - 0.5 * Number(level < STEPS)) / STEPS, region });
  }
  return out;
}

/** Where the pen is when a share of a letter is written: the cells of the ink at the middle of its front, as points. */
export function penTips(field: WritingField, share: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < field.w * field.h; i++) {
    if (!field.ink[i]) continue;
    const s = shownAt(field, share, i);
    if (s > 0.35 && s < 0.65) out.push([field.x0 + ((i % field.w) + 0.5) * field.cell, field.y0 + (Math.floor(i / field.w) + 0.5) * field.cell]);
  }
  return out;
}
