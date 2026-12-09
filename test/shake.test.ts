import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import {
  bakeShot,
  cameraAt,
  circle,
  compileShot,
  cameraTo,
  formatMotionReport,
  frameRaw,
  IntentError,
  layer,
  layerView,
  rect,
  reviewMotion,
  sceneEvents,
  shake,
  shot,
  text,
  type Key,
  type ShotSpec,
} from '../src/index.ts';
import { SHAKE_MAX_AMP, SHAKE_MAX_FREQ, SHAKE_TAIL, shakeEnvelope } from '../src/camera/shake.ts';

// A shake (shake): the picture trembles about its place and dies away. It is a closed-form function of time with a
// fixed seed, so a repeat gives the same pixels; it is an offset on screen laid over whatever the camera does, so the
// motion review judges the camera without it. Each layer takes its weight of it: 1 by default, 0 for a layer fixed
// to the frame.

const WIDTH = 480;

function make(timeline: Key[], seconds = 3): ShotSpec {
  return shot({
    id: 'shaking',
    seconds,
    seed: 2,
    palette,
    strings: { en: { 'label.title': 'Title' } },
    background: { inner: 'dark.indigo', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    camera: { drift: { speed: 0.5, wander: 0 }, pushIn: { from: 1, to: 1.03 } },
    layers: [
      layer({ id: 'far', depth: 1, nodes: [circle({ id: 'hill', at: [-500, 200], r: 260, fill: 'mid.jade', lit: false })] }),
      layer({ id: 'stage', depth: 0, nodes: [rect({ id: 'crate', at: [0, 100], w: 300, h: 220, fill: 'accent.amber' })] }),
      layer({ id: 'titles', depth: 0, parallax: 0, nodes: [text({ id: 'title', text: 'label.title', ink: 'light.cream', at: [0, -400] })] }),
    ],
    timeline,
  });
}

/** Where each layer's picture is at a frame: its offset on screen, in units of the stage. */
function views(spec: ShotSpec, frame: number): [number, number][] {
  const c = compileShot(spec);
  const cam = cameraAt(c.spec.camera, c.cameraNoise, frame, c.frames, c.cameraTrack);
  return c.layers.map((l, i) => {
    const v = layerView(cam, l.parallax, i);
    return [v.tx, v.ty];
  });
}

/** How far each layer's picture is from where it would be without the shake. */
function offsets(spec: ShotSpec, frame: number): [number, number][] {
  const bare = views(make([], spec.seconds), frame);
  return views(spec, frame).map(([x, y], i) => [x - bare[i]![0], y - bare[i]![1]]);
}

async function hash(spec: ShotSpec, frame: number): Promise<string> {
  const c = compileShot(spec);
  return createHash('sha256')
    .update(await frameRaw(c, await bakeShot(c), frame, { width: WIDTH, lang: 'en', gpu: false }))
    .digest('hex');
}

test('shake: a key of the timeline without a node; its defaults; what it refuses', () => {
  assert.deepEqual(shake({ at: 1, amp: 12 }), { kind: 'shake', target: null, at: 1, dur: 0.6, amp: 12, freq: 8, decay: 5, seed: 1 });
  assert.deepEqual(shake({ at: 1, amp: 12, layers: { stage: 1.5, far: 0.3 } }).layers, { far: 0.3, stage: 1.5 });
  const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => e instanceof IntentError && re.test(e.message), String(re));
  refuses(() => shake({ at: 1 } as never), /amp is how far the picture shakes/);
  refuses(() => shake({ at: 1, amp: 0.1 }), /amp must be a number in 0.5..120/);
  refuses(() => shake({ at: 1, amp: SHAKE_MAX_AMP + 1 }), /amp must be a number in 0.5..120/);
  refuses(() => shake({ at: 1, amp: 10, freq: SHAKE_MAX_FREQ + 1 }), /freq must be a number in 1..12/);
  refuses(() => shake({ at: 1, amp: 10, dur: 0.05 }), /dur must be a number in 0.1..600/);
  refuses(() => shake({ at: 1, amp: 10, decay: -1 }), /decay must be a number in 0..60/);
  refuses(() => shake({ at: 1, amp: 10, seed: 1.5 }), /seed must be a whole number/);
  refuses(() => shake({ at: 1, amp: 10, layers: {} }), /layers is empty/);
  refuses(() => shake({ at: 1, amp: 10, layers: { stage: 5 } }), /layers.stage must be a number in 0..4/);
  refuses(() => shake({ at: 1, amp: 10, layers: { stage: -1 } }), /layers.stage must be a number in 0..4/);
  refuses(() => shake({ at: 1, amp: 10, node: 'crate' } as never), /unknown option "node"/);
  refuses(() => shake({ at: Number.NaN, amp: 10 }), /at must be a number/);
  // What the shot holds is checked by the shot.
  assert.throws(() => compileShot(make([shake({ at: 1, amp: 10, layers: { ground: 1 } })])), /names the layer "ground", which does not exist \(layers: far, stage, titles\)/);
  assert.throws(() => compileShot(make([shake({ at: 4, amp: 10 })])), /shake starts at 4 s, after the shot ends/);
});

test('shake: it starts and ends at rest, dies away, and stays within its amplitude', () => {
  const seg = { dur: 0.6, decay: 5 };
  assert.equal(shakeEnvelope(seg, -0.01), 0);
  assert.equal(shakeEnvelope(seg, 0), 1);
  assert.ok(Math.abs(shakeEnvelope(seg, 0.6)) < 1e-12);
  assert.equal(shakeEnvelope(seg, 0.61), 0);
  // It falls by e every 1 / decay seconds up to its tail, then smoothly down to rest.
  assert.ok(Math.abs(shakeEnvelope(seg, 0.2) - Math.exp(-1)) < 1e-12);
  for (let u = 0; u < 0.6; u += 0.01) assert.ok(shakeEnvelope(seg, u + 0.01) <= shakeEnvelope(seg, u) + 1e-12, `${u}`);
  assert.ok(Math.abs(shakeEnvelope({ dur: 3, decay: 0 }, 3 - SHAKE_TAIL) - 1) < 1e-12, 'a shake without decay holds its size to its tail');

  const spec = make([shake({ at: 1, amp: 20 })]);
  const stage = (frame: number): number => Math.hypot(...offsets(spec, frame)[1]!);
  // Still before it and after it; on the frame of its start it has not moved yet.
  for (const frame of [0, 59, 60, 97, 120, 179]) assert.ok(stage(frame) < 1e-9, `frame ${frame}: ${stage(frame)}`);
  const sizes = Array.from({ length: 36 }, (_, i) => stage(61 + i));
  assert.ok(Math.max(...sizes) > 8, `it shakes: ${Math.max(...sizes)}`);
  assert.ok(Math.max(...sizes) <= 20 * Math.SQRT2, 'within its amplitude on each axis');
  // It dies away: its first third is far larger than its last.
  assert.ok(Math.max(...sizes.slice(0, 12)) > 4 * Math.max(...sizes.slice(24)), sizes.map((s) => s.toFixed(1)).join(' '));
  // It starts with a jolt, as on an impact, no faster than its tremor goes, and comes to rest without a step.
  const most = (2 * Math.PI * 8 * 20) / 60;
  for (let frame = 61; frame <= 96; frame++) {
    const [a, b] = [offsets(spec, frame - 1)[1]!, offsets(spec, frame)[1]!];
    assert.ok(Math.abs(b[0] - a[0]) <= most && Math.abs(b[1] - a[1]) <= most, `frame ${frame}`);
  }
  assert.ok(stage(61) > 8 && stage(95) < 0.1, `${stage(61)} ${stage(95)}`);
});

test('shake: each layer takes its weight; a layer fixed to the frame stays still; shakes add up', () => {
  const all = offsets(make([shake({ at: 1, amp: 20 })]), 66);
  assert.deepEqual(all[0], all[1], 'every layer that moves with the camera shakes alike, however far');
  assert.deepEqual(all[2], [0, 0], 'the titles stay still');
  assert.ok(Math.hypot(...all[1]!) > 1);
  const weighted = offsets(make([shake({ at: 1, amp: 20, layers: { far: 0.25, stage: 1.5, titles: 1 } })]), 66);
  for (let axis = 0; axis < 2; axis++) {
    assert.ok(Math.abs(weighted[0]![axis]! - 0.25 * all[1]![axis]!) < 1e-9);
    assert.ok(Math.abs(weighted[1]![axis]! - 1.5 * all[1]![axis]!) < 1e-9);
    assert.ok(Math.abs(weighted[2]![axis]! - all[1]![axis]!) < 1e-9, 'a weight given shakes even a layer fixed to the frame');
  }
  const twice = offsets(make([shake({ at: 1, amp: 20 }), shake({ at: 1, amp: 20 })]), 66);
  assert.ok(Math.abs(twice[1]![0] - 2 * all[1]![0]) < 1e-9 && Math.abs(twice[1]![1] - 2 * all[1]![1]) < 1e-9);
});

test('shake: the same key gives the same pixels; another seed another tremor; outside it the shot is as without it', async () => {
  const spec = make([shake({ at: 1, amp: 30, seed: 4 })]);
  const a = await hash(spec, 66);
  assert.equal(await hash(make([shake({ at: 1, amp: 30, seed: 4 })]), 66), a);
  assert.notEqual(await hash(make([]), 66), a, 'it moves the picture');
  assert.notDeepEqual(offsets(make([shake({ at: 1, amp: 30, seed: 5 })]), 66), offsets(spec, 66));
  for (const frame of [30, 59, 150]) assert.equal(await hash(spec, frame), await hash(make([]), frame), `frame ${frame}`);
  // A shake makes no event of the sound track.
  const c = compileShot(spec);
  assert.deepEqual(sceneEvents(c, await bakeShot(c)).map((e) => e.kind), []);
});

test('shake: the motion review judges the camera without it, and says where it is', async () => {
  const review = async (timeline: Key[]) => {
    const c = compileShot(make(timeline));
    return { c, r: reviewMotion(c, await bakeShot(c)) };
  };
  const plain = await review([]);
  const shaken = await review([shake({ at: 1, amp: 40, freq: 12, decay: 2 }), cameraTo({ at: 2, dur: 0.8, to: [100, 0] })]);
  const keyed = await review([cameraTo({ at: 2, dur: 0.8, to: [100, 0] })]);
  assert.deepEqual(shaken.r.report.findings, keyed.r.report.findings);
  assert.deepEqual(shaken.r.report.camera, keyed.r.report.camera);
  assert.deepEqual(shaken.r.report.layers, keyed.r.report.layers, 'the drift of the layers is the camera\'s, without the shake');
  assert.equal('shakes' in plain.r.report, false);
  assert.deepEqual(shaken.r.report.shakes, [{ from: 61, to: 95, ampPx: 40, freq: 12 }]);
  assert.match(formatMotionReport(shaken.r.report, shaken.c), /shakes: frames 61-95, 40 px at 12 Hz; the camera is judged without them/);
});
