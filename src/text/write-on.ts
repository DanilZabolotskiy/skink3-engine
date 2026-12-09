// Writing a text on: its letters appear one after another, left to right and
// line after line, as a pen writes them. Every letter takes the same time; a
// space takes none. Within a letter the pen sweeps across it along an edge
// that leans as handwriting does.

import { drawOn, IntentError, type DrawOnKey } from '../motion/intents.ts';
import type { TextFace } from '../scene/types.ts';
import { measureText } from './layout.ts';

/**
 * Writes a text on from `at`, in `dur` seconds (default 1), at an even pace:
 * nothing of it shows before `at`. The same key as drawOn on a text.
 */
export function writeOn(id: string, opts: { at: number; dur?: number; sound?: string | false }): DrawOnKey {
  const extra = Object.keys(opts ?? {}).filter((k) => k !== 'at' && k !== 'dur' && k !== 'sound');
  if (extra.length > 0) throw new IntentError(`writeOn("${id}"): unknown option ${extra.join(', ')}; it takes at, dur and sound`);
  return drawOn(id, { at: opts.at, dur: opts.dur ?? 1, profile: 'steady', ...(opts.sound === undefined ? {} : { sound: opts.sound }) });
}

/** How far the slanted edge of the pen leans, as a share of the size: its top runs this far ahead of its foot. */
const SLANT = 0.1;

/** A line of a text as it is drawn: its string, the x of its middle and the y of its baseline. */
export interface WrittenLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

/**
 * The region of a text written so far, as polygons in the space of the text, for a share `written` of its letters:
 * every line already written whole, and the one under the pen up to where the pen is. Empty when nothing is written.
 */
export function writtenRegion(lines: readonly WrittenLine[], written: number, size: number, weight: number, face?: TextFace): number[][] {
  const counts = lines.map((l) => [...l.text].filter((ch) => !/\s/u.test(ch)).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const out: number[][] = [];
  if (total === 0 || written <= 0) return out;
  let pen = Math.min(1, written) * total;
  const top = -size * 1.15;
  const foot = size * 0.45;
  const lean = SLANT * size;
  for (let i = 0; i < lines.length && pen > 1e-9; i++) {
    const line = lines[i]!;
    const n = counts[i]!;
    const width = measureText(line.text, size, weight, face);
    const left = line.x - width / 2 - size;
    if (pen >= n) {
      // Written whole: the box of the line and more, so that no swash is cut.
      out.push([left, line.y + top, line.x + width / 2 + size, line.y + top, line.x + width / 2 + size, line.y + foot, left, line.y + foot]);
      pen -= n;
      continue;
    }
    // The letter under the pen: the share of its width the pen has crossed.
    const chars = [...line.text];
    let seen = 0;
    let at = 0;
    for (let k = 0; k < chars.length; k++) {
      if (/\s/u.test(chars[k]!)) continue;
      if (seen + 1 > pen) {
        at = k;
        break;
      }
      seen++;
    }
    const before = chars.slice(0, at).join('');
    const x0 = line.x - width / 2 + measureText(before, size, weight, face);
    const x1 = line.x - width / 2 + measureText(before + chars[at]!, size, weight, face);
    // Across the letter, the edge through the pen at half height: where one letter ends the next begins.
    const x = x0 + (x1 - x0) * (pen - seen);
    out.push([left, line.y + top, x + lean, line.y + top, x - lean, line.y + foot, left, line.y + foot]);
    pen = 0;
  }
  return out;
}
