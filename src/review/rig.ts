// The review of a character's geometry: what it promised when it was made (character/stable.ts), held against every
// frame of the compiled shot. A rigid part keeps its outline bit for bit (a swap may change it at once, nothing may
// reshape it over time); a swept part keeps its width at every share of its length within a tenth of a pixel, and
// changes it only inside a change of flesh and only as the flesh says; the points a joint holds together stay within
// half a pixel; and nothing of the character comes or goes at once but by a swap, nor changes its place in the draw
// order. The numbers are pixels of the 1080p frame, at the camera's zoom of the frame.

import { cameraAt, layerView } from '../camera/camera.ts';
import { xfApply, type Vec2, type Xf } from '../core/math.ts';
import { FPS } from '../core/time.ts';
import type { Bake } from '../physics/cache.ts';
import type { CNode, CompiledShot } from '../scene/compile.ts';
import { computeWorld, opacities, posesFromBake, shapeOf, strokePathOf } from '../scene/evaluate.ts';
import { restForms } from '../scene/outline.ts';
import { promised, type Anchor, type Stable } from '../character/stable.ts';
import { sweptPoint, sweptWidths } from '../character/profile.ts';

/** The bounds the review holds a character to, in pixels of the 1080p frame. */
export const RIG_BOUNDS = {
  /** The most a swept part's width at a station may differ from what its flesh says. */
  width: 0.1,
  /** The farthest apart the two points of a joint may be. */
  joint: 0.5,
  /** A change of opacity in one frame at least this large is a part coming or going at once. */
  pop: 0.25,
} as const;

export interface RigFinding {
  readonly character: string;
  readonly kind: 'rigid' | 'width' | 'joint' | 'order';
  readonly node: string;
  readonly frame: number;
  readonly detail: string;
}

export interface RigCharacterReport {
  readonly id: string;
  readonly rigid: { readonly parts: number; readonly swaps: number; readonly changed: number };
  readonly swept: { readonly parts: number; readonly stations: number; readonly worst: number; readonly worstNode: string; readonly frozenWorst: number };
  readonly joints: { readonly count: number; readonly worst: number; readonly worstJoint: string };
  readonly order: { readonly parts: number; readonly swaps: number; readonly pops: number };
  /** Frames in which its flesh changes. */
  readonly changing: number;
}

export interface RigReport {
  readonly frames: number;
  readonly characters: readonly RigCharacterReport[];
  readonly findings: readonly RigFinding[];
  readonly ok: boolean;
}

/** The characters of a compiled shot that promised their geometry. */
export function stableOf(c: CompiledShot): { stable: Stable; node: CNode }[] {
  const out: { stable: Stable; node: CNode }[] = [];
  for (const n of c.nodes) {
    const s = promised(n.node);
    if (s) out.push({ stable: s, node: n });
  }
  return out;
}

const pointsOf = (n: CNode, t: number): readonly Vec2[] | null => {
  if (n.node.type === 'stroke') return strokePathOf(n, t).points as readonly Vec2[];
  if (n.node.type === 'shape') {
    const s = shapeOf(n, t);
    return 'points' in s && Array.isArray((s as { points?: unknown }).points) ? ((s as { points: readonly Vec2[] }).points) : null;
  }
  return null;
};

const sameBits = (a: readonly Vec2[], b: readonly Vec2[]): boolean => a.length === b.length && a.every((p, i) => p[0] === b[i]![0] && p[1] === b[i]![1]);

/** Did an instant change (a swap, a show, a hide) of the node or of a group it is in land between t0 and t1? */
function swappedBetween(c: CompiledShot, n: CNode, t0: number, t1: number): boolean {
  for (let k: CNode | undefined = n; k; k = k.parent >= 0 ? c.nodes[k.parent] : undefined) {
    if (k.opacity?.segs.some((s) => s.dur === 0 && s.at > t0 + 1e-9 && s.at <= t1 + 1e-9)) return true;
    if (k.outline?.segs.some((s) => s.dur === 0 && s.at > t0 + 1e-9 && s.at <= t1 + 1e-9)) return true;
  }
  return false;
}

/**
 * Hold every character of the shot that promised its geometry to its promise, at every frame (or the frames from..to).
 */
export function checkRig(c: CompiledShot, bake: Bake, opts: { from?: number; to?: number } = {}): RigReport {
  const poses = posesFromBake(bake);
  const from = Math.max(0, opts.from ?? 0);
  const to = Math.min(c.frames - 1, opts.to ?? c.frames - 1);
  const findings: RigFinding[] = [];
  const reports: RigCharacterReport[] = [];
  const chars = stableOf(c);
  const node = (id: string): CNode => {
    const n = c.byId.get(id);
    if (!n) throw new Error(`rig: the shot has no node "${id}"`);
    return n;
  };

  // What changes per frame is gathered per character, then reported.
  type Acc = {
    stable: Stable;
    root: CNode;
    rigid: { n: CNode; forms: (readonly Vec2[])[]; scale: number | null }[];
    swaps: number;
    changed: number;
    worst: number;
    worstNode: string;
    frozenWorst: number;
    jointWorst: number;
    jointName: string;
    orderSwaps: number;
    pops: number;
    changing: number;
    lastWidths: Map<string, number[]>;
    lastAlpha: Float64Array | null;
    reported: Set<string>;
  };
  const accs: Acc[] = chars.map(({ stable, node: root }) => {
    const rigid = stable.rigid.map((id) => {
      const n = node(id);
      const forms: (readonly Vec2[])[] = [];
      if (n.form?.drive) findings.push({ character: stable.id, kind: 'rigid', node: id, frame: 0, detail: 'its points are driven: a rigid part is never reshaped' });
      if (n.outline) {
        for (const s of n.outline.segs) {
          if (s.dur > 0) findings.push({ character: stable.id, kind: 'rigid', node: id, frame: Math.round(s.at * FPS), detail: `it is reshaped over ${s.dur.toFixed(2)} s: a rigid part changes only by a swap` });
        }
        for (const f of restForms(n.outline)) forms.push((f as { points: readonly Vec2[] }).points);
      } else {
        const p = pointsOf(n, 0);
        if (p) forms.push(p.map((q) => [q[0], q[1]] as Vec2));
      }
      return { n, forms, scale: null };
    });
    for (let i = root.index; i <= root.subtreeEnd; i++) {
      const k = c.nodes[i]!;
      if (k.depth) findings.push({ character: stable.id, kind: 'order', node: k.id, frame: 0, detail: 'its depth is driven: the draw order of a character changes only by a swap' });
    }
    return { stable, root, rigid, swaps: 0, changed: 0, worst: 0, worstNode: '', frozenWorst: 0, jointWorst: 0, jointName: '', orderSwaps: 0, pops: 0, changing: 0, lastWidths: new Map(), lastAlpha: null, reported: new Set() };
  });
  const once = (acc: Acc, f: RigFinding): void => {
    const key = `${f.kind}:${f.node}`;
    if (acc.reported.has(key)) return;
    acc.reported.add(key);
    findings.push(f);
  };

  for (let f = from; f <= to; f++) {
    const t = f / FPS;
    const world = computeWorld(c, f, poses);
    const cam = cameraAt(c.spec.camera, c.cameraNoise, f, c.frames, c.cameraTrack);
    const zoomOf = (n: CNode): number => layerView(cam, c.layers[n.layer]!.parallax, n.layer).zoom;
    const { alpha } = opacities(c, t);
    const anchorAt = (a: Anchor): Vec2 => {
      const n = node(a.node);
      const xf: Xf = world[n.index]!;
      if (a.station !== undefined) {
        const pts = pointsOf(n, t);
        if (!pts) throw new Error(`rig: "${a.node}" has no outline to take a point of`);
        const stations = accs.flatMap((x) => x.stable.swept).find((s) => s.node === a.node)?.stations;
        if (stations === undefined) throw new Error(`rig: "${a.node}" is not a swept part`);
        return xfApply(xf, sweptPoint(pts, stations, a.station, a.across ?? 0.5));
      }
      const p = a.local ?? [0, 0];
      if (a.turn === false) {
        // Offset from the node's place in the frame of its parent: its own turn left out.
        const parent = n.parent >= 0 ? world[n.parent]! : { x: 0, y: 0, rot: 0, scale: 1 };
        return xfApply({ x: xf.x, y: xf.y, rot: parent.rot, scale: xf.scale }, p);
      }
      return xfApply(xf, p);
    };
    for (const acc of accs) {
      const { stable } = acc;
      const shown = (n: CNode): boolean => alpha[n.index]! > 1e-6;
      const changing = stable.changes.some(([a, b]) => t >= a - 1e-9 && t <= b + 1 / FPS + 1e-9);
      if (changing) acc.changing++;
      const flesh = stable.flesh(t);
      // Rigid parts: bit for bit one of their own outlines, at one size in the character.
      const rootScale = world[acc.root.index]!.scale;
      for (const r of acc.rigid) {
        if (!shown(r.n)) continue;
        const size = world[r.n.index]!.scale / rootScale;
        if (r.scale === null) r.scale = size;
        else if (Math.abs(size / r.scale - 1) > 1e-4) {
          acc.changed++;
          once(acc, { character: stable.id, kind: 'rigid', node: r.n.id, frame: f, detail: `it is scaled by ${(size / r.scale).toFixed(4)}: a rigid part keeps its size` });
        }
        const p = pointsOf(r.n, t);
        if (!p || r.forms.length === 0) continue;
        const k = r.forms.findIndex((form) => sameBits(form, p));
        if (k < 0) {
          acc.changed++;
          once(acc, { character: stable.id, kind: 'rigid', node: r.n.id, frame: f, detail: 'its outline is none of its own: it was reshaped' });
        } else if (k > 0) acc.swaps++;
      }
      // Swept parts: the widths their flesh says, frozen outside a change of flesh.
      for (const part of stable.swept) {
        const n = node(part.node);
        if (!shown(n)) continue;
        const pts = pointsOf(n, t);
        if (!pts) continue;
        const px = world[n.index]!.scale * zoomOf(n);
        const got = sweptWidths(pts, part.stations);
        const want = part.widths(flesh);
        let worst = 0;
        got.forEach((w, i) => (worst = Math.max(worst, Math.abs(w - want[i]!) * px)));
        if (worst > acc.worst) {
          acc.worst = worst;
          acc.worstNode = part.node;
        }
        if (worst > RIG_BOUNDS.width) once(acc, { character: stable.id, kind: 'width', node: part.node, frame: f, detail: `a width is ${worst.toFixed(3)} px from what its flesh says (at most ${RIG_BOUNDS.width})` });
        const last = acc.lastWidths.get(part.node);
        if (last && !changing) {
          let drift = 0;
          got.forEach((w, i) => (drift = Math.max(drift, Math.abs(w - last[i]!) * px)));
          acc.frozenWorst = Math.max(acc.frozenWorst, drift);
          if (drift > RIG_BOUNDS.width) once(acc, { character: stable.id, kind: 'width', node: part.node, frame: f, detail: `a width changed by ${drift.toFixed(3)} px outside a change of flesh` });
        }
        acc.lastWidths.set(part.node, got);
      }
      // Joints: the two points within half a pixel.
      for (const j of stable.joints) {
        const na = node(j.a.node);
        const nb = node(j.b.node);
        if (!shown(na) || !shown(nb)) continue;
        const pa = anchorAt(j.a);
        const pb = anchorAt(j.b);
        const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) * zoomOf(na);
        if (d > acc.jointWorst) {
          acc.jointWorst = d;
          acc.jointName = j.name;
        }
        if (d > RIG_BOUNDS.joint) once(acc, { character: stable.id, kind: 'joint', node: j.name, frame: f, detail: `its two points are ${d.toFixed(3)} px apart (at most ${RIG_BOUNDS.joint})` });
      }
      // The draw order: nothing comes or goes at once but by a swap.
      if (acc.lastAlpha) {
        for (let i = acc.root.index; i <= acc.root.subtreeEnd; i++) {
          const jump = Math.abs(alpha[i]! - acc.lastAlpha[i]!);
          if (jump < RIG_BOUNDS.pop) continue;
          const n = c.nodes[i]!;
          if (swappedBetween(c, n, (f - 1) / FPS, t)) acc.orderSwaps++;
          else {
            acc.pops++;
            once(acc, { character: stable.id, kind: 'order', node: n.id, frame: f, detail: `it ${alpha[i]! > acc.lastAlpha[i]! ? 'appears' : 'vanishes'} at once, by no swap` });
          }
        }
      }
      // opacities() gives a new array every frame: this one is the last frame's.
      acc.lastAlpha = alpha;
    }
  }
  for (const acc of accs) {
    reports.push({
      id: acc.stable.id,
      rigid: { parts: acc.rigid.length, swaps: acc.swaps, changed: acc.changed },
      swept: { parts: acc.stable.swept.length, stations: acc.stable.swept.reduce((s, p) => s + p.stations, 0), worst: acc.worst, worstNode: acc.worstNode, frozenWorst: acc.frozenWorst },
      joints: { count: acc.stable.joints.length, worst: acc.jointWorst, worstJoint: acc.jointName },
      order: { parts: acc.root.subtreeEnd - acc.root.index + 1, swaps: acc.orderSwaps, pops: acc.pops },
      changing: acc.changing,
    });
  }
  return { frames: to - from + 1, characters: reports, findings, ok: findings.length === 0 };
}

/** The report as lines of text. */
export function formatRig(r: RigReport): string {
  const lines: string[] = [];
  lines.push(`rig: ${r.characters.length} character(s), ${r.frames} frame(s)`);
  for (const ch of r.characters) {
    lines.push(`  ${ch.id}`);
    lines.push(`    rigid  ${ch.rigid.parts} parts, bit for bit their own outline at every frame${ch.rigid.changed ? `; ${ch.rigid.changed} part-frames reshaped` : ''} (${ch.rigid.swaps} part-frames in a swapped outline)`);
    lines.push(`    swept  ${ch.swept.parts} parts, ${ch.swept.stations} stations: worst width ${ch.swept.worst.toFixed(4)} px from its flesh${ch.swept.worstNode ? ` (${ch.swept.worstNode})` : ''}; worst change outside a change of flesh ${ch.swept.frozenWorst.toFixed(4)} px; ${ch.changing} frames in a change of flesh`);
    lines.push(`    joints ${ch.joints.count}: worst gap ${ch.joints.worst.toFixed(4)} px${ch.joints.worstJoint ? ` (${ch.joints.worstJoint})` : ''}`);
    lines.push(`    order  ${ch.order.parts} nodes: ${ch.order.swaps} changes by a swap, ${ch.order.pops} pops`);
  }
  if (r.findings.length === 0) lines.push(`ok: no part changed shape (widths within ${RIG_BOUNDS.width} px, joints within ${RIG_BOUNDS.joint} px, no pop)`);
  else {
    lines.push(`${r.findings.length} finding(s):`);
    for (const f of r.findings.slice(0, 40)) lines.push(`  ${f.kind.padEnd(6)} ${f.character} ${f.node} at frame ${f.frame}: ${f.detail}`);
  }
  return lines.join('\n');
}
