import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  circle,
  compileShot,
  drive,
  emitter,
  evaluate,
  fadeTo,
  fillTo,
  formatMotionReport,
  group,
  hide,
  IntentError,
  layer,
  link,
  region,
  reshape,
  reviewMotion,
  sceneEvents,
  shot,
  show,
  stroke,
  swap,
  type Key,
  type ShotSpec,
  type Vec2,
} from '../src/index.ts';

// Instant changes (swap, show, hide): a drawing that changes on a frame, as an animator's does. The node's
// visibility, fill or outline takes its new value on the first frame at or after the key's moment, and the motion
// review takes that step as intended: no jump. The same step made by a drive is still a jump.

const CLOSED: Vec2[] = [[-60, -10], [0, -22], [60, -10], [0, 4]];
const OPEN: Vec2[] = [[-60, -10], [0, -30], [60, -10], [0, 50]];

function make(timeline: Key[]): ShotSpec {
  return shot({
    id: 'swaps',
    seconds: 3,
    seed: 1,
    palette,
    strings: { en: {} },
    background: { inner: 'dark.indigo', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    camera: { drift: { speed: 0.5, wander: 0 }, pushIn: { from: 1, to: 1.03 } },
    layers: [
      layer({
        id: 'stage',
        depth: 0,
        nodes: [
          circle({ id: 'lamp', at: [-500, 0], r: 120, fill: 'mid.violet' }),
          group({ id: 'smile', children: [circle({ id: 'dot', at: [0, 220], r: 80, fill: 'accent.amber' })] }),
          region({ id: 'mouth', at: [400, 0], points: CLOSED, fill: 'accent.amber' }),
          stroke({ id: 'line', points: [[-300, -320], [300, -320]], color: 'mid.mist', width: 12 }),
          circle({ id: 'a', at: [-200, -150], r: 40, fill: 'mid.mist' }),
          circle({ id: 'b', at: [200, -150], r: 40, fill: 'mid.mist' }),
          link({ id: 'wire', from: 'a', to: 'b', color: 'mid.mist' }),
          emitter({ id: 'motes', at: [0, 0], area: [400, 200], colors: ['light.snow'], size: [3, 5], life: 2, rate: 10 }),
        ],
      }),
    ],
    timeline,
  });
}

/** A swap of every kind, on frames of their own: a fill, a hide and a show, an outline, a line's colour, a link. */
const SWAPS = (): Key[] => [
  swap('lamp', { at: 1.003, fill: 'accent.amber' }),
  hide('smile', { at: 0.5 }),
  show('smile', { at: 1.5 }),
  swap('mouth', { at: 1.2, points: OPEN }),
  swap('mouth', { at: 2.2, points: CLOSED, fill: 'mid.violet' }),
  swap('line', { at: 2, fill: 'accent.amber' }),
  hide('wire', { at: 0.8 }),
  show('wire', { at: 1.8 }),
  swap('wire', { at: 2.5, fill: 'accent.azure' }),
];

async function review(timeline: Key[]) {
  const c = compileShot(make(timeline));
  const bake = await bakeShot(c);
  return { c, bake, motion: reviewMotion(c, bake) };
}

const list = (r: Awaited<ReturnType<typeof review>>): string[] => r.motion.report.findings.map((f) => `${f.kind} ${f.subject} ${f.channel} f${f.from}-${f.to}`);

test('swap, show, hide: keys of no time; what they refuse', () => {
  assert.deepEqual(swap('lamp', { at: 1, fill: 'accent.amber' }), { kind: 'swap', target: 'lamp', at: 1, fill: 'accent.amber' });
  assert.deepEqual(show('smile', { at: 2 }), { kind: 'swap', target: 'smile', at: 2, opacity: 1 });
  assert.deepEqual(show('smile', { at: 2, to: 0.5 }), { kind: 'swap', target: 'smile', at: 2, opacity: 0.5 });
  assert.deepEqual(hide('smile', { at: 0 }), { kind: 'swap', target: 'smile', at: 0, opacity: 0 });
  assert.deepEqual(swap('mouth', { at: 1, points: OPEN, smooth: 0.5 }).points, OPEN);
  const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => e instanceof IntentError && re.test(e.message), String(re));
  refuses(() => swap('lamp', { at: 1 }), /give fill, points, or both/);
  refuses(() => swap('lamp', { at: 1, fill: '#ff0000' }), /palette reference/);
  refuses(() => swap('lamp', { at: 1, fill: 'accent.amber', dur: 0.2 } as never), /unknown option "dur"/);
  refuses(() => swap('mouth', { at: 1, smooth: 1 } as never), /give fill, points, or both/);
  refuses(() => swap('mouth', { at: 1, fill: 'accent.amber', smooth: 1 }), /smooth joins the new points/);
  refuses(() => swap('mouth', { at: 1, points: [[0, 0]] }), /points must be the new outline/);
  refuses(() => swap('mouth', { at: 1, points: [[0, 0], [1, Number.NaN]] }), /points\[1\]\[1\]/);
  refuses(() => swap('', { at: 1, fill: 'accent.amber' }), /the first argument is the id/);
  refuses(() => swap('lamp', { at: Number.NaN, fill: 'accent.amber' }), /at must be a number/);
  refuses(() => show('smile', { at: 1, to: 0 }), /hide\(\) hides it/);
  refuses(() => show('smile', { at: 1, to: 2 }), /to must be a number in 0..1/);
  refuses(() => hide('smile', { at: 1, to: 0 } as never), /unknown option "to"/);
  // What a node cannot take is refused by the shot, with the node named.
  const shotRefuses = (key: Key, re: RegExp): void => assert.throws(() => compileShot(make([key])), (e: unknown) => e instanceof Error && re.test(e.message), String(re));
  shotRefuses(swap('lamp', { at: 1, points: OPEN }), /swap\("lamp"\) with points cannot target circle "lamp"; it applies to regions and strokes/);
  shotRefuses(swap('smile', { at: 1, fill: 'accent.amber' }), /swap cannot target group "smile"; it applies to shapes \(their fill\), strokes and links/);
  shotRefuses(hide('motes', { at: 1 }), /swap cannot target emitter "motes"/);
  shotRefuses(swap('mouth', { at: 1, points: [[0, 0], [10, 0], [10, 10]] }), /the new outline has 3 points, and "mouth" has 4/);
  shotRefuses(swap('nobody', { at: 1, fill: 'accent.amber' }), /swap targets "nobody", which does not exist/);
  shotRefuses(swap('lamp', { at: 1, fill: 'accent.nothing' }), /accent\.nothing/);
  shotRefuses(hide('lamp', { at: 4 }), /after the shot ends/);
});

test('swap, show, hide: the new value is there whole on the first frame at or after the moment, at any frame', async () => {
  const { c, bake } = await review(SWAPS());
  const item = (frame: number, id: string) => evaluate(c, bake, frame, 'en').layers[0]!.items.find((i) => 'node' in i && (i.node as { id: string }).id === id) as Record<string, unknown> | undefined;
  // The fill: at 1.003 s, between frames 60 and 61: the old colour on 60, the new whole on 61, and from then on.
  assert.equal(item(60, 'lamp')!.fill, item(0, 'lamp')!.fill);
  assert.notEqual(item(61, 'lamp')!.fill, item(60, 'lamp')!.fill);
  assert.equal(item(61, 'lamp')!.fill, item(179, 'lamp')!.fill);
  // Hidden from frame 30 to frame 89, shown again on frame 90.
  const seen = (frame: number): boolean => JSON.stringify(evaluate(c, bake, frame, 'en').layers[0]!.items, (k, v) => (k === 'node' ? v.id : v)).includes('"dot"');
  assert.deepEqual([29, 30, 89, 90].map(seen), [true, false, false, true]);
  // The outline: the closed mouth to frame 71, the open one whole on 72, closed again on frame 132 with a new fill.
  const outline = (frame: number): string => JSON.stringify(item(frame, 'mouth'));
  assert.equal(outline(71), outline(0));
  assert.notEqual(outline(72), outline(71));
  assert.equal(outline(72), outline(131));
  assert.notEqual(outline(132), outline(131));
  assert.equal(item(132, 'mouth')!.fill, item(0, 'lamp')!.fill);
  // A swap makes no event of the sound track.
  assert.deepEqual(sceneEvents(c, bake).map((e) => e.kind), []);
});

test('swap, show, hide: the motion review takes them as intended; a drive that makes the same steps still jumps', async () => {
  const clean = await review(SWAPS());
  assert.deepEqual(list(clean), []);
  // The steps are in the series: the review sees them and leaves them out.
  const s = clean.motion.series.placed[clean.c.byId.get('lamp')!.index]!;
  assert.ok(s.fill![61]! > 0.3, `the fill steps on frame 61 by ${s.fill![61]}`);
  const mouth = clean.motion.series.placed[clean.c.byId.get('mouth')!.index]!;
  assert.ok(mouth.outline![72]! - mouth.outline![71]! > 10, 'the outline steps on frame 72');
  const report = formatMotionReport(clean.motion.report, clean.c);
  assert.match(report, /instant changes \(swap, show, hide\): 9, taken as intended, not as jumps: smile opacity at frame 30/);
  assert.deepEqual(clean.motion.report.swaps!.slice(0, 2), [{ node: 'smile', frame: 30, changes: ['opacity'] }, { node: 'wire', frame: 48, changes: ['opacity'] }]);
  // The same steps by a drive, a fade and a reshape too short to see: each is a jump.
  const leaps = list(
    await review([
      drive('smile', { at: 1, dur: 1 / 60, by: (t) => ({ opacity: t > 0 ? 0 : 1 }) }),
      drive('mouth', { at: 1, dur: 1 / 60, by: (t) => ({ points: t > 0 ? OPEN : CLOSED }) }),
      fadeTo('lamp', { at: 1, to: 0, dur: 0.05 }),
    ]),
  );
  for (const want of ['jump smile opacity f60-61', 'jump mouth outline f60-61', 'jump lamp opacity']) assert.ok(leaps.some((f) => f.startsWith(want)), `${want}: ${leaps.join('; ')}`);
  // A swap on one frame does not hide a jump of the same node elsewhere, nor of another channel on the same frame.
  const mixed = list(await review([swap('mouth', { at: 1, points: OPEN }), drive('mouth', { at: 2, dur: 1 / 60, by: (t) => ({ opacity: t > 0 ? 0 : 1 }) })]));
  assert.deepEqual(mixed, ['jump mouth opacity f120-121']);
});

test('swap, show, hide: a node shown in the middle of its move is judged with the steps it took unseen', async () => {
  // One of two drawings shown in turn (a hand over or under its arm): it moves while hidden, is shown at frame 60, and
  // stops sharply. Its first seen steps stand out only against the rest after them, not against its whole move; a
  // teleport at frame 90 is still a jump.
  const steps: number[] = [];
  for (let f = 0; f <= 120; f++) steps.push(f >= 50 && f <= 60 ? 24 + 2 * (f - 50) : f === 90 ? 300 : ({ 61: 30, 62: 28, 63: 6, 64: 2, 65: 1, 66: 0.5 } as Record<number, number>)[f] ?? 0);
  const x: number[] = [];
  steps.reduce((sum, d, f) => (x[f] = sum + d), -500);
  const move = drive('lamp', { at: 0.5, dur: 1.5, by: (t) => ({ at: [x[Math.round(30 + 60 * t)]!, 0] }) });
  const lamp = (r: Awaited<ReturnType<typeof review>>): string[] => list(r).filter((f) => f.includes(' lamp '));
  assert.deepEqual(lamp(await review([hide('lamp', { at: 0.2 }), show('lamp', { at: 1 }), move])), ['jump lamp position f89-90']);
  // As it would be judged if it were seen all along.
  assert.deepEqual(lamp(await review([move])), ['jump lamp position f89-90']);
});

test('swap, show, hide: they chain with the keys of their channel', async () => {
  // A fade after a hide starts from 0; a fillTo after a swap from the swapped colour; a reshape after a swap from its outline.
  const { c, motion } = await review([
    hide('lamp', { at: 0.5 }),
    fadeTo('lamp', { at: 1, to: 1, dur: 0.5 }),
    swap('mouth', { at: 0.5, fill: 'mid.violet', points: OPEN }),
    fillTo('mouth', { at: 1, to: 'accent.amber', dur: 0.5 }),
    reshape('mouth', { at: 1, points: CLOSED, dur: 0.5 }),
  ]);
  const lamp = motion.series.placed[c.byId.get('lamp')!.index]!;
  const alpha = (frame: number): number => lamp.alpha[frame]!;
  assert.equal(alpha(59), 0);
  assert.ok(alpha(75) > 0.2 && alpha(75) < 0.8, `${alpha(75)}`);
  assert.equal(alpha(95), 1);
  const track = c.byId.get('mouth')!;
  assert.equal(track.fill!.segs[1]!.from, track.fill!.segs[0]!.to);
  assert.deepEqual(track.outline!.segs[1]!.from.points, OPEN);
});
