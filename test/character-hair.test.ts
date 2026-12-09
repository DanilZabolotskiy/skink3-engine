import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SWAY_MAX_LEAN } from '../src/core/dynamics.ts';
import { bakeShot, compileShot, computeWorld, figure, hair, HAIR_STYLES, hairRamp, posesFromBake, reviewMotion, type GroupNode, type SceneNode, type Vec2, type View } from '../src/index.ts';
import { BUILD } from '../src/character/body.ts';
import { ARCH_CLEAR, ARCH_SPAN, BROW_CLEAR, BROW_SPAN, SIDE_BROW_CLEAR, SIDE_FACE_FROM } from '../src/character/hair.ts';
import { hexToHsv, hexToLab, hsv, lightness } from '../src/look/color.ts';
import { regionSegments, type RegionSpec } from '../src/shape/geometry.ts';
import sheet, { figures } from './fixtures/figure-hair.ts';
import walkShot, { SHAKE_AT, walker, walkKeys } from './fixtures/figure-hair-walk.ts';

// Hair is one or two masses, each outlined as one silhouette: a cap that hugs the head and locks rooted in it, each a
// group that sways, some under the cap so only their points break its outline. What it does: every style in every view,
// at any volume and parting, keeps the root of every lock inside what holds it, so no lock comes off the head however far
// it swings, and keeps clear of the brows; it has streaks of shine along its locks; it follows the head with lag, swings
// past its rest after a stop and settles, jolts on a shake; on a figure its back hangs behind the body and turns with the
// head. Its orange colours stay orange in shadow and in shine.

const VIEWS: View[] = ['front', 'right', 'left'];
/** The styles drawn as masses; line hair ('lines') is tested in character-strands.test.ts. */
const MASSES = HAIR_STYLES.filter((s) => s !== 'lines');
const R = 100;

const isGroup = (n: SceneNode): n is GroupNode => n.type === 'group';

/** The outline of a region as it is drawn, smoothed, as a ring of points. */
function ring(n: SceneNode): Vec2[] {
  assert.ok(n.type === 'shape' && n.shape.kind === 'polygon', `${n.id} is a region`);
  const out: Vec2[] = [];
  for (const s of regionSegments(n.shape as RegionSpec)) {
    for (let k = 0; k < 8; k++) {
      const t = k / 8;
      const u = 1 - t;
      out.push([
        u * u * u * s.p0[0] + 3 * u * u * t * s.c1[0] + 3 * u * t * t * s.c2[0] + t * t * t * s.p1[0],
        u * u * u * s.p0[1] + 3 * u * u * t * s.c1[1] + 3 * u * t * t * s.c2[1] + t * t * t * s.p1[1],
      ]);
    }
  }
  return out;
}

function inside(p: Vec2, poly: readonly Vec2[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** A point of a group's own space in its parent's. */
function place(g: GroupNode, p: Vec2): Vec2 {
  const a = (g.rotation * Math.PI) / 180;
  return [g.at[0] + p[0] * Math.cos(a) - p[1] * Math.sin(a), g.at[1] + p[0] * Math.sin(a) + p[1] * Math.cos(a)];
}

/**
 * A lock turns about its root, and its end there is round about it, so whatever its lean it covers the same disc: if
 * the root lies inside what holds it (the caps of its mass, the head for the mass behind it, or the lock it hangs on),
 * the lock joins that across nearly its whole width at any lean. Each root must lie inside with a margin of a quarter
 * of that disc's radius. Returns what fails.
 */
function loose(mass: GroupNode, behind: boolean): string[] {
  const caps = mass.children.filter((n) => !isGroup(n) && n.id.includes('-cap')).map(ring);
  const fails: string[] = [];
  const check = (lock: GroupNode, holds: (p: Vec2) => boolean, toHolder: (p: Vec2) => Vec2): void => {
    const shape = lock.children[0]!;
    const own = ring(shape);
    // The radius of its round root: the farthest its outline reaches behind the root.
    const r0 = Math.max(...(shape.type === 'shape' && shape.shape.kind === 'polygon' ? shape.shape.points : []).filter((q) => q[0] < -1e-6).map((q) => Math.hypot(q[0], q[1])));
    for (let k = 0; k <= 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const q: Vec2 = k === 24 ? [0, 0] : [0.25 * r0 * Math.cos(a), 0.25 * r0 * Math.sin(a)];
      const p = toHolder(place(lock, q));
      if (!holds(p)) fails.push(`${lock.id} at (${(p[0] / R).toFixed(2)}, ${(p[1] / R).toFixed(2)})`);
    }
    for (const c of lock.children.slice(1).filter(isGroup)) check(c, (p) => inside(p, own), (p) => p);
  };
  for (const lock of mass.children.filter(isGroup)) check(lock, (p) => caps.some((c) => inside(p, c)) || (behind && Math.hypot(p[0], p[1]) < 0.97 * R), (p) => p);
  return fails;
}

test('hair: every style in every view is one or two masses, each one inked silhouette, of locks that sway', () => {
  for (const style of MASSES) {
    for (const view of VIEWS) {
      const h = hair({ id: 'h', r: R, view, style, color: 'dark.plum' });
      const masses = [h.back, h.front].filter((m): m is GroupNode => m !== null);
      assert.ok(masses.length > 0 && h.front !== null, `${style} ${view}: it has a front`);
      const ids: string[] = [];
      for (const m of masses) {
        assert.ok(m.ink !== undefined && m.ink !== false, `${style} ${view}: ${m.id} is outlined as one`);
        assert.ok(m.children.some((n) => !isGroup(n) && n.id.includes('cap')) || m === h.back, `${style} ${view}: ${m.id} has a cap`);
        const walk = (n: SceneNode): void => {
          // Nothing in a mass has an outline of its own, so no seam shows between its parts.
          if (isGroup(n) || n.type === 'shape') assert.equal((n as { ink?: unknown }).ink, undefined, `${style} ${view}: ${n.id} has no ink of its own`);
          if (isGroup(n) && n !== m) {
            assert.ok(n.sway, `${style} ${view}: ${n.id} sways`);
            ids.push(n.id);
          }
          if (isGroup(n)) n.children.forEach(walk);
        };
        m.children.forEach(walk);
      }
      assert.deepEqual([...ids].sort(), [...h.locks].sort(), `${style} ${view}: its locks are the groups that sway`);
      assert.ok(h.locks.length >= 1);
      // Streaks of shine: in the hair's colour, drawn in its shine tone with no light, inside a lock or a cap.
      const shines: { node: SceneNode; holder: Vec2[][] }[] = [];
      for (const m of masses) {
        const caps = m.children.filter((n) => !isGroup(n) && n.id.includes('-cap')).map(ring);
        for (const n of m.children) if (!isGroup(n) && n.id.includes('-shine')) shines.push({ node: n, holder: caps });
        const inLock = (g: GroupNode): void => {
          const own = ring(g.children[0]!);
          for (const n of g.children) {
            if (!isGroup(n) && n.id.endsWith('-shine')) shines.push({ node: n, holder: [own] });
            if (isGroup(n)) inLock(n);
          }
        };
        m.children.filter(isGroup).forEach(inLock);
      }
      assert.ok(shines.length >= 1, `${style} ${view}: it has a streak of shine`);
      for (const { node, holder } of shines) {
        assert.ok(node.type === 'shape' && node.shine === true && node.lit === false && node.fill === 'dark.plum', `${style} ${view}: ${node.id} is a shine`);
        assert.ok(ring(node).every((p) => holder.some((c) => inside(p, c))), `${style} ${view}: ${node.id} lies inside what it shines on`);
      }
    }
  }
});

test('hair: no lock ever comes off: its root turns inside what holds it, at any volume and parting', () => {
  const fails: string[] = [];
  for (const style of MASSES) {
    for (const view of VIEWS) {
      for (const volume of [0.6, 1, 1.6]) {
        for (const parting of [-1, -0.4, 0, 0.5, 1]) {
          for (const seed of [1, 7]) {
            const h = hair({ id: 'h', r: R, view, style, color: 'dark.plum', volume, parting, seed });
            for (const [m, behind] of [[h.back, true], [h.front, false]] as const) {
              if (m) fails.push(...loose(m, behind).map((f) => `${style} ${view} volume ${volume} parting ${parting} seed ${seed}: ${f}`));
            }
          }
        }
      }
    }
  }
  assert.deepEqual(fails.slice(0, 12), []);
});

test('hair: seen from the left it is the right view mirrored; messy locks scatter by the seed, the same each time', () => {
  for (const style of HAIR_STYLES) {
    const right = hair({ id: 'h', r: R, view: 'right', style, color: 'dark.plum' });
    const left = hair({ id: 'h', r: R, view: 'left', style, color: 'dark.plum' });
    const locks = (h: typeof right): GroupNode[] => [h.back, h.front].flatMap((m) => (m ? m.children.filter(isGroup) : []));
    const a = locks(right);
    const b = locks(left);
    assert.equal(a.length, b.length);
    a.forEach((g, i) => {
      assert.ok(Math.abs(g.at[0] + b[i]!.at[0]) < 1e-9 && Math.abs(g.at[1] - b[i]!.at[1]) < 1e-9, `${style}: ${g.id} mirrored`);
      assert.ok(Math.abs(Math.cos(((g.rotation + b[i]!.rotation) * Math.PI) / 180) + 1) < 1e-9, `${style}: ${g.id} points the mirrored way`);
    });
  }
  const once = JSON.stringify(hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', seed: 3 }));
  assert.equal(JSON.stringify(hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', seed: 3 })), once);
  assert.notEqual(JSON.stringify(hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', seed: 4 })), once);
});

/** Every point of the outline of a mass at rest, in the head's space: its caps, and each lock and what hangs on it. */
function outline(mass: GroupNode): Vec2[] {
  const out: Vec2[] = [];
  for (const n of mass.children) if (!isGroup(n) && n.id.includes('-cap')) out.push(...ring(n));
  const lock = (g: GroupNode, toHead: (p: Vec2) => Vec2): void => {
    out.push(...ring(g.children[0]!).map((p) => toHead(place(g, p))));
    for (const c of g.children.slice(1).filter(isGroup)) lock(c, (p) => toHead(place(g, p)));
  };
  mass.children.filter(isGroup).forEach((g) => lock(g, (p) => p));
  return out;
}

/**
 * Whether a point of the head's space (radius r) lies on the face: from the front over the eyes and the ends of the
 * brows, or under the arch of the brows raised; from a side, in front of the face's edge and below its brow raised.
 */
const onFace = (view: View, p: Vec2, r: number): boolean =>
  view === 'front'
    ? (Math.abs(p[0]) <= BROW_SPAN * r && p[1] > BROW_CLEAR * r) || (Math.abs(p[0]) <= ARCH_SPAN * r && p[1] > ARCH_CLEAR * r)
    : (view === 'right' ? p[0] : -p[0]) >= SIDE_FACE_FROM * r && p[1] > SIDE_BROW_CLEAR * r;

test('hair: it keeps off the eyes and the brows, raised, from the front and from either side, at any volume, parting and seed', () => {
  const fails: string[] = [];
  for (const style of MASSES) {
    for (const view of VIEWS) {
      for (const volume of [0.6, 1, 1.6]) {
        for (const parting of [-1, 0, 0.4, 1]) {
          for (const seed of [1, 7]) {
            const h = hair({ id: 'h', r: R, view, style, color: 'dark.plum', volume, parting, seed });
            const low = outline(h.front!).filter((p) => onFace(view, p, R));
            if (low.length) fails.push(`${style} ${view} volume ${volume} parting ${parting} seed ${seed}: at ${low[0]!.map((v) => (v / R).toFixed(2)).join(', ')}`);
          }
        }
      }
    }
  }
  assert.deepEqual(fails.slice(0, 12), []);
});

test('hair: its locks break the outline of its caps, from the front and from the side', () => {
  for (const style of MASSES) {
    for (const view of VIEWS) {
      const h = hair({ id: 'h', r: R, view, style, color: 'dark.plum' });
      const capR = Math.max(...h.front!.children.filter((n) => !isGroup(n) && n.id.includes('-cap')).flatMap(ring).map((p) => Math.hypot(p[0], p[1])));
      const past = [h.front, h.back].flatMap((m) => (m ? outline(m) : [])).filter((p) => Math.hypot(p[0], p[1]) > capR + 0.08 * R);
      assert.ok(past.length > 0, `${style} ${view}: some lock reaches past its cap`);
    }
  }
});

// The oranges CHARACTERS.md gives for hair: ginger, carrot, copper and a warm orange-brown.
const ORANGES = { ginger: hsv(29, 0.8, 0.98), carrot: hsv(24, 0.9, 1), copper: hsv(21, 0.8, 0.84), russet: hsv(26, 0.84, 0.72) };

test('hair colours: the oranges stay orange in their cel shadow and their shine, and stand out against skin, sky and grass', () => {
  const skin = hsv(22, 0.36, 1);
  const sky = hsv(200, 0.8, 0.96);
  const grass = hsv(94, 0.78, 0.72);
  const dE = (a: string, b: string): number => {
    const [p, q] = [hexToLab(a), hexToLab(b)];
    return Math.hypot(p.l - q.l, p.a - q.a, p.b - q.b);
  };
  for (const [name, hex] of Object.entries(ORANGES)) {
    for (const hues of [{}, { shadowHue: 236, highlightHue: 48 }]) {
      const ramp = hairRamp(hex, hues);
      assert.equal(ramp.base, hex);
      const [s, b, l] = [ramp.shadow, ramp.base, ramp.shine].map(hexToHsv);
      assert.ok(b!.h >= 18 && b!.h <= 32 && b!.s >= 0.75, `${name}: ${hex} is orange (${b!.h.toFixed(0)}, ${b!.s.toFixed(2)})`);
      // The shadow leans red and the shine gold, neither leaving the oranges and reds.
      assert.ok(s!.h >= 0 && s!.h <= 16 && s!.s >= 0.8, `${name}: its shadow ${ramp.shadow} is a deep orange-red (${s!.h.toFixed(0)})`);
      assert.ok(l!.h > b!.h && l!.h <= 42 && l!.s >= 0.5, `${name}: its shine ${ramp.shine} is a light orange (${l!.h.toFixed(0)})`);
      assert.ok(lightness(ramp.shadow) < lightness(hex) - 10 && lightness(ramp.shine) > lightness(hex) + 8, `${name}: shadow, base and shine step up`);
    }
    assert.ok(dE(hex, skin) > 30, `${name} against skin: ${dE(hex, skin).toFixed(0)}`);
    assert.ok(dE(hex, sky) > 60 && dE(hex, grass) > 50, `${name} against sky ${dE(hex, sky).toFixed(0)} and grass ${dE(hex, grass).toFixed(0)}`);
  }
  // A palette whose tones keep each hue (null) keeps it in the shadow and the shine.
  const kept = hairRamp(ORANGES.ginger, { shadowHue: null, highlightHue: null });
  assert.ok(Math.abs(hexToHsv(kept.shadow).h - hexToHsv(ORANGES.ginger).h) < 1.5 && Math.abs(hexToHsv(kept.shine).h - hexToHsv(ORANGES.ginger).h) < 1.5);
});

test('hair: its options change it as they say', () => {
  const lockOf = (o: Partial<Parameters<typeof hair>[0]>): GroupNode => hair({ id: 'h', r: R, style: 'swept', color: 'dark.plum', ...o }).front!.children.filter(isGroup).at(-4)!;
  // The swept fringe roots at the parting.
  assert.ok(lockOf({ parting: 0.8 }).at[0] > lockOf({ parting: -0.8 }).at[0] + 40);
  // More volume: the hair stands farther off the head, and its locks are longer.
  const capReach = (volume: number): number => Math.min(...ring(hair({ id: 'h', r: R, style: 'bob', color: 'dark.plum', volume }).front!.children.find((n) => n.id.endsWith('-cap'))!).map((p) => p[1]));
  assert.ok(capReach(1.6) < capReach(0.6) - 5);
  const tip = (volume: number): number => hair({ id: 'h', r: R, style: 'spiky', color: 'dark.plum', volume }).front!.children.filter(isGroup)[0]!.sway!.tip[0];
  assert.ok(tip(1.6) > tip(0.6) * 1.4);
  // Each lock has its own spring about the one given; a breeze reaches every lock.
  const springs = hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum', spring: { f: 2, z: 0.3, r: 0 }, breeze: 0.5 }).front!.children.filter(isGroup).map((g) => g.sway!);
  const fs = springs.map((s) => (s.spring as { f: number }).f);
  assert.ok(new Set(fs).size > 3 && fs.every((f) => f > 1.2 && f < 3), `own springs about f 2: ${fs.join(', ')}`);
  assert.ok(springs.every((s) => s.breeze > 0));
  assert.ok(hair({ id: 'h', r: R, style: 'tufts', color: 'dark.plum' }).front!.children.filter(isGroup).every((g) => g.sway!.breeze === 0));
  // No ink: the masses are kept out of any outline round them.
  assert.equal(hair({ id: 'h', r: R, style: 'bob', color: 'dark.plum', ink: false }).back!.ink, false);
});

test('hair: it refuses what it cannot do', () => {
  const ok = { id: 'h', r: R, style: 'bob', color: 'dark.plum' } as const;
  const refuses = (o: Record<string, unknown>, re: RegExp): void => assert.throws(() => hair({ ...ok, ...o } as never), re);
  refuses({ style: 'mohawk' }, /style must be one of tufts, swept, spiky, shaggy, bob, ponytail, bun, cowlick/);
  refuses({ colour: 'x' }, /colour/);
  refuses({ color: 7 }, /color/);
  refuses({ view: 'back' }, /view must be one of/);
  refuses({ volume: 2 }, /volume/);
  refuses({ volume: 0.2 }, /volume/);
  refuses({ parting: 1.5 }, /parting/);
  refuses({ breeze: 3 }, /breeze/);
  refuses({ spring: 'floppy' }, /unknown spring preset/);
  refuses({ spring: { f: 2, z: 0.3, r: 0, m: 1 } }, /"m"|\bm\b/);
  refuses({ id: '3h' }, /id must be/);
  refuses({ r: 0 }, /r/);
  // On a figure the hair takes its look; where it sits, its size, view, ink and light are the figure's.
  const look = { skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral' } as const;
  assert.throws(() => figure({ id: 'f', ...look, hair: { style: 'bob', color: 'dark.plum', view: 'right' } as never }), /view/);
  assert.throws(() => figure({ id: 'f', ...look, hair: { style: 'bob', color: 'dark.plum', r: 90 } as never }), /\br\b/);
  assert.throws(() => figure({ id: 'f', ...look, hair: { style: 'curly', color: 'dark.plum' } as never }), /style must be/);
});

test('hair on a figure: its front is over the head and face, its back behind the body, carried and turned with the head', async () => {
  const c = compileShot(sheet);
  const poses = posesFromBake(await bakeShot(c));
  const index = (id: string): number => c.nodes.findIndex((n) => n.id === id);
  let checked = 0;
  for (const fig of figures) {
    const head = index(fig.ids.head);
    assert.ok(head >= 0);
    const front = index(`${fig.id}-hair-front`);
    assert.equal(c.nodes[front]!.parent, head, `${fig.id}: the front of its hair is on its head`);
    if (!fig.hair!.back) continue;
    // The back hangs in a group that is carried as the head is, every frame, and is drawn before the body.
    const behind = index(`${fig.ids.head}-behind`);
    const back = index(`${fig.id}-hair-back`);
    assert.equal(c.nodes[back]!.parent, behind);
    assert.ok(back < index(fig.ids.trunk), `${fig.id}: its back hair is drawn before the body`);
    for (let f = 0; f < c.frames; f += 3) {
      const w = computeWorld(c, f, poses);
      const [a, b] = [w[behind]!, w[head]!];
      assert.ok(Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.rot - b.rot) < 1e-9 && Math.abs(a.scale - b.scale) < 1e-9, `${fig.id} frame ${f}: its back hair is where its head is`);
    }
    checked++;
  }
  assert.ok(checked >= 3, 'the bob, the ponytail and the bun hang behind from the front');
});

test('hair on a figure: it trails a walk, swings on past the stop, settles, and jolts on a shake', async () => {
  const c = compileShot(walkShot);
  const poses = posesFromBake(await bakeShot(c));
  const locks = walker.hair!.locks.map((id) => c.nodes.findIndex((n) => n.id === id));
  const tail = locks[0]!;
  const end = walkKeys.reduce((t, k) => Math.max(t, k.at + ('dur' in k ? (k.dur as number) : 0)), 0);
  const lean: number[] = [];
  for (let f = 0; f < c.frames; f++) {
    const w = computeWorld(c, f, poses);
    for (const i of locks) {
      const n = c.nodes[i]!;
      const parent = w[n.parent]!;
      const own = n.node as GroupNode;
      // Its root holds its place on what carries it, and it turns no farther than a sway may.
      const a = parent.rot;
      const at: Vec2 = [parent.x + parent.scale * (own.at[0] * Math.cos(a) - own.at[1] * Math.sin(a)), parent.y + parent.scale * (own.at[0] * Math.sin(a) + own.at[1] * Math.cos(a))];
      assert.ok(Math.hypot(w[i]!.x - at[0], w[i]!.y - at[1]) < 1e-6, `frame ${f}: ${n.id} left its root`);
      const turn = w[i]!.rot - parent.rot - (own.rotation * Math.PI) / 180;
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) <= SWAY_MAX_LEAN + 1e-9, `frame ${f}: ${n.id} turned ${turn.toFixed(2)} rad`);
    }
    const n = c.nodes[tail]!;
    lean.push(((w[tail]!.rot - w[n.parent]!.rot) * 180) / Math.PI - (n.node as GroupNode).rotation);
  }
  const at = (t: number): number => Math.round(t * 60);
  const walking = lean.slice(at(1), at(end - 0.6));
  const trail = walking.reduce((s, v) => s + v, 0) / walking.length;
  assert.ok(Math.abs(trail) > 5, `it trails the walk, ${trail.toFixed(1)} degrees`);
  const past = lean.slice(at(end - 0.4), at(SHAKE_AT)).map((v) => v * Math.sign(trail));
  assert.ok(Math.min(...past) < -2, `it swings on past its rest after the stop, ${Math.min(...past).toFixed(1)} degrees`);
  assert.ok(Math.abs(lean[at(SHAKE_AT) - 1]!) < 0.5, `it has settled before the shake, ${lean[at(SHAKE_AT) - 1]!.toFixed(2)} degrees`);
  const jolt = Math.max(...lean.slice(at(SHAKE_AT), at(SHAKE_AT + 0.6)).map(Math.abs));
  assert.ok(jolt > 0.5, `the shake jolts it, ${jolt.toFixed(2)} degrees`);
  assert.ok(Math.abs(lean[c.frames - 1]!) < 0.2, 'and it settles again');
});

/**
 * Whether a point of the head's space (radius r) lies on the eyes and the brows themselves: what a lock that hangs beside
 * the face may swing toward but never over. From the front, the eyes and the brows reach 0.54 either side of the middle;
 * from a side, the brow starts 0.48 forward.
 */
const onEyes = (view: View, p: Vec2, r: number): boolean =>
  view === 'front'
    ? (Math.abs(p[0]) <= 0.56 * r && p[1] > BROW_CLEAR * r) || (Math.abs(p[0]) <= ARCH_SPAN * r && p[1] > ARCH_CLEAR * r)
    : (view === 'right' ? p[0] : -p[0]) >= 0.4 * r && p[1] > SIDE_BROW_CLEAR * r;

test('hair: as it swings, in a walk, a stop, a shake and a bow, it keeps off the eyes and the brows', async () => {
  const fails: string[] = [];
  for (const [s, figs] of [[walkShot, [walker]], [sheet, figures]] as const) {
    const c = compileShot(s);
    const poses = posesFromBake(await bakeShot(c));
    const index = new Map(c.nodes.map((n, i) => [n.id, i]));
    for (let f = 0; f < c.frames; f += 2) {
      const w = computeWorld(c, f, poses);
      for (const fig of figs) {
        const front = fig.hair!.front;
        if (!front) continue;
        const m = w[index.get(front.id)!]!;
        // A point of a node's own space in the head's: through the world and back into the mass, which sits on the head.
        const toHead = (i: number, p: Vec2): Vec2 => {
          const t = w[i]!;
          const x = t.x + t.scale * (p[0] * Math.cos(t.rot) - p[1] * Math.sin(t.rot)) - m.x;
          const y = t.y + t.scale * (p[0] * Math.sin(t.rot) + p[1] * Math.cos(t.rot)) - m.y;
          return [(x * Math.cos(-m.rot) - y * Math.sin(-m.rot)) / m.scale, (x * Math.sin(-m.rot) + y * Math.cos(-m.rot)) / m.scale];
        };
        for (const id of fig.hair!.locks) {
          if (!id.startsWith(front.id)) continue;
          const shape = index.get(`${id}-shape`) ?? index.get(`${id}-line`)!;
          const bad = ring(c.nodes[shape]!.node as SceneNode).map((p) => toHead(shape, p)).find((p) => onEyes(fig.hair!.view, p, BUILD.head));
          if (bad) fails.push(`${s.id} frame ${f}: ${id} at ${bad.map((v) => (v / BUILD.head).toFixed(2)).join(', ')}`);
        }
      }
    }
  }
  assert.deepEqual(fails.slice(0, 12), []);
});

test('hair: the motion review finds nothing in a walk with a stop and a shake, or in a pose change of every style', async () => {
  for (const s of [walkShot, sheet]) {
    const c = compileShot(s);
    const { report } = reviewMotion(c, await bakeShot(c));
    assert.deepEqual(report.findings.map((f) => `${f.kind} ${f.subject}: ${f.detail}`), [], s.id);
    assert.ok(report.springs.length > 0 && report.springs.every((r) => r.kind === 'sway'));
  }
});
