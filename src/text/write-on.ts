// Writing a text on: its letters appear one after another, left to right and
// line after line, as a hand writes them. Every letter takes the same time; a
// space takes none. The letters before the one being written are there whole,
// the ones after it not at all; the one being written grows along its strokes
// (render/writing.ts).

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

/** A line of a text as it is drawn: its string, the x of its middle and the y of its baseline. */
export interface WrittenLine {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

/**
 * What of a text is drawn while it is written on: a line written whole, or the line under way. Of the line under
 * way, the glyphs that stand left of `cut` are written; those from `cut` to `end` are the letter being written,
 * `share` (0..1) of it, the `index`-th letter of the text; the rest is not written yet. `cut` and `end` are x from
 * the middle of the line, as its outline is centred.
 */
export type WritingPiece =
  | { readonly line: number; readonly whole: true }
  | { readonly line: number; readonly whole: false; readonly cut: number; readonly end: number; readonly share: number; readonly index: number };

/** True for a character that takes no time to write. */
const BLANK = /\s/u;

/** What of a text is drawn when a share `written` of its letters is written. Nothing when nothing is written. */
export function writingOf(lines: readonly WrittenLine[], written: number, size: number, weight: number, face?: TextFace): WritingPiece[] {
  const counts = lines.map((l) => [...l.text].filter((ch) => !BLANK.test(ch)).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const out: WritingPiece[] = [];
  if (total === 0 || written <= 0) return out;
  let pen = Math.min(1, written) * total;
  let before = 0;
  for (let i = 0; i < lines.length && pen > 1e-9; i++) {
    const line = lines[i]!;
    const n = counts[i]!;
    if (pen >= n - 1e-9) {
      out.push({ line: i, whole: true });
      pen -= n;
      before += n;
      continue;
    }
    // The letter under the pen, and the string of the letters before it.
    const chars = [...line.text];
    let seen = 0;
    let at = 0;
    for (let k = 0; k < chars.length; k++) {
      if (BLANK.test(chars[k]!)) continue;
      if (seen + 1 > pen) {
        at = k;
        break;
      }
      seen++;
    }
    const left = -measureText(line.text, size, weight, face) / 2;
    const start = chars.slice(0, at).join('');
    out.push({
      line: i,
      whole: false,
      cut: left + measureText(start, size, weight, face),
      end: left + measureText(start + chars[at]!, size, weight, face),
      share: pen - seen,
      index: before + seen,
    });
    pen = 0;
  }
  return out;
}
