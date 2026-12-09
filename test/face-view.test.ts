import assert from 'node:assert/strict';
import { test } from 'node:test';
import { palette } from '../examples/demo/palette.ts';
import { expressionSpec, eyeStates } from '../src/character/expressions.ts';
import { BLINK_SHARES } from '../src/character/lids.ts';
import { eyeEdges, eyeParts, mirrored, TOON_DESIGNS, type EyeState } from '../src/character/toon.ts';
import {
  bakeShot,
  circle,
  compileShot,
  evaluate,
  expression,
  EXPRESSIONS,
  face,
  IntentError,
  layer,
  SceneError,
  shot,
  TOON_EYES,
  type EyeKind,
  type Face,
  type FaceView,
  type Key,
  type SceneNode,
  type ShotSpec,
  type Vec2,
} from '../src/index.ts';
import { EYE_KINDS, FACE_VIEWS } from '../src/character/face.ts';

// The shape of the eyes: both alike in every expression, each drawn in one piece, a corner cut off by a lid that
// comes down past it; and a face in profile: one eye toward the front of the head, inside it, the far side hidden.

const COLOURS = { ink: 'deep.ink', white: 'light.snow' } as const;
const colours = (kind: EyeKind): { ink: 'deep.ink'; white: 'light.snow'; iris?: 'accent.azure' } => ({ ...COLOURS, ...(kind === 'big' || kind === 'almond' || kind === 'oval' ? { iris: 'accent.azure' as const } : {}) });
const refuses = (f: () => unknown, re: RegExp): void => assert.throws(f, (e: unknown) => (e instanceof SceneError || e instanceof IntentError) && re.test(e.message), String(re));

function make(nodes: SceneNode[], timeline: Key[] = [], seconds = 3): ShotSpec {
  return shot({
    id: 'face-view',
    seconds,
    seed: 3,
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

type Node = SceneNode & { id: string; type: string; at?: Vec2; opacity?: number; children?: Node[]; shape?: { points: Vec2[] }; r?: number; scale?: number; open?: number };

/** The parts of a face that show, by id, with their outlines in the face's space (an engine eye as its circle). */
function shown(node: SceneNode): Map<string, Vec2[]> {
  const out = new Map<string, Vec2[]>();
  const walk = (n: Node, off: Vec2): void => {
    if ((n.opacity ?? 1) === 0) return;
    const at: Vec2 = [off[0] + (n.at?.[0] ?? 0), off[1] + (n.at?.[1] ?? 0)];
    if (n.type === 'eye') {
      const r = n.r! * (n.scale ?? 1);
      out.set(n.id, Array.from({ length: 24 }, (_, i) => [at[0] + r * Math.cos((i * Math.PI) / 12), at[1] + r * Math.sin((i * Math.PI) / 12)] as Vec2));
    } else if (n.shape) out.set(n.id, n.shape.points.map(([x, y]) => [x + at[0], y + at[1]] as Vec2));
    for (const c of n.children ?? []) walk(c, at);
  };
  walk(node as Node, [0, 0]);
  return out;
}

const insidePolygon = (p: readonly Vec2[], x: number, y: number): boolean => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i]!;
    const [xj, yj] = p[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/**
 * The pieces outlines are drawn in, filled on pixels of `px` units and joined where pixels touch, corners too. A speck
 * of a pixel or two (the thin tip of a flick, which the drawing smooths into it) is not a piece.
 */
function pieces(outlines: readonly (readonly Vec2[])[], px: number): number {
  const all = outlines.flat();
  const x0 = Math.floor(Math.min(...all.map((p) => p[0])) / px) - 1;
  const y0 = Math.floor(Math.min(...all.map((p) => p[1])) / px) - 1;
  const w = Math.ceil(Math.max(...all.map((p) => p[0])) / px) + 2 - x0;
  const h = Math.ceil(Math.max(...all.map((p) => p[1])) / px) + 2 - y0;
  const on = new Uint8Array(w * h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) if (outlines.some((p) => insidePolygon(p, (x0 + i + 0.5) * px, (y0 + j + 0.5) * px))) on[j * w + i] = 1;
  let count = 0;
  for (let s = 0; s < w * h; s++) {
    if (on[s] !== 1) continue;
    let size = 0;
    const stack = [s];
    on[s] = 2;
    while (stack.length) {
      const c = stack.pop()!;
      size++;
      const ci = c % w;
      const cj = (c - ci) / w;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= w || j >= h || on[j * w + i] !== 1) continue;
          on[j * w + i] = 2;
          stack.push(j * w + i);
        }
    }
    if (size >= 3) count++;
  }
  return count;
}

/** The outlines of a toon eye a viewer sees as the eye: its rim, white, lid and flick (a lower lid is a line apart). */
const EYE_BODY = ['rim', 'white', 'lid', 'lash'] as const;

test('toon eyes: a lid that comes down past a corner cuts it off, and the eye is drawn in one piece at any size', () => {
  const states: [string, EyeState][] = [];
  for (const [name, spec] of Object.entries(EXPRESSIONS)) for (const share of [1, ...BLINK_SHARES]) states.push([`${name} x${share}`, { ...eyeStates(spec)[0], open: eyeStates(spec)[0].open * share }]);
  for (const open of [0.1, 0.28, 0.5]) for (const tilt of [-40, -20, 20, 40]) for (const squint of [0, 0.4]) states.push([`open ${open} tilt ${tilt} squint ${squint}`, { open, tilt, squint, wide: 1, pupils: 1 }]);
  let checked = 0;
  for (const kind of TOON_EYES) {
    const d = TOON_DESIGNS[kind];
    for (const [what, s] of states) {
      const parts = eyeParts(d, s, 1, 0, [-0.6, -0.8]);
      const body = EYE_BODY.map((p) => parts[p]).filter((p): p is Vec2[] => p !== null);
      // A head of radius 40 to 400 pixels: a pixel is 100 / R units of the design.
      for (const R of [40, 90, 220, 400]) {
        assert.equal(pieces(body, 100 / R), 1, `${kind} ${what} on a head of radius ${R} px`);
        checked++;
      }
    }
  }
  assert.ok(checked > 1000, `${checked} eyes`);
  // Strain's lid comes down past both corners: the opening ends where the lid meets its bottom edge, narrower than the
  // eye at rest, its corners as low as the lid. Shut, the eye is an arc along its bottom edge that ends before the edge
  // turns steep toward the corners.
  for (const kind of TOON_EYES) {
    const d = TOON_DESIGNS[kind];
    const width = (s: EyeState): number => {
      const { top } = eyeEdges(d, s);
      return top[top.length - 1]![0] - top[0]![0];
    };
    const strain = eyeStates(EXPRESSIONS['strain']!)[0];
    const rest = eyeStates(EXPRESSIONS['neutral']!)[0];
    assert.ok(width(strain) < 0.92 * width(rest), `${kind}: strain cuts its corners off (${width(strain).toFixed(1)} of ${width(rest).toFixed(1)})`);
    const { top } = eyeEdges(d, strain);
    assert.ok(top[top.length - 1]![1] > top[Math.floor(top.length / 2)]![1], `${kind}: strain's inner corner lies as low as its lid, not up at the corner of the eye`);
    const shut = { ...rest, open: 0 };
    assert.ok(width(shut) > 0.8 * 2 * d.w && width(shut) < 0.95 * 2 * d.w, `${kind}: shut, the arc runs nearly corner to corner (${width(shut).toFixed(1)})`);
    const corner = (d.corners[0] + d.corners[1]) / 2;
    for (const [x, y] of eyeEdges(d, shut).top) assert.ok(y > corner + 0.25 * d.bottom, `${kind}: shut, the arc at ${x.toFixed(1)} rises to ${y.toFixed(1)}, toward the corners`);
  }
});

test('expressions: both eyes keep one size and one shape in every expression and every kind of eye, mirrored', () => {
  for (const kind of EYE_KINDS) {
    for (const name of Object.keys(EXPRESSIONS)) {
      const f = face({ id: 'f', r: 100, ...colours(kind), eyes: kind, expression: name });
      const parts = shown(f.node);
      if (f.toon) {
        // Each part of the right eye is the left one's mirror; the iris and its glints the same, lit from one side.
        for (const [part, id] of Object.entries(f.toon.parts[0]) as [string, string][]) {
          const left: Vec2[] = parts.get(id)!.map(([x, y]) => [x - f.eyeAt[0][0], y - f.eyeAt[0][1]] as Vec2);
          const twin: string = f.toon.parts[1][part as keyof (typeof f.toon.parts)[1]]!;
          const right: Vec2[] = parts.get(twin)!.map(([x, y]) => [x - f.eyeAt[1][0], y - f.eyeAt[1][1]] as Vec2);
          const want = ['iris', 'shine', 'pupil', 'glint', 'spark'].includes(part) ? left : mirrored(left);
          assert.equal(right.length, want.length, `${kind} ${name} ${part}`);
          right.forEach((p, i) => assert.ok(Math.hypot(p[0] - want[i]![0], p[1] - want[i]![1]) < 1e-6, `${kind} ${name}: the right eye's ${part} is not the left one's mirror`));
        }
      } else {
        const eyes = (f.node.children as unknown as Node[]).filter((n) => n.type === 'eye');
        assert.equal(eyes.length, 2);
        assert.deepEqual([eyes[1]!.r, eyes[1]!.open, eyes[1]!.scale], [eyes[0]!.r, eyes[0]!.open, eyes[0]!.scale], `${kind} ${name}`);
      }
      // A switch to it draws both alike too.
      const keys = expression(f, name, { at: 1 }) as unknown as { target: string; points?: Vec2[]; to?: number }[];
      for (const k of keys.filter((x) => x.target.startsWith('f-eye-l'))) {
        const twin = keys.find((x) => x.target === k.target.replace('f-eye-l', 'f-eye-r') && (x as { kind?: string }).kind === (k as { kind?: string }).kind);
        assert.ok(twin, `${kind} ${name}: ${k.target} has no twin`);
        if (k.to !== undefined) assert.equal(twin.to, k.to);
        if (k.points && !/iris|shine|pupil|glint|spark/.test(k.target)) assert.deepEqual(twin.points, mirrored(k.points));
      }
    }
  }
  // A lopsided look is the brows' and the mouth's: one opening, tilt or rise of the lower lids for both eyes.
  const brows = { lift: 0, tilt: 0, arch: 2 };
  refuses(() => expressionSpec('x', { brows, eyes: [0.6, 0.95], mouth: 'small' }), /eyes is one opening for both eyes: both eyes keep one size and one shape/);
  refuses(() => expressionSpec('x', { brows, lids: [12, 0], mouth: 'small' }), /lids is one tilt for both eyes/);
  refuses(() => expressionSpec('x', { brows, squint: [0.4, 0], mouth: 'small' }), /squint is one rise of the lower lids for both eyes/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, expressions: { wry: { brows, eyes: [0.5, 1], mouth: 'smile' } as never } }), /both eyes keep one size and one shape/);
  assert.deepEqual(eyeStates(EXPRESSIONS['doubtful']!)[0], eyeStates(EXPRESSIONS['doubtful']!)[1]);
});

test('face: in profile one eye shows, toward the front of the head, its inner corner ahead; the far side stays hidden', async () => {
  for (const view of ['right', 'left'] as const) {
    const ahead = view === 'right' ? 1 : -1;
    const f = face({ id: 'p', r: 100, ...colours('oval'), view, blush: 'mid.rose', tears: 'accent.azure', anger: 'accent.coral', sweat: 'light.mint' });
    assert.equal(f.view, view);
    const near = view === 'right' ? 0 : 1;
    const parts = shown(f.node);
    // The near eye's parts show; none of the far eye's, brow's or crease's.
    const nearEye = f.eyeIds[near]!;
    const farEye = f.eyeIds[1 - near]!;
    assert.ok(parts.has(`${nearEye}-white`) && parts.has(f.brows[near]));
    for (const id of parts.keys()) assert.ok(!id.startsWith(farEye) && id !== f.brows[1 - near] && id !== f.creases[1 - near], `${view}: ${id} shows`);
    // Ahead of the middle, its inner corner and the inner end of its brow ahead, its flick behind.
    const xs = (id: string): number[] => parts.get(id)!.map((p) => p[0]);
    const mid = (id: string): number => (Math.min(...xs(id)) + Math.max(...xs(id))) / 2;
    assert.ok(ahead * f.eyeAt[near][0] > 40, `${view}: the eye is toward the front`);
    assert.ok(ahead * (mid(`${nearEye}-lash`) - mid(`${nearEye}-white`)) < 0, `${view}: the flick is behind the eye`);
    const brow = parts.get(f.brows[near])!;
    const end = brow.reduce((a, p) => (ahead * p[0] > ahead * a[0] ? p : a));
    const thickness = (x: number): number => {
      const ys = brow.filter((p) => Math.abs(p[0] - x) < 2.5).map((p) => p[1]);
      return Math.max(...ys) - Math.min(...ys);
    };
    assert.ok(thickness(end[0] - ahead * 8) > thickness(end[0] - ahead * 31), `${view}: the brow is thickest toward its inner end, ahead`);
    assert.ok(ahead * f.mouth.at[0] > 30, `${view}: the mouth is toward the front`);
    // The cheek and the tear of the near side only; the temple's marks ahead.
    assert.ok(ahead * (f.marks.sweat!.from[0]) > 0);
    const marks = shown({ ...(f.node as Node), children: (f.node.children as Node[]).map((n) => (n.id.endsWith('-blush') || n.id.endsWith('-tears') ? { ...n, opacity: 1 } : n)) } as SceneNode);
    assert.ok(marks.has(`p-blush-${near === 0 ? 'l' : 'r'}`) && !marks.has(`p-blush-${near === 0 ? 'r' : 'l'}`));
    assert.ok(marks.has(`p-tears-${near === 0 ? 'l' : 'r'}`) && !marks.has(`p-tears-${near === 0 ? 'r' : 'l'}`));
  }
  // An expression shows the creases, blinks and looks draw both eyes: what they show of the far side stays hidden.
  const f = face({ id: 'p', r: 100, ...COLOURS, view: 'right' });
  const c = compileShot(make([circle({ id: 'h', r: 100, fill: 'accent.amber', children: [f.node] })], [...expression(f, 'strain', { at: 0.5 })]));
  const bake = await bakeShot(c);
  type Item = { kind: string; node?: { id: string }; alpha?: number; items?: Item[] };
  const alphas = new Map<string, number>();
  const walk = (list: readonly Item[]): void => {
    for (const i of list) {
      if (i.node && i.kind !== 'group') alphas.set(i.node.id, i.alpha ?? 1);
      if (i.items) walk(i.items);
    }
  };
  walk(evaluate(c, bake, 60, 'en').layers[0]!.items as unknown as Item[]);
  assert.equal(alphas.get('p-crease-l') ?? 0, 1, 'the near crease shows with strain');
  for (const id of ['p-crease-r', 'p-brow-r', 'p-eye-r-white', 'p-eye-r-lid']) assert.equal(alphas.get(id) ?? 0, 0, `${id} stays hidden`);
});

test('face: in every view, expression and kind of eye, the eye, the brow, the crease and the mouth lie inside the head, each eye in one piece', () => {
  let checked = 0;
  for (const view of FACE_VIEWS as readonly FaceView[]) {
    for (const kind of EYE_KINDS) {
      for (const name of Object.keys(EXPRESSIONS)) {
        const f: Face = face({ id: 'f', r: 100, ...colours(kind), eyes: kind, expression: name, view });
        const parts = shown(f.node);
        // The creases show with an expression that has them.
        for (const id of f.creases) if (EXPRESSIONS[name]!.creases) parts.set(id, ((f.node.children as Node[]).flatMap((n) => [n, ...(n.children ?? [])]).find((n) => n.id === id)?.shape?.points ?? []) as Vec2[]);
        for (const [id, points] of parts) {
          // Inside the head, clear of an outline of ink 6 units wide.
          const far = Math.max(...points.map((p) => Math.hypot(p[0], p[1])));
          assert.ok(far < 94, `${view} ${kind} ${name}: ${id} reaches ${far.toFixed(1)} of the head's 100`);
          checked++;
        }
        if (f.toon) {
          for (const side of view === 'front' ? [0, 1] : [view === 'right' ? 0 : 1]) {
            const body = EYE_BODY.map((p) => f.toon!.parts[side as 0 | 1][p]).flatMap((id) => (id === undefined ? [] : [parts.get(id)!]));
            for (const R of [60, 150]) assert.equal(pieces(body, 100 / R), 1, `${view} ${kind} ${name}: the eye on a head of ${R} px is in pieces`);
          }
        }
      }
    }
  }
  assert.ok(checked > 1000, `${checked} parts`);
});

test('face: what a view refuses', () => {
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, view: 'up' as never }), /view must be one of front, right, left; got "up"/);
  refuses(() => face({ id: 'f', r: 100, ...COLOURS, view: 'right', at: [0, 30] }), /at most 0\.2 r \(20\): in profile the face sits toward the front of the head already/);
  // In profile the face may still move a little, up or down, as a head tips.
  assert.ok(face({ id: 'f', r: 100, ...COLOURS, view: 'left', at: [0, 15] }).eyeAt[1][1] > 10);
  assert.ok(face({ id: 'f', r: 100, ...COLOURS, at: [40, 0] }).eyeAt[1][0] > 60, 'front, the face moves as far as before');
});
