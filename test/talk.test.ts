import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { readWav, writeWav } from '../src/audio/wav.ts';
import { formArea, MOUTH_FORMS, mouthParts, outlineArea } from '../src/character/mouth.ts';
import { regionFault } from '../src/shape/geometry.ts';
import { flickers, loudness, MIN_TURN, openings, steady, TALK_AREA, TALK_EDGE, talkForms, turnsOf } from '../src/character/talk.ts';
import {
  bakeShot,
  circle,
  compileShot,
  envelopeOf,
  evaluate,
  expression,
  face,
  FPS,
  IntentError,
  layer,
  reviewMotion,
  Rng,
  shot,
  talk,
  type Envelope,
  type Key,
  type Vec2,
} from '../src/index.ts';

// A mouth that talks from the loudness of a voice: the envelope a scene reads from its own voice track (envelopeOf
// makes it from a WAV here, the engine reads no file), the opening in step with it, shut in its silences, and never
// opening and shutting faster than an eye can follow.

/** A voice of syllables, a buzz made louder and softer, with silence before, after and in the middle; as a WAV. */
function voiceWav(seconds: number, seed: number): Uint8Array {
  const rate = 16000;
  const rng = new Rng(seed, 'voice');
  const syllables: [number, number, number][] = [];
  for (let t = 0.15; t < seconds - 0.3; ) {
    if (Math.abs(t - seconds / 2) < 0.15) {
      t += 0.4;
      continue;
    }
    const len = rng.range(0.1, 0.22);
    syllables.push([t, len, rng.range(0.35, 1)]);
    t += len + rng.range(0.02, 0.09);
  }
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) {
    const s = i / rate;
    let a = 0;
    for (const [at, len, loud] of syllables) if (s >= at && s < at + len) a = Math.max(a, loud * Math.sin((Math.PI * (s - at)) / len) ** 0.6);
    out[i] = 0.5 * a * (Math.sin(2 * Math.PI * 140 * s) * 0.6 + Math.sin(2 * Math.PI * 420 * s) * 0.25 + (rng.next() - 0.5) * 0.15) + (rng.next() - 0.5) * 0.002;
  }
  return writeWav([out], rate, 16);
}

const voice = (seconds: number, seed: number): Envelope => envelopeOf(readWav(voiceWav(seconds, seed), 'voice.wav'), { rate: 100 });

/** The longest run of an envelope's samples below 0.05 between its first and last tenth: [first, past the last]. */
function silence(env: Envelope): [number, number] {
  let best: [number, number] = [0, 0];
  let start = -1;
  const n = env.samples.length;
  for (let i = Math.round(n / 10); i <= Math.round((9 * n) / 10); i++) {
    if (env.samples[i]! < 0.05 && i < Math.round((9 * n) / 10)) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start > best[1] - best[0]) best = [start, i];
      start = -1;
    }
  }
  return best;
}

const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => e instanceof IntentError && re.test(e.message), String(re));

test('envelopeOf: the loudness of a sound, 0 in its silence and 1 at its loudest; what it refuses', () => {
  const env = voice(2.2, 1);
  assert.equal(env.rate, 100);
  assert.equal(env.samples.length, 221);
  assert.equal(Math.max(...env.samples), 1);
  // Silence before the first syllable, and a pause of more than 0.15 s in the middle.
  assert.ok(env.samples.slice(0, 12).every((v) => v < 0.05));
  const pause = silence(env);
  assert.ok(pause[1] - pause[0] >= 15 && pause[0] > 60 && pause[1] < 160, JSON.stringify(pause));
  assert.deepEqual(voice(2.2, 1), env, 'the same sound, the same envelope');
  assert.equal(envelopeOf({ rate: 8000, channels: [new Float32Array(8000)] }).samples.length, 61);
  refuses(() => envelopeOf({ rate: 8000, channels: [] }), /expected a decoded sound/);
  refuses(() => envelopeOf({ rate: 8000, channels: [new Float32Array(10)] }, { rate: 0 }), /rate must be values a second, 1\.\.1000/);
  refuses(() => envelopeOf({ rate: 8000, channels: [new Float32Array(10)] }, { range: 2 }), /range must be decibels, 6\.\.120/);
});

/** A shot with a talking face, and its mouth's area and the envelope at every frame of the talk. */
async function talking(env: Envelope, at: number, dur: number, extra: Key[] = []) {
  const f = face({ id: 'f', r: 200, ink: 'deep.ink', white: 'light.snow', tongue: 'mid.rose', blink: false });
  const c = compileShot(
    shot({
      id: 'talk',
      seconds: at + dur + 0.3,
      seed: 2,
      palette,
      strings: { en: {} },
      background: { inner: 'deep.night', outer: 'deep.night' },
      atmosphere: 'mid.mist',
      camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
      layers: [layer({ id: 'stage', depth: 0, nodes: [circle({ id: 'head', r: 200, fill: 'accent.amber', children: [f.node] })] })],
      timeline: [...talk(f, { at, envelope: env, dur }), ...extra],
    }),
  );
  const bake = await bakeShot(c);
  const area: number[] = [];
  const loud: number[] = [];
  for (let frame = Math.round(at * FPS); frame <= Math.round((at + dur) * FPS); frame++) {
    const item = evaluate(c, bake, frame, 'en').layers[0]!.items.find((i) => i.kind === 'shape' && i.node.id === 'f-mouth') as { shape?: { points: Vec2[] } };
    area.push(outlineArea(item.shape!.points));
    const x = (frame / FPS - at) * env.rate;
    const lo = Math.floor(x);
    loud.push(env.samples[lo]! + (env.samples[Math.min(lo + 1, env.samples.length - 1)]! - env.samples[lo]!) * (x - lo));
  }
  return { f, c, bake, area, loud };
}

function correlation(a: readonly number[], b: readonly number[]): number {
  const mean = (x: readonly number[]): number => x.reduce((s, v) => s + v, 0) / x.length;
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    ab += (a[i]! - ma) * (b[i]! - mb);
    aa += (a[i]! - ma) ** 2;
    bb += (b[i]! - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb);
}

test('talk: over two seconds of a voice the area of the mouth follows its loudness (correlation above 0.8), and the review finds nothing', async () => {
  for (const seed of [1, 2, 3]) {
    const { c, bake, area, loud } = await talking(voice(2.2, seed), 0.1, 2.2);
    const r = correlation(area, loud);
    assert.ok(r > 0.8, `voice ${seed}: the area of the mouth and the loudness correlate at ${r.toFixed(3)}`);
    const findings = reviewMotion(c, bake).report.findings.filter((x) => x.subject.startsWith('f-'));
    assert.deepEqual(findings.map((x) => `${x.kind} ${x.subject} ${x.channel} f${x.from}`), [], `voice ${seed}`);
  }
});

test('talk: the mouth is shut in a silence and at both ends, and takes its rest form', async () => {
  const env = voice(2.2, 4);
  const { area } = await talking(env, 0.1, 2.2);
  // The area of the closed mouth, for a head of radius 200: twice the units of a head of 100 each way.
  const shut = formArea(MOUTH_FORMS.closed) * 4;
  // The pause in the middle of the voice, past the reach of the smoothing (about 0.1 s) at each side.
  const [a, b] = silence(env).map((i) => Math.round((i / env.rate) * FPS)) as [number, number];
  assert.ok(b - a >= 9);
  for (let i = a + 7; i <= b - 7; i++) assert.ok(Math.abs(area[i]! - shut) < 1e-6, `frame ${i} of the talk is shut: ${area[i]}`);
  assert.ok(area.slice(a, b).some((v) => Math.abs(v - shut) < 1e-6));
  assert.ok(Math.abs(area[0]! - shut) < 1e-6 && Math.abs(area.at(-1)! - shut) < 1e-6);
  // Its rest may be another form: a frown that talks frowns in its silences.
  const f = face({ id: 'g', r: 100, ink: 'deep.ink', eyes: 'dot' });
  const keys = talk(f.mouth, { at: 0, envelope: voice(2.2, 4), rest: 'frown' }) as unknown as { points: number[][] }[];
  const last = keys[0]!.points.at(-1)!;
  const frown = f.mouth.scale * f.mouth.scale * formArea(MOUTH_FORMS.frown);
  const pts: Vec2[] = [];
  for (let i = 0; i < last.length; i += 2) pts.push([last[i]!, last[i + 1]!]);
  assert.ok(Math.abs(outlineArea(pts) - frown) < 1e-6);
});

test('talk: it never opens and shuts faster than an eye can follow, whatever the loudness does', () => {
  const rng = new Rng(11, 'noise');
  for (let k = 0; k < 40; k++) {
    // Noise at the frame rate and faster: the worst a voice can do.
    const rate = [30, 60, 100, 240][k % 4]!;
    const samples = Array.from({ length: rate * 3 }, () => (rng.next() < 0.2 ? 0 : rng.next()));
    const count = Math.round(2.9 * FPS) + 1;
    const open = openings(loudness({ rate, samples }, { from: 0, at: 0, dur: 2.9, first: 0, count }));
    assert.deepEqual(flickers(open), [], `noise ${k} at ${rate} a second`);
    assert.ok(open.every((v) => v >= 0 && v <= 1));
    assert.equal(open[0], 0);
    assert.equal(open.at(-1), 0);
  }
  // A series that does not flicker comes back as it was; one that does is changed only round the flicker.
  const calm = Array.from({ length: 60 }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 30));
  assert.deepEqual(steady(calm), calm);
  const wobble = calm.map((v, i) => (i >= 40 && i <= 44 ? v + (i % 2 === 0 ? 0.15 : -0.15) : v));
  const fixed = steady(wobble);
  assert.deepEqual(flickers(fixed), []);
  assert.deepEqual(fixed.slice(0, 28), wobble.slice(0, 28));
  assert.ok(turnsOf(wobble).length > turnsOf(fixed).length);
  assert.ok(MIN_TURN >= 4);
});

test('talk: the area is in step with the opening whatever the form, and each syllable takes another form than the last', () => {
  const open = [0, 0.1, 0.5, 0.9, 0.6, 0.2, 0.1, 0.4, 0.8, 1, 0.7, 0.3, 0, 0, 0.3, 0.7, 0.4, 0];
  const forms = talkForms(open, MOUTH_FORMS.closed, 'seed');
  const rest = formArea(MOUTH_FORMS.closed);
  forms.forEach((f, i) => assert.ok(Math.abs(formArea(f) - (rest + (TALK_AREA - rest) * open[i]!)) < 1e-6, `frame ${i}`));
  // The syllables, at their widest: frames 3, 9 and 15; no two running alike.
  const w = [3, 9, 15].map((i) => forms[i]!.w);
  assert.ok(w[0] !== w[1] && w[1] !== w[2], JSON.stringify(w));
  assert.deepEqual(talkForms(open, MOUTH_FORMS.closed, 'seed'), forms, 'the same seed, the same forms');
  // Every form it takes, from every rest, is a region: its mouth, its teeth and its tongue.
  const ramp = Array.from({ length: 41 }, (_, i) => (i % 10) / 9);
  for (const rest of Object.values(MOUTH_FORMS)) {
    for (const f of talkForms(ramp, rest, 'any')) for (const points of Object.values(mouthParts({ scale: 1, at: [0, 0] }, f))) assert.equal(regionFault(points, 1), null);
  }
});

/** The points of the outline an evaluated frame gives a node. */
function outlineAt(c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number, id: string): Vec2[] {
  type It = { kind: string; node?: { id: string }; items?: It[]; shape?: { points: Vec2[] } };
  const flat = (list: readonly It[]): It[] => list.flatMap((i) => [i, ...flat(i.items ?? [])]);
  const item = flat(evaluate(c, bake, frame, 'en').layers[0]!.items as unknown as It[]).find((i) => i.kind === 'shape' && i.node?.id === id);
  return item!.shape!.points;
}

const same = (a: readonly Vec2[], b: readonly Vec2[]): boolean => a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1]) < 1e-6);

test('talk: an expression that falls in a talk switches the brows at once and the mouth at its next shut frame, and the review finds nothing', async () => {
  const env = voice(2.2, 5);
  const g = face({ id: 'f', r: 200, ink: 'deep.ink', white: 'light.snow', tongue: 'mid.rose', blink: false });
  // Given before the talk, in the order of time: a frown in the middle of a phrase, a smile at its end.
  const moods = [...expression(g, 'angry', { at: 0.5 }), ...expression(g, 'happy', { at: 2.0 })];
  const keys = talk(g, { at: 0.1, envelope: env, dur: 2.2 });
  const c = compileShot(
    shot({
      id: 'moods',
      seconds: 2.8,
      seed: 2,
      palette,
      strings: { en: {} },
      background: { inner: 'deep.night', outer: 'deep.night' },
      atmosphere: 'mid.mist',
      camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
      layers: [layer({ id: 'stage', depth: 0, nodes: [circle({ id: 'head', r: 200, fill: 'accent.amber', children: [g.node] })] })],
      timeline: [...moods, ...keys],
    }),
  );
  const bake = await bakeShot(c);
  const parts = (name: 'closed' | 'grimace' | 'smile') => mouthParts(g.mouth, MOUTH_FORMS[name]);
  const browOf = (name: string) => (expression(face({ id: 'x', r: 200, ink: 'deep.ink', white: 'light.snow' }), name, { at: 0, mouth: false })[0] as unknown as { points: Vec2[] }).points;
  // The brows: at once, on the frame of the moment.
  assert.ok(same(outlineAt(c, bake, 29, 'f-brow-l'), browOf('neutral')));
  assert.ok(same(outlineAt(c, bake, 30, 'f-brow-l'), browOf('angry')));
  assert.ok(same(outlineAt(c, bake, 120, 'f-brow-l'), browOf('happy')));
  // The mouth: its rest changes once to each, on a frame where it is shut, and not before the moment.
  const switches = keys.filter((k) => k.kind === 'swap' && k.target === 'f-mouth').map((k) => Math.round(k.at * FPS));
  assert.equal(switches.length, 2, JSON.stringify(switches));
  const [s1, s2] = switches as [number, number];
  assert.ok(s1 >= 30 && s2 >= 120, JSON.stringify(switches));
  assert.ok(same(outlineAt(c, bake, s1, 'f-mouth'), parts('grimace').mouth), 'shut in the frown');
  assert.ok(same(outlineAt(c, bake, s2, 'f-mouth'), parts('smile').mouth), 'shut in the smile');
  assert.ok(!same(outlineAt(c, bake, s1 - 1, 'f-mouth'), parts('grimace').mouth));
  // Between the moment and the switch it talks on round the old rest: a frame there is shut in it, or open.
  for (let i = 30; i < s1; i++) assert.ok(!same(outlineAt(c, bake, i, 'f-mouth'), parts('grimace').mouth), `frame ${i}`);
  // Before the talk and after it, the mouth is the expression's, its teeth too.
  const end = Math.round((0.1 + 2.2) * FPS) + TALK_EDGE;
  assert.ok(same(outlineAt(c, bake, end + 5, 'f-mouth'), parts('smile').mouth));
  assert.ok(same(outlineAt(c, bake, end + 5, 'f-teeth'), parts('smile').teeth));
  // The talk still follows the voice: how far the mouth is open past its rest, whatever the rest.
  const opening: number[] = [];
  const loud: number[] = [];
  for (let frame = 6; frame <= 138; frame++) {
    const rest = formArea(MOUTH_FORMS[frame < s1 ? 'closed' : frame < s2 ? 'grimace' : 'smile']);
    const top = Math.max(TALK_AREA, 1.6 * rest);
    opening.push((outlineArea(outlineAt(c, bake, frame, 'f-mouth')) / g.mouth.scale ** 2 - rest) / (top - rest));
    const x = (frame / FPS - 0.1) * env.rate;
    const lo = Math.floor(x);
    loud.push(env.samples[lo]! + (env.samples[Math.min(lo + 1, env.samples.length - 1)]! - env.samples[lo]!) * (x - lo));
  }
  assert.ok(correlation(opening, loud) > 0.8, String(correlation(opening, loud)));
  const findings = reviewMotion(c, bake).report.findings.filter((x) => x.subject.startsWith('f-'));
  assert.deepEqual(findings.map((x) => `${x.kind} ${x.subject} ${x.channel} f${x.from}`), []);
});

test('talk: edges outside hears the voice from its first frame, inside keeps every move within the talk', () => {
  const envelope = { rate: 60, samples: Array.from({ length: 61 }, () => 1) };
  const mk = (edges?: 'outside' | 'inside') => talk(face({ id: 'e', r: 100, ink: 'deep.ink', eyes: 'dot' }), { at: 0.5, envelope, ...(edges ? { edges } : {}) }) as unknown as { at: number; dur: number; points: number[][] }[];
  const out = mk()[0]!;
  const inside = mk('inside')[0]!;
  assert.deepEqual(mk('outside'), mk());
  assert.ok(Math.abs(out.at - (30 - TALK_EDGE) / FPS) < 1e-9 && Math.abs(out.at + out.dur - (90 + TALK_EDGE) / FPS) < 1e-9);
  assert.ok(Math.abs(inside.at - 0.5) < 1e-9 && Math.abs(inside.at + inside.dur - 1.5) < 1e-9);
  const areaAt = (k: { points: number[][] }, i: number): number => {
    const flat = k.points[i]!;
    const pts: Vec2[] = [];
    for (let j = 0; j < flat.length; j += 2) pts.push([flat[j]!, flat[j + 1]!]);
    return outlineArea(pts);
  };
  const shut = formArea(MOUTH_FORMS.closed);
  // Three frames into the voice: open with edges outside; inside, the voice is not heard yet and the mouth has hardly
  // started to open.
  assert.ok(areaAt(out, TALK_EDGE + 3) > shut * 2, String(areaAt(out, TALK_EDGE + 3)));
  assert.ok(areaAt(inside, 3) - shut < (areaAt(out, TALK_EDGE + 3) - shut) / 4, String(areaAt(inside, 3)));
  // Both are shut at their ends.
  for (const k of [out, inside]) assert.ok(Math.abs(areaAt(k, 0) - shut) < 1e-6 && Math.abs(areaAt(k, k.points.length - 1) - shut) < 1e-6);
});

test('talk: a face or its mouth; what it refuses', () => {
  const envelope = { rate: 60, samples: [0, 0.5, 1, 0.5, 0, 0, 0.3, 0] };
  assert.deepEqual(talk(face({ id: 'h', r: 100, ink: 'deep.ink', eyes: 'dot' }), { at: 1, envelope }), talk(face({ id: 'h', r: 100, ink: 'deep.ink', eyes: 'dot' }).mouth, { at: 1, envelope }), 'a face or its mouth');
  const f = face({ id: 'h', r: 100, ink: 'deep.ink', eyes: 'dot' });
  refuses(() => talk({} as never, { at: 0, envelope }), /the first argument is a face's mouth/);
  refuses(() => talk(f, { at: 0, envelope: { rate: 0, samples: [0, 1] } }), /envelope\.rate must be the values a second/);
  refuses(() => talk(f, { at: 0, envelope: { rate: 60, samples: [0.5] } }), /at least two loudness values/);
  refuses(() => talk(f, { at: 0, envelope: { rate: 60, samples: [0, 1.5] } }), /envelope\.samples\[1\] must be a loudness 0\.\.1/);
  refuses(() => talk(f, { at: 0, envelope: { rate: 60, samples: [0, 1], gain: 2 } as never }), /unknown field "gain"/);
  refuses(() => talk(f, { at: -1, envelope }), /at must be the seconds it starts/);
  refuses(() => talk(f, { at: 0, envelope, from: 1 }), /from must be seconds into the envelope/);
  refuses(() => talk(f, { at: 0, envelope, dur: 1 }), /no longer than the envelope has/);
  refuses(() => talk(f, { at: 0, envelope, dur: 0.01 }), /dur must be at least two frames/);
  refuses(() => talk(f, { at: 0, envelope, rest: 'whistle' as never }), /rest "whistle" is not one of/);
  refuses(() => talk(f, { at: 0, envelope, floor: 0.9 }), /floor must be a loudness 0\.\.0\.8/);
  refuses(() => talk(f, { at: 0, envelope, edges: 'both' as never }), /edges must be 'outside'/);
  refuses(() => talk(f, { at: 0.005, envelope, dur: 2 / FPS, edges: 'inside' }), /less than three frames/);
  refuses(() => talk(f, { at: 0, envelope, gain: 1 } as never), /unknown option "gain"/);
  // A mouth says one thing at a time, and a talk follows the expressions given before it.
  talk(f, { at: 1, envelope });
  refuses(() => talk(f, { at: 1.1, envelope }), /a mouth says one thing at a time/);
  refuses(() => expression(f, 'sad', { at: 1.05 }), /give a face's expressions before its talks/);
  refuses(() => expression(f, 'sad', { at: 0.2 }), /give a face's expressions before its talks/);
  assert.ok(expression(f, 'sad', { at: 1.05, mouth: false }).length > 0, 'brows and eyes alone, at any time');
  assert.ok(expression(f, 'sad', { at: 1.5 }).length > 0, 'after the talk');
  // In the order of time, between two talks: the second follows it.
  const k = talk(f, { at: 2, envelope }) as unknown as { points: number[][] }[];
  const parts = mouthParts(f.mouth, MOUTH_FORMS.frown).mouth.flatMap((p) => [p[0], p[1]]);
  assert.deepEqual(k[0]!.points[0], parts.map((v) => v + 0));
});
