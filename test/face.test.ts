import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { mixForms, MOUTH_FORMS, mouthParts, outlineArea } from '../src/character/mouth.ts';
import { browPoints } from '../src/character/expressions.ts';
import { regionFault } from '../src/shape/geometry.ts';
import {
  bakeShot,
  circle,
  compileShot,
  emote,
  evaluate,
  expression,
  EXPRESSIONS,
  eye,
  face,
  frameRaw,
  heightFor,
  IntentError,
  layer,
  MARKS,
  MOUTH_SHAPES,
  region,
  reviewMotion,
  SceneError,
  shot,
  type Face,
  type FaceOptions,
  type Key,
  type SceneNode,
  type ShotSpec,
  type Vec2,
} from '../src/index.ts';

// A face on a head: brows, eyes and a mouth from a few numbers, eight named expressions it switches between at once,
// and the marks of a feeling (emote). What each does, and what each refuses.

const COLOURS = { ink: 'deep.ink', white: 'light.snow' } as const;
const MARK_COLOURS = { blush: 'mid.rose', sweat: 'light.mint', tears: 'accent.azure', anger: 'accent.coral', shock: 'light.cream' } as const;

function make(nodes: SceneNode[], timeline: Key[] = [], seconds = 3): ShotSpec {
  return shot({
    id: 'faces',
    seconds,
    seed: 5,
    palette,
    strings: { en: {} },
    background: { inner: 'deep.night', outer: 'deep.night' },
    atmosphere: 'mid.mist',
    vignette: 0,
    camera: { drift: { speed: 0, wander: 0 }, pushIn: { from: 1, to: 1 } },
    layers: [layer({ id: 'stage', depth: 0, nodes })],
    timeline,
  });
}

const head = (f: Face, at: Vec2 = [0, 0]): SceneNode => circle({ id: `${f.id}-head`, at, r: f.r, fill: 'accent.amber', children: [f.node] });

/** The ids of a node and of everything in it. */
function ids(node: SceneNode): string[] {
  const kids = (node as { children?: readonly SceneNode[] }).children ?? [];
  return [(node as { id: string }).id, ...kids.flatMap(ids)];
}

const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => (e instanceof SceneError || e instanceof IntentError) && re.test(e.message), String(re));

test('face: brows, eyes and a mouth in one group, placed and sized by the radius of the head', () => {
  const f = face({ id: 'hero', r: 100, ...COLOURS, tongue: 'mid.rose' });
  assert.equal(f.node.type, 'group');
  // Oval eyes by default: each a group of its parts.
  const eye = (side: string): string[] => ['', '-rim', '-white', '-iris', '-glint', '-spark', '-lid', '-lash'].map((p) => `hero-eye-${side}${p}`);
  assert.equal(f.eyes, 'oval');
  assert.deepEqual(ids(f.node).sort(), ['hero', 'hero-brow-l', 'hero-brow-r', 'hero-crease-l', 'hero-crease-r', ...eye('l'), ...eye('r'), 'hero-mouth', 'hero-teeth', 'hero-teeth-low', 'hero-tongue'].sort());
  assert.deepEqual(f.brows, ['hero-brow-l', 'hero-brow-r']);
  assert.deepEqual(f.eyeIds, ['hero-eye-l', 'hero-eye-r']);
  assert.equal(f.mouth.id, 'hero-mouth');
  // Twice the head, twice the face: every part where it was, twice as far from the middle.
  const g = face({ id: 'hero', r: 200, ...COLOURS, tongue: 'mid.rose' });
  assert.equal(g.eyeR, 2 * f.eyeR);
  assert.deepEqual(g.eyeAt, f.eyeAt.map(([x, y]) => [2 * x, 2 * y]));
  assert.deepEqual(g.mouth.at, [2 * f.mouth.at[0], 2 * f.mouth.at[1]]);
  // The eyes look down a little, the brows sit over them, the mouth below; left and right mirror each other.
  assert.ok(f.browAt[0][1] < f.eyeAt[0][1] - f.eyeR && f.mouth.at[1] > f.eyeAt[0][1] + f.eyeR);
  assert.equal(f.eyeAt[0][0], -f.eyeAt[1][0]);
  // Moved aside, everything moves with it.
  const turned = face({ id: 'hero', r: 100, ...COLOURS, at: [20, 5] });
  assert.deepEqual(turned.mouth.at, [f.mouth.at[0] + 20, f.mouth.at[1] + 5]);
  // Without a white there are no teeth; without a tongue colour, no tongue. Only the marks given a colour are made.
  const plain = face({ id: 'p', r: 60, ink: 'deep.ink', eyes: 'dot' });
  assert.deepEqual(ids(plain.node).sort(), ['p', 'p-brow-l', 'p-brow-r', 'p-crease-l', 'p-crease-r', 'p-eye-l', 'p-eye-r', 'p-mouth'].sort());
  assert.deepEqual(plain.marks, {});
  const marked = face({ id: 'm', r: 60, ...COLOURS, ...MARK_COLOURS });
  assert.deepEqual(Object.keys(marked.marks).sort(), [...MARKS].sort());
  // The same options, the same face.
  assert.deepEqual(face({ id: 'm', r: 60, ...COLOURS, ...MARK_COLOURS }), marked);
});

test('face: three kinds of eyes: the engine eye, an ink dot, a big eye with an iris; a ring of ink round the white', () => {
  const kind = (o: Partial<FaceOptions>) => face({ id: 'k', r: 100, ...COLOURS, ...o }).node.children!.filter((n) => n.type === 'eye') as unknown as { white: string; pupil: string; iris?: string; rim?: string; r: number }[];
  const [round] = kind({ eyes: 'round' });
  assert.equal(round!.white, 'light.snow');
  assert.ok(!('iris' in round!) && !('rim' in round!));
  const [dot] = kind({ eyes: 'dot' });
  assert.equal(dot!.white, 'deep.ink', 'a dot eye is all ink');
  assert.ok(dot!.r < round!.r);
  const [big] = kind({ eyes: 'big', iris: 'mid.ocean', rim: true });
  assert.equal(big!.iris, 'mid.ocean');
  assert.equal(big!.rim, 'deep.ink');
  assert.ok(big!.r > round!.r);
});

test('face: what it refuses', () => {
  refuses(() => face({ id: '1x', r: 100, ...COLOURS }), /id must be a string of letters/);
  refuses(() => face({ id: 'f', r: 2, ...COLOURS }), /r must be a number in 4\.\.4000/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'square' as never }), /eyes must be one of oval, almond, egg, round, dot, big/);
  refuses(() => face({ id: 'f', r: 100, ink: 'deep.ink' }), /oval eyes need white/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'big' }), /big eyes need iris/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, eyes: 'round', iris: 'mid.ocean' }), /iris is the colour of an almond, oval or big eye/);
  refuses(() => face({ id: 'f', r: 100, ink: 'deep.ink', eyes: 'dot', rim: true }), /a dot eye is all ink already/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, at: [70, 0] }), /at most 0\.6 r/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, expression: 'bored' }), /expression "bored" is not one it knows/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, nose: true } as never), /nose/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, ink: '#000000' as never }), /palette/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, expressions: { odd: { brows: { lift: 0, tilt: 0, arch: 0 }, mouth: 'whistle' as never } } }), /mouth "whistle" is not one of/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, expressions: { odd: { brows: [{ lift: 0, tilt: 0, arch: 0 }] as never, mouth: 'O' } } }), /brows is one form for both, or \[left, right\]/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, expressions: { odd: { brows: { lift: 0, tilt: 90, arch: 0 }, mouth: 'O' } } }), /tilt must be a number in -60\.\.60/);
  refuses(
    () => face({ id: 'f', r: 100, ...COLOURS, expressions: { odd: { brows: { lift: 0, tilt: 0, arch: 0 }, mouth: { w: 10, lift: 0, up: 5, down: 5, full: 1, teeth: 0.6, lower: 0.6, tongue: 0 } } } }),
    /teeth fill more than the whole opening/,
  );
});

test('face: every form of the mouth, and every form between two of them, is a region; so are its teeth and tongue', () => {
  const place = { scale: 1.7, at: [3, 40] as Vec2 };
  const forms = MOUTH_SHAPES.map((s) => MOUTH_FORMS[s]);
  for (const a of forms) {
    for (const b of forms) {
      for (const t of [0, 0.25, 0.5, 0.75]) {
        const parts = mouthParts(place, mixForms(a, b, t));
        for (const [name, points] of Object.entries(parts)) {
          assert.equal(regionFault(points, 1), null, `${name} between ${JSON.stringify(a)} and ${JSON.stringify(b)} at ${t}`);
          assert.ok(outlineArea(points) > 0, `${name} runs clockwise on the stage`);
        }
      }
    }
  }
  // Every named form, and the brows of every expression, can be built as a region.
  for (const s of MOUTH_SHAPES) region({ id: 'm', points: mouthParts(place, MOUTH_FORMS[s]).mouth, fill: 'deep.ink' });
  for (const spec of Object.values(EXPRESSIONS)) for (const b of browPoints({ r: 100, eyes: 'round', browAt: [[-33, -33], [33, -33]] }, spec)) region({ id: 'b', points: b, fill: 'deep.ink' });
  // An open mouth is open, a closed one a line; a smile turns its corners up, a frown down.
  assert.ok(outlineArea(mouthParts(place, MOUTH_FORMS.shout).mouth) > 8 * outlineArea(mouthParts(place, MOUTH_FORMS.closed).mouth));
  const corner = (s: 'smile' | 'frown'): number => mouthParts({ scale: 1, at: [0, 0] }, MOUTH_FORMS[s]).mouth[0]![1];
  assert.ok(corner('smile') < -5 && corner('frown') > 5);
});

type Item = { kind: string; node?: { id: string; node: { shape?: { points: Vec2[] } } }; items?: Item[]; alpha?: number; opacity?: number; shape?: { points: Vec2[] }; xf?: { x: number; y: number; scale: number }; open?: number };

/** The items drawn at a frame, those inside groups and clips with them. */
function items(c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number): Item[] {
  const out: Item[] = [];
  const walk = (list: readonly Item[]): void => {
    for (const i of list) {
      out.push(i);
      if (i.items) walk(i.items);
    }
  };
  walk(evaluate(c, bake, frame, 'en').layers[0]!.items as unknown as Item[]);
  return out;
}

/** The drawn shape of a node at a frame. */
const drawn = (c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number, id: string): Item | undefined =>
  items(c, bake, frame).find((i) => i.kind !== 'group' && i.kind !== 'clip' && i.node?.id === id);

/** The outline a region has at a frame: its keyed or driven shape, or the points of its node. */
function outline(c: ReturnType<typeof compileShot>, bake: Awaited<ReturnType<typeof bakeShot>>, frame: number, id: string): string {
  const item = drawn(c, bake, frame, id)!;
  return JSON.stringify(item.shape?.points ?? item.node!.node.shape!.points);
}

test('expression: the brows and the mouth change at once, on the first frame at or after the moment, and the review takes it as intended', async () => {
  const f = face({ id: 'f', r: 150, ...COLOURS, eyes: 'round', tongue: 'mid.rose', blink: false });
  const timeline = [...expression(f, 'surprised', { at: 1.003 }), ...expression(f, 'angry', { at: 2 })];
  const c = compileShot(make([head(f)], timeline));
  const bake = await bakeShot(c);
  for (const id of ['f-brow-l', 'f-brow-r', 'f-mouth', 'f-teeth', 'f-tongue']) {
    assert.equal(outline(c, bake, 60, id), outline(c, bake, 0, id), `${id} keeps its outline to frame 60`);
    assert.notEqual(outline(c, bake, 61, id), outline(c, bake, 60, id), `${id} has its new outline whole on frame 61`);
    assert.equal(outline(c, bake, 61, id), outline(c, bake, 119, id), `${id} keeps it to the next switch`);
  }
  // The outline it has is the expression's own.
  const want = face({ id: 'f', r: 150, ...COLOURS, eyes: 'round', tongue: 'mid.rose', expression: 'surprised' });
  const node = (g: Face, id: string): string => JSON.stringify((g.node.children!.find((n) => (n as { id: string }).id === id) as unknown as { shape: { points: Vec2[] } }).shape.points);
  assert.equal(outline(c, bake, 61, 'f-mouth'), node(want, 'f-mouth'));
  assert.equal(outline(c, bake, 61, 'f-brow-r'), node(want, 'f-brow-r'));
  // The eyes are wide within a few frames of it: their size and their lids.
  const eyeAt = (frame: number) => drawn(c, bake, frame, 'f-eye-l')!;
  assert.ok(Math.abs(eyeAt(64).xf!.scale / eyeAt(0).xf!.scale - EXPRESSIONS.surprised!.wide!) < 1e-6);
  assert.ok(Math.abs(eyeAt(125).open! - (EXPRESSIONS.angry!.eyes as number)) < 1e-6);
  // No jump, no abrupt start or stop: a switch is a drawing that changes.
  const findings = reviewMotion(c, bake).report.findings.filter((x) => x.subject.startsWith('f-'));
  assert.deepEqual(findings.map((x) => `${x.kind} ${x.subject} ${x.channel} f${x.from}`), []);
});

test('expression: a face may leave its mouth out of a switch, add expressions and change its own; what it refuses', () => {
  const f = face({ id: 'f', r: 100, ...COLOURS, eyes: 'round', expressions: { smug: { brows: [{ lift: 0, tilt: 8, arch: 2 }, { lift: 6, tilt: -4, arch: 6 }], eyes: 0.6, mouth: 'smile' } } });
  const keys = expression(f, 'smug', { at: 1 });
  const targets = (k: Key[]): string[] => [...new Set(k.map((x) => (x as { target: string }).target))].sort();
  assert.deepEqual(targets(keys), ['f-brow-l', 'f-brow-r', 'f-crease-l', 'f-crease-r', 'f-eye-l', 'f-eye-r', 'f-mouth', 'f-teeth', 'f-teeth-low']);
  assert.deepEqual(targets(expression(f, 'smug', { at: 1, mouth: false })), ['f-brow-l', 'f-brow-r', 'f-crease-l', 'f-crease-r', 'f-eye-l', 'f-eye-r']);
  // Every face knows the eight; the same switch, the same keys.
  assert.deepEqual(Object.keys(f.expressions).slice(0, 8), ['neutral', 'happy', 'sad', 'angry', 'surprised', 'scared', 'doubtful', 'shouting']);
  assert.deepEqual(expression(f, 'sad', { at: 2 }), expression(f, 'sad', { at: 2 }));
  refuses(() => expression(f, 'bored', { at: 1 }), /knows no expression "bored"; it knows neutral, happy/);
  refuses(() => expression(f, 'toString', { at: 1 }), /knows no expression "toString"/);
  refuses(() => expression(f, 'sad', { at: Number.NaN }), /at must be a number/);
  refuses(() => expression(f, 'sad', { at: 1, dur: 0.2 } as never), /unknown option "dur"/);
  refuses(() => expression(f, 'sad', { at: 1, mouth: 'no' as never }), /mouth must be true or false/);
  refuses(() => expression({ id: 'x' } as never, 'sad', { at: 1 }), /the first argument is a face/);
});

test('emote: each mark shows for a while and goes, in the review without a jump; what it refuses', async () => {
  const f = face({ id: 'f', r: 150, ...COLOURS, ...MARK_COLOURS });
  const timeline = MARKS.flatMap((m) => emote(f, m, { at: 0.5, dur: 1.5 }));
  const c = compileShot(make([head(f)], timeline));
  const bake = await bakeShot(c);
  // How much of a mark is seen: the most opaque of its shapes that are drawn.
  const shown = (frame: number, id: string): number =>
    Math.max(0, ...items(c, bake, frame).filter((i) => i.kind !== 'group' && i.kind !== 'clip' && (i.node?.id === id || i.node?.id.startsWith(`${id}-`))).map((i) => i.alpha ?? 0));
  for (const m of MARKS) {
    assert.equal(shown(10, `f-${m}`), 0, `${m} is hidden before`);
    assert.ok(shown(75, `f-${m}`) > 0.9, `${m} is shown`);
    assert.equal(shown(150, `f-${m}`), 0, `${m} is gone after`);
  }
  // The drop slides down; the tears run longer.
  const at = (frame: number, id: string) => drawn(c, bake, frame, id)!.xf!;
  assert.ok(at(110, 'f-sweat-drop').y > at(60, 'f-sweat-drop').y + 30);
  assert.notEqual(outline(c, bake, 80, 'f-tears-l'), outline(c, bake, 40, 'f-tears-l'));
  const findings = reviewMotion(c, bake).report.findings.filter((x) => x.subject.startsWith('f-'));
  assert.deepEqual(findings.map((x) => `${x.kind} ${x.subject} ${x.channel} f${x.from}`), []);
  // What it refuses.
  const bare = face({ id: 'b', r: 100, ...COLOURS });
  refuses(() => emote(bare, 'blush', { at: 1 }), /the face has no blush; give face\(\) a blush colour/);
  refuses(() => emote(f, 'wink' as never, { at: 1 }), /the mark is one of blush, sweat, tears, anger, shock/);
  refuses(() => emote(f, 'sweat', { at: 1, dur: 0.1 }), /dur must be a number of seconds in 0\.4\.\.600/);
  refuses(() => emote(f, 'sweat', { at: 1, fade: 1 } as never), /unknown option "fade"/);
  refuses(() => emote({} as never, 'sweat', { at: 1 }), /the first argument is a face/);
  assert.throws(() => compileShot(make([head(f)], [...emote(f, 'blush', { at: 0.5 }), ...emote(f, 'blush', { at: 1 })])), /drives its opacity before the previous drive of it has ended/);
});

// --- The eye's iris and rim --------------------------------------------------------------------------------------

const WIDTH = 960;
const K = WIDTH / 1920;

async function pixel(nodes: SceneNode[], x: number, y: number): Promise<[number, number, number]> {
  const c = compileShot(make(nodes));
  const px = await frameRaw(c, await bakeShot(c), 0, { width: WIDTH, lang: 'en', gpu: false });
  const i = (Math.round(heightFor(WIDTH) / 2 + y * K) * WIDTH + Math.round(WIDTH / 2 + x * K)) * 4;
  return [px[i]!, px[i + 1]!, px[i + 2]!];
}

test('eye: an iris round a smaller pupil, and a ring of ink round the white, each only when given', async () => {
  const base = { id: 'e', r: 200, white: 'light.snow', pupil: 'deep.abyss', blink: false } as const;
  assert.ok(!('iris' in eye(base)) && !('rim' in eye(base)));
  // Halfway out along the iris, below its middle (away from the glints), the iris colour shows; without an iris, the white.
  const isBlueish = ([r, , b]: readonly number[]): boolean => b! > r! + 40 && b! > 120;
  const isWhite = ([r, g, b]: readonly number[]): boolean => r! + g! + b! > 600;
  assert.ok(isBlueish(await pixel([eye({ ...base, iris: 'mid.ocean' })], 0, 110)));
  assert.ok(isWhite(await pixel([eye(base)], 0, 125)));
  // Just outside the white, the ring; without it, the night behind.
  const isDark = ([r, g, b]: readonly number[]): boolean => r! + g! + b! < 120;
  assert.ok(isDark(await pixel([circle({ id: 'bg', r: 400, fill: 'light.cream', lit: false }), eye({ ...base, rim: 'deep.ink' })], 0, 220)));
  assert.ok(!isDark(await pixel([circle({ id: 'bg', r: 400, fill: 'light.cream', lit: false }), eye(base)], 0, 220)));
  refuses(() => eye({ ...base, iris: '#2060ff' as never }), /palette/);
  refuses(() => eye({ ...base, rim: 'nothing.here' as never }), /nothing\.here|palette/);
});
