# Characters

A character built from parts: a torso with a head on it, two arms and two legs as limbs, gloves for hands and shoes for feet. A `figure` assembles them as one group with named parts; `pose`, `walk` and `grip` animate it. A `person` is a drawn human on the same moves: six bodies, clothes, a head with a jaw, a nose and ears; a `crowd` is many of them waiting. Everything here is made of the engine's own nodes (groups, regions, strokes) and keys (`drive`, `swap`), so a figure renders, bakes and is reviewed as any other content. The short form is in [QUICK-REFERENCE.md](QUICK-REFERENCE.md).

Hands are gloves of three fingers and a thumb, each pose a fixed drawing swapped whole; a mitten (a palm and a thumb) is the other kind of hand. Feet are shoes.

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
| `skin`, `shirt`, `pants`, `shoes` | required | palette colours: head, arms and hands; torso; legs; shoes |
| `ink` | `true` | the outline of its silhouettes, as on a group: `true`, `{ width?, color? }`, or `false` for none |
| `pose` | `'stand'` | where it starts: a name of `POSES` or a pose (see Poses) |
| `face` | none | nodes mounted on the head, in its space: the centre of the head, radius `build.head` |
| `hair` | none | a head of hair, over the face and behind the body: `{ style, color, volume?, parting?, spring?, breeze?, seed?, strands? }` (see Hair) |
| `held` | none | what it holds, drawn over its palms and under its thumbs, in the space of its body |
| `build` | `BUILD` | the sizes of its parts, any of them: `head` 86 (radius), `torso` `{ w: 150, h: 180, radius: 56 }`, `arm` `{ upper: 100, lower: 92, width: 32 }`, `leg` `{ upper: 104, lower: 100, width: 38 }`, `hand` 58, `shoe` `{ length: 84, height: 36, ankle: 24 }`; and its flesh, `muscle` 0 and `fat` 0 (0 to 1.5, see Muscle and fat). About 550 units tall |
| `line` | none | the colour of the lines of muscle on its chest (the pecs, the abs) and of the creases between the fingers; none without it |
| `hands` | `'glove'` | the kind of hand: `'glove'` (three fingers and a thumb) or `'mitten'` (see The parts alone) |
| `light` | `'top-left'` | where the shot's light comes from (as a lit shape takes it, or degrees): a hand pointing toward it lies under its forearm |
| `lit` | `true` | the light of its shapes |

- **The space of the body** (`held`, `grip`'s points): its origin is on the ground under the pelvis of the figure as it stood when it was made, x and y as on screen. A `walk` moves the body, and what it holds goes with it.
- **The figure's group is the scene's**: place it, scale it, `popIn`, `moveTo`, `fadeTo` it. Its parts are the figure's: their keys come from its moves.
- **A figure is drawn as silhouettes, back to front,** each a group with `ink`, outlined as one with no line inside it: from the side, `hero-far` (the far arm with its hand, the far leg with its shoe), `hero-trunk` (the near leg, the torso and the head) and `hero-near-r` (the near arm and its hand); from the front, `hero-trunk` (both legs, the torso, the head), then `hero-near-l` and `hero-near-r`. So an arm across the body shows its outline. What the figure holds comes next, then the parts of the hands in front of it (a fist's knuckles, the fingers round a grip; a mitten's thumb), each outlined by itself over it.

## Parts and their ids

`hero.ids` names them: `figure`, `body` (`hero-body`, what a walk moves), the silhouettes `far`, `trunk` and `near`, `torso` (`hero-torso`, its pivot at the pelvis), `chest` (the shape of the torso), `head` (`hero-head`, a group at the centre of the head that a face mounts on), and per side `arm`, `hand`, `thumb`, `leg`, `shoe`: `hero-arm-l`, `hero-hand-r`, `hero-leg-l`, `hero-shoe-r`. `hands.l` and `hands.r` list the nodes placed at each wrist: for a glove `hero-hand-r` (over the end of the forearm), `hero-hand-r-under` (under it) and `hero-hand-r-over` (the parts in front), and `thumb` is the last of them; for a mitten `hero-hand-r` and `hero-hand-r-thumb`.

- **`l` and `r`**: from the front, `l` is the limb on the left of the screen. From the side, `r` is the near limb and `l` the far one, whichever way the figure faces.
- **A limb is one smooth outline** swept along a curve through its root, its joint and its end (shoulder, elbow, wrist; hip, knee, ankle), its width at each point along it fixed by a profile of its flesh: a bent elbow has no seam, and nothing swims as it moves. Its joint is worked out by two-bone inverse kinematics from where its end reaches for. The curve of a bend is at least one and a half times as wide as the limb is thick on its inside, and takes up to 60 % of each bone for it, so the inside of a bend never folds over itself; a fold sharper than about 125 degrees on a very muscular arm still cannot be drawn as one outline, and is refused. The torso is swept the same way along its spine.
- **The shoulders sit on the torso's outline,** at a fixed share of the way across it, so the arms move out as muscle broadens the torso and in as it thins.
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
| `arms`, `armL`, `armR` | both arms, or one over both: `hand` `[forward, down]` in arm lengths from the shoulder (`[0, 1]` hangs straight down), `bend` (1 or -1: which side the elbow bends to), `turn` (degrees the hand turns from the forearm), `mitten` (the hand's pose, of `HAND_POSES`, for either kind of hand) |
| `legs`, `legL`, `legR` | `foot` `[forward, up]` in leg lengths, from under the hip; `bend`, the side of the knee; `toe`, degrees the shoe turns, its toe down |

What a pose leaves out is the standing pose's: at ease, never at attention. The weight is on one leg, the pelvis over it and the other foot loose; the torso tilts a little against it and the head against the torso; the elbows are a little bent and the hands hang relaxed a little off the hips. From the front a muscular body's hands hang further out (`STAND_SPREAD`, 0.08 arm lengths for each unit of muscle). A hand or a foot out of reach is reached for: the limb lies straight toward it.

`POSES` holds the named ones, each from the side and, where it differs, from the front: `stand`, `reach` (a hand up), `overhead` (both hands up, as for a bar), `punch`, `point`, `sit`, `carry` (both hands in front, as for a load).

## Moves

A figure's moves are planned in order of time: each starts where the last ended, and one that starts before the last ends is refused. Each returns keys for the timeline: a `drive` of every part that moves, with a sample at every frame, and the `swap` keys of the hands. `hero.until` is when its last move ends, `hero.state` where it left the rig, `hero.parts()` where its parts are then.

### `pose(fig, to, { at, dur?, anticipation?, overshoot? })`

Into a pose, over `dur` (0.6 s), with an anticipation (0.05) and an overshoot (0.08), shares of the move, and a settle. The body backs away over the first quarter of the time, turns round at rest and eases into its travel, runs past and settles back: from rest to rest at any overshoot, so the review sees no jolt. The elbows and knees open or close evenly, not the reach of the hand or the height of the pelvis, so that a joint near straight does not kick out at the start. The hands swing round the shoulders on arcs; the feet stand while the body backs away, then step to their places with a lift; the hands change their pose half-way, on a frame.

### `walk(fig, { at, to, pace?, stride?, lift?, bob?, swing?, lean? })`

A figure seen from the side walks until its body is at `to` (x in the figure's own space). It takes whole steps of `pace` seconds (0.5), as near as they come to `stride` leg lengths (0.5); the first and the last are its eased start and stop, and the last brings the feet together. A foot on the ground stays where it was put while the body passes over it: the legs reach it by inverse kinematics, and the hips sink where they would not. `lift` (0.14 leg lengths): how high a foot swings; `bob` (0.025): how far the hips dip between steps; `swing` (24 degrees): the arms, against the legs; 0 keeps what they held; `lean` (4 degrees) forward. The body does not travel at one speed: it is fastest as a foot lands. A figure seen from the front does not walk.

The keys of the shoes carry the windows in which each stands on the ground (`planted`); the motion review reports a `slide` if a planted shoe moves by more than a unit there (see MOTION-REVIEW.md).

### `grip(fig, { at, dur, hand, on, reach?, mitten?, turn?, bend? })`

A hand takes hold of a point and follows it for `dur` seconds: `hand` `'l'` or `'r'` with `on` a point, or `'both'` with `on: { l, r }`. A point is `[x, y]` in the space of the body, or a function of the seconds since `at` that gives it: the same function that moves the prop, so the hand moves with it. Each hand reaches its point over `reach` (0.35 s) along an arc round its shoulder, its hand closes into `mitten` (`'grip'`) half-way, and from then on where the hand holds (`fig.rig.hold(pose)`) is on the point at every frame. The rest of the figure holds still; the next move lets go.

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
- **`glove({ id, size, wrist?, color, line?, lineWidth?, ink?, pose?, side?, at?, rotation?, lit?, under? })`**: a hand of three fingers and a thumb, about 1.2 × `size` long from the wrist (its place) along +x, `wrist` (`0.56 × size`) wide where it meets the forearm, `line` the colour of the creases between fingers that touch. It is three groups, placed and turned alike: `under` (`id-under`) and `node` (`id`), two copies of its drawing, one shown at a time, listed before and after the forearm in one silhouette with it; and `over` (`id-over`), the parts in front (a fist's knuckles and thumb, the fingers round a grip, the curled fingers of a point), each outlined by itself, listed after what the hand holds. `HAND_POSES`: `relaxed` (the default: the fingers together, curling a little), `open`, `wave`, `flat`, `fist`, `thumbsup`, `grip`, `point`. Each pose is a fixed drawing: every slot (four fingers, a palm, two creases, four parts in front) keeps its number of points in every pose, so `g.to(pose, { at })` changes it whole with `swap`, `show` and `hide` keys on a frame, and the rig check holds. `g.lay(under, { at })` lays it under the end of the forearm or over it: a figure and a person lay a hand under it while it points toward the light (`liesUnder(rotation, light, was)`, with a margin so that it does not flicker), so the shade of the forearm meets the lit glove without a seam. `gloveHold(pose, size, wrist)` is where it holds, in units from the wrist.
- **`mitten({ id, size, color, ink?, pose?, side?, at?, rotation?, lit? })`**: a palm (the region `id`) and a thumb (the stroke `id-thumb`) at one place, `size` long from the wrist along +x: list the palm, what it holds, then the thumb, and move both alike. `MITTEN_POSES` (the same as `HAND_POSES`): `relaxed` (the default: a little cupped, the thumb apart), `open` (an open palm), `wave`, `fist` (the thumb across it), `thumbsup`, `grip`, `point` (a mitten that narrows to a point), `flat`, all outlines of the same points. `wrist` (`0.56 × size`, 0.2 to 1.2 of it) is how wide its cuff is, so that a hand fits its forearm: a figure and a person give the width of the arm at the wrist. `m.to(pose, { at })` returns the `swap` keys that change it on a frame; with `dur` (at least 0.1 s), `reshape` keys that turn it over that time. `side` -1 mirrors it (the thumb on the other side).
- **`shoe({ id, length, height, ankle, color, ink?, toe?, at?, rotation?, lit? })`**: a region whose place is the ankle, its sole `ankle` units below it, flat, its toe toward +x (`toe` 1) or -x.

## The head

The head is a ball on the torso: `hero-head-ball` in the group `hero-head`. What the figure's `face` gives is drawn over it, in its space, and turns with it.

## A face

`face` makes brows, eyes and a mouth (with teeth and a tongue) as one group, for a head of radius `r`: a circle, a blob, a figure's head. Everything is placed and sized by `r`, so one face fits any head. Put `f.node` among the head's children, at its middle; a figure takes it as `face: [f.node]` with `r: build.head` (86).

```ts
const f = face({ id: 'hero-face', r: 86, ink: 'deep.ink', white: 'light.snow', iris: 'mid.ocean', tongue: 'mid.rose', blush: 'mid.rose', sweat: 'light.mint' });
const hero = figure({ ...looks, face: [f.node] });
```

| Option | Default | Meaning |
|---|---|---|
| `id`, `r` | required | the face's group, and the radius of the head it sits on |
| `ink` | required | brows, pupils, rims and the inside of the mouth |
| `white` | required by all eyes but `dot` | the whites, the teeth and the glints; without it the mouth has no teeth |
| `eyes` | `'oval'` | toon eyes (see Toon eyes): `'oval'`, `'almond'` (needs `iris`), `'egg'`; or the engine's `eye`: `'round'`, `'dot'` (an ink dot that blinks), `'big'` (an iris, a smaller pupil and two glints; needs `iris`) |
| `iris` | none | the iris of `almond` and `big` eyes, and the shine low in an `oval` eye (none without it) |
| `rim` | `false` | a ring of ink round each white of `round` and `big` eyes; toon eyes have the rim of their design |
| `mouth`, `tongue` | the ink, none | the colour of the inside of the mouth, and of a tongue |
| `expression` | `'neutral'` | the expression it starts with |
| `expressions` | `EXPRESSIONS` | more named sets, or other sets for its names (see Expressions) |
| `at` | `[0, 0]` | the middle of the face on the head, at most `0.6 r` off (`0.2 r` in profile): moved aside, it looks turned that way |
| `view` | `'front'` | `'front'`, or in profile `'right'` or `'left'`, as the figure's `view` (see In profile) |
| `lookAt`, `blink` | none, `true` | the engine's eyes only, as on `eye`: they look at a node, and blink together; toon eyes take `look()` and `blink()` |
| `blush`, `sweat`, `tears`, `anger`, `shock` | none | the colours of the marks it can show (see Marks); a mark is made only when given its colour |

Its parts are `<id>-brow-l`, `-brow-r`, `-crease-l`, `-crease-r`, `-eye-l`, `-eye-r`, `-mouth`, `-teeth`, `-teeth-low`, `-tongue`, and the marks `-blush`, `-sweat`, `-tears`, `-anger`, `-shock`. A toon eye `-eye-l` is a group of `-eye-l-white`, `-iris` (with `-pupil`, `-shine`, `-glint`, `-spark` in it), `-lid`, `-lash`, and `-rim` and `-lower` where its design has them. `l` is the left of the screen. The face returns what its moves need: `f.node`, `f.mouth` and the ids.

The brows are strokes of a brush: thickest toward the inner end, round at both. The creases are two short strokes of strain between the brows, hidden until an expression with `creases` shows them.

**In profile** (`view: 'right'` or `'left'`) one eye shows, half the radius ahead of the middle (`SIDE_FACE`), with its brow and its crease, their inner ends toward the front, and the mouth under it, a little behind the eye. The far eye, brow and crease are in a group `<id>-far` that is never seen, so expressions, blinks and looks work as from the front; the marks show on the near side (a blush and tears on the near cheek, sweat at the temple ahead, the cross of anger over the brow). Each eye, in every expression and blink, is one shape inside the head. Engine eyes in profile look ahead with `lookAt` a node in front of the face.

**Both eyes alike.** The two eyes keep one size and one shape in every expression: a lopsided look (doubt, a raised brow) is in the brows and the mouth, and both lids narrow together.

### Toon eyes

A toon eye is drawn as a cartoon draws one: the opening (the white), a large iris cut by it, with a pupil or a shine and two glints toward the light (up and to the left, on both eyes alike), a thick upper lid of ink that runs past the outer corner and flicks up, and in some designs a thin lower lid and a rim. The lids are lines that move: the upper one comes down (`eyes`), tilts (`lids`), the lower one rises (`squint`), and the opening is what lies between them, so the same eye is wide open, cut across in anger, a crescent of joy, or shut as a line. A lid that comes down past a corner cuts it off: the eye then ends where the lid meets the lower edge, in one piece, and a shut eye is a curved line a little shorter than the open one. Each is regions whose outlines `expression`, `blink` and `look` draw anew on a frame (swaps), and every outline keeps its number of points in every state.

| Design | What it is |
|---|---|
| `oval` | the default: a tall dark oval under a heavy lid, a shine low in it (in `iris`), two glints: it reads at any size, down to a head a tenth of the frame high |
| `almond` | a white almond with a big iris in `iris`, a pupil and two glints, a long flick and a thin lower lid |
| `egg` | a white egg with a round dark pupil and a ring: where it looks reads from afar |

- **`blink(f, { at })`**: both eyes shut over two frames, stay shut three and open over two (the shares of the opening `BLINK_SHARES`: 0.5, 0, 0, 0, 0.4, 0.75), in the lids of the expression they have, which come back on the seventh frame.
- **`blink(f, { from, to, every? })`**: the face blinks now and then between `from` and `to`, every 3 to 6 seconds (`every: [least, most]`), the first within the first wait, on a schedule seeded by its id. A blink that would fall within six frames of a switch of the eyes, or of another blink, is left out. Toon eyes blink only when told: give a series over each shot.
- **Order.** A blink draws the eyes of the expression they have, so give a face's expressions before its blinks. An expression given after a blink, that would change the eyes before that blink ends, is refused, as is a blink over a switch of the eyes or over another blink.
- **`look(f, { at, to, dur? })`**: both irises turn to `to`, `[x, y]` on the face, at most 1 long: 1 is as far as the design lets an iris go (`[1, 0]` right, `[0, 1]` down a little less). It takes `dur` (0.12 s, a dart) with no overshoot and lasts until the next look. Expressions and blinks keep it.
- `blink` of an id is the engine eye's `blink(id, { at })`; of a face of the engine's eyes, a blink of both.
- Refused: `rim`, `lookAt` and the option `blink` on toon eyes; `iris` on an `egg`.

### Expressions

`expression(f, name, { at, mouth? })` switches the face to a named set of brows, eyes and mouth, at once. On the first frame at or after `at`, the brows, the creases, the mouth and toon eyes have their new outlines (`swap`, so the motion review takes the change as intended). Over the next three frames the lids and the size of the engine's eyes settle. The face keeps the expression until the next switch.

- **`EXPRESSIONS`**: `neutral`, `happy` (a smile in the eyes too), `sad`, `angry`, `surprised` (wide eyes, small irises), `scared`, `doubtful` (one brow up), `shouting`, `strain` (eyes squeezed, creases, teeth together). Each reads at once on a head a quarter of the frame high: the brows carry most of it, the lids and the mouth agree with them.
- **A set of its own**: `{ brows, eyes?, wide?, mouth, lids?, squint?, pupils?, creases? }`. `brows` is `{ lift, tilt, arch }`, or `[left, right]`, in units of a head of radius 100: `tilt` in degrees, above 0 a frown, below 0 a worry. `eyes` is how far the lids are open (0.1 to 1). `wide` is the size of the eyes (1). `mouth` is a name of `MOUTH_SHAPES` or a form `{ w, lift, up, down, full, teeth?, lower?, tongue? }`. For toon eyes: `lids`, the tilt of the upper lids in degrees (-40 to 40; above 0 the inner ends come down); `squint`, how far the lower lids rise (0 to 1); `pupils`, the size of the irises (0.25 to 1.5); other eyes leave them out. `creases: true` shows the creases of strain. Only the brows take `[left, right]`: `eyes`, `lids` and `squint` are one value for both eyes (Both eyes alike), and a pair is refused.
- **`MOUTH_SHAPES`**: `closed`, `small`, `wide`, `O`, `smile`, `frown`, `grimace` (teeth together), `shout`. The mouth is small at rest and opens into shapes clear at a glance. Every one is the same 24 points round, so any form turns into any other point for point.
- **`mouth: false`** leaves the mouth out of the switch: it keeps the form it has.
- **Line hair** beside the face takes the state of each expression (see Line hair).

### Talk

`talk(f.mouth, { at, envelope, from?, dur?, rest?, floor?, edges? })` makes the mouth talk from the loudness of a voice. The envelope is `{ rate, samples }`: `rate` values a second, each 0 to 1. A scene reads its voice's own file and makes the envelope with `envelopeOf(readWav(bytes), { rate?, range? })` (60 values a second; the loudness in dB, `range` 40 dB below the loudest mapped to 0..1); the engine reads no file of its own.

- **The opening follows the loudness.** The loudness is gated below `floor` (0.12) and smoothed over a few frames. The area of the opening is in step with it, whatever the form: over a voice, the area and the loudness correlate above 0.8.
- **Shut in silences and at both ends**, in the mouth of the face's expression at that moment (see below), or in `rest`, one form for all its silences.
- **Never faster than the eye can follow.** Two turns of the opening (open to shut, shut to open) are at least 5 frames apart. Where the voice would make it flicker, the opening is smoothed further there and nowhere else.
- **A form per syllable.** Each opening between two closings takes one of a few open forms (an "ah", an "oh", an "ee"), never the same twice running, chosen by a seed from the face's id and `at`. Corners keep the lift of the rest: a smile that talks still smiles.
- **On the voice.** With `edges: 'outside'` (the default) it hears the voice from `at` to its end: the mouth starts to move up to 10 frames (about 0.17 s) before `at`, and settles as long after the end. With `edges: 'inside'` every move is within the talk, and the voice is not heard in its first and last 10 frames. Two talks of one mouth may not overlap, edges included: make one talk of two phrases that are close together, or give both `edges: 'inside'`.
- **Expressions while it talks.** A talk follows the expressions of its face that were given before it, so give a face's expressions first and its talks after them. An expression that falls while the mouth talks switches the brows and the eyes at once. The mouth's rest switches at the next frame where the mouth is shut, and the mouth talks on round the new rest: a smile that talks still smiles. Before and after the talk the mouth is the expression's. An expression given after a talk, that would change the mouth before that talk ends, is refused; one with `mouth: false` is not.
- **A face belongs to one shot.** It keeps what its expressions and talks have been given; make a face for each shot.

### Marks

`emote(f, mark, { at, dur? })` shows a mark of a feeling for `dur` seconds and takes it away again. The face must have been given the mark's colour.

| Mark | Default `dur` | What it does |
|---|---|---|
| `blush` | 2 | an oval on each cheek fades in and out |
| `sweat` | 1.4 | a drop swells at the temple, waits, slides down faster and faster, and fades |
| `tears` | 2.4 | a stream runs down from each eye |
| `anger` | 1.5 | the cross of a throbbing vein pops up over the brow, throbs twice a second, and shrinks away; line hair beside the face bristles with it |
| `shock` | 0.8 | lines shoot out round the top of the head, hold, and run off; on a head with line hair its strands spring up instead, and no lines are drawn |

Two showings of one mark may not overlap.

### The eye

`eye` takes two colours for faces: `iris` (a big eye: an iris where the pupil would be, a pupil half its size in it, a large glint toward the light and a small one across) and `rim` (an ink ring round the white, about a quarter of its radius wide, closed with the lids).

## Hair

```ts
const ann = figure({ id: 'ann', view: 'right', skin: 'light.cream', shirt: 'mid.jade', pants: 'mid.ocean', shoes: 'accent.coral', hair: { style: 'ponytail', color: 'mid.rose' } });
const fuzz = hair({ id: 'fuzz', r: 120, style: 'tufts', color: 'dark.plum' }); // on any ball head: fuzz.back behind it, fuzz.front over its face
```

A head of hair is one or two masses, each outlined as one silhouette: a cap that hugs the head and locks rooted in it, lit as every shape is. The front mass lies over the head and the face (the cap, the fringe, what stands up); the back mass hangs behind the head (from the front, the sides of a bob, a tail, a bun). So it wraps the ball. Nothing in a mass has an outline of its own, so no line shows between its locks: the light on each tells them apart. Some locks lie under the cap, so only their points show past it and break the head's outline at the crown, the sides and the back; the fringe is a few separate points; one or two streaks of shine run along the locks on the lit side.

`figure({ hair })` mounts it. The front is the last child of `ann-head`, over the face. The back hangs in `ann-head-behind`, in `ann-torso-behind`, groups drawn before the whole body that every move of the figure drives exactly as the head and the torso, so it turns, bobs and nods with the head; nothing of it depends on the limbs. Its ids: `ann-hair-front` and `ann-hair-back`, their caps (`ann-hair-front-cap`), their locks (`ann-hair-front-1`, `-2`, ...), the second part of a tail (`ann-hair-back-1-end`) and the streaks of shine (`ann-hair-front-3-shine` on a lock, `ann-hair-front-shine-1` on a cap). `ann.hair.locks` lists the locks.

`hair({ id, r, style, color, ... })` makes one for any ball head of radius `r`: put `back` among the head's children before its ball and `front` after its face, at its centre. `back` is `null` when a style has nothing behind the head. It also takes `view` (`'front'`; a side view faces `'right'` or `'left'`), `ink` (`true`) and `lit` (`true`); on a figure they are the figure's.

| Option | Default | Meaning |
|---|---|---|
| `style` | required | one of `HAIR_STYLES`: `'tufts'` (short and messy), `'swept'` (a fringe swept from the parting over the forehead), `'spiky'`, `'shaggy'` (a mop of layered points, out over the ears), `'bob'` (to the jaw, a fringe of points), `'ponytail'` (a high tail), `'bun'`, `'cowlick'` (short, one tuft at the crown that will not lie down), `'lines'` (a few strokes of ink, see Line hair) |
| `color` | required | a palette colour (see Orange hair) |
| `volume` | `1` | 0.6 (close to the head, short locks) to 1.6 (full, long locks) |
| `parting` | `0`; `'swept'`: `0.4`; `'lines'`: `-0.5` | -1 to 1. From the front, from the left of the screen to the right: the parting, the side a ponytail falls to, the fringe of a bob, the tuft of a cowlick. From the side, toward the face: the roots of a swept fringe |
| `spring` | `HAIR_SPRING` | the spring of a lock of middle length: a preset or `{ f, z, r }`. `HAIR_SPRING`, `{ f: 2.4, z: 0.24, r: 1 }`, lags, swings past and settles within about a second |
| `breeze` | `0` | a wind the locks sway in, 0 to 1 (brisk) |
| `seed` | `1` | the scatter of messy locks and each lock's own spring |
| `strands` | `4` | `'lines'` only: how many, 3 to 6 (`HAIR_STRANDS`) |
| `weight` | the outline's | `'lines'` only, and `hair()` only: the strands' width at the root, in the head's units; on a figure, 1.1 times its outline's width on screen |

- **It moves by itself.** Each lock is a group that sways (SCENES.md, Springs: secondary motion). It trails the head as it moves and turns, swings on past its rest when the head stops and settles: it bounces on a walk, swings on a turn or a jump, jolts when the picture shakes, and sways in a `breeze`. Each lock has its own spring about `spring`: a longer one swings slower, a spike faster, each a little apart, so they never move as one. It is baked as every spring, the same in every render; nothing is keyed.
- **It stays on.** A lock turns about its root, and its end there is round about it, so at any lean it covers the same disc, which lies inside its cap (or the head, or the lock it hangs on). No lock comes off, however far it swings: at most 57°, as any sway.
- **It keeps off the eyes and the brows**, at rest and as it swings, at any volume, parting and seed. From the front, what lies over the face reaches no lower than half the head's radius above its middle, and over the middle of the face, where raised brows arch, no lower than 0.58 of it. From the side, nothing in front of the crown reaches lower than 0.4 of the radius above the middle.
- **Orange hair.** These oranges, put in a palette, stay orange in their cel shadow, which leans red, and in their shine, which leans gold, and stand out against a light skin, a blue sky and green grass: ginger `hsv(29, 0.8, 0.98)` (light, yellowish), carrot `hsv(24, 0.9, 1)` (the brightest), copper `hsv(21, 0.8, 0.84)` (deeper) and a warm orange-brown `hsv(26, 0.84, 0.72)`. `hairRamp(hex, tones?)` gives the three tones a colour of hair is drawn in, `{ shadow, base, shine }`, with a palette's `shadowHue` and `highlightHue` (the engine's by default).

### Line hair

```ts
const mug = face({ id: 'mug', r: 86, ink: 'deep.ink', white: 'light.snow', anger: 'accent.coral' });
const bo = figure({ id: 'bo', view: 'front', skin: 'light.cream', shirt: 'accent.coral', pants: 'dark.indigo', shoes: 'mid.mist', face: [mug.node], hair: { style: 'lines', color: 'deep.ink' } });
expression(mug, 'surprised', { at: 1 }); // the strands spring up
strandsTo(bo, 'tired', { at: 3 });
```

Style `'lines'` draws hair as a few strokes of ink instead of a mass: `strands` short lines (3 to 6, 4 by default; never one, which would read as a single curl) that grow from the crown, in `color` (give the ink's), each as wide at its root as the outline and tapering to a point. They have no cap, no back, no shine and no outline, and stay out of the figure's silhouette. `volume` makes them longer, `parting` sets which of them lean left and which right from the front, `seed` varies their lengths. From the side they grow just behind the crown and lean back, clear of the brow. Each sways on its spring about its root, as a lock does: it trails a walk, swings past a stop, jolts on a shake, sways in a `breeze`.

They take a state, one of `STRAND_STATES`:

| State | The strands |
|---|---|
| `rest` | lean back in a soft curve with a slight wave (the start) |
| `shock` | spring straight up and fan out, past where they stand and back, in about 0.45 s |
| `strain` | bristle into a zigzag and tremble |
| `anger` | a sharper zigzag, trembling faster |
| `happy` | perk up and curl, with a bounce |
| `sad` | droop flat along the head, inside its outline |
| `tired` | droop flatter, more slowly |

- **The face moves them.** On a figure whose `face` holds a face's node, each `expression()` brings them to its state, by `EXPRESSION_STRANDS`: `neutral` and `doubtful` rest, `surprised` and `scared` shock, `angry` and `shouting` anger, and `happy`, `sad` and `strain` their own. `emote(f, 'shock')` springs them up for its `dur` in place of its lines, so the face needs no `shock` colour; `emote(f, 'anger')` bristles them beside its cross, or alone on a face without the `anger` colour. After a mark they go back to the state the expressions given before it left them in, so give a face's expressions before its marks. A mark changes nothing when they are in its state already.
- **`strandsTo(of, state, { at, dur? })`** moves them by itself: `of` is the figure or what `hair()` made. `dur` is how long strain and anger tremble, 0.3 to 600 s (1.2 by default and for an expression); another state takes none. One tremble or bounce runs at a time: one given while another runs waits for its end, and one given earlier stops where a later one starts. For a long tremble with an expression, give `strandsTo` first.
- **They keep off the eyes and the brows** in every state, as they tremble and as they swing, from the front and from either side, at any count, volume and parting.
- **At any size.** Their width is the outline's on screen, so on a small figure they are wide for their length; there a zigzag has fewer corners, down to two, and its outline never crosses itself.
- **Ids.** `bo-hair-front`, the strands `bo-hair-front-1`, `-2`, ... (each sways), in each its `-quiver` (it trembles and bounces) and its `-line` (reshaped from state to state). `bo.hair.locks` lists the strands.

## A person

```ts
const ann = person({
  id: 'ann', type: 'woman', views: ['front', 'right'], at: [0, 300],
  skin: 'light.cream', top: { kind: 'jacket', color: 'mid.ocean' }, bottom: { kind: 'skirt', color: 'dark.indigo' }, shoes: 'mid.mist',
  hair: { style: 'bob', color: 'dark.plum' }, face: { ink: 'deep.ink', white: 'light.cream', eyes: 'oval' },
});
const keys = [...idle(ann, { from: 0, to: 2, claps: 1 }), ...viewTo(ann, 'right', { at: 2.5 }), ...walk(ann, { at: 3, to: 300 })];
```

A person is a drawn human, as the secondary people of a scene: runners, judges, an old woman, spectators. It is a figure (`Figure`), so `pose`, `walk`, `grip`, `buildTo` and every pose work on it as on a figure; only its body is its own.

| Option | Default | Meaning |
|---|---|---|
| `id`, `at`, `scale`, `depth` | required, `[0, 0]`, `1`, none | as on a figure |
| `type` | `'athletic'` | one of `BODY_TYPES`: `'athletic'` (broad, strong), `'runner'` (slim, long legs), `'woman'`, `'elderly'` (stooped, a soft middle), `'child'` (short, a big head), `'heavy'` |
| `view`, `views` | `'front'`, `[view]` | how it is seen at the start, and every view `viewTo` may turn it to |
| `height`, `muscle`, `fat` | the type's | its height as a factor of its type's (0.6 to 1.5); its flesh, 0 to 1.5 |
| `jaw` | the type's | one of `JAWS`: `'round'`, `'square'`, `'pointed'`, `'wide'` |
| `skin`, `shoes` | required | palette colours |
| `top` | none (bare) | `{ kind, color }`, `kind` one of `TOPS`: `'none'`, `'tank'`, `'tshirt'`, `'jacket'` (long sleeves, a zip) |
| `bottom` | required | `{ kind, color }`, `kind` one of `BOTTOMS`: `'shorts'`, `'trousers'`, `'skirt'` |
| `hair`, `beard` | none | `hair()`'s look `{ style, color, ... }`, mounted as on a figure; a beard's colour |
| `face` | required | `face()`'s options without `id`, `r` and `at` (the head gives them), or `null`. Toon eyes (`'oval'`) suit people |
| `line` | the face's ink | the lines inside the body: the nose, the ears, the lines of muscle, the creases between the fingers |
| `hands`, `light` | `'glove'` (`'mitten'` when `far`), `'top-left'` | as on a figure |
| `pose`, `held`, `ink`, `lit` | as on a figure | |
| `far` | `false` | seen far away: fewer points, dots for eyes, no nose, no lines in the ears or of muscle |

- **Its head** is an oval with the jaw of its type, a nose and ears, the face on it and the hair over it. From the side the face is drawn toward the front, with the near eye and brow; the far ones are left out.
- **Its body** is drawn as a figure's: each limb and the torso one swept outline, the hands, the shoes and the head rigid. Clothes are swept with the part they cover, so a sleeve, a trouser leg or the hem of a jacket bends and moves with it, never apart. A shirt hugs the shoulders, and a sleeve follows the round of the deltoid close over it and flares a little toward its hem on the upper arm. Lines of muscle fade in from a muscle of about 0.4.
- **It breathes**: its spine lengthens by `BREATH` (a share of its height) and back, slowly, in every move.
- **`viewTo(p, view, { at, pose? })`** turns it to another of its `views` at once, as an animator swaps a drawing: one body is hidden and the other shown on that frame, standing where it stood, in `pose` (`'stand'`). A walk is for a side view, as on a figure.
- **`idle(p, { from, to, seed?, claps?, waves?, sway?, blink? })`** makes it wait: it breathes, shifts its weight from foot to foot (`sway`, 0.5), tilts its head now and then, and blinks (toon eyes; `blink`, `true`). `claps` and `waves` are how many of each it makes in the span, on average (0). It is a move like any other: the next starts after `to`.
- **Silhouettes.** A group with `ink` inside an inked silhouette starts a silhouette of its own, and what the parent draws after it is outlined at the body's width. So the parts of a head (a beard, an ear) are plain shapes with `ink: false` lines on them, never inked groups before the face.

Its ids are a figure's (`ann.ids`), and `neck`, `behind` (the head's twin behind the body, which carries the back of the hair), `shirt`, `sleeve` (`l`, `r`), `hips`, `legCover` (`l`, `r`) and `skirt`, `null` where it wears none. Each view has a body of its own: the first view's parts are `ann-arm-l`, `ann-head`, ..., another's `ann-right-arm-l`, ...; `ann.ids`, `ann.view` and `ann.face` are those of the view it is in at the end of the moves planned so far.

## A crowd

```ts
const fans = crowd({ id: 'fans', count: 12, seed: 7, at: [0, 470], width: 1600, rows: 2, scale: 0.8, skins: ['light.cream', 'mid.rose'], clothes: ['mid.jade', 'accent.coral'], hairs: ['deep.ink', 'mid.mist'], face: { ink: 'deep.ink', white: 'light.cream', eyes: 'oval' } });
layer({ id: 'stands', depth: 0, nodes: [fans.node] });
const waiting = fans.idle({ from: 0, to: 4, claps: 0.3, waves: 0.1 });
```

`crowd` stands `count` people (1 to 200) in `rows` (1) across `width`, the front row with its feet on `at`; each row behind stands `rowGap` higher (a fifth of the front row's height) and `shrink` times smaller (0.9). The `seed` (1) draws each person's type (from `types`, all of them by default), height, muscle and fat, skin, clothes, shoes, hair and beard from the lists given, and its way of standing at ease: the leg it stands on, the tilt of its torso and its head, where its hands hang, now and then a fist on the hip; the last of `hairs` is the old people's. The same seed gives the same crowd. The rows from `far` back (1: all but the front row; `true` all, `false` none) are drawn far, with less detail. `view` ('front'), `ink`, `lit` and `face` are every person's.

`fans.people` are the persons, front row first, with ids `fans-1`, `fans-2`, ...: move any of them as any person. `fans.idle({ from, to, claps?, waves?, sway? })` makes everyone wait, each on its own seed, so no two breathe, sway or blink together.

## Muscle and fat

```ts
const hero = figure({ id: 'hero', skin: 'light.cream', shirt: 'accent.amber', pants: 'mid.ocean', shoes: 'accent.coral', build: { muscle: 0 } });
const grow = buildTo(hero, { at: 1, dur: 2, to: { muscle: 1 } });
```

The flesh of a figure or a person, `muscle` and `fat` (0 to 1.5), sets the profile of each limb and of the torso: muscle swells the shoulders, the upper arms, the forearms, the chest and the calves and narrows the waist; fat rounds the middle, the upper arms and the thighs. The profile keeps its shape: what changes is how wide it is at each point.

At a muscle of 1 the body reads as muscular at a glance, a V from broad shoulders to a narrow waist: the torso widens over the chest and rises in a slope from the neck to the shoulders (the trapezius), the arm roots move out with it and each shoulder is capped by a round deltoid, the biceps and the forearm bulge from the side as well as from the front, and the chest juts forward from the side. Lines of muscle (`line`: the lower edges of the pecs, a line down the abdomen and two pairs across it; from the side the edge of the pec) fade in from a muscle of 0.4 and are fully drawn at 0.72.

`buildTo(fig, { at, dur?, to: { muscle?, fat? } })` changes it from `at` over `dur` (1 s), eased in and out, while the figure holds its pose. It is a move: the widths change only inside its span, and are still outside it. As the shoulders move out, the hands go with them, so the arms keep their pose.

## The rig check

`skink3 rig <scene.ts>` (and `checkRig(compiled, bake)` with `formatRig`) checks every character that promises its geometry, as figures and persons do, at every frame:

- **rigid parts** (the parts of the hands, shoes, the head and its parts) are bit for bit one of their own outlines, at one size: they change only by a swap;
- **swept parts** (limbs, the torso, clothes) are as wide at each station as their flesh says, within `RIG_BOUNDS.width` (0.1 px), and keep their widths outside a change of flesh;
- **joints** (the neck and the head, shoulders, wrists, hips, ankles, where a sleeve or a trouser leg meets its limb) close within `RIG_BOUNDS.joint` (0.5 px);
- **order**: no part of a character appears or vanishes at once but by a swap, and no depth of one is driven.

It prints a line for each character and fails (exit 1) on any finding, with the part and the frame.

## What is not there yet

- Hair that meets anything: its locks swing through the shoulders, a hand or a hat.
- A figure turning from a side view to the front, or around (a person swaps views with `viewTo`, at once); a run, a jump, stairs or a slope; feet that follow uneven ground.
- A three-quarter view of a person, folds of cloth, fingers that bend one by one (a hand changes pose by a swap).
- A grip of a point in another figure or another layer: it is given in the space of the body.
- Moves of two parts at once (a walk with a grip): one move at a time.
- Lip shapes read from the sounds of words (visemes): the forms of a talk follow its loudness alone.
