# Characters

A character built from parts: a torso with a head on it, two arms and two legs as limbs, mittens for hands and shoes for feet. A `figure` assembles them as one group with named parts; `pose`, `walk` and `grip` animate it. Everything here is made of the engine's own nodes (groups, regions, strokes) and keys (`drive`, `swap`), so a figure renders, bakes and is reviewed as any other content. The short form is in [QUICK-REFERENCE.md](QUICK-REFERENCE.md).

Hands have no fingers: a mitten is a palm and a thumb. Feet are shoes.

## A figure

```ts
const hero = figure({ id: 'hero', at: [0, 300], scale: 0.8, view: 'right', skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', ink: { color: 'deep.abyss', width: 5 } });
layer({ id: 'stage', depth: 0, nodes: [hero.node] });
```

| Option | Default | Meaning |
|---|---|---|
| `id` | required | the figure's group; its parts take ids from it (see Parts and their ids) |
| `at` | `[0, 0]` | the point on the ground under the figure, in its parent's space |
| `scale`, `depth` | `1`, none | as on any group |
| `view` | `'front'` | `'front'`, or a side view: `'right'` or `'left'`, the way it faces |
| `skin`, `shirt`, `pants`, `shoes` | required | palette colours: head, arms and mittens; torso; legs; shoes |
| `ink` | `true` | the outline of its silhouettes, as on a group: `true`, `{ width?, color? }`, or `false` for none |
| `pose` | `'stand'` | where it starts: a name of `POSES` or a pose (see Poses) |
| `face` | none | nodes mounted on the head, in its space: the centre of the head, radius `build.head` |
| `held` | none | what it holds, drawn over its palms and under its thumbs, in the space of its body |
| `build` | `BUILD` | the sizes of its parts, any of them: `head` 86 (radius), `torso` `{ w: 150, h: 180, radius: 56 }`, `arm` `{ upper: 100, lower: 92, width: 32 }`, `leg` `{ upper: 104, lower: 100, width: 38 }`, `hand` 58, `shoe` `{ length: 84, height: 36, ankle: 24 }`. About 550 units tall |
| `lit` | `true` | the light of its shapes |

- **The space of the body** (`held`, `grip`'s points): its origin is on the ground under the pelvis of the figure as it stood when it was made, x and y as on screen. A `walk` moves the body, and what it holds goes with it.
- **The figure's group is the scene's**: place it, scale it, `popIn`, `moveTo`, `fadeTo` it. Its parts are the figure's: their keys come from its moves.
- **A figure is drawn as silhouettes, back to front,** each a group with `ink`, outlined as one with no line inside it: from the side, `hero-far` (the far arm with its mitten, the far leg with its shoe), `hero-trunk` (the near leg, the torso and the head) and `hero-near-r` (the near arm and its palm); from the front, `hero-trunk` (both legs, the torso, the head), then `hero-near-l` and `hero-near-r`. So an arm across the body shows its outline. What the figure holds comes next, then the thumbs in front of the body, each outlined by itself over it.

## Parts and their ids

`hero.ids` names them: `figure`, `body` (`hero-body`, what a walk moves), the silhouettes `far`, `trunk` and `near`, `torso` (`hero-torso`, its pivot at the pelvis), `chest` (the shape of the torso), `head` (`hero-head`, a group at the centre of the head that a face mounts on), and per side `arm`, `hand`, `thumb`, `leg`, `shoe`: `hero-arm-l`, `hero-hand-r`, `hero-hand-r-thumb`, `hero-leg-l`, `hero-shoe-r`.

- **`l` and `r`**: from the front, `l` is the limb on the left of the screen. From the side, `r` is the near limb and `l` the far one, whichever way the figure faces.
- **A limb is one smooth stroke** through its root, its joint and its end (shoulder, elbow, wrist; hip, knee, ankle). Its joint is worked out by two-bone inverse kinematics from where its end reaches for.
- **A move drives only the parts it changes.** A channel of a part that a move drives takes no key of the scene's (the engine refuses a channel both driven and keyed): turn the head with a pose's `head`, or give the face a group of its own and turn that.

## Poses

A pose says where the hands and the feet reach for and how the body leans. It is written for a figure that faces right (x forward) or for one seen from the front (x outward, away from the middle of the body); the figure mirrors it to its view.

```ts
pose(hero, { hips: [0, 0.1], lean: 8, armR: { hand: [0.9, -0.3], mitten: 'open', turn: 0 }, legL: { foot: [-0.3, 0] } }, { at: 2 });
```

| Part | Meaning |
|---|---|
| `hips` | `[forward, down]` in leg lengths: how far the pelvis moves from where straight legs hold it. A stand is `[0, 0.012]`, a sit about `[0, 0.42]` |
| `lean`, `head` | degrees forward: the torso about the pelvis, the head on the torso |
| `arms`, `armL`, `armR` | both arms, or one over both: `hand` `[forward, down]` in arm lengths from the shoulder (`[0, 1]` hangs straight down), `bend` (1 or -1: which side the elbow bends to), `turn` (degrees the mitten turns from the forearm), `mitten` (its pose) |
| `legs`, `legL`, `legR` | `foot` `[forward, up]` in leg lengths, from under the hip; `bend`, the side of the knee; `toe`, degrees the shoe turns, its toe down |

What a pose leaves out is the standing pose's. A hand or a foot out of reach is reached for: the limb lies straight toward it.

`POSES` holds the named ones, each from the side and, where it differs, from the front: `stand`, `reach` (a hand up), `overhead` (both hands up, as for a bar), `punch`, `point`, `sit`, `carry` (both hands in front, as for a load).

## Moves

A figure's moves are planned in order of time: each starts where the last ended, and one that starts before the last ends is refused. Each returns keys for the timeline: a `drive` of every part that moves, with a sample at every frame, and the `reshape` keys of the mittens. `hero.until` is when its last move ends, `hero.state` where it left the rig, `hero.parts()` where its parts are then.

### `pose(fig, to, { at, dur?, anticipation?, overshoot? })`

Into a pose, over `dur` (0.6 s), with an anticipation (0.05) and an overshoot (0.08), shares of the move as in `moveTo`, and a settle. The hands swing round the shoulders on arcs, the feet step to their places with a lift, and the mittens change their pose half-way.

### `walk(fig, { at, to, pace?, stride?, lift?, bob?, swing?, lean? })`

A figure seen from the side walks until its body is at `to` (x in the figure's own space). It takes whole steps of `pace` seconds (0.5), as near as they come to `stride` leg lengths (0.5); the first and the last are its eased start and stop, and the last brings the feet together. A foot on the ground stays where it was put while the body passes over it: the legs reach it by inverse kinematics, and the hips sink where they would not. `lift` (0.14 leg lengths): how high a foot swings; `bob` (0.025): how far the hips dip between steps; `swing` (24 degrees): the arms, against the legs; 0 keeps what they held; `lean` (4 degrees) forward. The body does not travel at one speed: it is fastest as a foot lands. A figure seen from the front does not walk.

The keys of the shoes carry the windows in which each stands on the ground (`planted`); the motion review reports a `slide` if a planted shoe moves by more than a unit there (see MOTION-REVIEW.md).

### `grip(fig, { at, dur, hand, on, reach?, mitten?, turn?, bend? })`

A hand takes hold of a point and follows it for `dur` seconds: `hand` `'l'` or `'r'` with `on` a point, or `'both'` with `on: { l, r }`. A point is `[x, y]` in the space of the body, or a function of the seconds since `at` that gives it: the same function that moves the prop, so the hand moves with it. Each hand reaches its point over `reach` (0.35 s) along an arc round its shoulder, its mitten closes into `mitten` (`'grip'`) half-way, and from then on the middle of the mitten is on the point at every frame. The rest of the figure holds still; the next move lets go.

```ts
const bar = rect({ id: 'bar', at: [0, -555], w: 440, h: 22, radius: 8, fill: 'light.snow' });
const lifter = figure({ id: 'lifter', view: 'front', skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', held: [bar] });
const keys = [...pose(lifter, 'overhead', { at: 0.2 }), ...grip(lifter, { at: 0.8, dur: 2, hand: 'both', on: { l: [-110, -555], r: [110, -555] } })];
```

A point outside the figure, in its layer, is `((p - at) / scale) - fig.state.place` in the space of its body.

## The parts alone

The figure is made of these; a scene may use them by themselves.

- **`reach(root, target, upper, lower, bend?)`**: two-bone inverse kinematics by the law of cosines. It returns the `joint`, the `end` (the target itself, or the nearest point the limb reaches) and `clamped`. `bend` 1 puts the joint clockwise of the line from root to target as seen on screen (for a line straight down, to the left); -1 the other side.
- **`limb({ id, points, width, color, ink?, smooth? })`**: a stroke through the joints, with round ends and `ink` as any stroke takes it. Drive or reshape its points.
- **`mitten({ id, size, color, ink?, pose?, side?, at?, rotation?, lit? })`**: a palm (the region `id`) and a thumb (the stroke `id-thumb`) at one place, `size` long from the wrist along +x: list the palm, what it holds, then the thumb, and move both alike. `MITTEN_POSES`: `open`, `fist`, `grip`, `point`, `flat`, all outlines of the same points. `m.to(pose, { at })` returns the `swap` keys that change it on a frame; with `dur` (at least 0.1 s), `reshape` keys that turn it over that time. `side` -1 mirrors it (the thumb on the other side).
- **`shoe({ id, length, height, ankle, color, ink?, toe?, at?, rotation?, lit? })`**: a region whose place is the ankle, its sole `ankle` units below it, flat, its toe toward +x (`toe` 1) or -x.

## The head

The head is a ball on the torso: `hero-head-ball` in the group `hero-head`. What the figure's `face` gives is drawn over it, in its space, and turns with it.

## What is not there yet

- A figure turning from a side view to the front, or around; a run, a jump, stairs or a slope; feet that follow uneven ground.
- A grip of a point in another figure or another layer: it is given in the space of the body.
- Moves of two parts at once (a walk with a grip): one move at a time.
