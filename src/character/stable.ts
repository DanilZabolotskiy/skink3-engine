// What a character promises about its geometry, for the review that holds it to it (review/rig.ts): which of its
// parts are rigid (an outline that never changes but by a swap), which are swept (a fixed width at each share of
// their length, changed only by a change of flesh), which points of two parts stay together (its joints), and when
// its flesh changes. A character records it on its group when it is made; the review finds it there.

import type { Vec2 } from '../core/math.ts';
import type { GroupNode, SceneNode } from '../scene/types.ts';
import type { Flesh } from './profile.ts';

/** A point a joint holds together: of a swept outline, or of a node's own space. */
export interface Anchor {
  readonly node: string;
  /** A point of the node's swept outline: at this station (fractional), `across` of the way from its first side to its other. */
  readonly station?: number;
  readonly across?: number;
  /** A point of the node's own space (its origin when left out). */
  readonly local?: Vec2;
  /** false: the point is offset from the node's place in the frame of its parent, not turned with the node (a hip that does not lean). */
  readonly turn?: boolean;
}

export interface Joint {
  readonly name: string;
  readonly a: Anchor;
  readonly b: Anchor;
}

/** A swept part: its node, its stations, and the widths it must have at each for a flesh. */
export interface SweptPart {
  readonly node: string;
  readonly stations: number;
  widths(flesh: Flesh): readonly number[];
}

export interface Stable {
  /** The character's group. */
  readonly id: string;
  /** Shapes and strokes whose outline is fixed in their own space: it may be swapped, never reshaped over time. */
  readonly rigid: readonly string[];
  readonly swept: readonly SweptPart[];
  readonly joints: readonly Joint[];
  /** The flesh at a moment, and the spans (seconds) in which it changes: outside them every width is frozen. */
  flesh(t: number): Flesh;
  readonly changes: readonly (readonly [number, number])[];
}

const records = new WeakMap<GroupNode, Stable>();

/** Records what a character's group promises. */
export function promise(node: GroupNode, stable: Stable): void {
  records.set(node, stable);
}

/** What a group promises, when a character made it. */
export function promised(node: SceneNode): Stable | undefined {
  return node.type === 'group' ? records.get(node) : undefined;
}

/** The ids of the shapes and strokes in a node, itself included. */
export function outlinedIds(node: SceneNode): string[] {
  const out: string[] = [];
  const walk = (n: SceneNode): void => {
    if (n.type === 'stroke' || n.type === 'shape') out.push(n.id);
    if (n.type === 'group' || n.type === 'shape') for (const c of n.children) walk(c);
  };
  walk(node);
  return out;
}
