import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { ARCH_CLEAR, ARCH_SPAN, BROW_CLEAR, BROW_SPAN, SIDE_BROW_CLEAR, SIDE_FACE_FROM } from '../src/character/hair.ts';
import { STRAND_WEIGHT } from '../src/character/strands.ts';
import { regionFault } from '../src/shape/geometry.ts';
import { INK_DEFAULTS } from '../src/look/ink.ts';
import type { DriveKey, ReshapeKey } from '../src/motion/intents.ts';
import {
  bakeShot,
  compileShot,
  crowd,
  emote,
  expression,
  face,
  figure,
  group,
  hair,
  HAIR_STRANDS,
  layer,
  reviewMotion,
  shot,
  STRAND_STATES,
  strandsTo,
  type GroupNode,
  type Hair,
  type Key,
  type SceneNode,
  type StrandState,
  type Vec2,
  type View,
} from '../src/index.ts';
import strandShot from './fixtures/figure-strands.ts';
import { FACE, HAIRS, SKINS } from './fixtures/person-palette.ts';

// Line hair is a few tapered strokes of ink from the crown, each a group that sways, holding a group that trembles,
// holding the line. What it does: it is drawn in the colour given, as wide at its root as the outline and out of the
// silhouette; it takes 3 to 6 strands and never one; in every state it keeps off the eyes and the brows; shock springs
// it up and fans it out past where it settles, strain and anger zigzag and tremble, happy curls and bounces, sad and
// tired lie flat on the head, rest leans back; the face's expressions and marks move it, the mark of shock drawing no
// lines then; tremors wait for one another; and the motion review finds nothing in a walk and every state.

const R = 100;
const VIEWS: View[] = ['front', 'right', 'left'];
const isGroup = (n: SceneNode): n is GroupNode => n.type === 'group';

const lines = (h: Hair): GroupNode[] => h.front!.children.filter(isGroup);
const lineOf = (g: GroupNode): SceneNode => (g.children[0] as GroupNode).children[0]!;
const pointsOf = (n: SceneNode): readonly Vec2[] => {
  assert.ok(n.type === 'shape' && n.shape.kind === 'polygon', `${n.id} is a region`);
  return n.shape.points;
};

/** The ribs of a strand's outline, from its root to its tip: the two points across it at each step. */
function ribs(pts: readonly Vec2[]): [Vec2, Vec2][] {
  const n = pts.length;
  const side = (n - 4) / 2;
  const t = pts.reduce((best, p, i) => (Math.hypot(p[0], p[1]) > Math.hypot(pts[best]![0], pts[best]![1]) ? i : best), 0);
  return Array.from({ length: side }, (_, k): [Vec2, Vec2] => [pts[(t - (side - k) + n) % n]!, pts[(t + side - k) % n]!]);
}
const across = (rib: [Vec2, Vec2]): number => Math.hypot(rib[0][0] - rib[1][0], rib[0][1] - rib[1][1]);
/** The middle line of a strand, from its root. */
const middle = (pts: readonly Vec2[]): Vec2[] => ribs(pts).map(([a, b]): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
/** Its width at the root: every point of its round root is as far from the root as half of it, every other farther. */
const rootWidth = (pts: readonly Vec2[]): number => 2 * Math.min(...pts.map((p) => Math.hypot(p[0], p[1])));

/** A point of a strand's own space in the head's, turned `extra` degrees more about its root. */
function place(g: GroupNode, p: Vec2, extra = 0): Vec2 {
  const a = ((g.rotation + extra) * Math.PI) / 180;
  return [g.at[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), g.at[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a)];
}

/** The shapes each strand is reshaped to by a state's keys, in order: [strand][key]. */
function shapes(h: Hair, keys: readonly Key[]): Vec2[][][] {
  return lines(h).map((g) => keys.filter((k): k is ReshapeKey => k.kind === 'reshape' && k.target === `${g.id}-line`).map((k) => k.points.map((p) => [p[0], p[1]] as Vec2)));
}

/** The tip of a strand: the point of its outline farthest from its root. */
const tip = (pts: readonly Vec2[]): Vec2 => pts.reduce((a, p) => (Math.hypot(p[0], p[1]) > Math.hypot(a[0], a[1]) ? p : a));
/** The direction of a strand from its root to its tip in the head's space, degrees in [0, 360). */
const heading = (g: GroupNode, pts: readonly Vec2[]): number => {
  const t = place(g, tip(pts));
  return (((Math.atan2(t[1] - g.at[1], t[0] - g.at[0]) * 180) / Math.PI) % 360 + 360) % 360;
};

const onFace = (view: View, p: Vec2, r: number): boolean =>
  view === 'front'
    ? (Math.abs(p[0]) <= BROW_SPAN * r && p[1] > BROW_CLEAR * r) || (Math.abs(p[0]) <= ARCH_SPAN * r && p[1] > ARCH_CLEAR * r)
    : (view === 'right' ? p[0] : -p[0]) >= SIDE_FACE_FROM * r && p[1] > SIDE_BROW_CLEAR * r;

test('line hair: a few tapered lines of ink from the crown, as wide at the root as the outline, out of the silhouette', () => {
  const h = hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink' });
  assert.equal(h.back, null);
  assert.equal(h.front!.ink, false, 'no outline round the lines, and none of the figure round them');
  assert.equal(lines(h).length, HAIR_STRANDS.default);
  assert.deepEqual(h.locks, lines(h).map((g) => g.id));
  for (const g of lines(h)) {
    assert.ok(g.sway, `${g.id} sways`);
    const line = lineOf(g);
    assert.ok(line.type === 'shape' && line.fill === 'deep.ink' && line.lit === false, `${g.id}: a line of ink, flat`);
    const pts = pointsOf(line);
    assert.equal(pts.length, 28);
    // Its root on the outline of the head, at the crown.
    const d = Math.hypot(g.at[0], g.at[1]) / R;
    assert.ok(d > 0.95 && d < 1, `${g.id} grows from the outline, ${d.toFixed(2)}`);
    assert.ok(Math.abs(((Math.atan2(g.at[1], g.at[0]) * 180) / Math.PI + 360) % 360 - 270) < 30, `${g.id} grows from the crown`);
    // As wide as the outline (1.1 times) at its root, tapering to a point.
    const w = ribs(pts).map(across);
    assert.ok(Math.abs(rootWidth(pts) - STRAND_WEIGHT * INK_DEFAULTS.width) < 1e-6 && Math.abs(w[0]! - rootWidth(pts)) < 1e-6, `${g.id} root ${rootWidth(pts).toFixed(2)}`);
    assert.ok(w.every((x, k) => k === 0 || x < w[k - 1]! + 1e-9) && w.at(-1)! < 0.5 * w[0]!, `${g.id} tapers: ${w.map((x) => x.toFixed(1)).join(' ')}`);
  }
  // From the side they grow just behind the crown, clear of the brow.
  for (const view of ['right', 'left'] as const) {
    for (const g of lines(hair({ id: 'h', r: R, view, style: 'lines', color: 'deep.ink' }))) {
      assert.ok((view === 'right' ? g.at[0] : -g.at[0]) < 0.25 * R && g.at[1] < -0.7 * R, `${view} ${g.id} at the crown, behind the brow`);
    }
  }
  // Their count and length; their width at the root is the outline's on screen, at the size the figure is drawn.
  for (const n of [3, 5, 6]) assert.equal(lines(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', strands: n })).length, n);
  const span = (volume: number): number => Math.max(...lines(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', volume })).map((g) => Math.hypot(...tip(pointsOf(lineOf(g))))));
  assert.ok(span(1.4) > 1.2 * span(0.7), 'volume makes them longer');
  for (const scale of [0.5, 2]) {
    const fig = figure({ id: 'f', scale, skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 }, hair: { style: 'lines', color: 'deep.abyss' } });
    const onScreen = rootWidth(pointsOf(lineOf(lines(fig.hair!)[0]!))) * scale;
    assert.ok(Math.abs(onScreen - STRAND_WEIGHT * 5) < 1e-6, `at scale ${scale} the root is ${onScreen.toFixed(2)} on screen`);
  }
  assert.ok(Math.abs(rootWidth(pointsOf(lineOf(lines(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', weight: 9 }))[0]!))) - 9) < 1e-6, 'weight sets it');
  // A breeze reaches every strand.
  assert.ok(lines(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', breeze: 0.5 })).every((g) => g.sway!.breeze > 0));
  // The same each time; the seed changes their lengths a little.
  assert.equal(JSON.stringify(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', seed: 3 })), JSON.stringify(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', seed: 3 })));
  assert.notEqual(JSON.stringify(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', seed: 4 })), JSON.stringify(hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink', seed: 3 })));
});

test('line hair: in every state, as it trembles and bounces, it keeps off the eyes and the brows, at any count, volume and parting', () => {
  const fails: string[] = [];
  for (const view of VIEWS) {
    for (const strands of [3, 4, 6]) {
      for (const volume of [0.6, 1, 1.6]) {
        for (const parting of [-1, -0.5, 0, 1]) {
          const h = hair({ id: 'h', r: R, view, style: 'lines', color: 'deep.ink', strands, volume, parting });
          const gs = lines(h);
          const rest = gs.map((g) => pointsOf(lineOf(g)));
          for (const state of STRAND_STATES) {
            const all = shapes(h, strandsTo(h, state, { at: 1 }));
            gs.forEach((g, i) => {
              for (const pts of [rest[i]!, ...all[i]!]) {
                for (const extra of [-10, 0, 10]) {
                  const bad = pts.map((p) => place(g, p, extra)).find((p) => onFace(view, p, R));
                  if (bad) fails.push(`${view} ${strands} volume ${volume} parting ${parting} ${state}: ${g.id} at ${bad.map((v) => (v / R).toFixed(2)).join(', ')}`);
                }
              }
            });
          }
        }
      }
    }
  }
  assert.deepEqual(fails.slice(0, 12), []);
});

test('line hair: every shape of every state is one sound outline, on a figure of any size, its zigzags losing corners when small', () => {
  const fails: string[] = [];
  const corners: number[] = [];
  for (const scale of [0.05, 0.3, 0.46, 0.8, 1.22, 3]) {
    for (const volume of [0.6, 1, 1.6]) {
      for (const view of VIEWS) {
        const fig = figure({ id: 'f', scale, view, skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', hair: { style: 'lines', color: 'deep.abyss', strands: 6, volume } });
        const keys = STRAND_STATES.flatMap((state, i) => strandsTo(fig, state, { at: 1 + 2 * i }));
        for (const k of keys) {
          if (k.kind !== 'reshape') continue;
          const fault = regionFault(k.points, 0.7);
          if (fault) fails.push(`scale ${scale} volume ${volume} ${view} ${k.target} at ${k.at}: ${fault}`);
        }
        if (view === 'front' && volume === 1) {
          const anger = keys.find((k): k is ReshapeKey => k.kind === 'reshape' && k.at === 7 && k.target === 'f-hair-front-3-line')!;
          // Corners of the zigzag: where the middle line turns sharply.
          const mid = middle(anger.points);
          let n = 0;
          for (let i = 1; i < mid.length - 1; i++) {
            const a = Math.atan2(mid[i]![1] - mid[i - 1]![1], mid[i]![0] - mid[i - 1]![0]);
            const b = Math.atan2(mid[i + 1]![1] - mid[i]![1], mid[i + 1]![0] - mid[i]![0]);
            if (Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) > 0.5) n++;
          }
          corners.push(n);
        }
      }
    }
  }
  assert.deepEqual(fails.slice(0, 8), []);
  assert.ok(corners[0]! >= 1 && corners.every((n, i) => i === 0 || n >= corners[i - 1]!) && corners.at(-1)! > corners[0]!, `corners by size: ${corners.join(' ')}`);
});

test('line hair: shock springs up and fans out past where it settles; rest leans back; strain and anger zigzag; happy curls; sad and tired lie flat', () => {
  const turned = (pts: readonly Vec2[]): number => {
    // How far the middle line turns from root to tip.
    const mid = middle(pts);
    const n = mid.length;
    let total = 0;
    for (let k = 1; k < n - 1; k++) {
      const a = Math.atan2(mid[k]![1] - mid[k - 1]![1], mid[k]![0] - mid[k - 1]![0]);
      const b = Math.atan2(mid[k + 1]![1] - mid[k]![1], mid[k + 1]![0] - mid[k]![0]);
      total += Math.atan2(Math.sin(b - a), Math.cos(b - a));
    }
    return (total * 180) / Math.PI;
  };
  const zigs = (pts: readonly Vec2[]): number => {
    // How often the middle line changes the way it turns.
    const mid = middle(pts);
    const n = mid.length;
    let flips = 0;
    let last = 0;
    for (let k = 1; k < n - 1; k++) {
      const c = (mid[k]![0] - mid[k - 1]![0]) * (mid[k + 1]![1] - mid[k]![1]) - (mid[k]![1] - mid[k - 1]![1]) * (mid[k + 1]![0] - mid[k]![0]);
      const sign = Math.abs(c) < 1e-6 ? 0 : Math.sign(c);
      if (sign !== 0 && last !== 0 && sign !== last) flips++;
      if (sign !== 0) last = sign;
    }
    return flips;
  };
  for (const view of VIEWS) {
    const h = hair({ id: 'h', r: R, view, style: 'lines', color: 'deep.ink', strands: 5 });
    const gs = lines(h);
    const at = (state: StrandState): Vec2[][][] => shapes(h, strandsTo(h, state, { at: 1 }));
    const spread = (dirs: number[]): number => Math.max(...dirs) - Math.min(...dirs);
    const length = (pts: readonly Vec2[]): number => Math.hypot(...tip(pts));
    // Shock: three keys, up past where it settles, back short of it, and there; up and fanned out.
    const shock = at('shock');
    for (const s of shock) assert.equal(s.length, 3, `${view}: shock overshoots and settles`);
    const settled = gs.map((g, i) => heading(g, shock[i]![2]!));
    for (const d of settled) assert.ok(Math.abs(d - 270) < 62, `${view}: shock stands up, ${d.toFixed(0)}`);
    assert.ok(spread(settled) > 60, `${view}: shock fans out, ${spread(settled).toFixed(0)}`);
    assert.ok(spread(gs.map((g, i) => heading(g, shock[i]![0]!))) > spread(settled) + 10, `${view}: it fans out past where it settles`);
    gs.forEach((_, i) => assert.ok(length(shock[i]![0]!) > length(shock[i]![2]!) && length(shock[i]![1]!) < length(shock[i]![2]!), `${view}: it springs past and back`));
    // Rest: from the side, every strand leans back from its root.
    const rest = at('rest');
    if (view !== 'front') gs.forEach((g, i) => assert.ok((view === 'right' ? 1 : -1) * (place(g, tip(rest[i]![0]!))[0] - g.at[0]) < 0, `${view}: ${g.id} leans back`));
    // Strain and anger: a zigzag, anger's with more corners; rest a soft curve.
    at('strain').forEach((s) => assert.ok(zigs(s[0]!) >= 2, `${view}: strain zigzags, ${zigs(s[0]!)}`));
    at('anger').forEach((s) => assert.ok(zigs(s[0]!) >= 3, `${view}: anger zigzags, ${zigs(s[0]!)}`));
    const thin = hair({ id: 'h', r: R, view, style: 'lines', color: 'deep.ink', strands: 5, weight: 2 });
    shapes(thin, strandsTo(thin, 'anger', { at: 1 })).forEach((s) => assert.ok(zigs(s[0]!) >= 4, `${view}: thin anger zigzags more, ${zigs(s[0]!)}`));
    rest.forEach((s) => assert.ok(zigs(s[0]!) < 2, `${view}: rest is a soft curve`));
    // Happy curls more than rest.
    const happy = at('happy');
    gs.forEach((_, i) => assert.ok(Math.abs(turned(happy[i]![0]!)) > Math.abs(turned(rest[i]![0]!)) + 20, `${view}: happy curls`));
    // Sad and tired: flat on the head, inside its outline, lower than their roots.
    for (const state of ['sad', 'tired'] as const) {
      at(state).forEach((s, i) => {
        const t = place(gs[i]!, tip(s[0]!));
        assert.ok(Math.hypot(t[0], t[1]) < R && t[1] > gs[i]!.at[1], `${view}: ${state} lies flat on the head`);
      });
    }
  }
});

test('line hair: strain and anger tremble for their time, happy bounces, each coming to rest; one tremor waits for another', () => {
  const h = hair({ id: 'h', r: R, style: 'lines', color: 'deep.ink' });
  const quivers = (keys: readonly Key[]): DriveKey[] => keys.filter((k): k is DriveKey => k.kind === 'drive' && k.target.endsWith('-quiver'));
  const swing = (k: DriveKey): { amp: number; flips: number; first: number; last: number } => {
    const r = k.rotation!;
    let flips = 0;
    for (let i = 1; i < r.length; i++) if (Math.sign(r[i]!) !== Math.sign(r[i - 1]!) && r[i] !== 0) flips++;
    return { amp: Math.max(...r.map(Math.abs)), flips, first: Math.abs(r[0]!), last: Math.abs(r[r.length - 1]!) };
  };
  const strain = quivers(strandsTo(h, 'strain', { at: 1, dur: 1.5 }));
  assert.equal(strain.length, h.locks.length);
  for (const k of strain) {
    const s = swing(k);
    assert.ok(k.at === 1 && k.dur === 1.5, 'it trembles for its time');
    assert.ok(s.amp > 2 && s.amp < 8 && s.flips > 15 && s.first < 1e-6 && s.last < 1e-6, `it trembles and stops: ${JSON.stringify(s)}`);
  }
  // Anger given while strain trembles waits for it; a tremor that would run into one given later stops before it.
  const anger = quivers(strandsTo(h, 'anger', { at: 2, dur: 1 }));
  assert.ok(anger.every((k) => Math.abs(k.at - 2.5) < 1e-9 && Math.abs(k.dur - 0.5) < 1e-9), 'anger waits for the strain to end');
  const early = quivers(strandsTo(h, 'happy', { at: 0.4 }));
  assert.ok(early.every((k) => Math.abs(k.at + k.dur - 1) < 1e-9), 'a bounce stops where the strain starts');
  for (const k of early) {
    const s = swing(k);
    assert.ok(s.amp > 3 && s.last < 1e-6, `happy bounces and stops: ${JSON.stringify(s)}`);
  }
  assert.deepEqual(quivers(strandsTo(h, 'strain', { at: 1.2 })), [], 'none at all where there is no room');
  for (const state of ['rest', 'shock', 'sad', 'tired'] as const) assert.deepEqual(quivers(strandsTo(hair({ id: 'g', r: R, style: 'lines', color: 'deep.ink' }), state, { at: 1 })), [], `${state} holds still`);
  // The keys of all of it compile together: no two drives or turns of one node overlap.
  const g = hair({ id: 'g', r: R, style: 'lines', color: 'deep.ink' });
  const timeline = [...strandsTo(g, 'strain', { at: 0.2 }), ...strandsTo(g, 'shock', { at: 0.6 }), ...strandsTo(g, 'anger', { at: 0.9 }), ...strandsTo(g, 'happy', { at: 1.1 }), ...strandsTo(g, 'sad', { at: 2.6 })];
  const s = shot({ id: 's', seconds: 3, seed: 1, palette, strings: { en: {} }, background: { inner: 'dark.indigo', outer: 'deep.night' }, atmosphere: 'mid.mist', vignette: 0, layers: [layer({ id: 'stage', depth: 0, nodes: [group({ id: 'head', children: [g.front!] })] })], timeline });
  assert.doesNotThrow(() => compileShot(s));
});

test("line hair on a figure: its face's expressions and marks move it; the mark of shock draws no lines then, and goes back after", () => {
  const make = (id: string): { f: ReturnType<typeof face>; fig: ReturnType<typeof figure> } => {
    const f = face({ id: `${id}-face`, r: 86, ink: 'deep.abyss', white: 'light.snow', anger: 'accent.coral' });
    const fig = figure({ id, skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', face: [f.node], hair: { style: 'lines', color: 'deep.abyss' } });
    return { f, fig };
  };
  const reshapes = (keys: readonly Key[]): ReshapeKey[] => keys.filter((k): k is ReshapeKey => k.kind === 'reshape' && k.target.includes('-hair-front-'));
  const a = make('a');
  const lineIds = a.fig.hair!.locks.map((l) => `${l}-line`);
  // An expression moves every strand to its state; one with no state of its own leaves them.
  const surprised = reshapes(expression(a.f, 'surprised', { at: 1 }));
  assert.deepEqual([...new Set(surprised.map((k) => k.target))].sort(), [...lineIds].sort());
  assert.equal(surprised.length, 3 * lineIds.length, 'surprised: the shock, past and back');
  assert.deepEqual(reshapes(expression(a.f, 'neutral', { at: 2 })).length, lineIds.length);
  // The mark of shock when the strands stand already: nothing more, and no lines.
  assert.deepEqual(emote(a.f, 'shock', { at: 1 }), []);
  // Alone, it springs them up and brings them back to the state the expressions left them in, drawing no lines.
  const b = make('b');
  const keys = emote(b.f, 'shock', { at: 1 });
  assert.ok(keys.every((k) => k.target === null || !k.target.startsWith('b-face-shock')), 'no lines of shock');
  const shock = reshapes(keys);
  assert.ok(shock.some((k) => k.at === 1) && shock.some((k) => Math.abs(k.at - 1.8) < 1e-9), 'up at the mark, back after its time');
  // No way back when an expression given before it changes them in that time.
  const c = make('c');
  expression(c.f, 'sad', { at: 1.3 });
  assert.ok(reshapes(emote(c.f, 'shock', { at: 1 })).every((k) => k.at < 1.3), 'the sad face takes them from there');
  // The mark of anger bristles them and still shows its cross.
  const d = make('d');
  const angry = emote(d.f, 'anger', { at: 1 });
  assert.ok(reshapes(angry).length > 0 && angry.some((k) => k.target === d.f.marks.anger!.id));
  // A face with no line hair beside it draws its lines of shock as before, and needs their colour.
  const plain = face({ id: 'p', r: 86, ink: 'deep.abyss', white: 'light.snow', shock: 'light.cream' });
  figure({ id: 'p-fig', skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', face: [plain.node], hair: { style: 'tufts', color: 'dark.plum' } });
  assert.ok(emote(plain, 'shock', { at: 1 }).some((k) => k.target === plain.marks.shock!.lines[0]!.id));
  assert.throws(() => emote(face({ id: 'q', r: 86, ink: 'deep.abyss', white: 'light.snow' }), 'shock', { at: 1 }), /no shock/);
});

test('line hair: a crowd never gives it by itself', () => {
  const many = crowd({ id: 'c', count: 80, seed: 2, width: 6000, rows: 3, skins: SKINS, clothes: ['mid.jade', 'accent.coral'], hairs: HAIRS, face: FACE });
  assert.ok(many.people.some((p) => p.hair !== null));
  assert.ok(many.people.every((p) => p.hair === null || p.hair.style !== 'lines'));
});

test('line hair: it refuses what it cannot do', () => {
  const base = { id: 'h', r: R, style: 'lines' as const, color: 'deep.ink' as const };
  for (const strands of [1, 2, 7, 3.5]) assert.throws(() => hair({ ...base, strands }), /strands must be a whole number from 3 to 6: a few lines, never a single curl/);
  assert.throws(() => hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', strands: 4 }), /strands is the count of line hair's strands/);
  assert.throws(() => hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', weight: 4 }), /weight is the width of the strands of line hair/);
  for (const weight of [0.1, 0.17 * R]) assert.throws(() => hair({ ...base, weight }), /weight must be a number in 0.5..16/);
  const h = hair(base);
  assert.throws(() => strandsTo(h, 'curl' as StrandState, { at: 1 }), /the state is one of rest, shock, strain, anger, happy, sad, tired/);
  assert.throws(() => strandsTo(h, 'rest', { at: 1, dur: 2 }), /dur is how long strain and anger tremble; rest does not/);
  assert.throws(() => strandsTo(h, 'strain', { at: 1, dur: 0.1 }), /dur must be a number of seconds in 0.3..600/);
  assert.throws(() => strandsTo(h, 'strain', { at: 1, speed: 2 } as never), /unknown option "speed"/);
  assert.throws(() => strandsTo(h, 'strain', { at: Number.NaN }), /at must be a number/);
  const bald = figure({ id: 'b', skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral' });
  assert.throws(() => strandsTo(bald, 'shock', { at: 1 }), /it moves line hair \(hair style 'lines'\), a figure's or what hair\(\) made; this has no hair/);
  const tufts = figure({ id: 't', skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', hair: { style: 'tufts', color: 'dark.plum' } });
  assert.throws(() => strandsTo(tufts, 'shock', { at: 1 }), /this has 'tufts' hair/);
});

test('line hair: the motion review finds nothing in a walk, a shock that comes and goes and every state', async () => {
  const c = compileShot(strandShot);
  const { report } = reviewMotion(c, await bakeShot(c));
  assert.deepEqual(report.findings.map((f) => `${f.kind} ${f.subject}: ${f.detail}`), []);
  assert.ok(report.springs.some((r) => r.kind === 'sway' && r.id.includes('-hair-front-') && r.responses.length > 0));
});
