import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  checkGlyphs,
  compileShot,
  drawOn,
  evaluate,
  flatItems,
  frameRaw,
  layer,
  layoutText,
  measureText,
  missingInFace,
  rect,
  shot,
  stroke,
  text,
  writeOn,
  type Key,
  type LayerSpec,
  type ShotSpec,
} from '../src/index.ts';
import type { TextItem } from '../src/scene/evaluate.ts';
import type { StrokeNode, TextNode } from '../src/scene/types.ts';
import { fontString } from '../src/text/fonts.ts';
import { writtenRegion } from '../src/text/write-on.ts';

// Chalk lines and chalk letters, the handwritten face, and a text written on.

const WIDTH = 960;

function make(nodes: LayerSpec['nodes'], timeline: readonly Key[] = [], strings: Record<string, string> = {}): ShotSpec {
  return shot({
    id: 'board',
    seconds: 3,
    seed: 3,
    palette,
    strings: { en: { 'board.word': 'Hello', ...strings } },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, tint: 0, nodes })],
    timeline,
  });
}

/** The frame's pixels, and which of them are lit (red above 140) in a box of stage units [x0, y0, x1, y1] round the middle. */
async function litIn(spec: ShotSpec, frame: number, box: readonly [number, number, number, number]): Promise<{ lit: number; dark: number; raw: Uint8Array }> {
  const c = compileShot(spec);
  const raw = await frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false });
  const k = WIDTH / 1920;
  const h = Math.round(1080 * k);
  let lit = 0;
  let dark = 0;
  for (let y = Math.round((box[1] + 540) * k); y < Math.round((box[3] + 540) * k); y++) {
    for (let x = Math.round((box[0] + 960) * k); x < Math.round((box[2] + 960) * k); x++) {
      if (y < 0 || y >= h) continue;
      if (raw[(y * WIDTH + x) * 4]! > 140) lit++;
      else dark++;
    }
  }
  return { lit, dark, raw };
}

test('chalk: a stroke and a text take chalk, seeded by their id unless they give a seed', () => {
  const line = stroke({ id: 'under', points: [[-100, 0], [100, 0]], width: 12, color: 'light.cream', chalk: true }) as StrokeNode;
  assert.equal(line.chalk!.dry, 0.35);
  const again = stroke({ id: 'under', points: [[-100, 0], [100, 0]], width: 12, color: 'light.cream', chalk: true }) as StrokeNode;
  assert.equal(line.chalk!.seed, again.chalk!.seed, 'the same id grains the same');
  const other = stroke({ id: 'over', points: [[-100, 0], [100, 0]], width: 12, color: 'light.cream', chalk: true }) as StrokeNode;
  assert.notEqual(line.chalk!.seed, other.chalk!.seed);
  assert.deepEqual((stroke({ id: 'x', points: [[0, 0], [1, 1]], width: 4, color: 'light.cream', chalk: { dry: 0.6, seed: 9 } }) as StrokeNode).chalk, { dry: 0.6, seed: 9 });
  assert.ok(!('chalk' in stroke({ id: 'x', points: [[0, 0], [1, 1]], width: 4, color: 'light.cream' })), 'a clean line writes no chalk');
  const word = text({ id: 'w', text: 'board.word', ink: 'light.cream', face: 'hand', chalk: true }) as TextNode;
  assert.equal(word.face, 'hand');
  assert.equal(word.chalk!.dry, 0.35);
  assert.ok(!('face' in text({ id: 'w', text: 'board.word', ink: 'light.cream', face: 'sans' })), 'the sans is the default, not written');
});

test('chalk: the refusals say what is wrong', () => {
  const line = { id: 'l', points: [[0, 0], [100, 0]] as [number, number][], width: 8, color: 'light.cream' as const };
  assert.throws(() => stroke({ ...line, chalk: { dry: 1 } }), /chalk\.dry/);
  assert.throws(() => stroke({ ...line, chalk: 'yes' as unknown as true }), /chalk must be true or \{ dry, seed \}/);
  assert.throws(() => stroke({ ...line, chalk: true, dash: [10, 10] }), /leave dash out/);
  assert.throws(() => text({ id: 't', text: 'board.word', ink: 'light.cream', face: 'serif' as 'hand' }), /face must be one of "sans", "hand"/);
  assert.throws(() => text({ id: 't', text: 'board.word', ink: 'light.cream', face: 'hand', count: 3 }), /a counter is set in the engine's sans/);
  assert.throws(() => text({ id: 't', text: 'board.word', ink: 'light.cream', chalk: true, runInk: 'accent.gold' }), /leave runInk out/);
});

test('hand: the handwritten face is its own family, measured and laid out as itself', () => {
  assert.match(fontString(40, 700, 'hand'), /^700 40px skink3-hand, skink3-sans/);
  assert.doesNotMatch(fontString(40, 700), /skink3-hand/);
  assert.notEqual(measureText('Hello there', 60, 700, 'hand'), measureText('Hello there', 60, 700), 'the hand is not the sans');
  const style = { size: 60, minSize: 40, weight: 700, maxWidth: 2000, maxLines: 1 };
  const hand = layoutText('Hello there', { ...style, face: 'hand' });
  assert.equal(hand.face, 'hand');
  assert.equal(hand.width, measureText('Hello there', 60, 700, 'hand'));
  assert.ok(!('face' in layoutText('Hello there', style)), 'a sans layout says no face');
});

test('hand: it has every letter of English, German, French and Spanish, and of Russian; not Greek', () => {
  const alphabets: Record<string, string> = {
    en: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,;:!?\'"()-–—…%&@#*/+=<>$€£',
    de: 'ÄÖÜäöüß„“‚‘»«',
    fr: 'ÀÂÆÇÉÈÊËÎÏÔŒÙÛÜŸàâæçéèêëîïôœùûüÿ«»’',
    es: 'ÁÉÍÑÓÚÜáéíñóúü¿¡',
    ru: 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя№',
  };
  for (const [lang, chars] of Object.entries(alphabets)) assert.deepEqual(missingInFace(chars, 'hand'), [], `${lang}: the hand has all of it`);
  assert.deepEqual(missingInFace('αβγ', 'hand'), ['α', 'β', 'γ'], 'Greek is not in the hand');
  assert.deepEqual(missingInFace('αβγ', 'sans'), [], 'the sans has Greek');
});

test('hand: the glyph check reports a character the hand lacks on a handwritten text, not on a sans one', () => {
  const strings = { 'board.greek': 'Δ = 3' };
  const hand = compileShot(make([text({ id: 't', text: 'board.greek', ink: 'light.cream', face: 'hand' })], [], strings));
  const issues = checkGlyphs(hand, ['en']);
  assert.equal(issues.length, 1);
  assert.match(issues[0]!.message, /the handwritten face has no "Δ" \(U\+0394\)/);
  const sans = compileShot(make([text({ id: 't', text: 'board.greek', ink: 'light.cream' })], [], strings));
  assert.deepEqual(checkGlyphs(sans, ['en']), []);
});

test('writeOn: a text is written on at an even pace, hidden before it starts', async () => {
  const key = writeOn('w', { at: 0.5, dur: 1 });
  assert.equal(key.kind, 'drawOn');
  assert.equal(key.profile, 'steady');
  assert.throws(() => writeOn('w', { at: 0.5, to: 0.5 } as Parameters<typeof writeOn>[1]), /writeOn\("w"\): unknown option to/);
  const spec = make([text({ id: 'w', text: 'board.word', ink: 'light.cream', face: 'hand' })], [key]);
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  const written = (frame: number): number | undefined => (flatItems(evaluate(c, bake, frame, 'en').layers[0]!.items).find((i) => i.kind === 'text') as TextItem).written;
  assert.equal(written(0), 0);
  assert.equal(written(30), 0);
  assert.ok(Math.abs(written(60)! - 0.5) < 1e-6, 'half way at half the time: steady');
  assert.equal(written(120), 1);
  const plain = compileShot(make([text({ id: 'w', text: 'board.word', ink: 'light.cream' })]));
  assert.equal((flatItems(evaluate(plain, await bakeShot(plain), 10, 'en').layers[0]!.items).find((i) => i.kind === 'text') as TextItem).written, undefined, 'a text not written on says nothing');
  assert.throws(() => compileShot(make([rect({ id: 'r', w: 10, h: 10, fill: 'light.cream' })], [writeOn('r', { at: 0 })])), /links, strokes and texts/);
});

test('writeOn: the region written grows letter by letter, line by line, and holds all of it at the end', () => {
  const lines = [
    { text: 'ab c', x: 0, y: 0 },
    { text: 'de', x: 0, y: 80 },
  ];
  const area = (w: number): number =>
    writtenRegion(lines, w, 60, 700, 'hand').reduce((sum, q) => {
      let a = 0;
      for (let i = 0; i < q.length; i += 2) {
        const j = (i + 2) % q.length;
        a += q[i]! * q[j + 1]! - q[j]! * q[i + 1]!;
      }
      return sum + Math.abs(a) / 2;
    }, 0);
  assert.deepEqual(writtenRegion(lines, 0, 60, 700, 'hand'), []);
  let last = 0;
  for (let w = 0.05; w <= 1.0001; w += 0.05) {
    const now = area(w);
    assert.ok(now >= last - 1e-6, `it never shrinks (at ${w.toFixed(2)})`);
    last = now;
  }
  // Five letters: after three of them the first line is whole and the second not begun.
  const three = writtenRegion(lines, 3 / 5, 60, 700, 'hand');
  assert.equal(three.length, 1);
  const end = writtenRegion(lines, 1, 60, 700, 'hand');
  assert.equal(end.length, 2);
  const half = measureText('de', 60, 700, 'hand') / 2;
  assert.ok(end[1]![2]! > half && end[1]![6]! < -half, 'a whole line is boxed past both its ends');
});

test('chalk: a chalk line is grainy and broken where a clean one is solid, the same at every render, and drawn on from its start', async () => {
  const line = (chalk: boolean, keys: readonly Key[] = []): ShotSpec =>
    make([stroke({ id: 'l', points: [[-400, 0], [400, 0]], width: 40, color: 'light.cream', ...(chalk ? { chalk: true } : {}) })], keys);
  const body = [-380, -8, 380, 8] as const;
  const clean = await litIn(line(false), 10, body);
  const dry = await litIn(line(true), 10, body);
  assert.equal(clean.dark, 0, 'a clean line is solid down its middle');
  assert.ok(dry.dark > 0.01 * (dry.lit + dry.dark), `the board shows through chalk (${dry.dark} of ${dry.lit + dry.dark})`);
  assert.ok(dry.lit > 0.6 * (dry.lit + dry.dark), 'and most of it is chalk');
  const twice = await litIn(line(true), 10, body);
  assert.deepEqual(twice.raw, dry.raw, 'the grain is seeded');
  // Drawn on half way: its first half only, with the grain where the whole line has it.
  const half = await litIn(line(true, [drawOn('l', { at: 0, dur: 2, profile: 'steady' })]), 60, [-380, -8, -20, 8]);
  const whole = await litIn(line(true), 60, [-380, -8, -20, 8]);
  assert.deepEqual([half.lit, half.dark], [whole.lit, whole.dark], 'the gaps hold still while it is drawn on');
  assert.equal((await litIn(line(true, [drawOn('l', { at: 0, dur: 2, profile: 'steady' })]), 60, [20, -20, 380, 20])).lit, 0);
});

test('chalk: chalk letters are grainy, and a text written on shows only what the pen has reached', async () => {
  const word = (chalk: boolean, keys: readonly Key[] = []): ShotSpec =>
    make([text({ id: 'w', text: 'board.word', ink: 'light.cream', size: 220, face: 'hand', ...(chalk ? { chalk: true } : {}) })], keys);
  const box = [-300, -120, 300, 100] as const;
  const clean = await litIn(word(false), 10, box);
  const dry = await litIn(word(true), 10, box);
  assert.ok(dry.lit < clean.lit * 0.97 && dry.lit > clean.lit * 0.6, `chalk letters have holes (${dry.lit} of ${clean.lit})`);
  const left = [-300, -120, -150, 100] as const;
  const right = [150, -120, 300, 100] as const;
  const at = await litIn(word(true, [writeOn('w', { at: 0, dur: 2 })]), 60, box);
  assert.ok(at.lit > 0 && at.lit < dry.lit * 0.75, 'half way: part of it');
  assert.ok((await litIn(word(true, [writeOn('w', { at: 0, dur: 2 })]), 60, left)).lit > 0, 'the start is written');
  assert.equal((await litIn(word(true, [writeOn('w', { at: 0, dur: 2 })]), 60, right)).lit, 0, 'the end is not yet');
  assert.equal((await litIn(word(true, [writeOn('w', { at: 0.5, dur: 1 })]), 20, box)).lit, 0, 'nothing before it starts');
});
