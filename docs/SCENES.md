# Writing a scene

This is the guide and the API reference for scene authors, people or agents. It describes what exists today (phase 0). If something is not here, the engine does not have it yet.

For one shot, read [QUICK-REFERENCE.md](QUICK-REFERENCE.md) first: every feature with its defaults and an example, the command line and how to read the reviews, on one page. Its index names the section of this guide to open for more.

## The model in one page

- A **scene module** is a TypeScript file whose default export is a shot made with `shot({ ... })`. Node runs it directly; there is no build step.
- A **shot** is plain data: a palette, string tables, a camera, depth **layers** holding **nodes**, and a **timeline** of **keys**.
- You say *what* is there and *what happens when*. The engine adds the light, the motion curves, the secondary motion, the physics and the camera.
- A shot is validated as a whole when `shot()` returns. Mistakes fail there with a message that names the node and says what to change.

Rules that the API enforces:

| Rule | How |
|---|---|
| No on-screen text in scene code | a label takes a string-table **key**; anything that is not a key (for example a sentence) is rejected |
| No raw colours | every colour is a palette reference `"role.name"`; hex values are rejected |
| Nothing is dropped | every factory and every intent refuses an option it does not take, by name, with the options it does take: a misspelt option never gives a picture that quietly differs from what was asked |
| Unique ids, valid references | duplicate ids, unknown targets and cross-layer references are rejected |
| Determinism | the engine never uses `Math.random` or the clock; a scene that generates content must use the seeded `Rng` (see below) |

## Minimal example

```ts
// examples/minimal/scene.ts
import { circle, definePalette, hsv, label, layer, moveTo, popIn, shot } from 'skink3-engine';

const palette = definePalette({
  deep: { night: hsv(250, 0.88, 0.2), abyss: hsv(240, 0.9, 0.11) },
  dark: { indigo: hsv(258, 0.8, 0.5) },
  mid: { violet: hsv(266, 0.68, 0.84), mist: hsv(250, 0.46, 0.74) },
  accent: { amber: hsv(40, 0.86, 0.99), aqua: hsv(176, 0.72, 0.93) },
  light: { cream: hsv(52, 0.34, 0.99) },
  pairs: [['amber', 'aqua']],
});

export default shot({
  id: 'minimal',
  seconds: 4,
  seed: 1,
  palette,
  strings: {
    en: { 'label.dot': 'A dot' },
  },
  background: { inner: 'deep.night', outer: 'deep.abyss' },
  atmosphere: 'mid.mist',
  layers: [
    layer({
      id: 'stage',
      depth: 0,
      nodes: [
        circle({ id: 'dot', at: [-300, 60], r: 90, fill: 'accent.aqua' }),
        label({ id: 'dot-label', text: 'label.dot', target: 'dot', fill: 'light.cream', ink: 'deep.night' }),
      ],
    }),
  ],
  timeline: [
    popIn('dot', { at: 0.3 }),
    moveTo('dot', { at: 1.2, to: [260, -40] }),
    popIn('dot-label', { at: 2.4 }),
  ],
});
```

```
node bin/skink3.mjs check examples/minimal/scene.ts            # the palette's own rules, strings, text fit
node bin/skink3.mjs still examples/minimal/scene.ts --time 2.9 # -> out/minimal/still_00174_en.png
node bin/skink3.mjs sheet examples/minimal/scene.ts            # contact sheet of the whole shot
node bin/skink3.mjs render examples/minimal/scene.ts           # -> out/minimal/minimal_en.mp4
```

Two larger examples: `examples/demo/scene.ts` (a network, a creature, a pile of rigid bodies, labels) and `examples/flow/scene.ts` (things that travel along paths, a cover, a content with a level, clipping, a hop, a camera path).

## Space, time, units

- The stage is **1920 × 1080 units**, origin at the **centre** of the frame, **x to the right, y down**. One unit is one pixel of a 1080p render at depth 0 and zoom 1. Renders at other sizes scale everything.
- Times are **seconds** from the start of the shot. The engine renders 60 frames per second; frame *n* shows time *n*/60.
- Angles are **degrees, clockwise** on screen; 0 points right, -90 points up.
- A node's `at` is in the space of its parent (the layer for top-level nodes).
- A layer made with the option `perspective` holds a space of three dimensions. A place in it is `[x, y, z]`, with z running away from the viewer (see A perspective layer).
- The camera moves (see `camera` below), so a node at `[0, 0]` is in the centre of the frame only at the start.

## Colours: the palette

Colour belongs to the production. The engine has no colour of its own and no rule about colour: a palette is the scheme of a channel or of a series, and what it may hold is for the production to say.

```ts
const palette = definePalette({
  deep:   { name: '#RRGGBB', ... },
  dark:   { ... },
  mid:    { ... },
  accent: { ... },
  light:  { ... },
  pairs:  [['oneAccent', 'another'], ...],             // optional: pairs of accents, for a rule to hold
  rules:  [{ roles: ['deep'], lightness: [0, 15] }],   // optional: the production's own rules
  tones:  { shadowHue: 220, highlightHue: 60 },        // optional: the hues the light leans to
});
```

- `hsv(hueDegrees, saturation, value)` returns a `#RRGGBB` string; it keeps the construction of a palette readable.
- Scenes refer to a colour as `"role.name"`, for example `"accent.amber"`. Every colour of a frame is one of the shot's palette, or derived from one: the background, the atmosphere, every fill, line, letter and particle.
- **A role is a name.** The five roles group the colours of a palette, by custom from its darkest (`deep`) to its lightest (`light`), with the `accent`s apart. The engine reads no lightness, hue or saturation into a role: any colour may stand under any of them. Each role holds at least one colour.

### Rules of a palette

A production may write down what it promises about its colours, in the palette itself. `checkPalette(palette)`, which `skink3 check` runs and every render runs first, holds the palette to those rules and fails on one that is broken. **A palette without `rules` is not checked for anything.**

A rule names the `roles` whose colours it holds (all five when left out) and one thing to hold them to:

| In a rule | Holds |
|---|---|
| `lightness: [min, max]` | the CIE L* of every colour of those roles, 0 to 100 |
| `saturation: [min, max]`, `value: [min, max]` | its HSV saturation, its HSV value, 0 to 1 |
| `meanSaturation: [min, max]` | the mean saturation of those colours together |
| `hue: [from, to]`, with `share` | a band of hue in degrees, clockwise, which may pass 360 (`[330, 75]`); `share` is the share of those colours that lie in it: a number is the least share, `[min, max]` a least and a most. Left out, all of them lie in it |
| `pairs: { atLeast?, first?, second?, apart? }` | the `pairs` of the palette: how many there are at least, the band of hue of the first and of the second colour of each, and how many degrees apart the two are at least. It takes no `roles` |
| `name` | what the rule is called in a message |

```ts
rules: [
  { name: 'the sky is the darkest', roles: ['deep'], lightness: [0, 14] },
  { name: 'accents are vivid', roles: ['accent'], saturation: [0.6, 1] },
  { name: 'never one hue', roles: ['deep', 'dark'], hue: [210, 300], share: [0, 0.5] },   // at most half of the dark colours between blue and violet
  { name: 'a warm accent with a cool one', pairs: { atLeast: 1, first: [330, 75], second: [150, 270], apart: 90 } },
],
```

A broken rule is reported with its name and the colour that breaks it: `accents are vivid: accent.dust #8A8F99: saturation 0.10 is outside 0.6..1`. To choose colours that stand apart, `colourDistance(a, b)` gives the difference of two colours in lightness and in colour (see Contrast review).

### Tones: the hues the light leans to

Shadow, rim and highlight tones are derived from a shape's `fill`: shadows darker and more saturated, lit tones lighter and paler. You never specify them. The shade of the cel light leans by up to 18 degrees (see Cel light). Each also leans a little in hue, as light does: the shadow by up to 14 degrees (the deep shadow by 28) toward one hue, the lit tones by up to 16 degrees toward another. `tones` names those two hues for a palette:

```ts
tones: { shadowHue: 220, highlightHue: 60 },     // blue shadows, yellow lights
tones: { shadowHue: null, highlightHue: null },  // no lean: every tone keeps the hue of its colour
```

- **A palette that names none keeps the lean the engine was built with:** shadows toward 262 (indigo), lit tones toward 52 (a warm yellow). It is the one thing about colour that the engine still supplies by itself, so that a palette written before `tones` draws as it did. A palette that names both owns its light entirely.
- **`tones.ink`** names the colour of the palette that outlines are drawn in (see Ink: outlines): `tones: { ink: 'deep.ink' }`. Left out, it is a dark tone of the palette's darkest colour (by L*): its hue leaned up to 24 degrees toward the shadow hue, its saturation held within 0.3 to 0.6 and its value within 0.12 to 0.18.
- Far layers fade toward the shot's `atmosphere`, which is a colour of the palette too (see `layer`).

### Variants of a palette

A series has one scheme, and a set or a chapter may have a light of its own. A variant is the base palette with some colours replaced: build it from the `spec` of the base, and give each shot the variant it draws with.

```ts
export const series = definePalette({ ... });                        // the scheme of the series
const variant = (over: Partial<PaletteSpec>): Palette =>
  definePalette({
    ...series.spec,                                                  // its rules, its tones, its pairs
    deep: { ...series.spec.deep, ...over.deep }, dark: { ...series.spec.dark, ...over.dark }, mid: { ...series.spec.mid, ...over.mid },
    accent: { ...series.spec.accent, ...over.accent }, light: { ...series.spec.light, ...over.light },
    ...(over.tones ? { tones: over.tones } : {}),
  });
export const palettes = {
  night: series,
  dawn: variant({ deep: { night: hsv(214, 0.7, 0.34), abyss: hsv(232, 0.82, 0.16) }, mid: { haze: hsv(18, 0.6, 0.86) }, tones: { shadowHue: 250 } }),
};
// a shot names the variant it draws with
shot({ palette: palettes.dawn, background: { inner: 'deep.night', outer: 'deep.abyss' }, atmosphere: 'mid.haze', ... })
```

- **Every reference resolves against the palette of its shot:** fills, the background, the atmosphere, and the colours a `backgroundTo` names. A shot written for the base draws in any variant, because a variant has every name of the base.
- A variant carries the `rules` of its base and is held to them; it may bring `tones` of its own: the light of its set.
- **Give an override the name of a colour the base has.** A name the base does not have is a new colour: nothing refuses it, and the colour it was meant to replace stays as it was. Comparing `[...variant.colors.keys()]` with those of the base shows it.
- To change the light of a whole chapter, change which variant its shots name, in one place of the production (a table from chapter to palette): no shot is edited.
- One shot has one palette. A change of light inside a shot is a `backgroundTo`, between colours of that palette.

## Text: string tables

```ts
strings: {
  en: { 'label.core': 'Core' },
  de: { 'label.core': 'Kern' },
}
```

- Keys look like `label.core`: lower-case letters, digits, and `.`, `_`, `-` between parts.
- Every key a scene uses must exist in **every** table, or `shot()` throws.
- A render uses one language (`--lang`, default: the first table). Labels and texts size and wrap themselves to that language's string.
- Lines break at spaces only. Right-to-left text and scripts that need shaping are not implemented yet.
- **A run in a second ink** is marked in the string itself, `'2.0 · [Aug–Oct 2026]'`, for a label or a text with `runInk` (see A run in a second ink). Every language marks its own; for any other node `[` and `]` are ordinary characters.
- Text never influences the bake: adding a language re-renders without re-baking.

### Fonts

Text is drawn with three bundled typefaces and with no font of the machine, so a string looks the same wherever it is rendered:

| Typeface | Drawn for |
|---|---|
| Nunito | everything it has: Latin, Latin Extended, Cyrillic, Vietnamese, digits, punctuation and the common signs. It is the typeface of the engine |
| Noto Sans | what Nunito lacks of: fractions, super- and subscripts, letterlike signs, punctuation, Greek, more Latin and Cyrillic |
| Noto Sans Symbols | what both lack of: arrows, Roman numerals, circled numbers, technical and other symbols |

- **A character is drawn by the first of them that has it,** in the weight of the text around it: all three have a weight axis (the two Noto typefaces up to 900), so an arrow in a heavy label is a heavy arrow.
- **For the typography of a figure they have:** the arrows `← ↑ → ↓ ↔ ↕ ↖ ↗ ↘ ↙`; the fractions `¼ ½ ¾ ⅐ ⅑ ⅒ ⅓ ⅔ ⅕ ⅖ ⅗ ⅘ ⅙ ⅚ ⅛ ⅜ ⅝ ⅞`; the signs `≈ ≠ ≤ ≥ ± × ÷ − ∞ √ ∑ ∏ ∫ ∂ ∆ ∅ ° µ ‰ ′ ″`; super- and subscript digits (`⁰` to `⁹`, `₀` to `₉`); currency signs (`€ £ ¥ ¢ ₽ ₹ ₿` and others); `№ ™ © ® ℓ ℃ ℉`; Roman numerals (`Ⅳ`) and circled numbers (`①` to `⑳`); the Greek alphabet.
- **They lack:** double and long arrows (`⇒`, `⟶`), the other mathematical operators (`∈`, `≡`, `∝`), geometric shapes (`■ ● ▲`), stars and check marks (`★ ✓ ✗`), and every script beyond Latin, Cyrillic and Greek.
- **A character that none of them has fails the checks** (see Checks), with the key, the language and the character. It would be drawn with whatever font the machine offers for it, or as an empty box, and the frame would depend on the machine.
- Every kind of space needs no glyph, and neither do the characters that are not drawn by themselves (a joiner, a soft hyphen).
- All three are under the SIL Open Font License 1.1 and lie in `assets/fonts/` with their licences. `fontOf(char)` says which of them draws a character, `missingGlyphs(text)` which characters of a text none of them has.
- **A handwritten face,** Caveat 2.000 (`assets/fonts/caveat/`, SIL Open Font License 1.1, weights 400 to 700), sets a `text` with `face: 'hand'`. It has all of Latin with Latin-1 and Latin Extended-A, so every letter of English, German, French and Spanish, and Cyrillic: Russian and the other languages of the basic Cyrillic block. It has no Greek. A character it lacks would be drawn in the sans among its letters: on a handwritten text the glyph check fails on it. `missingInFace(text, 'hand')` lists them.

## `shot({ ... })`

| Option | Type | Default | Meaning |
|---|---|---|---|
| `id` | string | required | names the output folder and the cache file |
| `seconds` | number | required | length of the shot |
| `seed` | integer | required | seed of everything random in the shot |
| `palette` | `Palette` | required | from `definePalette` |
| `strings` | tables | required | language → key → text |
| `background` | `{ inner, outer, center?, radius? }` | center `[0.5, 0.46]`, radius `0.72` | radial gradient between two palette colours; centre in fractions of the frame, radius in frame widths. `backgroundTo` changes it over time, with `atmosphere` and `vignette` (see A background that changes) |
| `atmosphere` | colour | required | the colour far layers fade toward |
| `layers` | `layer()[]` | required | in any order; drawn farthest first |
| `timeline` | keys | `[]` | in any order; nested arrays are flattened |
| `light` | `{ from }` | `{ from: 'top-left' }` | `'top-left'`, `'top'`, `'top-right'`, `'left'`, `'right'`, `'bottom-left'`, `'bottom'`, `'bottom-right'`, or an angle in degrees |
| `vignette` | 0..1, or `{ amount, color?, from? }` | `0.5` | darkening of the corners toward `background.outer`; as an object, `amount` (0..1) toward `color` (a palette reference, default the outer colour), starting `from` (0 to 0.95, default 0.45) of the way from the middle of the frame to a corner |
| `camera` | see below | see below | drift or a path, push-in, depth of field; the timeline moves it (`cameraTo`) and zooms it (`zoomTo`) at a moment |
| `physics` | see below | see below | style of the rigid-body world |
| `intended` | `intended()[]` | `[]` | findings of the motion review, of the physics review or of the contrast review that are what you want, each with a reason (see Motion review, Physics review, Contrast review) |
| `contrast` | `{ nodes, lightness, colour, edge?, seconds? }` | off | turns the contrast review on for the nodes it names (see Contrast review) |

### Camera

```ts
camera: {
  at: [0, 0],                                             // where it looks at the start
  drift: { speed: 0.5, heading: 0, wander: 10, period: 7 },
  pushIn: { from: 1, to: 1.05 },
  focus: { far: 6, near: 60 },
}
```

- `drift.speed` is the steady travel in units per frame along `heading` (degrees; 0 moves the camera right, so the picture slides left). The norm for the measured drift is 0.3–0.7 px per frame; because far layers move less, a speed of 0.6–0.7 measured about 0.4 on the demo.
- `drift.wander` adds a slow wobble on top of the travel: up to `wander` units sideways and 0.6 of that up and down, each along its own smooth noise line that changes about once per `period` seconds. It is too slow to carry a drift by itself: 14 units over 6 s add a few hundredths of a pixel per frame to the median speed.
- `pushIn` zooms from `from` to `to` over the whole shot, at a constant apparent speed. With `span: 'picture'` it runs over each picture between hard cuts instead: from `from` on the picture's first frame to `to` on its last, whatever its length (see A hard cut inside a shot).
- `focus` sets the blur per unit of depth behind (`far`) and in front of (`near`) the focus plane.
- Over a shot the camera travels `speed × 60 × seconds` units. Lay the scene out along that path and check a contact sheet.

#### Camera speeds

A camera that rides with a traveller at one speed and then steps up to a far higher one, or that keeps speeding up, takes keys of its speed over the shot in place of the one speed. The layers slide with their parallax as they do for any drift.

```ts
camera: {
  // 30 units a second for 4 s, then up to 240 over 2 s, kept to the end of the shot.
  drift: { heading: 0, speeds: [[0, 30], [4, 30], [6, 240]], wander: 0 },
}
```

- `speeds` is a list of keys `[seconds from the start of the shot, units per second]`, at least two, the first at 0, in order of time. Between two keys the speed goes from one to the other along a smooth step, so it has no kink; after the last key it stays. A speed may be 0: the camera starts at rest or comes to rest. At most 1200 units per second.
- The keys are in units per second, as the `speeds` of a `travel` are, so a traveller on a `travel` with the same keys keeps its place in the frame. The one `speed` of the drift and of a path is in units per frame: 0.5 per frame is 30 per second.
- On the drift, `speeds` replaces `speed`. On a path (`path.speeds`) it replaces `speed`, `profile`, `ramp` and `turn`: the camera goes round and round a closed path, and an open path refuses keys that would carry the camera past its end by the last frame, with the numbers. A path takes `path.speeds`, never `drift.speeds`.
- The motion review judges the camera's starts and stops as it does any move's: a key that takes the camera from rest to speed within two frames is an `abrupt-start` on `(camera)`; a key a second or two long is sound.
- A shot without `speeds` is the data it was, and draws what it drew.

#### A camera path

On one heading the travel grows with the length of the shot: at 0.45 units per frame a 19-second shot moves 513 units, a quarter of the frame, and a subject that has to stay in the middle slides out of it. A path lets the camera keep that speed without leaving its subject:

```ts
import { loopPoints } from 'skink3-engine';

camera: {
  // Round a loop about the subject at the speed of a drift; the wander and the push-in stay as they are.
  path: { points: loopPoints([0, -10], [84, 30]), closed: true, speed: 0.45 },
  drift: { wander: 14, period: 6 },
  pushIn: { from: 1, to: 1.05 },
}
```

| Option of `path` | Default | Meaning |
|---|---|---|
| `points` | required | the places the camera looks at, in units of the focus plane; the first is where it starts. At least two; three for a closed path |
| `closed` | `false` | after the last point, back to the first, and round again |
| `smooth` | `1` | 1 joins the points with a smooth curve through them, 0 with straight lines |
| `speed` | none | units per frame along the path, like `drift.speed`. The camera keeps it for the whole shot: round and round a closed path; on an open one to the end and back again, slowing to a stop where it turns |
| `turn` | `1.6` | open path with a speed: the seconds a turn takes, from full speed to a stop and back to full speed the other way |
| `profile`, `ramp` | `'steady'`, `0.3` | without a speed the camera covers the path once over the shot: `'steady'` at one speed, `'ease'` from rest to rest, `'in'` or `'out'` with one eased end; `ramp` is the share of the shot an eased end takes |
| `speeds` | none | keys of its speed over the shot, `[seconds, units per second]`, in place of `speed`, `profile`, `ramp` and `turn` (see Camera speeds) |

- A path replaces `at`, `drift.speed` and `drift.heading`; give the path alone. `drift.wander` and `drift.period` still apply.
- `loopPoints(center, radius, { start?, clockwise?, points? })` returns the points of an ellipse (`radius` is one number or `[rx, ry]`; `start` is the angle of the first point in degrees, 180 by default: left of the centre). With `closed: true` it is a loop that never stops and never leaves its middle. Its length is about `2π × sqrt((rx² + ry²) / 2)`; at 0.45 units per frame the camera needs that many units divided by 27 seconds for one round.
- A closed path at a set speed is the way to hold a subject in a long shot. An open path with a speed stands still for a moment at each end; a path covered once is for a move that is the point of the shot.
- `skink3 motion` prints how far the camera travels, the box it stays in, and how fast each layer slides (see Motion review). `skink3 graph <scene> --camera` draws its speed.

#### Camera keys

The drift, the push-in and a path run over the whole shot. A camera move with a moment of its own is a key of the timeline: a pull-back that starts on a word, a push into a detail, a long zoom through orders of scale.

```ts
// timeline
cameraTo({ at: 2, zoom: 0.5, dur: 1.6 }),                          // pull back: the view shows twice as much
cameraTo({ at: 5, zoom: 4, to: [300, -120] }),                     // push into a detail
cameraTo({ at: 8, zoom: 40, dur: 3, profile: 'steady' }),          // a long zoom at one apparent speed ...
cameraTo({ at: 11, zoom: 4000, dur: 3, profile: 'out' }),          // ... that speeds up, and comes to rest
```

| Option of `cameraTo` | Default | Meaning |
|---|---|---|
| `at` | required | seconds: when the move starts |
| `dur` | `1.2` | seconds it takes, 0.05 at least; 0 on the frame of a cut (see A hard cut inside a shot) |
| `zoom` | the zoom it has | the zoom the camera has when the key ends, as a factor of the authored view: `2` shows the focus plane twice as large, `0.5` half as large. 0.01 to 10000 |
| `to` | where it looks | `[x, y]`: the place the camera looks at when the key ends, in units of the focus plane |
| `profile`, `ramp` | `'ease'`, `0.3` | how the speed is spread, as for a move: `'ease'` from rest to rest, `'steady'` at one speed, `'in'`, `'out'` with one eased end |

- Give `zoom`, `to`, or both. **Keys chain:** each takes over from where the camera is at its moment, also when the key before it is still under way.
- **The zoom is a ratio.** It runs from one factor to the other at one apparent speed along its profile, so a zoom from 1 to 1000 looks as even as one from 1 to 2. Two `'steady'` keys in a row are a zoom that changes speed where they meet.
- **A zoom alone holds the view:** what is in the middle of the frame stays there while the camera zooms, so the drift or the path stands still for as long as the key runs. That suits a quick move; for a slow push over a background that keeps sliding, use a zoom key (below). With `to` the camera is exactly there when the key ends, whatever the drift did meanwhile.
- **A push into a detail keeps the detail in view.** While the camera zooms in and moves, the place it is heading for nears the middle of the frame at one speed on screen; while it pulls back, the place it leaves slides out at one speed.
- **The drift, the wander and the push-in stay on top.** The keyed zoom multiplies the push-in. After a key the drift goes on from where the key ended, and it and the wander are as large on screen as ever: the more the camera has zoomed in, the fewer units they cover. Before the first key the camera is exactly what the shot's `camera` says.
- **Depth still shows.** A layer takes the keyed zoom to the power of its parallax: a far layer grows less than the focus plane and a near one more, whatever the zoom. Blur and halos stop growing at 400 px of a 1080p frame, so a deep zoom still draws.
- On a camera `path` the keys act from where the path has carried the camera; after a key the path goes on, as large on screen as before.
- A camera key is no node's intent: it has no target, no sound and makes no event. The motion review judges it as it judges the camera: a `'steady'` key from rest is an `abrupt-start` and an `abrupt-stop` on `(camera)`; mark it with `intended` when it is meant.
- Scaling a group instead of the camera leaves the other layers and their parallax behind; use a camera key.
- **A zoom from a wide view into a detail, in one shot and without a cut.** Draw the detail in the units that suit it, as the children of a group that stands at its place in the wide view at its true size there (`scale: 1 / zoom`), and zoom the camera into that place by that factor: the detail arrives as it was drawn.

```ts
const ZOOM = 240;                                                    // the town is drawn 240 times as large as it is in the wide view
group({ id: 'town', at: [310, -40], scale: 1 / ZOOM, opacity: 0, children: [/* the town, in its own units, about [0, 0] */] }),
// timeline
cameraTo({ at: 2, zoom: ZOOM, to: [310, -40], dur: 7 }),             // one move from the wide view to the town
fadeTo('mark', { at: 4.4, to: 0, dur: 0.8 }),                        // what marked the place in the wide view goes ...
fadeTo('town', { at: 4.6, to: 1, dur: 1.2 }),                        // ... and the town comes up while it is still small
```

  - The two pictures change places on the way: the coarse shapes of the wide view do not bear the whole zoom, and the detail is a speck before it. Fade the marks, lines and labels of the wide view out as they grow, and the group in.
  - What stands at a thousandth of its size or less, the scale of the group times its own, counts as hidden and is not drawn: keep the scales inside the group near 1, and take a factor of 500 at most in one group.
  - The camera is no life of the frame (see Motion review): give the detail something that moves on its own for the seconds after the zoom.

#### Zoom keys

A camera key takes the view over: while it runs the camera is where the key puts it, and its drift waits. A subject that stays put for fifteen seconds needs the opposite: the camera comes nearer on a word, slowly, and the background goes on sliding all the while. A zoom key does that. It changes the zoom of the camera and nothing else:

```ts
camera: { path: { points: loopPoints([0, -10], [84, 30]), closed: true, speed: 0.45 } },   // a loop about the subject

// timeline
zoomTo({ at: 6, to: 1.15, dur: 8 }),                               // a slow push; the loop runs on under it
zoomTo({ at: 15, to: 1, dur: 2 }),                                 // and back to the authored view
```

| Option of `zoomTo` | Default | Meaning |
|---|---|---|
| `at` | required | seconds: when the zoom starts |
| `to` | required | the zoom it reaches, as a factor of the authored view: `1.15` shows the focus plane 15 % larger, `1` is the authored view again. 0.01 to 10000 |
| `dur` | `3` | seconds it takes, 0.05 at least; 0 on the frame of a cut |
| `profile`, `ramp` | `'ease'`, `0.3` | how the speed is spread, as for a camera key |

- **The camera looks where it looks without the key,** at every frame. Its drift, its path and its wander run on at their own speed; the key changes how large the picture is, about the middle of the frame, and never where the camera looks. So the push goes toward the middle of the view: frame the subject with the camera itself (its `at`, or a loop about the subject).
- **On screen the drift grows with the zoom:** 0.45 units per frame are 0.52 px at a zoom of 1.15. A push by a tenth or a quarter keeps a drift in its norm. For a zoom by a factor of two or more, or into a place off the middle, use `cameraTo`.
- **The zoom is a ratio, and it multiplies:** the push-in of the shot, and the zoom of the camera keys if the shot has any. `to` is the factor of the zoom keys alone. **Keys chain:** each starts from the factor the zoom keys have reached at its moment, also when the key before it is still under way.
- **Depth still shows,** as with a camera key: a layer takes the zoom to the power of its parallax, so a far layer grows less than the focus plane and a near one more. A layer of the frame (`parallax: 0`) keeps its size.
- A zoom key is no node's intent: it has no target, no sound and makes no event. The motion review judges it as it judges the camera: a `'steady'` key that is fast enough to be seen is an `abrupt-start` and an `abrupt-stop` on `(camera)`. Its report has a line for the zoom keys, with the zoom at both ends of each and how fast the camera drifts meanwhile (see Motion review).

### A background that changes

`background`, `atmosphere` and `vignette` are set once for the shot. `backgroundTo` changes them at a moment, while everything in the shot goes on: an evening sky turns into a night sky, a warm light into a cold one, and the subject stays where it is.

```ts
shot({
  background: { inner: 'deep.dusk', outer: 'deep.plum', center: [0.5, 0.7] }, atmosphere: 'mid.rose', vignette: 0.6,
  // ...
  timeline: [
    backgroundTo({ at: 3, dur: 3, inner: 'deep.night', outer: 'deep.abyss', atmosphere: 'mid.ocean', center: [0.5, 0.3] }),   // on a word, over three seconds
    backgroundTo({ at: 9, dur: 0.4, vignette: 0.85 }),                                                                         // later, the corners close in
  ],
});
```

| Option of `backgroundTo` | Default | Meaning |
|---|---|---|
| `at` | required | seconds: when the change starts |
| `dur` | `2` | seconds it takes, 0.1 at least; 0 on the frame of a cut |
| `inner`, `outer` | as they are | palette references: the colours of the gradient at its centre and at its edge when the key ends |
| `center`, `radius` | as they are | the centre of the gradient in fractions of the frame, and its radius in frame widths, when the key ends |
| `atmosphere` | as it is | palette reference: the colour far layers fade toward when the key ends |
| `vignette` | as it is | 0..1: how far the corners darken when the key ends |
| `vignetteColor` | as it is | palette reference: the colour the corners darken toward when the key ends |
| `profile`, `ramp` | `'ease'`, `0.3` | how the change is spread, as for a move: `'ease'` from rest to rest, `'steady'`, `'in'`, `'out'` |

- Give at least one of the seven; what a key leaves out stays as it is. **Keys chain:** each takes over from what the background is at its moment, also when the key before it is still under way.
- **Colours run round the colour wheel:** hue along the short way, saturation and value straight, as the tint of a layer does. A warm sky that turns cold never passes through gray; it passes through the hues between.
- **The vignette follows `outer`:** on every frame the corners darken toward the outer colour of that frame, unless the vignette has a colour of its own (`vignette: { color }` on the shot, or `vignetteColor` on a key); a key that gives one runs from the colour the corners had, round the colour wheel.
- **The tint of every layer follows `atmosphere`:** far layers are tinted toward the atmosphere of each frame, so the whole depth of the picture turns with the sky. Nodes of the stage (tint 0) keep their colours.
- A shot without a `backgroundTo` is drawn as it always was. Before the first key the background is exactly what the shot says.
- A background key is no node's intent: it has no target, no sound and makes no event. Like every key it may start before the shot (a negative `at`): the change is then under way at frame 0.
- The motion review counts a background that changes as life in every part of the frame, while it changes fast enough to be seen; `skink3 motion` prints when that is ("background: changes at 3.20-5.80 s"). A change of a few dark colours over many seconds is too slow to count.
- For another set and another subject at once, under one take of narration, cut inside the shot (see A hard cut inside a shot), or cut to another shot. There are no dissolves between shots yet.

### A hard cut inside a shot

One take of narration may run over two pictures, or three, joined by a cut on a word: a street cut to a room, a wide view cut to a close one. `cut({ at })` is that cut. On its frame, the first frame at or after `at`, the picture changes at once, as between two shots, and nothing dissolves.

```ts
// timeline
cut({ at: 4.2 }),
fadeTo('street', { at: 4.2, to: 0, dur: 0 }),                                 // the first set goes ...
fadeTo('room', { at: 4.2, to: 1, dur: 0 }),                                   // ... and the second is there, whole
fadeTo('dust', { at: 4.2, to: 1, dur: 0 }),                                   // an emitter that ran unseen from the start (opacity 0)
backgroundTo({ at: 4.2, dur: 0, inner: 'deep.ink', outer: 'deep.night', atmosphere: 'mid.mist' }),
cameraTo({ at: 4.2, dur: 0, zoom: 2.4, to: [600, -80] }),                     // the camera is on the second set at once
perspectiveTo('ground', { at: 4.2, dur: 0, tilt: 70 }), blurTo('far', { at: 4.2, dur: 0, to: 12 }),
```

- **Keys of no time.** On the frame of a cut, and there alone, seven keys may take `dur: 0`: `cameraTo`, `zoomTo`, `backgroundTo`, `perspectiveTo`, `blurTo`, `focusTo` and `fadeTo` (of a node, a label, a link, an emitter or a layer of a globe). Each takes its value on that frame and keeps it; keys chain from it as ever. A key of no time at any other moment is refused, with the moment of the cut it would need (a node that changes at once at any frame: see An instant change); so is one shorter than its least duration (0.05 s, 0.1 s for `backgroundTo`). A fade of no time is part of the cut: it makes no sound and takes no `sound`.
- **Two sets in one shot.** Put each set in a group: the second at `opacity: 0`, faded in on the cut, the first faded out. An emitter of the second set runs from the start of the shot at `opacity: 0` (with its `prewarm`), so that it is full on the cut. A match cut puts the new thing at the place and the size of the old one.
- **The camera starts again.** By default the push-in starts again from its `from` at each cut, at the speed it has over the shot, so the picture before a cut is what it would be without it.
- **A push for each setup.** `cut({ at, push: [from, to] })` gives the picture after the cut a slow push of its own, from `from` on the frame of the cut to `to` on the last frame of that picture, whatever its length; `to` below `from` pulls out. A shot with such a cut pushes every picture over its own length: the first one, and those after a cut without `push`, run the camera's `pushIn`. `camera.pushIn.span` says it outright: `'picture'` pushes each picture over its own length even without a cut's `push`, and `'shot'` keeps the first picture, and the cuts without `push`, at the speed of the whole shot. The push multiplies the zoom of the camera keys and the zoom keys, as ever.

  ```ts
  camera: { drift: { speed: 0.4 }, pushIn: { from: 1, to: 1.06 } },  // the first setup: 1 -> 1.06 over its own 3 s
  timeline: [
    cut({ at: 3, push: [1.1, 1.18] }),                               // the second: 1.1 -> 1.18 over 2.5 s
    cameraTo({ at: 3, dur: 0, to: [400, 0] }),
    cut({ at: 5.5 }),                                                // the third: the pushIn again, over its own length
  ],
  ```
- **The camera is where its keys put it.** A camera key of no time puts the camera where the second picture needs it, and the drift goes on from there. The keys of the camera's speed (`drift.speeds`, `path.speeds`) may step at a cut: two keys at its moment, the speed before it and the speed after it.
- **Springs start again** at rest on the frame of a cut: what swung in the first picture does not swing into the second.
- **The reviews.** The motion review judges each side of a cut as a shot of its own: nothing that changes across it is a `jump`, an `abrupt-start` or an `abrupt-stop`, a move that runs into it or out of it is a flow, as at the ends of a shot, and a hold of the frame ends there. The steps across a cut are left out of the life of the background, and `skink3 motion` says where the cuts are; `skink3 graph` draws each as a dashed line. The physics is not cut: bodies go on across it, and a body faded out on a cut is not seen after it.
- **A sampled backdrop** (`sampledBackdrop`) takes the frames on both sides of a cut as anchors of its own, so it never blends across one.
- A cut lies inside the shot, one to a frame, and each picture lasts 0.1 s at least. A cut makes no sound: place one on it with `sfx`. A shot without a cut is the data and the picture it was.

### A shake

`shake` trembles the picture about its place and dies away: the jolt of an impact, the rumble of a passing train, a blast. It has no node: it shakes the picture of every layer that moves with the camera, or of the layers it names, each by its weight.

```ts
// timeline
shake({ at: 2.1, amp: 18 }),                                      // an impact: 0.6 s, 8 Hz, dying fast
shake({ at: 4, amp: 5, dur: 3, freq: 6, decay: 0 }),             // a rumble that holds its size, then dies out
shake({ at: 6, amp: 12, layers: { ground: 1.5, far: 0.25 } }),   // the ground jolts, the distance barely
```

- `amp` is the largest offset of the picture on each axis at the start, in units of the stage (px at 1080p), 0.5 to 120; it is an offset on screen, the same at any zoom. `freq` is how many times a second it trembles, 1 to 12 (8): faster, its steps from frame to frame turn so far that it flickers. `decay` is how fast it dies away, 0 to 60 (5): its size falls by a factor of e every 1 / `decay` seconds; with 0 it holds its size. `dur` is 0.1 to 600 s (0.6); over its last quarter of a second at most (a third of `dur`) it comes smoothly to rest, so it never ends with a step.
- It starts from the picture's place, at full speed: a jolt, as on an impact. For a shake that builds up, lay a few with growing `amp` one after another; shakes that overlap add up.
- **Layers.** Every layer that moves with the camera shakes by `amp`, near or far; a layer fixed to the frame (`parallax: 0`: titles) stays still. `layers` gives chosen layers a weight of their own, 0 to 4: `{ sky: 0.3 }` barely moves the sky, `{ titles: 1 }` shakes even a layer fixed to the frame. A weight names a layer that exists, or the shot is refused.
- **Deterministic.** The tremor is two sines on each axis with frequencies that never meet, drawn from its `seed` (an integer, 1): the same key gives the same pixels, and another `seed` another tremor of the same size.
- **The reviews.** A shake is laid over whatever the camera does, and the camera is judged without it: its drift, its travel, the drift of the layers and its findings are what they are without the shake. Nodes are judged where they are in the stage, so a shake makes no finding of theirs; whether a node is in frame is judged on the picture as shaken. `skink3 motion` says where the shakes are ("shakes: frames 127-161, 18 px at 8 Hz").
- A shake moves the picture, nothing in the world: bodies, `follow` and every place in the bake are as without it. Only a `sway` feels it: a stick or a group that sways takes it as a jolt of what holds it, and swings (see Springs: secondary motion). It makes no sound: place one with `sfx`. A shot without a shake is the data and the picture it was.

### Physics style

```ts
physics: { gravity: 540, linearDamping: 0.35, angularDamping: 0.6, restitution: 0.12, friction: 0.7, prewarm: 0 }
```

100 units count as one metre, so the default gravity is 5.4 m/s²: slower than real, on purpose. Leave the defaults unless a shot needs otherwise.

`prewarm` is the number of seconds the world is simulated before the shot starts. With it a body may be released at a negative time, so a pile already lies there, or a stream already falls, at frame 0 (see Rigid bodies).

## `layer({ id, depth, nodes, blur?, parallax?, tint?, perspective?, sampledBackdrop? })`

| `depth` | Meaning | Derived defaults |
|---|---|---|
| `0` | the focus plane: sharp, moves with the camera | parallax 1, blur 0, tint 0 |
| above 0 | farther: moves less, slightly blurred, paler and closer to the `atmosphere` colour | parallax `1 / (1 + depth)`, blur `focus.far × depth`, tint `min(0.9, 1 - e^(-0.8 × depth))`: 0.33 at depth 0.5, 0.55 at depth 1, 0.80 at depth 2 |
| below 0 (down to -0.9) | nearer: moves more, heavily blurred | parallax `1 / (1 + depth)`, blur `focus.near × -depth`, tint 0 |

`blur` (units), `parallax` and `tint` (0..1) override the derived values. Nodes are drawn in the order listed; children are drawn after their parent. Layers are drawn farthest first; two layers of the same depth are drawn in the order they are listed.

**A `blur` softens everything its layer draws,** a perspective layer included: a soft ground under a sharp layer of lines is a layer of its own. It is in the units of the layer (0 to 200), so under a zoom of the camera it grows with the picture, up to 400 px of a 1080p frame. A layer that is seen after a zoom of 40 and should be blurred by 8 units of the frame there takes `blur: 8 / 40`. To soften one node or one group there is `soft` (see A soft edge).

**A pull of focus.** `blurTo(layerId, { at, to, dur?, profile?, ramp? })` changes the blur of a layer at a moment: from what it is then to `to` (units, 0 to 200; 0 is sharp) over `dur` (1.2 s; 0 on the frame of a cut), along its profile (`'ease'`, or `'steady'`, `'in'`, `'out'` with `ramp`), and it stays there; keys chain, each from the blur reached at its moment. A layer without keys keeps the blur it was given, or that its depth and the camera's `focus` give it, on every frame. Two keys at one moment move the focus from one layer to another, as a lens is pulled from what is near to what is far:

```ts
layer({ id: 'far', depth: 0.6, blur: 9, nodes: [/* the hills */] }),
layer({ id: 'near', depth: -0.4, blur: 0, nodes: [/* the lamp */] }),
// ...
timeline: [blurTo('near', { at: 1.5, to: 14, dur: 1.6 }), blurTo('far', { at: 1.5, to: 0, dur: 1.6 })],
```

A pull makes no sound and moves nothing. The motion review judges it under the subject `(focus:<layer id>)` (see Motion review). A layer that samples a backdrop (`sampledBackdrop`) draws its pictures at one blur, so a pull of its focus is refused.

**A pull of the focus of the whole shot.** `focusTo({ at, depth, dur?, profile?, ramp? })` moves the focus of the camera to a depth: every layer that takes its blur from its depth (one with no `blur` of its own and no `sampledBackdrop`) runs to the blur it would have with the focus there, `camera.focus.far` units for every unit of depth behind it and `camera.focus.near` for every unit in front, so the layer at `depth` comes sharp. `depth` is -0.9 to 100; the rest is as for `blurTo` (1.2 s, `'ease'`, 0 on the frame of a cut), and it is a `blurTo` of each of those layers, chaining with their keys. A shot in which every layer has a blur of its own is refused: pull them one by one.

```ts
camera: { focus: { far: 6, near: 60 } },        // the defaults
// a near layer at depth -0.4: blurred by 24 until the pull, then sharp; the stage softens by 2.4, the far layer by 8.4
timeline: [focusTo({ at: 2, depth: -0.4, dur: 1 })],
```

**A `depth` on a node changes the draw order.** Every placed node listed directly in a layer's `nodes` (a shape, a group, an eye, a stroke, a text) takes `depth`, a number, 0 when left out. The node with the larger depth is drawn first, behind the others; nodes of one depth keep the order of the list. A `drive` may set it over time (see A node that follows a function of time), so that a thing passes in front of another and then behind it. A link is drawn at the mean of the depths of the two nodes it joins; a label and an emitter keep their place in the list, among the nodes of depth 0. Inside a parent the order of the children is the draw order, and a `depth` there is refused. A layer in which no node has a depth is drawn exactly as listed.

`perspective` makes the layer a space of three dimensions with a camera of its own: see A perspective layer.

A point of a layer lands on the screen at `p × zoom + (tx, ty)` (origin at the top-left corner of the frame), with `zoom = 1 + (camera.zoom - 1) × parallax`, `tx = 960 - camera.x × parallax × zoom` and `ty = 540 - camera.y × parallax × zoom`: a layer with parallax *p* sees the camera move *p* times as far and zoom *p* times as much.

**Tint is atmospheric perspective.** With tint *t*, every colour drawn in the layer (fills, shadows, highlights, links, particles, labels) loses `0.6 × t` of its saturation and then moves *t* of the way to the shot's `atmosphere` colour: hue along the short way round the colour wheel, saturation and value straight. So far things are paler, less saturated and close to one tone, and a warm colour fading into a cool atmosphere never turns gray. At tint 1 everything is the atmosphere colour.

A shot with depth has at least three layers: a far one with large shapes, the stage at depth 0 where the action is, and a near one with a few big blurred shapes at the edges. Keep far shapes away from the spot behind the subject: the depth tint separates them by tone, but a diagram reads best against the plain background. A far layer moves less than the stage, so "behind the subject" is a band there, as wide as the camera's travel times `1 - parallax`.

### Sampling a dense backdrop

When rendering a map or city with many small features, keep slowly changing scenery in one top-level group. Give its layer `sampledBackdrop: { group, frames }` to rasterize that group on selected frames. On intervening frames the renderer blends the two transparent images in their original drawing order. Labels, routes, halos from live objects and the other layers still draw at 60 fps. The ordinary renderer also retains contiguous static children during exact holds of a dense perspective plane. It verifies both cameras through the interval and keeps live edits, references, masks, halos, and moving geometry in drawing order. It draws moving views directly.

On densely populated planes the renderer reduces detail in output pixels. Small repeated roofs keep their coloured footprint, and rectangular pitched roofs show their principal slopes. Fine, faint, unkeyed surface marks retain a stable selection in their group's coordinates and fade into detail as the camera comes closer. An explicit group `detail` or relief `samplePixels` takes precedence. Long solid ground lines keep their original length table for reveals and pulses and simplify their drawing to within a quarter raster pixel of the sampled line (at most 0.4 delivery pixels on a reduced plane). The authored geometry, names, timeline, and scene checks use the original scene description.

For dense perspective backgrounds, the renderer keeps the authored geometry, tracks and identifiers intact for evaluation and checks. At delivery widths of 960 pixels or more, a text-free plane of at least 1,536 descendants, with at least one fifth of its own nodes selected for repeated background detail and no authored curve, relief or group detail setting may composite its colour at five eighths of the output width. Live halos, labels and other layers keep their own delivery grid. The plane uses the same grid throughout moves and holds. Relief sampling still uses the original height field for grounding; an explicit shading sample size takes precedence over the automatic setting. Small repeated pitched roofs retain a shaded ridge, and distant, faint texture marks fade according to their projected size. Inspect the closest occupied view and the transition where a landmark or street becomes the subject.

Generate the frame schedule from the duration and cues of each language version. This example samples every 48 frames during quiet sections and every 16 during a reveal. The reveal's start and end are also anchors.

Set `liveGlow: true` inside `sampledBackdrop` when the group contains glowing shapes or strokes. Their halos and background light follow the original geometry, clips and covers at every frame. The renderer evaluates those frames and saves the work of painting the rest of the group. Choose enough anchors for changes to the coloured shapes inside the group.

```ts
import { FPS, layer } from 'skink3-engine';

const last = Math.max(0, Math.round(seconds * FPS) - 1);
const start = Math.min(last, Math.max(0, Math.floor(revealStartSeconds * FPS)));
const end = Math.min(last, Math.max(start, Math.ceil(revealEndSeconds * FPS)));
const frames: number[] = [];
for (const [from, to, step] of [[0, start, 48], [start, end, 16], [end, last, 48]] as const) {
  for (let f = from; f < to; f += step) frames.push(f);
}
layer({ id: 'map', depth: 0, nodes: [terrain, route], sampledBackdrop: { group: terrain.id, frames } });
```

- Use strictly increasing integer frame numbers within the shot. The first and last frame are included automatically. An empty array uses just those two frames. Stills, partial renders and workers use the same global schedule.
- An interval uses ordinary drawing when the layer's effective camera or perspective moves, the group's own position, rotation or scale changes, or the atmosphere changes on a tinted layer. A spring, idle motion or animated stretch on the root keeps the group live throughout. Put anchors at camera stops and starts so surrounding holds can benefit.
- Choose an independently drawable group. Compilation rejects references across its boundary in either direction, pulses, glow covers and heat haze inside it. Glowing shapes and strokes require `liveGlow: true`. Other glow sources belong outside the group. Motion **inside** the group is sampled, including custom drives. Keep fast foreground motion live or give it closely spaced anchors.
- Compare the original and sampled versions at delivery resolution through a whole transition and a camera stop. Look for doubled edges on moving features and for steps in fades. Include anchor capture and encoding when timing the same range. A continuously moving view still requires the full geometry on every frame.

## Nodes

### Shapes

All shape factories take these options:

| Option | Default | Meaning |
|---|---|---|
| `id` | required | unique in the shot |
| `fill` | required | palette reference |
| `at` | `[0, 0]` | position in the parent's space; `[x, y, z]` for a node listed in a perspective layer; `[lon, lat]` or `[lon, lat, height]` for a child of a globe (see A globe) |
| `rotation` | `0` | degrees, clockwise |
| `scale` | `1` | |
| `opacity` | `1` | 0..1 at the start; `fadeTo` animates it (see Opacity) |
| `lit` | `true` | automatic light: `true` (or `'cel'`) the cel light, two tones with a soft terminator; `'set'` its softer variant for set pieces; `'gloss'` the glossy light (shadow crescents, lit rim, highlight stroke); `false` none (see Cel light) |
| `edge` | `0.12`, with `'set'` `0.6` | the cel light: how wide its terminator is, a share of the shape's inner radius, 0 (hard) to 2 |
| `highlight` | `true` with `'gloss'`, `false` with the cel light | the highlight stroke. `false` keeps the glossy light without it: for an outline with deep bays and long capes, where the stroke would cut across the shape. Only on a lit shape |
| `shine` | `false` | draws the shape in the shine tone of its fill, lighter and leaning to the palette's `highlightHue`: a streak of shine on hair. Only with `lit: false` |
| `ink` | none | `true` or `{ width?, color? }`: an outline, as wide on screen at any zoom; `false` leaves the shape out of the outline of its group (see Ink: outlines) |
| `glow` | `0` | 0..1: halo around the shape and a lift of the background behind it |
| `lift` | `1` | 0..1: the share of the lift of the background its glow draws. `0` keeps the halo alone: a light that belongs inside something (a core in a shell, a window in a wall) does not brighten the sky around that thing. Only on a glowing shape |
| `rimLight` | none | palette colour of a thin rim light on the shadow side |
| `children` | `[]` | nodes that move with the shape and are drawn over it (shapes, groups, eyes) |
| `follow` | none | spring: the shape lags behind its rest position and overshoots (see Springs) |
| `idle` | none | `{ amp, period }`: gentle endless wander of `amp` units |
| `body` | none | makes it a rigid body (see Rigid bodies) |
| `cover` | `false` | an opaque thing in front: glow does not shine through it (see Covers) |
| `backdrop` | `false` | labels may lie over it without a covers-node warning: ground, a wall, a backdrop |
| `clipTo` | none | id of a shape of the same layer: this shape and its children are drawn only inside that shape's outline (see Clipping) |
| `clipMask` | `false` | what is clipped to this shape is kept inside it by a mask of its outline, not by Skia's clip, which may drop an outline of several hundred bends (a coast) without a word (see Clipping, A long outline) |
| `level` | none | makes the shape a content that fills its outline from the bottom (see Levels) |
| `soft` | none | 0 to 200 units: the shape and what is in it are drawn as one picture and blurred this far, so its edge fades out (see A soft edge) |
| `rise` | none | 0 to 2000 units: the shape is the top of a body that stands this high on the ground; `riseTo` changes it (see A height: bodies that stand on the ground) |
| `side` | a shadow tone of the fill | palette colour of the side of a shape with a `rise` |
| `roof` | none | `{ kind, height, ridge? }`: a gable, a hip, a cone or a dome on a shape with a `rise` (see A roof and openings on a body) |
| `openings` | none | `{ width, height, step?, rows?, shape?, sill?, inset?, color? }`: rows of windows or arches on the side of a shape with a `rise` (see A roof and openings on a body) |
| `stands` | `false` | in a plane of a perspective layer: the shape stands up from the plane, flat, as a sail or a sign does (see A perspective layer, A shape that stands up) |
| `haze` | none | `{ amount, scale?, speed?, direction? }`: the picture drawn before the shape wavers inside its outline like air over heat, and what is drawn after it stays steady; `hazeTo` changes the amount (see A heat haze) |
| `sound` | none | key of the shape's voice in a bank of sounds: what its intents and its contacts sound like (see Sound) |
| `depth` | `0` | for a shape listed directly in a layer: its place in the draw order; the larger depth is drawn first (see `layer`) |

| Factory | Extra options | Notes |
|---|---|---|
| `circle` | `r` | |
| `capsule` | `length`, `r`, `origin?`, `sway?` | a stick with round ends along its local x axis; `length` is tip to tip. `origin: 'start'` puts the first end at the node's position (a pivot); `sway` then lets the stick lean and swing around it on a spring |
| `polygon` | `sides`, `r`, `radius?` or `points`, `radius?` | a rounded **convex** polygon: regular (3–12 sides on a circle of radius `r`, corner radius default `0.16 × r`; the first corner points up) or from explicit corners (corner radius default 0: sharp) |
| `rect` | `w`, `h`, `radius?` | rounded rectangle centred on its position; `radius` (default 22 % of the short side) must stay below half the short side (use a capsule for a pill) |
| `blob` | `r`, `points?` (9), `wobble?` (0.14), `seed?` (1) | a soft irregular outline; the same seed gives the same blob |
| `region` | `points`, `smooth?` (1), `back?` | a free-form closed outline through its points, concave allowed (see below); not a rigid body. Listed in a perspective layer, its points may be points of the space, `[x, y, z]` (see A perspective layer) |

A concave form is a `region`, or several shapes composed in a `group`.

#### Cel light

A lit shape is painted in two tones, as a cartoon is: its fill where the light falls and one shade on the side away from it, parted by a terminator. There is no rim and no highlight unless the shape asks for them.

```ts
circle({ id: 'head', r: 118, fill: 'light.snow' }),                         // the cel light: lit: true
rect({ id: 'body', w: 200, h: 260, radius: 70, fill: 'light.snow', edge: 0 }), // a hard terminator
rect({ id: 'wall', w: 900, h: 500, radius: 0, fill: 'mid.mist', lit: 'set' }), // a set piece: gentler and softer
circle({ id: 'bead', r: 30, fill: 'accent.aqua', lit: 'gloss' }),            // the glossy light of before
```

- **The shade is the shape minus the shape shifted toward the light** by 0.42 of its inner radius (the radius of the largest circle in it), so it is a crescent on the far side, and it turns with the shot's `light` and with the shape. Its edge on the outline is as sharp as the fill's; only the terminator is soft: `edge` (a share of the inner radius, default 0.12) is how wide it is, 0 hard. It grows with the shape, so a figure seen close keeps its look.
- **The shade tone** is derived from the fill: about 28 % darker, a little more saturated, its hue leaning up to 18 degrees toward the palette's shadow hue (see Tones), a grey taking that hue. A near-white lavender takes a soft lavender shade. A gradient fill takes the shade of each stop.
- **`'set'`** shifts by 0.6, with a terminator 0.6 wide and a shade about half as deep: a wall, a floor, a prop that should sit behind the figures.
- **`highlight: true`** adds the highlight stroke, and `rimLight` its rim, to the cel light. `'gloss'` draws the shadow crescents, the lit rim and the highlight stroke.
- **It costs little:** no operation on paths, so a region in the cel light takes the 4000 points of a flat one. One in the glossy light, or with a rim of light or a highlight, keeps to 600.

#### Ink: outlines

`ink` outlines a shape, a `stroke` or a whole `group` with a dark line under its fill, as wide on screen at any zoom of the camera and any size of the node: `true`, or `{ width, color }` (units of the frame, 0.5 to 60, default 6; a palette colour). Ink is per node: nothing is outlined unless it asks.

```ts
group({ id: 'figure', ink: true, children: [            // one silhouette: no line where the arm crosses the body
  rect({ id: 'body', w: 200, h: 260, radius: 70, fill: 'light.snow' }),
  capsule({ id: 'arm', at: [40, 40], length: 260, r: 24, rotation: -20, fill: 'light.snow' }),
  circle({ id: 'eye', at: [20, -40], r: 8, fill: 'deep.ink', ink: false }),   // left out of the outline
  group({ id: 'hand', ink: { width: 4 }, children: [/* ... */] }),           // a silhouette of its own, outlined over the body
] }),
circle({ id: 'ball', r: 46, fill: 'accent.coral', ink: true }),              // alone: outlined under itself
```

- **A group with `ink` is one silhouette.** Every shape and line in it is outlined, all the outlines first and then all the fills, so where two of its members overlap no line shows between them. A member's own `{ width, color }` changes its outline within that pass; `false` leaves a member and what is in it out. A group inside with its own `ink` is a silhouette of its own, outlined where it is drawn, over what was drawn before it; it takes its parent's colour when it names none.
- **A figure of several silhouettes.** A silhouette of its own splits its parent where it lies: the members before it are outlined and drawn, then it, then the members after it. So a figure is built in its order as back limbs, the body, front limbs, each a group with `ink`: the body's line shows over a back arm where the arm leaves it, a front arm crossing the torso keeps its whole line over it, and inside each silhouette (a head on the torso, an elbow) no line shows. Members of the parent on both sides of a silhouette of its own are outlined apart, so keep the body's members together.

```ts
group({ id: 'figure', ink: true, children: [
  group({ id: 'back', ink: true, children: [backArm, backLeg] }),
  legs, torso, head,                                           // the body: one silhouette, no seam at the neck
  group({ id: 'front', ink: true, children: [upperArm, foreArm, hand] }),   // its line over the torso, none at the elbow
] }),
```
- **A shape or a line with `ink` outside such a group** is outlined just under itself, and what is in it is not.
- **The outline lies outside:** it is the outline stroked twice its width under the fill, so the shape is as large as it was made. On a line it runs along both sides and round the ends.
- **Its colour** is the palette's ink: the colour it names in `tones.ink`, or else a dark tone of its darkest colour leaning toward its shadow hue, never black (see Tones). A member that fades fades its outline with it.
- A body (`rise`), a content (`level`), a haze, a shape that `stands`, a relief, a globe, a lens and a line on a globe take no ink: given, it is refused; in a group it leaves them out.

#### Gradients

`fill` of a shape, and `color` of a `stroke`, may be a gradient of palette colours instead of one colour: `linear(stops, { angle? | from?, to? })` or `radial(stops, { center?, r? })`. A stop is a palette reference (the stops are then spread evenly from 0 to 1), or `[at, colour]`, or `[at, colour, opacity]`; 2 to 16 stops, in order of `at`.

```ts
rect({ id: 'sky', w: 1920, h: 560, radius: 0, lit: false, fill: linear(['dark.navy', 'mid.rose', 'accent.amber']) }), // top to bottom
rect({ id: 'wall', w: 600, h: 400, fill: linear(['dark.plum', 'mid.rose'], { angle: 0 }) }),                           // left to right
circle({ id: 'pool', r: 500, lit: false, fill: radial([[0, 'accent.amber', 0.45], [1, 'accent.coral', 0]]) }),         // a soft pool of light
stroke({ id: 'road', points: [[-900, 480], [900, 480]], width: 30, color: linear(['accent.aqua', 'accent.pink']) }),   // first point to last
```

- **Where it runs, in the node's own units.** A linear gradient runs across the box of the outline at its `angle` (degrees, clockwise from right; 90, top to bottom, when left out), through its middle, from edge to edge; `from` and `to` give its two ends instead. On a stroke with neither, it runs from the line's first point to its last. A radial one runs from `center` (the middle of the box) out to `r` (the farthest side of the box: a circle's own edge). It turns and scales with the node.
- **The light follows it.** Every tone of the automatic light (the crescents, the rim, the highlight) is the same gradient in that tone; with `lit: false` the shape is the gradient alone. A stop with an opacity below 1 lets what lies behind through: a soft pool of light on a wall is a large circle with `lit: false` and a radial gradient out to opacity 0.
- **One colour stands for it:** the stop nearest the middle. The halo of a glow, the lift of the background, the reviews and a `fillTo` to a plain colour read that one.
- **It is keyed.** `fillTo` and `colorTo` take a gradient as `to` (see A colour key).

#### Bokeh

`bokeh({ id, w, h, colors, count?, size?, alpha?, drift?, heading?, wander?, twinkle?, ring?, edge?, seed?, at?, depth?, opacity?, clipTo? })` is a field of soft discs of light, as lights far out of focus are: `count` (24, at most 400) discs of the palette `colors` (1 to 8), each a radius of `size` (`[18, 60]` units) and an opacity of `alpha` (`[0.25, 0.6]`), scattered in the rect `w` by `h` by `seed` (1). They drift together at `drift` (8 units/s) toward `heading` (-90: up), each wandering `wander` (12 units) about its way and breathing by `twinkle` (0.3 of its opacity); a disc that leaves the rect comes back in at the other side, faded across its own diameter, so nothing pops. A disc is brighter at its rim by `ring` (0.35) and soft over `edge` (0.2 of its radius), and it is added to what lies behind as light is (screen).

```ts
bokeh({ id: 'city', at: [-430, -150], w: 640, h: 280, clipTo: 'window', colors: ['accent.amber', 'accent.pink', 'light.cream'], count: 34, size: [14, 40], seed: 3 }),
```

The same seed gives the same discs on every frame of every render. It is a shape that is not drawn as one: the rect is its place, its clip and its fade (`fadeTo`, `opacity`), and it has no light, glow or body. The motion review does not count its drift as life.

#### Raster plates

`image({ id, src | pixels, w, h, zoom?, align?, pan?, drift?, grade?, mask?, at?, depth?, rotation?, scale?, opacity?, clipTo? })` is a picture drawn as a rect `w` by `h` of a flat layer: a painted or generated background plate under the vectors of the shot, or a piece of one among them. It takes the layer's parallax, the camera, the blur of the layer's depth and a pull of focus as any node does, and fades, moves and is clipped as a shape is.

- **The engine reads no file.** `src` is the bytes of a PNG, JPEG or WebP file that the scene has read; `pixels` is `{ width, height, data }`, RGBA, 4 bytes a pixel, not premultiplied, that the scene made or decoded with `decodePicture(bytes)`. A side has at most 16384 pixels, a picture 40 million.
- **The same bytes give the same pixels.** The SHA-256 of the picture's size and pixels enters the scene hash, and so the key of the bake.
- **How it fills its rect.** The picture keeps its proportions and covers the rect `zoom` (1, at least 1) times over; `align` (`[0.5, 0.5]`, 0..1 each) picks the part of it that lies there (`[0, 0]`: its top-left). `pan` (`[0, 0]` units) moves it in the rect, and `drift` (`[0, 0]` units/s) keeps moving it: a sky that lives. Give a drift room with a `zoom` above 1. Where the picture leaves its rect, nothing is drawn.
- **A grade sets it in the palette:** `grade: { saturation?, lightness?, contrast?, tint?, toward? }`, worked in CIELAB. `saturation` (1, 0..4) scales the colourfulness, `lightness` (1, 0..3) the lightness, `contrast` (1, 0..4) the distance of the lightness from the middle. `tint: [colour, amount]` moves every colour's hue and colourfulness toward a colour of the palette, keeping its lightness. `toward: amount` (0..1) moves every colour toward the colours of the palette near it, a soft choice among them so a smooth sky stays smooth; `toward: { amount, colors }` toward those colours alone. In that order: toward, contrast and lightness, saturation, tint. The layer's atmosphere then tones it as far as it tones every colour of the layer, on a straight line in CIELAB toward the atmosphere's colour (a palette colour turns round the colour wheel instead; a picture holds every hue, and neighbours either side of the hue opposite the atmosphere's would turn apart).
- **`gradeTo(id, { at, to, ... })` changes the grade** (see the table of intents): a light that changes over the plate. `to` is a grade; what it leaves out stays. With `sweep` (degrees in the plate's own space: 0 from its left to its right, 90 from its top down) the new grade crosses the plate behind a soft front `edge` (0.3 of its extent) wide; without it the whole plate changes at once. One change at a time.
- **A mask** keeps it inside an outline, or cuts it away there: `mask: 'id'` (a shape of the same layer, where that shape is at each frame; it may be invisible itself, `opacity: 0`), `mask: [[x, y], ...]` (an outline in the plate's own units), or `{ region | points, invert?, feather? }`. `invert: true` cuts a hole for a vector prop; `feather` (0 units) blurs the edge. One picture split by two masks into a far piece and a near piece, in two layers, moves in parallax.
- **A plate painted for a moment of the camera.** `plateFit(shot, { layer, at, margin? })` gives `{ at, w, h }`: the rect of the layer that the camera shows at `at` seconds (the frame nearest to it), with the layer's parallax, the push-in, the camera and zoom keys and the wander, grown about its centre by `margin` (0.04: 4 % wider and taller, 2 % past each edge, room for a shake, which it leaves out). `image({ id, src, ...plateFit(layout, { layer: 'far', at: 2 }) })` lays the plate listed directly in that layer. `shot` is a shot or its compiled shot with the same camera, keys and layers, without the plates that need the fit: the layout shot the plate is painted from. Its guide, `skink3 guide <layout> --time 2 [--margin 0.04] [--layers far,near]` (`plateGuide(c, bake, { at, margin?, layers? }, opts)`), is the frame at that moment, unshaken, made smaller about its centre by the margin, so that each layer's rect fills the picture; flat, without the blur and the tone of depth and without the vignette, which the plate takes from its layer and the shot when it is drawn. A picture painted on the guide, whole or split by masks into pieces in several layers, each laid with the same moment and margin, lines up with the shot; a picture not 16:9 is cropped to cover its rect. A perspective layer is refused: a plane of one is fitted by `planeFit` (A painted set in depth).
- **It is a shape that is not drawn as one.** The rect is its place and its clip; it has no light, glow, outline or body, its `fill` stands for nothing, and `fillTo` and a `swap` of the fill are refused (use `gradeTo`). The reviews take the mean colour of the picture under its grade for its colour, and its drift for its life.
- **The review names a plate** whose picture ends inside the frame (`plate-edge`: a camera move, a pan or a drift shows past its edge; the edges of its mask are meant) or whose pixels are drawn more than 1.5 times their size on the 1080p frame (`plate-upsample`), with the frames. A plate meant to end in the frame is marked with `intended(id, 'plate-edge', why)`.

```ts
const sky = readFileSync(new URL('./sky.png', import.meta.url));
image({ id: 'sky', src: sky, w: 2200, h: 1240, zoom: 1.1, drift: [6, 0], grade: { toward: 0.5, saturation: 0.9, tint: ['deep.navy', 0.15] } }),
image({ id: 'hillsNear', src: sky, w: 2200, h: 1240, mask: { points: hillOutline, feather: 6 } }),   // in a nearer layer
gradeTo('sky', { at: 4, dur: 3, to: { lightness: 0.55, tint: ['dark.plum', 0.4] }, sweep: 0 }),     // dusk crosses from the left
```

How a glow is drawn, so that its reach can be planned: a halo around the shape, blurred by 0.2 and by 0.9 of the shape's outer radius (at least 5 and 18 units, at most 14 and 64), and a lift of the background in a soft disc 5.5 outer radii wide. Both grow with the shape, so a long glowing capsule lights a wide part of the sky; both are scaled by `glow` and by the opacity. A shape that waits outside the frame still lifts the part of the frame its disc reaches. `lift` scales the lift alone: `lift: 0` leaves the background as it is and keeps the halo, which a clip or a cover bounds (see Covers, Clipping). The lift takes the colour the fill has at the frame, so a fill keyed with `fillTo` lifts the sky in its new colour.

#### Covers

By default the halo of a glowing node is drawn over everything in its layer, also over an opaque shape listed after it, and its lift of the background spreads round that shape. `cover: true` on the shape in front stops both:

```ts
circle({ id: 'lamp', at: [0, 0], r: 16, fill: 'accent.amber', glow: 0.7 }),
rect({ id: 'wall', at: [0, 0], w: 240, h: 300, fill: 'dark.indigo', cover: true }),   // listed after what it hides
```

- A cover hides the glow of everything drawn **before** it in its layer, where it lies over it. What sticks out from behind it glows as before; what is drawn after it is in front of it and is untouched.
- A glowing shape lifts the background only as far as it can be seen: wholly behind a cover it adds nothing, half behind it adds half.
- A half-faded cover hides half: the effect follows its opacity.
- The motion review does not judge what is wholly behind a nearly opaque cover: a start, a stop or a jump there is not seen (see Motion review).
- Layers in front already hide the halos of layers behind them; a cover is about one layer.

#### Clipping

`clipTo: '<id>'` on a shape, a group, a link or an emitter draws that node, and everything in it, only inside the outline of the named shape of the same layer, wherever that shape is at the frame:

```ts
rect({ id: 'window', at: [0, 0], w: 300, h: 300, fill: 'dark.navy', opacity: 0 }),      // the shape may be invisible: only its outline counts
emitter({ id: 'snow', at: [0, -200], area: [600, 10], rate: 40, life: 6, size: 5, colors: ['light.snow'], clipTo: 'window' }),
```

- The shape that clips is not changed and may be invisible (`opacity: 0`), may move, turn and grow.
- Glow is clipped as well, and a glowing node lifts the background only by the share of it that is inside. Wholly outside its clip a node leaves nothing in the picture.
- Clipped to a shape with a `level`, a node is drawn only in the filled part of it: fizz in a drink.
- Clipped to a shape with `soft`, a node fades out across the edge of that shape instead of being cut there (see A soft edge).
- **A long outline: `clipMask`.** Skia cuts a clip out of the canvas by an operation on paths, and on an outline of several hundred bends (a coast) that operation may fail, and the clip is then dropped without a word. Give the shape that clips `clipMask: true`, and what is clipped to it is drawn into a picture of its own and kept inside the outline by a mask of it, as a clip to a soft shape is, with a sharp edge: it holds for the 4000 points of a flat region, in a plane of a perspective layer too, and a `soft` group clipped to it keeps its blur inside it. It costs a picture the size of the frame for each such clip. Give it to every shape with more than a few hundred points that something is clipped to; without it a clip is made as it always was.
- **A union of shapes: `clipTo: [ids]`.** A list of 1 to 64 ids of shapes of the same layer clips to the union of their outlines: the node is drawn inside any of them. An outline too long for one shape (more than the 4000 points of a flat `fillRings`, a coast of a whole country) is cut into tiles of fewer points, each its own shape, and clipped to as one: `clipTo: ['coast-1', 'coast-2', 'coast-3']`. A union is always kept inside by a mask, as `clipMask` keeps a clip, with all its outlines filled at once, so two tiles that meet along a cut leave no seam. Its shapes may move apart; what lies between them is outside. Its edge is sharp: a shape with `soft` or a `level` in a union is refused. A list of one is a clip to that shape, as written without the list. The reviews take a node clipped to a union as there inside any of its shapes. Each such clip costs a picture the size of the frame.
- A node cannot be clipped to itself or to something inside it. Labels and eyes take no `clipTo`; put an eye in a group and clip that.

#### Levels

`level` makes a shape a content: it is drawn from the bottom of its outline up to a level, 0 (empty, nothing is drawn) to 1 (full). `levelTo` raises and lowers it.

```ts
rect({ id: 'glass', at: [0, 100], w: 300, h: 380, radius: 44, fill: 'dark.navy', opacity: 0.5 }),
rect({
  id: 'content', at: [0, 106], w: 264, h: 344, radius: 30, fill: 'mid.ocean',
  level: { at: 0.1, wave: { amp: 5, length: 150, speed: 36 } },
  children: [group({ id: 'surface' }), circle({ id: 'float', at: [44, -5], r: 15, fill: 'light.cream' })],
}),
// timeline
levelTo('content', { at: 2, to: 0.8, dur: 6 }),
```

- `level: 0.4` is a flat surface; `level: { at, wave: { amp, length?, speed? } }` adds a ripple of `amp` units, `length` units long (160), running at `speed` units per second (40; negative runs left). The ripple dies out toward empty and toward full, so 0 is empty and 1 is full.
- The level is a share of the height of the shape's outline as it stands in the layer: `surface y = bottom - level × (bottom - top)`. The surface stays level when the shape turns.
- **Children ride on the surface.** Their `at` is measured from the middle of the surface line, so a float, an anchor for a label or a thing for eyes to look at follows the level by itself. They are not clipped by it.
- The shape keeps its light, its glow and its opacity; a pale line marks the surface when the shape is `lit`.
- The vessel is a shape of its own, drawn before or after the content; the content is usually a little smaller.
- A rigid body cannot have a level.

#### A soft edge

`soft` on a shape or on a group blurs it: the node and everything in it are drawn as one picture, and that picture is blurred by `soft` units. The edge fades out over about that distance to each side of the outline: half there at the outline, whole that far inside it, gone that far outside it.

```ts
circle({ id: 'meadow', at: [-400, 200], r: 260, fill: 'mid.jade', lit: false, soft: 40 }),   // a patch of ground without a hard edge
group({ id: 'shadows', soft: 10, opacity: 0.5, children: [                                   // soft shadows, as one picture
  rect({ id: 'shadow-a', at: [16, 14], w: 110, h: 70, fill: 'deep.abyss', lit: false }),
  rect({ id: 'shadow-b', at: [166, 14], w: 110, h: 70, fill: 'deep.abyss', lit: false }),
] }),
```

- `soft` is 0 to 200, **in the units of the node**. A node that is drawn smaller or larger, through its own scale or its parents', is blurred by as much less or more, and under a zoom of the camera the blur grows with the picture: a soft edge keeps its look through a zoom. It is never wider than 400 px of a 1080p frame.
- **One picture.** A soft group is blurred as a whole and then composited at its `opacity`, so shadows that overlap inside it are no darker where they do. A stroke, a link, an eye and a text take no `soft` of their own: put them in a soft group.
- **What is clipped to a soft shape fades out across its edge.** A `clipTo` that names a shape with `soft` keeps the clipped node whole in the middle of that shape, half there at its outline, and gone a little way out: lines that fade toward the edge of an area. The shape may be invisible (`opacity: 0`), as any shape that clips. Glow is still cut at the outline.

```ts
circle({ id: 'view', r: 420, fill: 'deep.ink', opacity: 0, soft: 80 }),
stroke({ id: 'road', points: [[-900, 40], [-300, -20], [300, 30], [900, -40]], color: 'light.cream', width: 12, clipTo: 'view' }),   // it fades out toward both ends
```

- **In a plane of a perspective layer** a soft node is blurred in the picture, by its units as they are seen at its place.
- **It costs a picture of the size of the frame for every soft node.** Many soft things go into one soft group, which is one picture; do not give each its own `soft`.
- **The whole of a layer** is blurred by its `blur` (see `layer`), a perspective layer included.
- `soft: 0` is no blur: the node is drawn as one without the option. The motion review and the contrast review read a soft node as if it were sharp.

#### A height: bodies that stand on the ground

`rise` makes a shape the top of a body that stands on the ground: a block, a plateau, a tower, seen from above at an angle. Its `at` is where it stands. The shape itself is drawn `rise` units higher, and the side of the body is drawn under it, down to the ground.

```ts
region({ id: 'plateau', points: [[-520, -260], [420, -250], [560, 60], [380, 330], [-560, 250]], smooth: 0.6, fill: 'dark.plum', lit: false, rise: 36, side: 'deep.ink', children: [
  rect({ id: 'block', at: [-120, 40], w: 110, h: 70, radius: 6, fill: 'accent.coral', lit: false, rise: 0 }),    // it lies flat until it is raised
  stroke({ id: 'wall', points: [[-470, -210], [390, -210], [500, 50]], color: 'light.cream', width: 12, rise: 22 }),   // a wall: the line is its top
] }),
// timeline
riseTo('block', { at: 1, to: 34 }),             // it grows out of the ground
riseTo('block', { at: 5, to: 0, dur: 0.5 }),    // and sinks back into it
```

- `rise` is 0 to 2000, in the units of the node. A height of 0 is no body: the shape is drawn as a flat one, pixel for pixel.
- **In a flat layer up is up the screen.** The top is drawn `rise` units above the place where the body stands, at its own size, however the node is turned: a view from above at an angle, the same for every body of the frame.
- **In a plane of a perspective layer** (a group with `plane`) the body stands on the front of the plane, and the camera of the layer sees it as it sees everything: the top is nearer to the camera, so it is drawn larger and farther from the point the camera stands over, and the side shows on the side that is turned away from that point. A body right under the camera shows no side. `perspectiveTo` changes the view of every body with it. The height is at most 0.9 of the height of the camera over the plane.
- **The side** is one flat tone: the colour `side`, or, left out, a shadow tone of the fill as it is at the frame (of the `color`, for a stroke).
- **What is inside a body rides on its top:** the `at` of a child is a place on the top, so bodies stack. A block on a plateau stands at the height of the plateau and has its own height above that.
- **The order of the list is the draw order,** as everywhere: list first what is farther from the viewer (in a flat layer: higher up the screen), so that a nearer body covers the foot of the one behind it. A group with `sort: 'depth'` puts its children in that order by itself at every frame, and takes a closed wall round the things inside it (see Bodies in a group: shadows, depth order, detail).
- **A stroke with a `rise` is a wall:** the line is its top, as wide as ever, and its side reaches down to where it stands. It may be closed, drawn on (`drawOn`: the wall is built along its line), hold a least width on screen (`least`) and carry rows of openings (see A roof and openings on a body). It takes no `dash`.
- **`riseTo(id, { at, to, dur?, profile?, ramp? })`** changes the height at a moment: `to` is the new height (0 to 2000), `dur` is 0.8 s unless given, `profile` is `'ease'` (also `'steady'`, `'in'`, `'out'`, with `ramp` 0.3). Keys chain: each starts from the height reached at its moment. The node has a `rise`: `rise: 0` for one that lies flat until it is raised. With `stagger` a row of blocks grows one after another; a key back to 0 takes a body down again.
- **What it is not.** A body has no light of a space. The bodies of a group with `cast` throw shadows on the ground, and on nothing else (see Bodies in a group: shadows, depth order, detail); draw any other shadow as a dark shape on the ground, in a soft group (see A soft edge). The automatic light, a glow, a cover, a clip and the contrast review read the top alone, and a label points at the top. A rigid body, a content with a `level`, and a region or a stroke through points of the space (`[x, y, z]`) take no `rise`.
- The motion review judges a height that changes as the move of the top that it is on screen (see Motion review). `riseTo` makes no sound event: place a sound with `sfx` where one belongs.

#### A roof and openings on a body

A body with a `rise` may carry a roof in place of its flat top, and rows of openings on its side: a house, a hall with a dome, a tower with windows, an arcade, a hall bent round a square, a wall with loopholes.

```ts
rect({ id: 'hall', w: 200, h: 130, radius: 0, fill: 'accent.amber', lit: false, side: 'light.cream', rise: 70,
  roof: { kind: 'hip', height: 40 },
  openings: { shape: 'arch', width: 12, height: 34, step: 26, sill: 8, color: 'dark.plum' } }),
circle({ id: 'tower', at: [300, 0], r: 44, fill: 'accent.azure', lit: false, side: 'light.mint', rise: 200,
  roof: { kind: 'cone', height: 150 }, openings: { width: 8, height: 16, step: 24, rows: 4 } }),
region({ id: 'wing', points: [[-200, 140], [200, 140], [200, 220], [-120, 220], [-120, 340], [-200, 340]], smooth: 0,
  fill: 'accent.coral', lit: false, side: 'light.cream', rise: 50,
  roof: { kind: 'hip', height: 30, contrast: 0.6 } }),                    // an L: a ridge along each wing, a valley at the corner
stroke({ id: 'wall', points: [[-400, 420], [400, 420]], color: 'light.cream', width: 14, rise: 40,
  openings: { width: 5, height: 11, step: 40, sill: 24 } }),              // loopholes, on both faces of the wall
```

- **`roof: { kind, height, ridge?, run?, contrast? }`.** `kind` is `'gable'` (two slopes and a ridge), `'hip'` (four slopes), `'cone'` (slopes to one point over the middle) or `'dome'` (a round cap). `height` (0.01 to 2000 units) is how high the roof stands over the top of the body. `ridge` turns the ridge of a gable or a hip: degrees in the shape's own space, 0 along its x; left out, the ridge runs along the longer side.
- A roof stands on a `circle`, a `capsule`, a `rect`, a `polygon` or a `region`. A `blob` keeps its flat top: a roof on one is refused. The node has a `rise`; with `rise: 0` the roof stands on the ground.
- **A hip on a `region`** (the one roof a region takes) has a slope on every stretch of its outline, all as steep, and they meet in ridges and valleys as on a real roof over an L, a T, a courtyard house or a hall bent round a square. `height` is the height of its highest ridge, over the widest part of the outline; a narrower wing has a lower ridge. `run` (units) stops the slopes that far in from the edge, at `height`, and the rest of the roof is flat: a wide block with a flat middle. `ridge` is refused (the outline lays the ridges), and `run` on any other shape. A smooth outline works too: each short stretch of its curve has its own narrow slope; give `smooth: 0` for straight eaves. The slopes are drawn far to near, so a near wing covers the slopes behind it, and the roof casts the shadow of its ridges.
- **`contrast`** (0 to 2; 1 left out) spreads the tones of the slopes away from the fill or draws them in: 1 is the light as it is, 0 draws every slope in the fill itself, 2 twice as far from it, within the darkest and the lightest tone of the light. A low contrast keeps a roof among many from crowding the frame with dark slopes; a high one makes a single building stand out. It changes the slopes alone: the upright ends of a gable stay the side.
- **The slopes are the fill in the tones of the light of the shot,** each by the way it faces, like the sides of a lit solid; a cone and a dome go from the lit side round to the shadow in steps. The upright ends of a gable are the side of the body. A slope keeps its tone while the camera of a perspective layer goes round it. The automatic light of the shape (`lit`) draws nothing on a roof.
- What is inside a roofed body stands at the height of its eaves and is drawn over the roof: a drum on a hall, a flag on a tower.
- **`openings: { width, height, step?, rows?, shape?, sill?, inset?, color? }`** paints rows of openings on the side. `width` and `height` are those of one opening, in units. `step` is the way from the middle of one to the middle of the next (twice the width unless given). `rows` (1, up to 64) share the height of the body; an opening sits in the middle of its row, or `sill` units over the foot of its row (`sill: 0`: a door, an arcade). `shape` is `'rect'` or `'arch'` (a round head). `inset` is the least plain wall at a sharp corner (half a gap unless given). `color` is a palette colour; left out, a deep shadow tone of the side.
- A face of the side runs from one sharp corner of the outline to the next, and carries as many openings as fit it, the same plain wall at both ends; a round outline is one face all the way round. Only the faces turned to the viewer are painted, and in a plane the openings are seen as the camera sees the wall.
- The rows are laid out for the body at its highest (the largest `rise` it reaches), so a body that rises uncovers its windows; it does not stretch them.
- Openings are paint: nothing is seen through them and they give no light.
- **A wall takes openings too** (a stroke with a `rise`; it takes no roof): they are painted on both its faces, the outer one and the inner one, wherever the viewer sees a face, with the same options. A face runs from one sharp corner of the line to the next, a smooth curve is one face, and the openings run along the middle of the line. Among children drawn far to near (`sort: 'depth'`) the wall is cut into its stretches between two openings, never through one.
- Both are left out of a body that a group draws plain (see Bodies in a group: shadows, depth order, detail).

#### A heat haze

`haze` on a shape makes its outline an area of air that wavers: what its layer, and the layers behind it, have drawn before the shape is moved inside the outline by ripples that drift, as the air over a hot road or a fire moves what lies behind it. What is drawn after the shape, in its layer or in a nearer one, stays steady. The haze has no look of its own: the shape is drawn as any shape at its opacity, so give it `opacity: 0` for air alone, as a shape that clips.

```ts
rect({ id: 'plate', at: [0, 300], w: 760, h: 40, fill: 'accent.coral', glow: 0.5 }),                                      // it wavers
rect({ id: 'air', at: [0, 20], w: 820, h: 520, fill: 'accent.amber', opacity: 0, soft: 70, haze: { amount: 2 } }),       // the air over the plate
circle({ id: 'lamp', at: [0, -60], r: 34, fill: 'accent.amber', glow: 0.8 }),                                              // drawn after it: steady
// timeline
hazeTo('air', { at: 1, to: 6, dur: 2.5 }),   // the plate heats up
```

- `amount` (required, 0 to 60) is how far it moves the picture at most, in the units of the layer: that far sideways, half as far up and down. 1 to 3 is a shimmer, 6 a strong heat. 0 is still air: the picture is the one without the haze, pixel for pixel.
- `scale` (40) is the size of the ripples in units: the larger ones are that long, and finer ones half as long ride on them. `speed` (30) is how many units a second they drift, `direction` (-90, up) where, in degrees (0 is right). The ripples belong to the shot: the same seed and the same shape id give the same air on every machine, frame for frame.
- **The area is the outline,** with the edge that `soft` gives it: with `soft` the haze fades out across the outline, half there at it, whole that far inside, gone that far outside; without it the edge is a few pixels wide. The area moves, turns and grows with its shape: `moveTo`, `scaleTo` or a `reshape` of a region carry it or spread it. It appears and vanishes with the pops of its shape; its opacity does not change it. The ripples keep their place in the layer, so a camera that moves goes past them.
- **`hazeTo(id, { at, to, dur?, profile?, ramp? })`** changes the amount: `to` is the new amount (0 to 60), `dur` 1.5 s unless given, `profile` `'ease'` (also `'steady'`, `'in'`, `'out'`, with `ramp` 0.3). Keys chain from the amount reached at their moment. The ripples drift on under a key; only their reach changes.
- **The draw order says what it moves:** list the haze after what wavers and before what stays. It moves the glow of what is drawn before it, too. It lies directly in the nodes of a flat layer, not in a group; a nearer layer that holds a haze alone moves the layers behind it.
- **What it is not.** It blurs nothing and has no colour: for a tint of hot air give the shape an opacity and a fill, for a light a glow. A rigid body, a content with a `level`, a body with a `rise` and a shape with a `clipTo` take no haze. It reads back and writes the pixels of its area every frame: a haze over a part of the frame is cheap, many large ones are not.
- The motion review judges its ripples on the channel `haze`: ripples that drift half their own size per frame or more strobe (`too-fast`); a haze that moves the picture counts as life in the parts of the frame it covers (see Motion review). `hazeTo` makes no sound event.

#### `region({ id, fill, points, smooth?, ... })`

A free-form closed outline through `points`, as one shape: a map, an island, a pool, the ground other things stand on. Unlike a `polygon` it may be concave, with bays and capes. It takes the options of every shape and is lit, glows, fades, clips and fills as they do.

```ts
// An island with a bay on its lower side: a few points, in order round the outline.
region({ id: 'island', fill: 'deep.ink', backdrop: true,
  points: [[-820, 130], [-560, -70], [-200, -20], [60, -150], [330, -60], [420, 150], [230, 250], [40, 170], [-180, 330], [-470, 280], [-700, 360]] }),
```

| Option | Default | Meaning |
|---|---|---|
| `points` | required | 3 to 4000 points `[x, y]` in order round the outline, in the shape's own space; up to 600 in the glossy light or with a rim of light or a highlight. Either way round |
| `smooth` | `1` | `1` joins the points with a smooth curve through them, `0` with straight edges; between, the corners are partly rounded. The same curve as a `stroke` and the path of a `travel` |

- **The outline may not cross itself.** The engine says near which points it does; move them apart, or lower `smooth` (a tight bend between distant points makes the curve swing wide).
- **A few points are enough.** With `smooth: 1` six to twelve points give a recognisable coast; the curve passes through every one of them. An outline that is seen close and has to be true, as a real coast is, takes more: up to 600.
- **The whole coast of a wide map: up to 4000 points.** The land that lies under a map, from one edge of the frame to the other, has more bends than 600 points hold, and thinned to 600 it no longer lies under what is drawn on it: it shows beside a country drawn in full over it. Flat or in the cel light it takes 4000. The glossy light, a rim of light and a highlight are cut out of the outline, which costs more with every point and fails on a few thousand, so a region with one keeps to 600; a fill costs little (4000 points: a few hundredths of a second a frame). Thin the data to the frame first (a bend smaller than half a unit is not seen).
- A closed `stroke` with the same points and the same `smooth` lies exactly on its edge: a coastline, a dashed border.
- **One shape, one light:** the shadow, the rim and the highlight follow the whole form, into its bays. Its middle, for the light and the glow, is the middle of the largest circle that fits inside it.
- A label points at its edge, things can be clipped to it (`clipTo`), it can be a `cover`, a `backdrop` or have a `level`.
- Its outline can change over time: `reshape` runs every point to a new place (see An outline that changes).
- **Not a rigid body.** A body is convex: build the ground of the simulation from `rect`s and `polygon`s, and draw the region over or under them.

#### `relief({ id, w, h, heights, dark, bright, ... })`

Relief: a field of heights, a grid of them laid over a rect `w` by `h` (a digital elevation model over a map), drawn as the light falls on it. Slopes turned to the light turn toward `bright`, slopes turned from it toward `dark`, and flat ground is left as it is.

`samplePixels` sets the width in output pixels of each relief shading sample. The default is `1`. Use `2` or `4` for a distant terrain with broad shading. The renderer samples the current camera on every frame and interpolates the shading to the output resolution. Grounded objects, paths, shadows and the elevation lookup use the original height grid. Inspect the nearest slope, the silhouette of the ground and its motion at delivery resolution.

`fillRings({ id, rings, fill, at?, opacity? })` paints a group of straight-edged contours with one flat colour. Each contour is a separate local-space list of at least three points. Gaps stay open, overlapping rings of the same winding share the colour, and opposite winding cuts a hole. A collection can hold up to 4,000 points. On a grounded plane the individual contours follow its elevations. Group collections by their colour and animation; keep detailed buildings or trees at the places where their vertical silhouette matters. This primitive supports transforms, opacity, palette transitions and clipping. Its flat fill has no extrusion, cast shadow or rigid body.

For a distant group of small features, `selectByCell(items, size, position)` chooses one existing feature per occupied square of side `size` in scene units. The feature nearest each cell centre wins, ties keep the earliest input, and the returned features keep their input order. Call it once during scene construction and independently for each group with its own animation. Keep landmarks, labels and animation targets separately. Thin low-contrast texture before changing the outlines of inhabited areas, routes and open spaces. A comparison across near and far camera positions shows which gaps and silhouettes remain visible.

`stroke({ curveSteps: 2, ... })` draws a curve with fewer pieces between consecutive points of its current path. Available subdivisions are `1`, `2`, `4`, `8`, `16` and the default `32`. A long line draped over a height grid already contains intermediate ground samples, so a few subdivisions can suffice. The lower subdivision count applies to the visible line, its side and its halo. Reveals, pulses, travel distances and opening positions still use the full arc-length table. Check curved ends and dash spacing in the nearest view. Globe lines already split into visible screen-space runs retain their own sampling.

```ts
// The hills of a map, from a grid of 400 by 300 heights in metres, shaded on the land alone.
relief({ id: 'hills', w: 2400, h: 1800, heights: { cols: 400, rows: 300, values: DEM }, vertical: 0.6,
  dark: 'deep.ink', bright: 'light.cream', tints: [[0, 'mid.jade'], [400, 'mid.rose']], clipTo: 'land' }),
```

| Option | Default | Meaning |
|---|---|---|
| `w`, `h` | required | the rect the field spans, around its place |
| `heights` | required | `{ cols, rows, values }`: `cols * rows` heights (2 to 8192 a side), row by row; the first row lies along the top of the rect, the first height of a row at its left. Any unit |
| `vertical` | `1` | units of the scene to one unit of height: how steep the slopes are drawn. Raise it to make low hills read |
| `sun` | `{ from: -135, high: 45 }` | degrees: where the light comes from in the plane the field lies in (0 from the right, -90 from the top; it does not turn with the field) and how high it stands over the ground (1 to 89) |
| `dark`, `bright` | required | palette colours: the tone of the slopes turned from the light, and of those turned to it |
| `amount` | `0.7` | 0..1: how far a slope turns toward them. A slope that takes no light at all turns `amount` of the way to `dark`; one that faces the light, to `bright` |
| `tints` | none | `[[height, colour], ...]`, from the lowest: the ground takes the colour of its height, between the two tints around it, and is shaded over that. Left out, only the shading is drawn, as translucent tones over what lies under the field |
| `feather` | none | units of the rect: the field fades out smoothly over this distance toward its edges, into what lies under it: a far edge into the haze, a finer field into a coarser one under it with no seam (blend their heights at the edge too, so the shading meets). Left out, it ends sharp at its edges |
| `smooth` | none | cells of the grid, 0 to 16: its heights are smoothed once, as it is built, by a bell this many cells wide, so a coarse grid seen close shows no steps of light between its cells. The shading, the tints, the shadows, a `ground` and `reliefHeight` all read the smoothed heights. Left out (or 0), the heights are those given |
| `shadows` | none | `true` or `{ color?, amount?, soft? }`: the field casts shadows on itself from its light (see A relief that casts shadows on itself). Left out, a slope is lit by its own facing alone, as before |
| `picture` | none | `1`, `2` or `4`: the shading is made once into a picture of that many pixels to a cell of the grid, and every frame draws that one image through the field's transform (see A relief drawn from a picture). Left out, it is worked out at every pixel of every frame |

It also takes `at`, `depth`, `rotation`, `scale`, `opacity`, `clipTo` and `backdrop`: `backdrop: true` lets labels lie over it without a covers-node warning, as over any backdrop (see Checks); it changes nothing in the picture.

- **No pixels of its own.** Every pixel the field covers is worked out at the size the frame draws it: taken back into the field (through the perspective of a plane too), and its shade and its height read off the grid between its points along smooth curves. A camera that pushes in finds a smooth field however near it comes, and the same frame is the same on the processor and on the GPU. Detail finer than the grid is not there: give a grid as fine as the closest view needs.
- **On a map.** In a group with a `plane` it lies on the plane, as any shape does; `clipTo` keeps it on the land, and things drawn after it lie over it. It is shading only: the ground stays flat, so a body or a travel over a hill does not rise with it unless it is given the height. A group with `ground` names it as the ground of its plane: then it is drawn raised and what comes after it stands on it (see A perspective layer, A ground).
- **`reliefHeight(node)`** gives a function `(p) => height` for a relief node as it is built: the height of its ground at a place of its parent (the plane), its heights times `vertical`, times its scale, read along the same curves it is drawn with; past its edges, that of the nearest edge. It is the height a group with `ground` stands a thing at, for a scene that needs the number.
- The shading is worked out once per field and per direction of the light; each frame then reads it. A field that covers the whole frame costs about 0.3 s a frame at 1080p and 1 s at 4K, on one machine.
- Under `tints`, a grid whose water lies below the lowest land, `[[-10, 'mid.ocean'], [0, 'mid.ocean'], [1, 'mid.jade'], ...]`, draws its own coast along the curve where the heights cross between them; a coast from a vector outline is crisper (`clipTo`).

##### A relief that casts shadows on itself

Without shadows a slope is lit by how it faces the light alone, so a valley behind a ridge under a low sun is as bright as the plain before it. With `shadows` each point of the grid looks toward the light over the ground in its way: where the ground there stands higher than the light, the point lies in its shadow.

```ts
// A ridge across a plain, lit low from the left: the plain behind it lies in its shadow, cool and dark.
relief({ id: 'hills', w: 2400, h: 1400, heights: DEM, vertical: 1, sun: { from: 180, high: 25 }, dark: 'deep.night', bright: 'light.cream', tints: TINTS, shadows: { color: 'deep.night', amount: 0.6, soft: 3 } }),
```

- **In shadow** a point is shaded as a slope turned at least `amount` (0..1, 0.6) of the way from the light, and toward `color` (a palette colour; the `dark` of the field unless given) in place of `dark`; the field's own `amount` scales it, as it scales every slope. `soft` (0.25 to 30 degrees, 3) is how much of the light's height the edge of a shadow spreads over: a sharp edge at a fraction of a degree, a wide soft one at several.
- **Where it reaches.** A shadow is as long as the ground stands over the light: a ridge throws a long one under a sun low over it and none under a sun high over it. The walk toward the light goes on past the edges of the grid at the height of its edge, so a shadow does not stop where the grid does.
- **Its cost.** The shadows are worked out once per field and per direction of the light, as the shading is: about a second for a grid of 400 000 heights on one machine, then each frame reads them. With `picture` they are made into the picture.
- Left out, the field is drawn as it always was.

##### A light that moves over a relief: `sunTo`

`sunTo(id, { at, from?, high?, dur?, profile?, ramp? })` moves the light of a relief: from where it comes (`from`, degrees in the plane of the field, as `sun.from`) and how high it stands (`high`, 1 to 89), from the light it has at `at` to the one given, over `dur` (2 s), on `profile` (`'ease'`; also `'steady'`, `'in'`, `'out'`, with `ramp` 0.3). Give `from`, `high` or both; what is left out stays. Keys chain from the light reached at their moment. The shading moves with it, and the shadows of a field with `shadows` swing round and lengthen as the light goes down:

```ts
sunTo('hills', { at: 1, from: 120, high: 12, dur: 6 }),   // the afternoon: the light comes round and sinks, the shadows grow
```

- It targets a relief without a `picture` (one picture is shaded under one light; a key on it is refused). Another node is refused.
- A light that turns works out the shadows once for each whole degree of its direction it passes through, and blends between the two around it: each degree costs what the shadows of a still light cost once, so a turn of 30 degrees over a grid of 400 000 heights adds about half a minute to a render, not a second a frame. The shading itself is worked out at every frame, as for any relief without a picture.
- A frame of a moving light is the same picture whether it is drawn alone or after the frames before it.
- The motion review judges the light on the channel `light`, the degrees it turns a frame: a light that swings several degrees within a frame or two flashes the whole field and is a `jump`; one that turns is life, so a still map under a moving sun is no `dead-area`. `sunTo` makes no sound event.

##### A relief drawn from a picture

A relief of a wide map (a sea and the lands round it, a country) covers most of the frame, and worked out pixel by pixel it costs a large share of a frame while the camera moves. With `picture` its shading is made once into an image, `picture` pixels to a cell of its grid, and each frame draws that image through the transform of the field, a perspective of its plane included: one image a frame, at any camera.

```ts
// The land of a sea's map, from a grid of 600 by 340 heights (skink3-geo's world.mjs --heights, gridOnStage), shaded once.
relief({ id: 'lands', ...land, vertical: land.vertical * 30, dark: 'deep.ink', bright: 'light.cream', amount: 0.5, feather: 60, picture: 2, clipTo: 'coast', backdrop: true }),
```

- **The same shading.** Each pixel of the picture is read off the grid as the field is drawn without it (its shade and its height along the same curves, its tints, its feather), and the canvas draws the picture smoothly between them. Where the frame shows the field larger than the picture holds, it is soft where the pixel-by-pixel relief stays sharp: give a picture of 2 or 4 for a field seen close, or leave `picture` out.
- **Made once.** The picture is made again only when the size of the field, the light or the colours change (a key of the background that changes the colours of the layer), and is kept as pixels alone.
- **Not for a ground.** The ground of a plane (`ground`) is drawn raised, a ray walked to it at every pixel; a relief with a picture lies flat, and a shot that stands a plane on one is refused. A picture is at most 8192 pixels a side, so a grid of 4096 cells takes `picture: 2` at most; `samplePixels` is for a relief without a picture.
- **Its cost,** measured at 1080p on the GPU of one machine: a field over the whole frame of a moving camera, 600 by 340 heights, 130 ms a frame pixel by pixel, 16 ms with `samplePixels: 4`, 7 ms with `picture: 2`, most of which is the frame around it.

#### `lens({ id, of, look, zoom, fill, r? | w?, h?, radius?, width?, leader?, ... })`: a magnifier inset

A small subject on a wide map (a boat in a harbour, a gate in a wall, a camp) is shown enlarged in an inset beside it: a lens. It shows the frame as it is drawn there, `zoom` times larger, with a ring round it and a line to the place.

```ts
layer({ id: 'map', depth: 0, nodes: [/* the map, with a node 'harbour' at the place */] }),
layer({ id: 'inset', depth: -0.2, parallax: 0, blur: 0, tint: 0, nodes: [
  lens({ id: 'loupe', of: 'map', look: 'harbour', zoom: 4, r: 160, at: [-620, -260], fill: 'light.cream' }),
] }),
// timeline
popIn('loupe', { at: 2 }),
```

| Option | Default | Meaning |
|---|---|---|
| `of` | required | the id of the layer it shows: it shows the frame as drawn up to that layer, its background and every layer behind it, and not the layers in front of it |
| `look` | required | the id of a placed node of that layer: the lens is centred on its place at every frame, and follows it when it moves |
| `zoom` | required | 1.25 to 64: how many times larger the lens shows what is round that place |
| `fill` | required | the colour of its ring, of the mark at the place and of the line between them |
| `r`, or `w`, `h`, `radius` | required | a round lens of radius `r`, or a rounded rect `w` by `h` with corners of `radius` (0.16 of its shorter side) |
| `width` | `4` | units: the width of the ring; the mark and the line are drawn at 0.6 of it |
| `leader` | `true` | the part of the frame it shows is marked at the place by its outline made smaller, joined to the lens by a line; `false`: the lens alone |

It also takes `at`, `rotation`, `scale`, `opacity`, `depth` and `sound`, and it is a shape like any other: it moves, pops, scales and fades with the intents of a shape.

- **A second camera on the same frame.** The lens draws the display list of the frame again into a canvas of its own size, through a camera that enlarges it about the place it looks at: what is drawn in the lens is what the map draws, with its halos and blurs enlarged with it, and what lies outside it is culled or cut by that small canvas. No second map is built, and the frame is evaluated once.
- **Where it is listed.** In a flat layer drawn after the layer it shows (nearer, or as near and listed after it), usually a layer of the frame (`parallax: 0`), as a locator is. A lens in a perspective layer, of its own layer, or of a layer drawn after it is refused.
- **Drawn from the whole frame.** Where the frame draws a still part of a dense plane as a held picture, or a group as a sampled backdrop (`sampledBackdrop`), the lens draws that part as it is, item by item, from the frame evaluated whole: no picture of the frame's size is ever enlarged. A lens is no part of a sampled group: one listed in it is refused.
- **What it draws** is only what reaches into it: the items of the layers it shows that lie wholly outside it are left out, a long line is cut to the stretches that reach into it, a large flat outline to the part round it, and what glows keeps its halo's reach.
- The motion review judges the lens as a shape, and the picture in it as it slides: when the node it looks at moves over its layer, what is round it slides through the lens `zoom` times as fast, and half the width of the lens or more in a frame is `too-fast`, on the channel `lens` (see Motion review).
- **Its cost** is that of drawing again what it shows, and of a second evaluation of the frame where the frame holds or samples a part of it: on a map of a sea that draws in 17 to 20 ms a frame at 1080p, a lens of 300 px at zoom 3 adds 7 to 10 ms; it does not grow with the size of the map, only with what is in the lens.

### `group({ id, at?, rotation?, scale?, opacity?, upright?, children?, follow?, sway?, idle?, clipTo?, sound?, depth?, plane?, back?, tall?, ground?, fog?, soft?, sort?, cast?, detail?, screen?, look?, ink? })`

An invisible parent. Its children move, turn and scale with it. Like every node it takes `sound`, the key of its voice (see Sound). A group with no children is useful as an anchor: something for a label to point at or for eyes to look at, which the timeline can move.

Its `scale` may be 0.002 to 500, where every other node takes 0.01 to 100: a group has no picture of its own, so it can hold a detail of a wide view at its true size there, for a zoom into it (see Camera, a zoom into a detail).

`depth` is its place in the draw order of its layer (see `layer`). `plane`, `back`, `tall`, `ground` and `fog` are for a group listed in a perspective layer: the group and all it holds lie in a plane of the space (see A perspective layer). A group with nothing in it also serves as a corner: a place that a `drive` moves and that `link`s hold on to (see A node that follows a function of time).

`soft` (0 to 200 units) blurs the group and all it holds as one picture: soft shadows, a haze, a cloud and its shadow (see A soft edge).

`sort`, `cast` and `detail` are for the bodies in the group, the shapes and strokes with a `rise`: the order they are drawn in, their shadows, and how small ones are drawn (see Bodies in a group: shadows, depth order, detail).

`screen: { size, least?, most? }` or `screen: { size, keep }` makes the group a symbol that keeps a size on screen (see A symbol that keeps its size on screen).

`ink: true` or `{ width, color }` outlines the group as one silhouette: every shape and line in it, all the outlines under all the fills (see Ink: outlines).

`look: 'xray'` draws everything in the group as on an x-ray: every shape a translucent body of its own fill (0.3 opaque) with a band of light inside its edge and a bright rim lifted toward the light, glowing; every line a glowing line in a lighter tone; all of it added to what lies behind as light is, so where parts overlap they glow brighter. The automatic light is not drawn. It reads on a deep, dark ground: an inset is a rect of a deep colour, with the group clipped to it (`clipTo`). A group that lies in a plane takes no `look`.

```ts
rect({ id: 'inset', at: [610, -330], w: 420, h: 330, radius: 16, lit: false, fill: radial([[0, 'dark.navy'], [1, 'deep.abyss']]) }),
group({ id: 'clock', at: [610, -330], look: 'xray', clipTo: 'inset', children: [/* its case, face, gears, hand */] }),
```

`sway: { tip, spring?, breeze? }` hangs the group on a spring at its place: it swings as a stick from there to `tip` would (a point of its own space at least half a unit away, its free end), and everything in it turns with it: a lock of hair, a tail, a flag, a lamp on a cord. `spring` is a preset or `{ f, z, r }` (`'light'`); `breeze` (0 to 2000 units a second, 0) is air that blows past it in seeded gusts. It is a sway as a capsule's is (see Springs: secondary motion). A group takes either `sway` or `follow`, and a group that lies in a plane takes no `sway`.

```ts
group({ id: 'lamp', at: [0, -400], sway: { tip: [0, 300], spring: 'springy' }, children: [/* its cord down to [0, 300], and its shade */] }),
```

`upright: true` makes the group keep its own rotation in the layer's space instead of turning with its parent. It still follows the parent's position and size. Use it for a face on something that rolls or tumbles, such as a rigid body: the eyes stay level while the body turns under them.

```ts
circle({ id: 'ball', r: 30, fill: 'accent.amber', body: { kind: 'dynamic', release: 1 },
  children: [group({ id: 'ball-face', upright: true, children: [eye({ id: 'ball-eye', r: 8, white: 'light.snow', pupil: 'deep.abyss' })] })] })
```

#### A symbol that keeps its size on screen

A ship, a camp, a gate or a church on a wide map is drawn at a few pixels when it keeps its true size, and at a size out of all measure when the camera comes close. `screen` gives a group a floor and a cap of its size **on screen**, in units of the frame, whatever the zoom of the camera, the perspective at its place and the scale of its parents:

```ts
group({ id: 'ship', at: harbour, screen: { size: 30, least: 24, most: 90 }, children: [hull, sail] }),   // 30 units long; never under 24 or over 90 units of the frame
```

- `size` is how large what the group holds is, in its own units (0.01 to 1 000 000); `least` and `most` (0.5 to 2000, units of the frame) are the smallest and the largest it is drawn. Give one of them or both.
- `keep` (0.5 to 2000, units of the frame, without `least` and `most`) is the one size it is drawn at, exactly, at every frame: a marker, a pin or a city's dot that stays the same through a zoom of the map, a perspective far or near, and a scale of its parents. `screen: { size: 20, keep: 30 }`: what is 20 units long in the group is 30 units of the frame on screen.
- At every frame the size it would be drawn at (its size through its parents, the perspective at its place and the zoom of the camera of its layer) is held between `least` and `most` by smooth limits: it eases into its hold through a zoom and never stops shrinking or growing at once. Between them it is drawn at its own size, within a few thousandths; at a limit a little larger than `least`, a little smaller than `most`.
- It is held about its own place: what it holds grows and shrinks round its `at`, which stays on its place on the map.
- Its own keys scale it on top: `popIn` brings it in from nothing, `scaleTo` and `bump` change it as ever.
- A group that lies in a plane (`plane`) is the map, not a symbol on it: `screen` there is refused; give it to a group inside it.
- The motion review judges a symbol at the size it is drawn: a ship held at 40 px that runs 8 px a frame is a fifth of its size a frame, where the same ship at 4 px would be too fast. That it grows and shrinks with the zoom is the camera's doing, judged on the camera, not a scale of its own.

#### Bodies in a group: shadows, depth order, detail

Three options of a group are for the bodies in it (shapes and strokes with a `rise`): a town on a plain, a field of blocks, a wall round them.

```ts
group({ id: 'town', sort: 'depth', cast: { color: 'deep.abyss', opacity: 0.4, length: 0.8, soft: 1.5 }, detail: { min: 11 }, children: [...houses, hall, tower, wall] })
```

**`cast: { color, opacity?, dir?, length?, soft?, over?, ground? }`: shadows.** Every body inside the group, however deep, throws a shadow on the ground the group lies on.

- `color` is a palette colour (the engine has none of its own) and `opacity` (0.35) the strength of the shadows. `length` (0.7, up to 8) is how long a shadow is, in units to each unit of the height of its body. `dir` is where the shadows fall, in degrees (0 to the right, 90 down), in the layer or, for a group in a plane, in that plane: there a shadow stays where it fell while the camera goes round. Left out, they fall away from the light of the shot. `soft` (0, up to 200 units) blurs them.
- A shadow is as long as its body is high at each frame: it grows with `riseTo`. A roof makes it longer, by the shadow of its ridge or its point. A wall casts along its line, as far as it is drawn. A body that stands on another casts from the height it stands at.
- **The shadows of a group are one picture,** drawn before everything else of the group: where two shadows meet they are no darker, and the picture as a whole has the opacity and the blur. A body that fades takes its shadow with it.
- **`over: 'flat'`: the shadows lie over the ground the group holds.** Without it they are drawn before every child, so a flat child of the group (a yard, a square, a field, a road lying in it) covers them. With it the children with no `rise` anywhere in them are drawn first, as listed, then the shadows, then the raised children (far to near with `sort`): a shadow falls across the square and still passes under the bodies. Left out, a group draws as it always did.
- **`ground: true`: the shadows lie on the ground of the plane.** For a group in a plane with a ground (a relief, see A perspective layer, a ground). Without it each shadow lies level at the height of the foot of its body: on a slope it floats off the hillside or sinks into it, and the shadow of a long wall over a hill lies at one height. With it the shadow of each point of a body runs from where that point stands until it meets the ground: shorter where the ground rises toward the light, longer where it falls away (at most twice as long as on level ground, `SHADOW_REACH`), and the outline of the shadows is laid on the ground point by point, as a region in the plane is. The shadow of a raised line (a wall) starts at its foot all along it. On level ground it lies where the level shadow lies. The group must lie in a plane with a ground, and its bodies must be listed after the relief (they stand on it); a body listed before the plane's first relief keeps a level shadow. Left out, the shadows lie as they always did.

```ts
group({ id: 'land', plane: 'floor', ground: 'hills', children: [relief({ id: 'hills', ... }),
  group({ id: 'town', sort: 'depth', cast: { color: 'deep.abyss', ground: true }, children: [...houses, wall] })] })
```

- **They lie on the ground only:** on nothing that stands on it, so no body is shaded by its neighbour, and a shadow passes under a body that stands in it. A shape that lies flat casts nothing. A group inside with a `cast` of its own draws the shadows of its own bodies.
- Seen from behind its plane a group casts nothing. `cast.dir` moves the shadows only: the tones of roofs and sides follow the light of the shot.
- The motion review judges the end of the shadow of a body whose height is keyed, on the channel `shadow`: with a `length` over 1 it travels farther than the body rises; with `ground: true`, as far as the ground makes it, farther down a slope (see Motion review).

**`sort: 'depth'`: the draw order.** The children of the group are drawn far to near for the camera of each frame, in whatever order they are listed.

- How far a child is: where it stands on the ground (the foot of a body, the place of anything else). In a plane of a perspective layer that is its distance from the point the camera stands over; in a flat layer, how high up the screen it is. What is equally far keeps the order of the list. A link, a label and an emitter have no place and are drawn last.
- A child is placed as a whole, with everything inside it; the children of a child keep their listed order unless their group sorts too.
- **A wall goes round what stands inside it.** A stroke with a `rise` among the children is drawn stretch by stretch, each in its own place among the other children: the far stretches of a closed wall behind the houses, the near ones in front of them. A stretch is cheap: its side is outlined only along the edges that can show (the top, the foot, the ends and where the side turns edge on), so a wall cut into many stretches costs about what it costs whole. Such a wall takes no `pulse` (refused: run the light along a flat stroke drawn over the group), and it fades stretch by stretch, so fade the group, not the wall.
- **One place per child.** Two bodies that are long and cross each other, or a very large body among small ones, may come out in the wrong order: split the large one, or list such a pair in a group of their own without `sort`. While the camera turns, two bodies that overlap on screen change places at one frame; the motion review does not see that, so look at a strip of a turn through a dense spot.
- Putting 7,000 children in order costs a few milliseconds of a frame.

**`detail: { min }`: a level of detail.** For a view with thousands of bodies. `min` (0 to 200) is a size on screen in units of the stage (the pixels of a frame 1920 wide).

- **A body smaller than `min` is drawn plain:** its top alone, in its own fill, at its raised place, with no side, no roof, no openings, no automatic light and no shadow; a wall as a flat line at its height. It costs what a flat shape costs. The size of a body is the larger of its outline across and its height, as they are on screen at the frame, with every scale, the zoom and the perspective.
- **Every other body is drawn in full, by a faster route:** its side as one outline with only the corners that can be told on screen (within 0.06 units), and only the stretches turned to the viewer. The picture is the one without `detail` but for anti-aliased pixels along the rim of the side. `detail: { min: 0 }` asks for that route alone.
- The nearest group above a body that says `detail` decides. A shape that lies flat is not touched.
- **Choosing `min`.** A body changes between plain and full at the frame it crosses `min`: a small pop. Keep `min` near the size at which a side can no longer be told (8 to 16), so that the change happens among bodies of a few pixels, far from the subject.
- **What it saves,** measured at 1080p on a tilted plane, on one machine: a frame with 7,000 box bodies took 0.86 s without `detail`, 0.18 s with `detail: { min: 0 }` and 0.12 s with `min: 16`, where the same shapes lying flat took 0.09 s. A frame with 540 bodies of 60 smooth points each took 0.30 s without it and 0.06 s with `min: 0`. Roofs, shadows and the depth order on the 7,000 bodies added about 0.15 s to a frame.

`examples/town/scene.ts` shows all of it: a round town with ring streets and six radial ones, rows of houses with windows, a tower with a cone, a hall with a dome on a drum, a market hall bent along a ring street under a hip on its free outline, a wall with loopholes, farms whose roofs have a low contrast, shadows that lie over the square and the fields, carts on the outer ring, and a block that rises.

### `link({ id, from, to, color, pulseColor?, bend?, width?, gap?, opacity?, glow?, clipTo?, sound? })`

A curved line between two nodes of the same layer. It follows them as they move.

| Option | Default | Meaning |
|---|---|---|
| `from`, `to` | required | ids of shapes, groups or eyes in the same layer |
| `color` | required | palette reference; `colorTo` changes it over time |
| `pulseColor` | `color` | colour of the pulses |
| `bend` | `0.12` | sideways bulge as a fraction of the length; negative bends the other way; 0 is straight |
| `width` | `7` | thickness in units, 0.5 to 80; `widthTo` changes it over time |
| `gap` | `6` | free space between the link's end and the node's edge |
| `opacity` | `1` | 0..1 at the start |
| `glow` | `0` | 0..1: the line itself glows, with a halo around it. Pulses glow whatever this is |
| `clipTo` | none | id of a shape of the same layer: the link is drawn only inside its outline (see Clipping) |
| `sound` | none | key of the link's voice: what its `drawOn` and its pulses sound like (see Sound) |

List links before the nodes they join, so the nodes are drawn over the ends. A link is hidden while either of its nodes is hidden, and it fades with the fainter of the two. Animate it with `drawOn` and `pulse`. A pulse is drawn as travelling light: a bright head with a tail that narrows and fades.

#### A link that sags and pulls taut

The `bend` of a link is set once; `bendTo` changes it over time, so a line can hang slack, pull taut and swing.

```ts
link({ id: 'line', from: 'post0', to: 'post1', color: 'mid.mist', bend: -0.3 }),   // it hangs
// timeline
bendTo('line', { at: 3.4, to: 0, dur: 0.9 }),      // it pulls taut: past the straight line, back, and straight
bendTo('line', { at: 6.2, to: 0.22, dur: 1.2 }),   // and sags again, to the other side
```

- `to` is the new bend: the sideways bulge as a fraction of the link's length, as for `bend`; `0` is a straight, taut line and the sign picks the side. `dur` (0.8) is the time it takes.
- **It swings past the new bend** by `overshoot` (0.25 of the change) and settles; `overshoot: 0` only arrives.
- **Keys chain:** each starts from the bend reached at its moment.
- The ends of the link stay on its two nodes; only its middle moves. A `bendTo` makes no event; the motion review counts a line whose bend changes as life in the frame.
- It is a look: there is no rope and no weight. For a line that hangs between more than two points, use a `stroke`; a `pulse` runs along a stroke too.

#### A line whose width changes

The `width` of a link or of a stroke is set once; `widthTo` changes it over time, where the line lies: a hair between two nodes grows thick, and thins again.

```ts
link({ id: 'tie', from: 'left', to: 'right', color: 'mid.mist', pulseColor: 'accent.amber', width: 3 }),   // a hair
// timeline
widthTo('tie', { at: 2, to: 22 }),            // it grows thick: a little past 22, back, and 22
pulse('tie', { at: 2.8, dur: 1.2 }),          // the light along it is as large as the line is now
widthTo('tie', { at: 6, to: 3, dur: 1 }),     // and it is a hair again
```

- `to` is the new width in units, as for `width`: 0.5 to 80 for a link, 0.5 to 200 for a stroke. `dur` (0.6) is the time it takes.
- **It shoots past the new width** by `overshoot` (0.15 of the change) and settles; `overshoot: 0` only arrives, and starts at full speed. A line that thins never dips below half of its new width.
- **Keys chain:** each starts from the width reached at its moment, also when the one before is still under way.
- **Only the width changes.** The ends of a link stay on its two nodes, and the line of a stroke stays where it is; the lines beside it are not touched. What is drawn from the width follows it: the round ends, the glow of the line, and the lights of `pulse`, which are as large as the line is at that moment.
- **A dashed stroke keeps its dashes where they are:** each grows thicker, so the clear gap between two narrows by what the width gained. To close the gaps, use `solidTo`.
- A stroke that is scaled (`scale`, `scaleTo`, a parent) scales its width with it, keyed or not. `widthTo` is for a line that changes its width and not its size.
- A `widthTo` makes no event. The motion review judges it on a channel of its own, `width` (the travel of the edge of the line): a width that changes within a frame or two is a `jump`, and a large, quick change with `overshoot: 0` an `abrupt-start`. While its width changes, a line counts as life in the frame.

### `stroke({ id, points, color, width?, least?, closed?, smooth?, dash?, solid?, flow?, drawn?, at?, rotation?, scale?, opacity?, glow?, pulseColor?, clipTo?, rise?, side?, ink?, chalk?, sound?, depth? })`

A line with round ends along a free-form path: a route, a chart line, an outline, a ring. It is placed like a shape (`at`, `rotation`, `scale`, a parent) and its `points` are in its own space. It can be drawn on over time, and it can be dashed.

| Option | Default | Meaning |
|---|---|---|
| `points` | required | at least two points `[x, y]` the line runs through, the first being where it starts |
| `color` | required | palette reference; `colorTo` changes it over time |
| `width` | `7` | thickness in units, 0.5 to 200; `widthTo` changes it over time |
| `least` | none | 0.5 to 200: the least width the line has on screen, in units of the frame, at any zoom (see A line that keeps its width on screen) |
| `closed` | `false` | back to the first point after the last (at least three points) |
| `smooth` | `1` | `1` joins the points with a smooth curve, `0` with straight lines; between them the corners are partly rounded. The same as the path of a `travel` |
| `dash` | none | `[dash, gap]` in units: the straight part of a dash and the clear gap between two. The dashes have round ends, so a dash of `0` is a dot as wide as the line |
| `solid` | `0` | a dashed stroke: how far its gaps are closed at the start, `0` as authored, `1` a solid line. `solidTo` animates it |
| `flow` | none | a dashed stroke: its dashes run along the line, units of the line a second, or keys of that speed (see Dashes that flow) |
| `drawn` | all, or none | the share of the line that is drawn before its first `drawOn`, from its first point. Left out: all of it, and none of it when the stroke has a `drawOn` |
| `at`, `rotation`, `scale`, `opacity` | `[0, 0]`, `0`, `1`, `1` | as for a shape |
| `glow` | `0` | `0` to `1`: the line glows, with a halo around it |
| `pulseColor` | `color` | colour of the lights that `pulse` sends along the stroke |
| `clipTo` | none | id of a shape of the same layer: the stroke is drawn only inside it |
| `rise`, `side` | none | 0 to 2000 units: the stroke is the top of a wall that stands this high, and the colour of the side of that wall (see A height: bodies that stand on the ground) |
| `ink` | none | `true` or `{ width?, color? }`: an outline along both sides and round the ends, as wide on screen at any zoom; not on a wall (see Ink: outlines) |
| `chalk` | none | `true` or `{ dry?, seed? }`: a dry chalk line (see Chalk) |
| `sound` | none | key of the stroke's voice: what its `drawOn` sounds like (see Sound) |

```ts
stroke({ id: 'route', points: [[-760, 250], [-520, 60], [-260, 150], [-40, -40], [200, 40]], color: 'accent.amber', width: 9, glow: 0.5 }),
stroke({ id: 'ahead', points: [[200, 40], [380, 120], [560, -20]], color: 'accent.amber', width: 9, dash: [0, 22] }),   // dots
stroke({ id: 'share', at: [-560, -40], points: arcPoints([0, 0], 70, -90, 270), color: 'accent.aqua', width: 16 }),      // a ring, from its top
// timeline
drawOn('route', { at: 1, dur: 3, profile: 'ease' }),   // behind a node that travels the same path with the same at, dur and profile
drawOn('ahead', { at: 4.2, dur: 1.4 }),
solidTo('ahead', { at: 7, dur: 1.2 }),                 // the dots grow into a line
drawOn('share', { at: 2, dur: 1.6, to: 0.62 }),        // 62 % of the way round
```

- **Drawing on.** `drawOn(id, { at, dur?, to?, profile?, ramp? })` draws the stroke from its first point. `to` is the share of its length that is drawn when the key ends (`1` when left out). Keys chain: each starts from the share reached at its moment, so `to: 0.4` and later a key without `to` draw two fifths and then the rest; a smaller `to` takes the line back. The stroke is hidden before its first `drawOn`, unless it says `drawn`.
- **The speed of the drawing** follows a `profile` as a travel does: `'ease'` (the default) from rest to rest, `'steady'` at one speed, `'in'`, `'out'`, with `ramp`. A stroke and a node that travels its points with the same `at`, `dur` and profile stay together: the line appears behind the node.
- **Dashes** are anchored at the first point: they stay where they are while the line is drawn on. `solidTo(id, { at, to?, dur? })` closes the gaps (`to: 1`, the default) or opens them again (`to: 0`): every dash grows where it is until the dashes join.
- **A route with an uncertain end** is two strokes: a solid one, and a dashed one from where it ends.
- **`arcPoints(center, r, from, to, { step? })`** returns the points of an arc of a circle: from the angle `from` to the angle `to` in degrees (0 is right of the centre, 90 below it; a larger `to` runs clockwise), a point every `step` degrees (15). A smooth stroke through them is the arc; with `closed: true` and the last point left out it is a ring. A share of a ring is an arc drawn on with `to`.
- A stroke moves, turns, grows, pops and fades like a shape (`moveTo`, `turnTo`, `scaleTo`, `popIn`, `fadeTo` and the rest), and may be the child of a shape or a group. It has no children, no light and no physics. Its width scales with it; `widthTo` changes its width alone (see A line whose width changes).
- The motion review knows a stroke as a node: a move of it is judged like any move, and a line that is being drawn, or whose dashes close, keeps its part of the frame alive.

#### Chalk

A stroke or a text with `chalk` is drawn in dry chalk, as chalk sits on a board: a fine streaked grain where the board shows through, rough edges with small bites and gaps in them, a little less than opaque, and a faint haze of dust round it. A line is a body down its middle and ragged fibres along its edges, laid as one shape; letters are their outlines made rough by seeded noise.

```ts
stroke({ id: 'under', points: [[-260, 120], [0, 132], [270, 112]], width: 16, color: 'light.cream', chalk: true }),
text({ id: 'sum', text: 'board.sum', ink: 'light.cream', size: 300, face: 'hand', chalk: { dry: 0.5 } }),
// timeline
drawOn('under', { at: 1.4, dur: 0.5 }), writeOn('sum', { at: 0.3, dur: 1 }),
```

- **`dry`,** 0 to 0.9 (`0.35`), is how much of the board shows through. **`seed`** grains it; left out, the node's id does, so two lines differ and one line is the same at every render.
- **The grain holds still:** it lies in the node's own space, and the gaps of a line are laid along it from its first point, so nothing crawls while the line is drawn on, moves or the camera pushes in.
- A chalk line has one ink: its `color` is a palette colour, not a gradient.
- A chalk line is flat and solid: it takes no `dash`, `rise`, `least` or `curveSteps`, and no points of a space. Chalk letters have one ink (no `runInk`) and do not roll.

#### A light that runs along a stroke

A `pulse` on a link runs from one node to another, along one bend. On a stroke the same light runs along the line, whatever its form: a wire that sags over several poles, a closed loop, a route with corners, a long straight line.

```ts
stroke({ id: 'wire', points: [[-820, -330], [-560, -250], [-300, -330], [-40, -250], [220, -330]], color: 'dark.indigo', pulseColor: 'accent.amber' }),
stroke({ id: 'ring', at: [460, 0], points: arcPoints([0, 0], 150, 0, 345), closed: true, color: 'dark.indigo' }),
// timeline
pulse('wire', { at: 2, dur: 1.8 }),                                              // from its first point to its last
pulse('wire', { at: 5, dur: 1.2, from: 1, to: 0.5, profile: 'ease' }),           // back from its last point to its middle, from rest to rest
pulse('ring', { at: 1, dur: 6, to: 3, profile: 'steady', node: 'lamp' }),        // three times round at one speed; the lamp gets a bump when it arrives
```

| Option of `pulse` on a stroke | Default | Meaning |
|---|---|---|
| `at`, `dur` | required, `0.7` | when the light leaves, and the seconds it takes; it arrives exactly at `at + dur` |
| `from`, `to` | `0`, `1` | the shares of the length of the stroke between which it runs: `0` is its first point, `1` its last. With `from` above `to` it runs toward the first point. Round a closed stroke a share above 1 runs on: `to: 3` is three times round |
| `profile`, `ramp` | none, `0.3` | how its speed is spread, as for a move: `'steady'`, `'ease'`, `'in'`, `'out'`. Left out, it goes as the pulse of a link does: it leaves and arrives at speed, a little faster in between |
| `length` | a quarter of its way, at most 120 | the length of the light, in units of the stroke |
| `node`, `bump` | none, `0.14` | the node that gets a bump when the light arrives: a shape, a group, an eye, a stroke, a text or a label, in any layer. Without `node` nothing is bumped |

- **It is the light of a link's pulse:** a bright head with a tail that narrows and fades, drawn over the line, in `pulseColor` (the stroke's own colour when it has none), and it glows whatever the `glow` of the stroke is. When the head has arrived the tail catches up.
- **It shows on the part of the line that is drawn:** on a stroke that is half drawn on, the light ends where the line ends. A stroke that is not drawn at all, or is faded out, shows no light.
- **Several lights** may run along one stroke at once, and a stroke may be dashed, placed, turned and scaled as ever: the light follows the line, and its width and its length scale with it.
- The arrival is a `pulse` event (see Sound), at the place where the light arrives.
- The motion review holds a light against its own length, as it does on a link: one that covers half of its length per frame or more is `too-fast`. Give it a longer `dur`, or a longer `length`. While a light runs, the stroke counts as life in the frame.
- The options of this table are for a stroke: on a link a pulse runs from its first node to its second, which gets the bump.

#### A line that keeps its width on screen

A line of a detail that is drawn small (a river inside a group at a fortieth of its size, before the camera zooms into it) is too thin to be seen in the wide view. `least` gives a stroke a least width **on screen**, in units of the frame:

```ts
group({ id: 'detail', scale: 1 / 40, children: [
  stroke({ id: 'river', points: [[-12000, 300], [-2000, -200], [9000, 400]], color: 'mid.ocean', width: 4, least: 3 }),   // 4 units of the detail; never under 3 units of the frame
] }),
// timeline
cameraTo({ at: 1, zoom: 40, dur: 4 }),
```

- At every frame the line is as wide as the wider of the two is on screen: its own `width`, through the scale of its parents and the zoom of the camera in its layer, or `least` units of the frame. So through a zoom it holds its width until its own width takes over, without a key.
- `least` is 0.5 to 200. A stroke with `least` takes no `widthTo`: its width is given at every zoom.
- Two lines with different `least` keep their order of width in the wide view: a main road over a lane, a verge under its way.
- What is drawn from the width follows it: the round ends, the glow, the lights of `pulse`, the side of a wall (`rise`). Dashes stay laid out by the authored `width`.
- In a plane of a perspective layer the width is held as the plane is seen at the place of the stroke; along a line that runs into the distance the perspective still narrows it.
- The motion review reads the zoom on the camera: such a line has no width of its own that changes.

#### Dashes that flow

Water in a channel, grain along a route, supply down a road: a dashed line whose dashes run along it reads as a flow, and shows which way it goes. `flow` runs the dashes of a stroke along its line:

```ts
stroke({ id: 'channel', points: CHANNEL, color: 'accent.aqua', width: 6, least: 5, glow: 0.8, dash: [16, 10], flow: 45 }),   // 45 units of the line a second, from its first point
stroke({ id: 'lane', points: LANE, color: 'light.cream', width: 4, dash: [0, 14], flow: [[0, 0], [2, 60], [7, 60], [8, 0]] }),   // a flow that starts, runs and stops
// timeline
drawOn('channel', { at: 1, dur: 2 }),   // drawn on, flowing as it is drawn
```

- `flow` is a speed in units of the line a second, from its first point toward its last (-10 000 to 10 000; a negative speed runs back), or keys `[seconds from the start of the shot, speed]`, the first at 0, joined smoothly as the speeds of a travel are: the dashes start, speed up, slow and stop without a jolt.
- It needs `dash`; it works with every other option of a dashed stroke: the line is drawn on (`drawOn`), its gaps close (`solidTo`), lights run along it (`pulse`), it glows, it fades.
- **A line that keeps its width on screen** (`least`) keeps its dashes in step with its width: through a zoom out the dashes, the gaps and the speed of the flow grow with the width the line is held at, so the flow looks the same at any zoom.
- **Thick, glowing lines on a map** are a stroke with `least` (its width on screen, at any zoom and far into the perspective of a plane), `glow` (its halo, a pass of its layer drawn in units of the frame, so it does not thin with the perspective) and, for a flow, `dash` and `flow`. The halo of a layer is one pass for all that glows in it: the first glowing thing of a layer costs that pass (at 1080p, a few ms a frame), the others little more.
- A flowing line inside a group that samples a backdrop (`sampledBackdrop`) would be blended between its pictures, so it is refused there: draw it outside that group. The automatic holds of a dense plane leave it live.
- The motion review knows it: while its dashes run, the stroke is life where it lies, and dashes that run half of their period (a dash and a gap, with the round ends) or more in a frame strobe, as the spokes of a wheel do: `too-fast` on the channel `flow`. Slow it, or lengthen the dashes and the gaps.

### `label({ id, text, target, fill, ink, runInk?, side?, gap?, size?, minSize?, maxWidth?, maxLines?, opacity?, follow?, count?, sound? })`

A rounded rectangle with a pointer tail aimed at `target`.

| Option | Default | Meaning |
|---|---|---|
| `text` | required | string-table **key** |
| `target` | required | id of the node to point at; the label follows it |
| `fill`, `ink` | required | box colour and text colour |
| `runInk` | none | palette reference: the colour of the runs the string marks with `[` and `]` (see A run in a second ink) |
| `side` | `'top'` | where the label sits relative to the target: `'top'`, `'bottom'`, `'left'`, `'right'` |
| `gap` | `14` | distance from the target's edge to the tip of the tail |
| `size` | `38` | preferred font size |
| `minSize` | 62 % of `size` | the layout may shrink the font down to this |
| `maxWidth` | `420` | widest the text block may get before it wraps |
| `maxLines` | `3` | |
| `opacity` | `1` | 0..1 at the start |
| `follow` | none | spring: the label trails its target |
| `count` | none | makes the label a counter, as `count` makes a text one: a number, or `{ from, decimals?, grouping? }` (see A counter) |
| `sound` | none | key of the label's voice (see Sound) |

The layout wraps the string, balances the lines, and shrinks the font if needed. A string that still does not fit is reported by the text-fit check as overflow; it is never cut. Labels are listed directly in a layer, usually last so they are on top.

- **Lines break at ordinary spaces only.** A no-break space (U+00A0) in a string of the table keeps the words on both sides of it on one line: write a value and its unit, or a number and what it counts, with one between them. So do a narrow no-break space (U+202F) and a figure space (U+2007).
- The layout first tries the preferred size and wraps to `maxWidth`; only if that takes more than `maxLines` does it shrink the font, one unit at a time. So a wider `maxWidth` can give a larger font on more lines for a long string. To keep a box compact, lower `maxLines`.
- The tail of a label points at the edge of its target on the chosen `side`, `gap` units away; a label has no other offset. To put a label somewhere else, point it at an empty `group` placed there.
- A label and its target must be in the same layer.
- A label over ground or a wall gives a covers-node warning unless that shape is marked `backdrop: true`.

#### A run in a second ink

A part of the string drawn in another colour: the date after a value, the unit after a number, a word set apart. The string of the table marks it between `[` and `]`, so every language marks its own, where its words fall:

```ts
strings: {
  en: { 'tag.now': '2.0 · [Aug–Oct 2026]', 'tag.peak': '[record] 2.4 · [1982–83]' },
  de: { 'tag.now': '2,0 · [Aug.–Okt. 2026]', 'tag.peak': '[Rekord] 2,4 · [1982–83]' },
},
label({ id: 'now', text: 'tag.now', target: 'spot', fill: 'light.cream', ink: 'deep.night', runInk: 'dark.haze' }),
text({ id: 'peak', text: 'tag.peak', ink: 'light.cream', runInk: 'mid.mist', at: [0, -400] }),
```

- **The marks only choose a colour.** They are taken out before the string is measured: the lines, the size, the box, the place of every glyph, the pop and the fade are those of the same label with the text `2.0 · Aug–Oct 2026`. A glyph is drawn in one ink, never parted; a run that a line break cuts goes on in the next line.
- **A string may mark several runs,** and a run may be one character (`12[%]`). Runs do not nest. A space between a run and the words round it is drawn in neither ink, so it does not matter on which side of the bracket it stands.
- **A node with `runInk` reads the marks; any other node draws a bracket as a bracket.** In a node with `runInk`, a bracket of the text itself cannot be written.
- **The marks are held in every language when the shot is built:** a `[` never closed, a `]` that closes nothing, a run inside a run, an empty run, and a language whose string marks no run at all (a translation that lost its marks) throw, with the node, the key, the language, the string and the place of the mistake.
- **The checks read the text without its marks:** the text fit sizes the string the viewer sees, and the glyph check holds the characters of the runs as well.
- **The contrast review holds the runs as a part of their own** (`run`), against the box of the label or of the text, or against what lies under the letters of a text without a box.
- A counter takes no `runInk`: its line is set anew at every value. Put the words of the second ink in a text of their own.

### `text({ id, text, ink, runInk?, at?, rotation?, scale?, opacity?, size?, minSize?, maxWidth?, maxLines?, weight?, align?, box?, count?, face?, chalk?, clipTo?, sound?, depth? })`

Free-standing text: a title, a caption, a source line in a corner, a quotation, words on a card. It is a block of lines without a pointer. A `label` points at a thing; a `text` belongs to the frame, or to the shape it lies on.

| Option | Default | Meaning |
|---|---|---|
| `text` | required | a key of the shot's string tables, never the words themselves |
| `ink` | required | palette reference: the colour of the letters |
| `runInk` | none | palette reference: the colour of the runs the string marks with `[` and `]` (see A run in a second ink) |
| `at`, `rotation`, `scale`, `opacity` | `[0, 0]`, `0`, `1`, `1` | as for a shape |
| `size`, `minSize` | `38`, 62 % of `size` | preferred and smallest font size, in units |
| `maxWidth`, `maxLines` | `600`, `3` | the widest a line may get before the text wraps, and the most lines |
| `weight` | `800` | weight of the letters, 200 (light) to 1000 (black) |
| `align` | `'center'` | where `at` is in the block, sideways, and how the lines are set: `'center'`: its middle; `'left'`: the lines start at `at`; `'right'`: they end there. Up and down the block is centred on `at` |
| `box` | none | palette reference: a rounded box of that colour behind the lines, with the padding and the corners of a label |
| `count` | none | makes the text a counter: a number, or `{ from, decimals?, grouping? }` (see A counter) |
| `face` | `'sans'` | `'hand'`: the handwritten face (see Fonts, and Handwriting). Not on a counter |
| `chalk` | none | `true` or `{ dry?, seed? }`: letters of dry chalk (see Chalk) |
| `clipTo` | none | id of a shape of the same layer: the text is drawn only inside it |
| `sound` | none | key of the text's voice (see Sound) |

```ts
// A title and a note that belong to the frame: a layer the camera neither moves nor zooms.
layer({ id: 'frame', depth: 0, parallax: 0, nodes: [
  text({ id: 'title', text: 'title.main', ink: 'light.cream', at: [0, -455], size: 60, maxWidth: 1100, maxLines: 2 }),
  text({ id: 'note', text: 'note.data', ink: 'mid.mist', at: [-900, 490], align: 'left', size: 26, weight: 600 }),
] }),
// A word on a card: the child of the shape. It moves, turns, grows and fades with it.
rect({ id: 'card', at: [560, 300], w: 240, h: 150, fill: 'dark.indigo', children: [text({ id: 'tag', text: 'card.tag', ink: 'light.cream', maxWidth: 200 })] }),
```

- **The layout is a label's:** the string wraps at spaces, the lines are balanced, and the font shrinks down to `minSize` when the string is too long; nothing is ever cut. A translation may take more lines.
- **It is placed like a shape:** it takes `moveTo`, `turnTo`, `scaleTo`, `popIn`, `popOut`, `fadeTo`, `bump` and `squash`, and may be the child of a shape or a group. It has no children and no light.
- **Text of the frame** goes into a layer with `parallax: 0`, listed after the others: the camera does not move it, and a camera key does not zoom it.
- **The text-fit checks hold it** in every language: a string that does not fit its lines, a text that leaves the frame while it is shown, and a text that lies over another text or over a label are errors. A text that lies on a shape is what it is for and is not reported.
- A text on something that turns is turned with it; the check takes the upright box round it.
- Its `popIn` is a `label` event (see Sound).

#### Handwriting

`face: 'hand'` sets a text in the handwritten face; `writeOn(id, { at, dur?, sound? })` writes it on.

```ts
text({ id: 'note', text: 'board.note', ink: 'light.cream', size: 64, face: 'hand', weight: 500 }),
// timeline
writeOn('note', { at: 1.6, dur: 1.2 }),   // letter by letter, line by line, at an even pace, each along its strokes
```

- **It is laid out as itself:** the hand is measured, wrapped and fitted in every language as the sans is; its weight runs from 400 to 700, a heavier one is drawn at 700.
- **Writing on** shows nothing before `at`, then the letters one after another, each in the same time (`dur`, default 1 s, over all of them; a space takes none). It is `drawOn` on a text with a `'steady'` profile; `drawOn` with `to` or another profile writes it on the same way. Its event is a `draw` (see Sound).
- **A letter grows along its strokes,** as a hand writes it: from one end of its longest stroke, the one nearer its top left, behind a soft front, a loop round to the left (an O, the bowl of a 9), a dot or an accent after the rest. It never shows in pieces, and the letters before it are whole. In chalk a little dust puffs at the front. A digit of a counter fades in instead.
- It works on any text, in either face and in chalk; a translation is written on in the same time.

#### A counter

A text or a label with `count` is a counter: a number that runs between values over time. Its string says where the number goes with `{n}`; the words round it are the language's.

```ts
strings: { en: { 'count.way': '{n} km', 'count.year': 'built {n}' }, de: { 'count.way': '{n} km', 'count.year': 'erbaut {n}' } },
text({ id: 'way', text: 'count.way', ink: 'accent.amber', at: [900, -455], align: 'right', size: 40, count: 0 }),
label({ id: 'year', text: 'count.year', target: 'tower', fill: 'light.cream', ink: 'deep.night', count: { from: 1100, grouping: false } }),
// timeline
countTo('way', { at: 1, to: 1280, dur: 3 }),                           // it runs to 1280 in three seconds, from rest to rest
countTo('way', { at: 7, to: 1281, dur: 0.1 }),                         // a tick
countTo('grains', { at: 2, to: 2e9, dur: 4, profile: 'steady', ratio: true }),   // digit after digit at an even pace
countTo('year', { at: 2, to: 1309, dur: 2 }),                          // the label's year: 1309 in every language
text({ id: 'meter', text: 'count.way', ink: 'light.cream', size: 110, count: { from: 96, roll: true } }),
countTo('meter', { at: 1, to: 104, dur: 4 }),                          // its digits roll as the wheels of a meter
```

| Option | Default | Meaning |
|---|---|---|
| `count` of `text` or `label` | none | a number: where the counter starts. Or `{ from, decimals?, grouping?, roll? }`: `decimals` (0, up to 6) are the places it shows after the decimal sign; `grouping: false` writes the digits alone, with no sign between their groups; `roll: true` rolls its digits as the wheels of a meter |
| `countTo(id, { at, to, ... })` | | runs the number to `to` |
| `dur` | `1` | seconds the run takes; a short one is a tick |
| `profile`, `ramp` | `'ease'`, `0.3` | how the pace is spread: `'ease'` from rest to rest, `'steady'`, `'in'`, `'out'` |
| `ratio` | `false` | `true`: the number grows as a ratio, so it gains its digits at an even pace. Both ends above 0 |

- **Keys chain:** each `countTo` starts from the number reached at its moment.
- **The number is written the way the language writes numbers:** the grouping of its digits and its decimal sign follow the language of the render (`1,280` in English, `1.280` in German, a no-break space in French), with Latin digits. A language tag that is no language, such as a pseudo-locale, is written as English.
- **`grouping: false`: the digits alone,** with no sign between their groups, in every language: a year (`1309`, never `1,309` or `1.309`), a number on a plate, a code. The decimal sign stays the language's (`2,5` in German). Left out, the digits are grouped.
- **The string must hold `{n}` once, in every language.** A unit, a sign or a word before or after it belongs to the string: `'{n} km'`, `'Total: {n}'`.
- **Its digits stand in cells of one width,** so a running number does not tremble. The text is set anew only when the number gains or loses a digit.
- **The layout is made for the widest value** the counter starts from or is sent to: the font size, the lines and the box do not change while it runs, and the text-fit checks hold the counter at that value from the first frame on.
- Everything else is a `text`: place, alignment, a box, the intents of a placed node.
- **A label that counts** is a label: its box points its tail at its target and follows it. The box is laid out for the widest value, so it neither grows nor shrinks while the number runs, and the number stands where `{n}` is in its line. The label's string must hold `{n}` once, in every language. Like a text that counts, it takes no `runInk`.
- A `countTo` makes no event. The motion review counts a running number as life in the frame.
- **Digits that roll: `roll: true`.** Left out, a digit is replaced by the next. With it the counter is a meter: each place is a wheel, the last one turns as the number runs, and a higher one turns to its next digit while the places below it carry. A digit on its way rolls up from below through a window of the line's height, and down as the number falls. A carry is spread over a few frames, as a wheel takes time to turn. A wheel that turns a digit a frame or faster changes its digits in place, as the eye sees a fast meter: in a long, fast run the last places flicker while the higher ones roll. A new place rolls in from blank, with the sign of its group. The cells, the layout for the widest value and everything else are those of any counter.
  - It runs between values of 0 or more, stops at whole values of its last place (with `decimals: 2`, at hundredths) and holds at most 15 digits: a `from` or a `countTo` outside that is refused.
  - The motion review judges its digits on a channel of their own, `roll` (see the motion review): an eased count (the default) is sound; one at the profile `'steady'` rolls at one speed between two rests, `mechanical`.

### `eye({ id, r, white, pupil, at?, scale?, opacity?, lookAt?, blink?, open?, reach?, iris?, rim?, sound?, depth? })`

A light disc with a pupil. `lookAt` is the id of a node in the same layer that the pupil follows. Eyes blink now and then (`blink: false` turns it off); eyes that share a parent blink together.

`open` (0..1, default 1) sets the lids at the start. At 0 the eye is shut, and a shut eye is not drawn at all, so a thing can look lifeless until its eyes open. `openTo` opens and closes the lids, and `blink` asks for a blink at a chosen moment (see the timeline). For a character whose blinks must not land on a staged moment, set `blink: false` and place the blinks yourself.

#### How far a pupil looks

The pupil goes toward its `lookAt`: a target 160 units off or farther takes it as far as it goes, a nearer one less far. Left out, `reach` keeps it wholly inside the white: its middle goes about 0.4 of the eye's radius from the middle of the eye. For a look hard to one side (up at something high, away at an exit), give the eye a larger `reach`:

```ts
eye({ id: 'left', at: [-30, -10], r: 26, white: 'light.snow', pupil: 'deep.abyss', lookAt: 'exit', reach: 0.7 }),
```

- `reach` is 0 to 0.8: how far the middle of the pupil may go from the middle of the eye, as a share of the radius. Past about 0.46 the pupil reaches the edge of the white, and the white cuts it: what is left is a pupil pressed against the edge, and the farther it goes the less of it shows. 0.6 to 0.7 reads as a hard look, with nine tenths and four fifths of the pupil left; at 0.8 two thirds are.
- While the pupil lies inside the white nothing cuts it, and it is drawn as an eye without a `reach` draws its pupil there: an eye with a `reach` that looks ahead is drawn exactly as one without.
- The glint stays on the pupil: when the white cuts the pupil on the side of the light, the glint comes in from the edge, so some pupil is left between them.
- The lids cut the pupil with the white: a half-shut eye that looks up shows its pupil under the lid.
- It is set once per eye. Eyes that look together get the same `reach`; a face that turns toward a thing (`turnTo`, `moveTo` of its group) still says more than its pupils do.
- The motion review does not measure pupils, whatever their reach (see Motion review); their target is judged as any node is.

`iris` and `rim` are colours for a cartoon eye: an iris where the pupil would be, with a pupil half its size and two glints in it, and a ring of ink round the white that closes with the lids. A whole face, with brows, a mouth that talks, expressions and the marks of a feeling, is `face`: see [CHARACTERS.md](CHARACTERS.md), "A face".

A simple creature is a blob with two eyes as children, optionally with `capsule` sticks that `sway`; see `examples/demo/scene.ts`. A character with a body (a torso, a head, arms and legs, gloved hands and shoes) that poses, walks and holds things is a `figure`: see [CHARACTERS.md](CHARACTERS.md).

### `emitter({ id, colors, size, life, ... })`

Particles are small circles, or with `streak` short streaks along their way, or with `shape` petals, leaves, confetti, shards, motes of dust, puffs or lines (see Shaped particles). By default each swells quickly and then shrinks to nothing (`sizing: 'spark'`); with `sizing: 'steady'` it keeps its size for nearly all of its life; with `sizing: 'grow'` it grows to its death while it fades away. They live in the layer's space.

| Option | Default | Meaning |
|---|---|---|
| `colors` | required | palette references; each particle picks one |
| `size` | required | radius, `[min, max]` or one number |
| `life` | required | seconds, `[min, max]` or one number |
| `at` | `[0, 0]` | position in the layer, or the offset from `attach` |
| `attach` | none | id of a node (same layer) the emitter rides on |
| `area` | `[0, 0]` | spawn box `[width, height]` around the position |
| `rate` | `0` | particles per second, between `from` (0) and `until` (end); `rateTo` keys it (see A rate that changes) |
| `bursts` | `[]` | `[{ at, count }]` |
| `onContact` | none | `{ count, minImpulse }`: a burst at every rigid-body contact at least that strong, at the contact point |
| `prewarm` | `0` | seconds simulated before the shot starts, so that a field is already populated at frame 0 (for an emitter whose `rate` runs from the start) |
| `direction`, `spread` | `-90`, `360` | mean direction and full spread angle, degrees |
| `speed` | `[20, 60]` | units per second, `[min, max]` or one number |
| `gravity` | `[0, 0]` | constant acceleration, units per second squared (also works as wind) |
| `drag` | `0.8` | share of velocity lost per second, as a rate |
| `turbulence` | none | `{ strength, scale, speed }`: a slowly changing swirl field |
| `glow` | `0` | 0..1: the particles also feed the halo |
| `core` | none | `{ color, size }`: an inner disc on every particle, in one palette colour; `size` is its radius as a fraction of the particle's (0.05..0.95). A particle with a core reads as a ring around a face: a cell, a bead, a wheel |
| `sizing` | `'spark'` | how the radius runs over a particle's life. `'spark'`: it reaches its size after 12 % of its life, holds it until half-way, and shrinks smoothly to nothing over the second half. `'steady'`: full size from 8 % to 92 % of its life, with a short swell and a short shrink: for motes that drift and for particles that carry something across the frame. `'grow'`: it swells to 0.47 of its size over the first 12 % of its life and grows on evenly to its full size at its death: a puff of vapor; it takes a `fade` that ends at 0 |
| `fade` | none | `[birth, death]`, each 0..1: every particle's own opacity, from the first at its birth to the second at its death, evenly (see Particles that fade) |
| `opacity` | `1` | the particles' opacity as one picture, as a faded group's; `fadeTo` keys it (see Particles that fade) |
| `streak` | none | seconds, 0.001 to 1: every particle is drawn as a streak back along its way, as long as the way it travels in that time, and never longer than the way it has come since its birth: rain, sparks, a stream. The streak runs straight back along its velocity, as wide as the particle; a core is a streak too. A streak of 1/30 s or longer does not strobe however fast the particles go (see Motion review). The particles move as they do without it |
| `clipTo` | none | id of a shape of the same layer: the particles are drawn only inside its outline (see Clipping) |
| `sound` | none | key of the emitter's voice: what its bursts sound like (see Sound) |
| `shape` | `'disc'` | the form of every particle: `'petal'`, `'leaf'`, `'rect'` (confetti), `'shard'`, `'dust'`, `'puff'`, `'line'` (see Shaped particles) |
| `spin` | none | degrees per second, `[min, max]` or one number, each particle turning one way or the other: a petal, leaf, rect or shard |
| `flutter` | none | turns over per second, or `{ rate, sway }`: a flat particle flips, and sways `sway` units across its fall as it does |
| `orient` | none | `true`: a particle points along its way (a lick of flame, a dart) |
| `ring` | none | `[inner, outer]`: particles are born on a ring round the position and sent straight out from it (a burst spread evenly round it) |
| `arc` | 360 | on a ring: the degrees of it they are born on, with `direction` its middle (-90: up); a burst spreads evenly over the arc |

An emitter needs at least one of `rate`, `bursts`, `onContact`; an emitter of `rate: 0` that a `rateTo` raises later counts. `from`, `until` and the `at` of a burst are 0 or later; an emitter that should already be running at frame 0 takes a `prewarm`.

#### Particles that fade

Vapor thins as it rises: each puff grows as it fades away, and where puffs crowd, near the source, the vapor is dense. A haze of small lights comes up and goes out light by light. Two options give an emitter's particles an opacity, and both leave how they move as it was.

```ts
emitter({ id: 'steam', at: [-420, 10], area: [150, 10], colors: ['light.snow'], size: [34, 56], sizing: 'grow', fade: [0.5, 0], life: [3, 4.5], rate: 10, prewarm: 4, spread: 24, speed: [70, 110], drag: 0.35 }),
emitter({ id: 'lights', at: [380, -120], area: [900, 260], colors: ['accent.amber'], size: [3, 6], sizing: 'steady', fade: [0, 0.9], life: [2, 3], rate: 60, prewarm: 3, speed: [2, 8] }),
emitter({ id: 'mist', at: [0, 200], area: [1200, 80], colors: ['mid.mist'], size: 20, life: 3, rate: 20, opacity: 0.6 }),
// in the timeline:
fadeTo('mist', { at: 6, to: 0, dur: 1.5 }),                          // the mist, as one picture, fades out
```

- **`fade: [birth, death]`** runs every particle's opacity evenly from the first to the second over its own life: `[0.5, 0]` thins away, `[0, 0.9]` comes up out of nothing. Such particles are drawn each on its own, so where they lie over each other they add up: a plume is denser where it is thick. A particle fainter than 1/512 is not stored. `[1, 1]` is refused: it fades nothing.
- **`sizing: 'grow'`** makes every particle largest when it dies; it is refused without a `fade` that ends at 0, which takes the particle away at its full size.
- **`opacity`** fades the particles of the emitter together as one picture, as a faded group fades (see Opacity): two particles over each other are as bright where they overlap as one is. `fadeTo` keys it, and its glow fades with it. A fade of an emitter is no event of the sound track, and takes no `sound`.
- An emitter cannot stand in a group, so it takes no opacity and no soft edge from a parent. Particles soft at their edge stand in a layer of their own with a `blur`.
- The motion review judges a fading particle, and counts it as life, only while it is seen: its own opacity times the emitter's at least 0.05. A particle whose opacity runs over its life by 0.004 a frame or more (full range in four seconds) is life even where it hardly drifts. An emitter's `opacity` is judged for a jump as a node's is.
- An emitter without `fade` and `opacity` is the data, the bake and the picture it was.

#### Shaped particles

Petals drift down a spring street turning over as they fall, confetti bursts out of a box and flutters, sparks of a hit fly out as short lines, dust hangs in a beam of light. `shape` gives every particle of an emitter its form; the way it moves is the emitter's, as ever.

```ts
emitter({ id: 'petals', at: [0, -600], area: [1900, 40], colors: ['mid.rose', 'light.snow'], size: [8, 12], sizing: 'steady', life: [8, 10], rate: 5, prewarm: 8, direction: 90, spread: 20, speed: [40, 70], gravity: [0, 12], drag: 0.3, shape: 'petal', spin: [20, 80], flutter: { rate: [0.3, 0.7], sway: 30 } }),
emitter({ id: 'confetti', at: [0, 120], bursts: [{ at: 1, count: 60 }], colors: ['accent.coral', 'accent.amber', 'accent.azure'], size: [7, 10], sizing: 'steady', life: [3, 4], direction: -90, spread: 70, speed: [500, 800], gravity: [0, 600], drag: 1.6, shape: 'rect', spin: [90, 300], flutter: [1, 2.5] }),
emitter({ id: 'motes', at: [0, 0], area: [700, 500], colors: ['light.cream'], size: [3, 7], sizing: 'steady', fade: [0, 0.7], life: [3, 5], rate: 12, prewarm: 5, speed: [3, 10], shape: 'dust' }),
```

| Shape | What it is | Turns |
|---|---|---|
| `'disc'` | the round particle, as it always was | no |
| `'petal'` | a rounded petal with a notch at its tip | `spin`, `flutter`, `orient` |
| `'leaf'` | a leaf pointed at both ends; with `orient` a lick of flame | `spin`, `flutter`, `orient` |
| `'rect'` | a piece of confetti, twice as long as it is wide | `spin`, `flutter`, `orient` |
| `'shard'` | an uneven splinter with a sharp end: glass, stone, ice | `spin`, `flutter`, `orient` |
| `'dust'` | a soft mote, bright in its middle, faded to nothing at its edge | no |
| `'puff'` | a soft round puff, dense in its middle: smoke, steam, a cloud of dust | no |
| `'line'` | a line tapered from its head back along its way, as long as its `streak` | it points along its way |

- **`size`** is the radius of a round particle and half the length of a shaped one. `core` is for a disc alone; a `'line'` needs a `streak`.
- **`spin`** turns each particle at a speed drawn from its range, either way. **`flutter`** flips a flat particle over: its width runs through 0 as its edge faces us, and its back is in the shade of its colour, so a petal and a piece of confetti glint as they fall. With `sway` it slides that far across its fall (across its `gravity`, or across its `direction` without one) and back with each flip, as a leaf does. **`orient`** points a particle along its way at every frame; it is refused with `spin`.
- **`ring: [inner, outer]`** gives every particle a place on a ring round the emitter's position, between the two radii, and sends it straight out from the middle, give or take half of `spread` (default 0); a burst is spread evenly round the ring, each particle in a sector of its own. It is refused with `direction`, unless `arc` gives the part of the ring round `direction` they are born on.
- **A particle drawn as a shape** is filled in its colour with no light. Particles that turn are filled together, one fill for each colour and side, so a field of thousands costs a few fills; a particle that fades is drawn on its own.
- **The motion review** measures a particle that turns by its edge too: confetti that whirls ten times a second strobes (see Motion review). The physics review reads its turn as it reads its place.
- An emitter without `shape` is the data, the bake and the picture it was.

#### Fire, smoke and lines

Four presets build what a scene often needs out of regions and emitters. They take palette colours and their own few options, and give nodes and keys to place as any others.

```ts
const camp = fire({ id: 'camp', at: [-300, 320], colors: ['accent.coral', 'accent.amber', 'light.cream'], dur: 8, width: 220, height: 320 });
// in the layer: ...camp.nodes; in the timeline: ...camp.timeline
smoke({ id: 'smoke', at: [-300, 0], area: [100, 20], colors: ['dark.haze'], prewarm: 4 }),
speedLines({ id: 'rush', colors: ['light.snow'], rate: 0 }),            // radial, round the middle of its layer; rateTo('rush', ...) starts it
speedLines({ id: 'wind', colors: ['light.snow'], kind: 'parallel', direction: 180, rate: 20 }),
impact({ id: 'hit', at: [300, 40], time: [2, 3.5], colors: ['light.cream'], count: 12 }),
```

- **`fire({ id, colors: [outer, middle, core], dur, at?, from?, width?, height?, tongues?, flicker?, glow?, licks?, seed? })`**: three flat flames, one inside the other, whose tongues rise, lean and fall back as a fire flickers, from `from` (0) for `dur` seconds, and an emitter of licks that leave their tips. `width` (160) and `height` (260) are its size in units, its foot at `at`; `tongues` (5, 2 to 9) how many points it has; `flicker` (2.4, 0.5 to 6) how fast they change; `glow` (0.6) the glow of the outer flame and the core; `licks` (5 a second, 0 for none). It gives `{ nodes, node, timeline }`: spread `nodes` (the licks, then the flames) into a layer and `timeline` into the shot's; `node` is the group of the flames, under the id of the fire, to place, scale, fade or pop as any group. Its outlines are driven (see A node that follows a function of time), so the same seed is the same fire.
- **`smoke({ id, colors, ... })`**: an emitter of soft puffs that rise, grow and fade: rate 5, size 24 to 56, life 2.6 to 4 s, rising at 45 to 85 units/s with a slow swirl. Every option of an emitter is taken and overrides its own.
- **`speedLines({ id, colors, kind?, ... })`**: lines that rush past. `kind: 'radial'` (the default) sends them out from the middle of their layer, leaving `clear` (320) units round it empty: a push in, a fall, a rush forward; set it in a layer of `parallax: 0` to keep them on the frame while the camera pushes in. `kind: 'parallel'` sends them all one way, `direction` (0, 90, 180 or -90), from beyond the edge they come from across the whole frame: wind, a dash. `rate` (50) lines a second, `size` [1.6, 3.2] their width, `speed` [2200, 3000]; `rateTo` brings them in and out. Every other option of an emitter is taken.
- **`impact({ id, at, time, colors, count?, reach?, size?, direction?, spread?, ground?, glow? })`**: a burst of `count` (10, 2 to 64) short lines out of a point at `time` (a moment, or a list of them), that fly `reach` (150) units and stop: a hit, a landing, a click of something into place. They fill the full ring, or the arc of `spread` degrees round `direction` (-90: up). **`ground`** is the y of a ground line at or below `at`: the lines that would reach below it are left out of the arc, so a strike on the ground throws them up and to the sides (`impact({ ..., at: [0, 200], ground: 200, spread: 160 })`). An arc that points into the ground, or that the ground cuts in two, is refused.

## Timeline: intents

A key says what should happen to a node and when. The engine supplies the curve.

| Intent | Targets | Options (defaults) | What the engine does |
|---|---|---|---|
| `moveTo(id, { at, to, ... })` | placed: shape, group, eye, stroke, text | `dur` (1.1), `anticipation` (0.08), `overshoot` (0.07), `arc` (0.12), `profile` (`'settle'`), `ramp` (0.3), `arrive` instead of `at` | backs away a little, travels along an arc, shoots past the destination, settles. Starts from wherever the node is. `anticipation` and `overshoot` are fractions of the distance (capped at 44 and 38 units); `arc` is the bulge as a fraction of the distance (capped at 150 units), positive toward the top of the frame (to the left for a move straight up or down). Other profiles: see Moves |
| `hop(id, { at, to, ... })` | placed | `dur` (0.6), `height` (80), `land` instead of `at` | a jump: leaves at `at`, flies a parabola `height` units high, lands at `at + dur`. See Moves |
| `travel(id, { at, path, ... })` | placed | `speed`, `dur` or `speeds`, `profile` (`'steady'`), `ramp` (0.3), `smooth` (1), `closed`, `loops` (1), `roll`, `orient`, `only` | travels along a free-form path at a known speed. See Moves |
| `levelTo(id, { at, to, ... })` | a shape with a `level` | `dur` (1.5), `profile` (`'ease'`), `ramp` (0.3) | raises or lowers the level to `to` (0 = empty, 1 = full); it is there exactly at `at + dur`. See Levels |
| `riseTo(id, { at, to, ... })` | a shape or a stroke with a `rise` | `dur` (0.8), `profile` (`'ease'`), `ramp` (0.3) | raises or lowers the body to the height `to`, in units: it grows out of the ground or sinks back; keys chain. See A height: bodies that stand on the ground |
| `hazeTo(id, { at, to, ... })` | a shape with a `haze` | `dur` (1.5), `profile` (`'ease'`), `ramp` (0.3) | changes how far the haze moves the picture to `to`, in units; its ripples drift on; keys chain. See A heat haze |
| `sunTo(id, { at, from?, high?, ... })` | a relief without a `picture` | `dur` (2), `profile` (`'ease'`), `ramp` (0.3) | moves the light of the relief to come from `from` and stand `high` over the ground (give one or both); its shading and its shadows move with it; keys chain. See A light that moves over a relief: `sunTo` |
| `rateTo(id, { at, to, ... })` | emitter | `dur` (1), `profile` (`'ease'`), `ramp` (0.3) | changes how many particles a second the emitter sends out to `to`; the particles already out live on; keys chain. See A rate that changes |
| `squash(id, { at, ... })` | placed | `amount` (-0.22), `dur` (0.6), `pivot` (`[0, 0]`) | a quick squash (negative) or stretch (positive) that rings out; the area stays. See Moves |
| `popIn(id, { at, ... })` | placed, label | `dur` (0.55), `overshoot` (0.18) | grows from nothing past its size and settles. **The node is hidden before `at`** |
| `popOut(id, { at, ... })` | same | `dur` (0.35) | a small swell, then shrinks to nothing |
| `turnTo(id, { at, speed, ... })` | shape, group, stroke, text | `dur` (0.8), `profile` (`'steady'`), `ramp` (0.3) | turns at a speed, with a profile (see A turn at a speed) |
| `turnTo(id, { at, speeds, ... })` | shape, group, stroke, text | `dur` (up to its last key) | turns at a speed that is keyed over time (see A turn whose speed changes) |
| `turnTo(id, { at, to, ... })` | shape, group, stroke, text | `dur` (0.8), `overshoot` (0.1) | turns to the absolute rotation `to` (degrees), overshoots, settles |
| `turnTo(groupId, { at, about, ... })` | a group that lies in a plane | `about` (`'x'` or `'y'`), and the options of a turn | turns the plane on a hinge, out of its plane (see A perspective layer) |
| `scaleTo(id, { at, to: [sx, sy], ... })` | placed | `pivot` (`[0, 0]`), `dur` (0.6), `overshoot` (0.15), `profile`, `ramp` (0.3) | changes the width and the height along the node's own axes, for good, about `pivot` (see Size along one axis) |
| `scaleTo(id, { at, to, ... })` | placed, label | `dur` (0.6), `overshoot` (0.15), `profile`, `ramp` (0.3) | a lasting change of size: grows or shrinks to `to` times the authored size, shoots past it and settles. For things that grow in steps. With a `profile` it has no overshoot and runs as a move with that profile does: for a thing that comes nearer or falls away (see Size on a profile) |
| `fadeTo(id, { at, to, ... })` | placed, label, link, emitter, a layer of a globe | `dur` (0.5; 0 on the frame of a cut) | fades to the opacity `to` (0..1), smoothly. For things that switch on or off softly, and for translucent shapes; an emitter's particles fade as one picture (see Particles that fade); a layer of a globe by its `id` (see A globe) |
| `fillTo(shapeId, { at, to, ... })` | shape, a layer of a globe | `dur` (0.6), `profile` (`'ease'`), `ramp` (0.3) | eases the fill to the palette colour or the gradient `to`, round the colour wheel; keys chain (see A colour key); a layer of a globe by its `id` |
| `colorTo(lineId, { at, to, ... })` | stroke, link | `dur` (0.6), `profile` (`'ease'`), `ramp` (0.3) | eases the colour of the line to the palette colour `to` (on a stroke, or a gradient), as `fillTo` does a fill (see A colour key) |
| `bump(id, { at, ... })` | placed, label | `amount` (0.14) | a quick swell that rings out in about 0.7 s: a reaction, a beat |
| `drawOn(id, { at, ... })` | link, stroke | `dur` (0.6); a stroke also `to` (1), `profile` (`'ease'`), `ramp` (0.3) | draws the link on from its `from` end, or the stroke from its first point. **It is hidden before `at`**. Once per link; the keys of a stroke chain (see `stroke`) |
| `writeOn(id, { at, dur?, sound? })` | text | `dur` (1) | writes the text on, letter by letter at an even pace, each along its strokes. **It is hidden before `at`** (see Handwriting) |
| `countTo(id, { at, to, ... })` | a text or a label with `count` | `dur` (1), `profile` (`'ease'`), `ramp` (0.3), `ratio` (false) | runs the number of a counter to `to`; keys chain (see A counter) |
| `cameraTo({ at, ... })` | the camera | `dur` (1.2), `zoom`, `to`, `profile` (`'ease'`), `ramp` (0.3) | moves the camera at a moment: to a zoom, to a place, or both; keys chain (see Camera keys) |
| `zoomTo({ at, to, ... })` | the camera | `dur` (3), `profile` (`'ease'`), `ramp` (0.3) | changes the zoom of the camera at a moment and nothing else: its drift and its path run on under the key; keys chain (see Zoom keys) |
| `backgroundTo({ at, ... })` | the background | `dur` (2), `inner`, `outer`, `center`, `radius`, `atmosphere`, `vignette`, `vignetteColor`, `profile` (`'ease'`), `ramp` (0.3) | changes the gradient of the shot, the colour far layers fade toward and the vignette at a moment; keys chain (see A background that changes) |
| `solidTo(strokeId, { at, ... })` | dashed stroke | `to` (1), `dur` (0.6) | closes the gaps of the dashes (`to: 1`) or opens them again (`to: 0`) |
| `reshape(id, { at, points, ... })` | region, stroke | `dur` (1.2), `smooth`, `profile` (`'ease'`), `ramp` (0.3) | runs every point of the outline to a new place: one form turns into another (see An outline that changes) |
| `drive(id, { dur, by })` | any node but an emitter | `at` (0), `by` or `samples` | the node follows a function of time that the scene computes: its place, rotation, scale, opacity, depth, and the points of a region or a stroke (see A node that follows a function of time) |
| `cut({ at, push? })` | the whole picture | `push` [from, to] | a hard cut inside the shot: on its frame keys may take no time, the push-in and springs start again, and the reviews judge each side on its own; `push` gives the picture after it a push-in of its own over its own length (see A hard cut inside a shot) |
| `swap(id, { at, fill?, points?, smooth? })` | a shape's fill; a stroke's or link's colour; a region's or stroke's outline | | changes the fill, the colour or the outline at once, on the first frame at or after `at`, at any frame: a drawing that changes, as an animator's does; the motion review takes it as intended (see An instant change) |
| `show(id, { at, to? })`, `hide(id, { at })` | placed, label, link | `to` (1) | shows or hides the node at once, on the first frame at or after `at` (see An instant change) |
| `shake({ at, amp, ... })` | the picture of the layers | `dur` (0.6), `freq` (8), `decay` (5), `seed` (1), `layers` | trembles the picture about its place by up to `amp` px, dying away; seeded, so a repeat gives the same pixels; the camera is judged without it (see A shake) |
| `blurTo(layerId, { at, to, ... })` | the focus of a layer | `dur` (1.2), `profile` (`'ease'`), `ramp` (0.3) | changes the blur of the layer to `to` (units): a pull of focus; keys chain (see A pull of focus, under `layer`) |
| `focusTo({ at, depth, ... })` | the focus of the shot | `dur` (1.2), `profile` (`'ease'`), `ramp` (0.3) | moves the focus to `depth`: every layer blurred by its depth runs to its blur there (see A pull of the focus of the whole shot, under `layer`) |
| `gradeTo(id, { at, to, ... })` | a plate (`image()`) | `dur` (1.5), `profile` (`'ease'`), `ramp` (0.3), `sweep` (none), `edge` (0.3) | runs the grade of the plate to `to`, what `to` leaves out staying as it was; all at once, or crossing it in the direction `sweep` behind a soft front; one change at a time (see Raster plates, under Nodes) |
| `perspectiveTo(layerId, { at, ... })` | the camera of a perspective layer | `dur` (1.6), `aim`, `distance`, `tilt`, `turn`, `lens`, `profile` (`'ease'`), `ramp` (0.3) | moves the camera of that layer: it tilts, goes round, moves in, looks elsewhere; keys chain (see A perspective layer) |
| `bendTo(linkId, { at, to, ... })` | link | `dur` (0.8), `overshoot` (0.25) | changes the bend of the link: it sags, pulls taut, swings (see A link that sags and pulls taut) |
| `widthTo(id, { at, to, ... })` | link, stroke | `dur` (0.6), `overshoot` (0.15) | changes the width of the line where it lies: it grows thick or thins, shoots past the new width and settles (see A line whose width changes) |
| `pulse(linkId, { at, ... })` | link | `dur` (0.7), `bump` (0.14) | sends a glowing pulse from `from` to `to`; when it arrives, the node at the far end gets a bump (`bump: 0` turns that off) |
| `pulse(strokeId, { at, ... })` | stroke | `dur` (0.7), `from` (0), `to` (1), `profile`, `ramp` (0.3), `length`, `node`, `bump` (0.14) | sends the same light along the stroke, between two shares of its length; the node it names gets the bump (see A light that runs along a stroke) |
| `openTo(eyeId, { at, to, ... })` | eye | `dur` (0.3), `overshoot` (0.12) | opens or closes the lids to `to` (1 = open, 0 = shut and not drawn). The change lasts. With an overshoot the eye opens a little too wide first |
| `blink(eyeId, { at })` | eye | | one blink at that moment, on top of the eye's own schedule |
| `sfx(key, { at, ... })` | none, or a node | `node`, `gain` (1) | places a sound of the bank at a moment; it animates nothing. See Sound |

Rules:

- Moves of one node (`moveTo`, `hop`, `travel`) may not overlap in time; the same holds for turns and for pops. `popIn` and `popOut` must alternate.
- A node with a `popIn` and no earlier `popOut` starts hidden. A node without pops is visible from the start.
- **A key may start before the shot:** `at` runs from -600 to 3600 seconds. What it does is then under way, or over, at frame 0: a light that is already on, a node that is already half-way, a flow that already runs. A key may not start after the shot ends.
- `seconds` of a shot is rounded to the nearest frame, and frame *n* shows the moment *n*/60.
- `scaleTo`, `fadeTo` and `levelTo` chain: each starts from the size, opacity or level the node has at that moment, also when the previous one is still under way.
- Size is a product: the authored `scale` × pops × the lasting size from `scaleTo` × bumps. So a node can pop in, grow in steps, and still react with a bump (also the bump a pulse gives on arrival) at any size. `scaleTo` overshoots in proportion: growing to 2 with `overshoot: 0.15` peaks near 2.2, shrinking to 0.5 dips to 0.45. With a `profile` it does not overshoot (see Size on a profile).
- A rigid body cannot be the target of `moveTo`, `hop`, `travel`, `turnTo` or `scaleTo`; it can pop, bump, squash and fade.
- `bump` takes an `amount` between -0.5 and 0.5; a negative one is a quick shrink.
- `scaleTo` and `bump` change the size evenly in every direction; `squash` is the one that changes the proportions.
- `openTo` keys chain like `fadeTo`: each starts from the opening the eye has at that moment. Blinks multiply with the lids, so a blink never opens a shut eye. The lids open to 1 at most; for eyes that widen, `scaleTo` the eye or the group it is in.
- To time something to a pulse's arrival, use `at + dur` of that pulse.
- Every intent also takes `sound`: `false` makes it silent, a key names its sound. It changes nothing in the picture (see Sound).

### Moves

**The default move settles.** `moveTo` with the profile `'settle'` backs away, goes, shoots past its destination and settles. Its moments, as shares of `dur`:

| Moment | With the defaults | In general |
|---|---|---|
| it stops backing away and goes | 0.24 | 0.24 with an `anticipation`, 0 without |
| it first reaches the destination | 0.52 | 0.46 to 0.54 with an `anticipation` and an `overshoot` of 0.02 or more; 0.30 to 0.39 with such an `overshoot` alone; later with a smaller overshoot (up to 0.62 and 0.45); exactly 1 without an `overshoot` (the move is then an ease-out) |
| it is farthest past the destination | 0.62 | 0.62 with an `anticipation`, 0.5 without; never without an `overshoot` |
| the rest | it settles | |

Most of the travel happens in about a quarter of the duration, so the peak speed is 5.6 times the mean with the defaults (about 4 without an anticipation, more with a large one): a long move needs a long `dur` to stay under the strobing limit of the motion review, or the profile `'ease'`. Two things spare you the arithmetic:

```ts
import { moveTimes, moveTo } from 'skink3-engine';

const { leaves, arrives, peaks } = moveTimes({ dur: 1.2 }); // seconds after `at`, for the options you give (here the defaults)
moveTo('ball', { arrive: 6.5, to: [200, 0], dur: 1.2 });   // placed by the moment it first reaches its destination
```

A move longer than about 540 units backs away and overshoots by fewer units than its fractions say (the caps), which shifts its arrival by a frame or two; `moveTimes({ dur, distance })` takes that into account, `arrive` cannot know the distance and does not.

**Plain profiles** spread the speed over the duration and arrive exactly at `at + dur`. They take no anticipation and no overshoot; `arc` still applies.

| `profile` | Speed | Peak speed, × distance / `dur` | For |
|---|---|---|---|
| `'settle'` | the curve above | 5.6 with the defaults | a thing that moves by itself and comes to rest |
| `'ease'` | ramps up, holds, ramps down | `1 / (1 - ramp)`: 1.43 at the default `ramp` 0.3, 2 at 0.5 | a plain move from rest to rest, a long move that must not strobe |
| `'steady'` | one speed from the first frame to the last | 1 | a flow: something that enters and leaves, or starts and ends out of sight |
| `'in'` | from rest, then steady | `1 / (1 - ramp / 2)` | it starts in view and leaves at speed |
| `'out'` | steady, then down to rest | `1 / (1 - ramp / 2)` | it arrives at speed and stops in view |

`ramp` is the share of the duration an eased end takes (0.02 to 0.5). The motion review still judges what it sees: a `'steady'` move between two rests in view is reported as mechanical, and a start at full speed in view as abrupt.

**A hop** is a jump with a known take-off and a known landing:

```ts
squash('buddy', { at: 4.0, amount: -0.16, dur: 0.34, pivot: [0, 50] }),   // it crouches
hop('buddy', { at: 4.3, to: [800, 130], dur: 0.72, height: 150 }),         // leaves at 4.3 s, lands at 5.02 s
squash('buddy', { at: 5.02, amount: -0.26, dur: 0.7, pivot: [0, 50] }),    // and squashes against what it lands on
```

- Sideways it travels at one speed; its height follows a parabola, as under gravity: at half time it is `height` units above the middle of the straight line from take-off to landing. It may land higher or lower than it left, or on the spot.
- `land` instead of `at` places it by its landing.
- It leaves and lands at speed. That is what a jump is, and the motion review does not report it as an abrupt start or stop. A hop between two places at the same height has the speed `sqrt((distance / dur)² + (4 × height / dur)²)` units per second at both ends; keep it under half the node's size per frame, or the review reports it as too fast.
- Up is the top of the frame, in the space of the node's parent.

**`squash`** changes the proportions for a moment: with a negative `amount` the node and everything in it get lower and wider (−0.25: about three quarters of the height), with a positive one taller and narrower; the area stays. It springs back, passes its shape a little and settles within `dur`. `pivot` is the point that stays in place, measured from the node's origin in the layer's directions (y down), in the node's own units: `[0, r]` is the lowest point of a circle of radius `r`, so it squashes against the ground. It is a look only, like a bump: colliders, labels and links do not follow it.

**`travel`** moves a node along a free-form path at a known speed:

```ts
const path: Vec2[] = [[-1180, -260], [-860, -300], [-600, -60], [-300, 150]];
// A flow: one node after the other at one speed, under way before the shot starts, drawn only while it travels.
...stagger(beadIds, { at: -4.6, each: 0.52 }, (id, at) => travel(id, { at, path, speed: 250, roll: 17, only: true })),
```

| Option | Default | Meaning |
|---|---|---|
| `path` | required | the points the node passes through, in its parent's space; the first is where it starts (if it is somewhere else at `at`, it jumps there) |
| `speed` or `dur` | one of them | `speed` in units per second on the steady stretch (the duration follows from the length of the path), or `dur` in seconds for the whole path |
| `profile`, `ramp` | `'steady'`, `0.3` | as for `moveTo`, without `'settle'` |
| `smooth` | `1` | 1 joins the points with a smooth curve through them (it bulges a little past the straight lines), 0 with straight lines |
| `closed`, `loops` | `false`, `1` | back to the first point after the last one; `loops` times round |
| `roll` | none | the node turns as a wheel of this radius that rolls along the path: clockwise when it travels to the right. Give the radius of the shape for a thing that rolls without slipping |
| `orient` | `false` | the node turns to face along the path (its local x axis points the way it goes) |
| `only` | `false` | the node is drawn only while it travels: hidden before `at` and after it arrives |

- **A path with heights.** Points of three numbers, `[x, y, height]`, run the path that high over the ground, rising and falling between its points along the same curve as the place: a ship hauled over a hill. In a plane of a perspective layer the node is drawn that high over the plane, as the top of a body that high is (larger, nearer the camera), with all it holds; elsewhere that far up the screen. The speed is measured along the ground. All the points of a path have two numbers or all three.
- The path is measured by its own length, so the speed along it is exactly what the profile says, on curves as on straight stretches.
- After the travel the node stays at the last point (a closed path: at the first).
- A flow reads as a flow when it enters and leaves: start the path outside the frame or behind a `cover`, and end it there. `only: true` spares the fades; a flow that should already run at frame 0 starts its first keys before 0.
- A node is turned by `roll` or `orient`, or by `turnTo`, not by both.
- `pathLength`, `pathTable`, `pathAt` and `pathHeightAt` are exported for scene code that needs the length of a path, a point on it or its height there.

### A travel whose speed changes

A `travel` keeps one speed on its steady stretch. With `speeds` its speed is keyed over time: a flow that runs faster where its way narrows, things on a belt that go faster and faster.

```ts
travel('bead', { at: 1, path: [[-500, 0], [500, 0]], speeds: [[0, 100], [2, 300]] }),            // 100 units a second, 300 from the third second on
travel('drop', { at: 4, path: BELT, speeds: [[0, 60], [2, 180], [4, 420]], only: true }),         // faster and faster, and gone at the end
```

- `speeds` is a list of keys `[seconds, speed]`: seconds after the start of the travel, and units per second. The first key is at 0: the speed the travel starts with. At least two keys, in order of time.
- **Between two keys the speed changes smoothly** from one to the other, without a kink; after the last key it stays. Half-way between two keys it is half-way between their speeds.
- **The travel ends when the path is covered** (`loops` times round a closed one): its length in time follows from the speeds. `speeds` stands in for `speed`, `dur`, `profile` and `ramp`.
- A speed is at least 0.001: to start almost from rest, start with a small one.
- `roll`, `orient` and `only` work as they do at one speed: a wheel turns as far as it has gone.
- A `drawOn` cannot follow such a travel exactly: it has profiles, not keys of speed.
- The motion review judges it as any travel: a start at nearly its top speed from rest in view is an `abrupt-start`.

### A rate that changes

An emitter sends out its `rate` between its `from` and `until`. `rateTo` changes that rate over time: a plume that swells on a word and thins again, a haze of lights that thins to a fifth for a moment and comes back.

```ts
emitter({ id: 'plume', at: [0, 200], colors: ['light.snow'], size: [30, 50], sizing: 'grow', fade: [0.5, 0], life: 4, rate: 10, prewarm: 4 }),
// in the timeline:
rateTo('plume', { at: 2, to: 40, dur: 1.5 }),                    // swells
rateTo('plume', { at: 5.5, to: 4 }),                             // thins
```

- **`to`** is the new rate, in particles per second (0 to 5000). It arrives at `at + dur` (`dur` 1 by default), from the rate the emitter has at `at`, on a profile (`'ease'` by default; `'steady'`, `'in'`, `'out'`); several keys chain from the rate reached at that moment.
- **The particles already out live on.** A swell starts at the source and spreads with the particles, a thinning too; their life is what softens it.
- It works within `from` and `until`. An emitter of `rate: 0` sends out nothing until a `rateTo` raises it; without one it is refused as an emitter that never emits. Before the shot (`prewarm`) the emitter runs at the rate of frame 0.
- Bursts and `onContact` are not changed by it.
- The motion review judges the particles it sends out as any; it has no finding of its own. A rate keyed to 0 leaves an area dead once its particles are gone.
- An emitter without a `rateTo` is the data and the bake it was.

### A turn at a speed

`turnTo` by itself goes to an angle, shoots past and settles. With a `profile` the turn has no overshoot and its speed is spread as a move's is, so a wheel can turn at one speed for a long time, start from rest, or come to rest.

```ts
turnTo('dial', { at: 2, to: 180, dur: 1.5, profile: 'ease' }),          // from rest to rest, no overshoot
turnTo('wheel', { at: -1, dur: 15, speed: 50 }),                        // 50 degrees a second, under way when the shot starts
turnTo('wheel', { at: 14, dur: 4, speed: 50, profile: 'out' }),         // on at that speed, and down to rest
```

| Option of `turnTo` | Default | Meaning |
|---|---|---|
| `profile` | none | `'steady'`: one speed from the first frame to the last. `'ease'`: from rest to rest. `'in'`: from rest, and on at speed. `'out'`: in at speed, and down to rest. A turn with a profile has no `overshoot` |
| `ramp` | `0.3` | the share of `dur` an eased end takes, for `'ease'`, `'in'` and `'out'` |
| `speed` | none | instead of `to`: degrees per second on the steady stretch, from wherever the node is; negative turns the other way. The profile is `'steady'` unless another is named |

- Give either `to` or `speed` (or `speeds`, see below). With `to` the angle is absolute, and a turn of many revolutions is a large angle: `to: 3600` is ten turns. `dur` may be as long as the shot.
- **Keys with one `speed` join without a step:** a `'steady'` key, then an `'out'` key with the same speed, is a wheel that spins and slows down. An eased end covers half of what the steady stretch would in its time; the engine works the angle out. Keys of two speeds meet with a step: for a wheel that changes its speed and turns on, key the speed over time (below).
- A key may start before the shot (a negative `at`): the wheel is under way at frame 0.
- The motion review judges a turn like a move: one speed between two rests in view is `mechanical`, also with eased ends when the steady stretch is most of it. A wheel that is already turning when the shot starts, or still turns when it ends, is a flow and is not reported.

### A turn whose speed changes

A `turnTo` with a `speed` keeps one speed on its steady stretch, and two keys of two speeds meet with a step. With `speeds` the speed of the turn is keyed over time, as the speed of a `travel` is: a wheel that slows in two steps and turns on, rollers that turn faster and faster.

```ts
turnTo('wheel', { at: -1, speed: 90, dur: 3 }),                                   // under way when the shot starts
turnTo('wheel', { at: 2, speeds: [[0, 90], [1.5, 40], [4, 12]], dur: 9 }),         // slower, slower again, and on at 12 degrees a second
turnTo('dial', { at: 3, speeds: [[0, 0], [1, 240], [2.5, 0]] }),                   // from rest, up to speed, and back to rest
```

- `speeds` is a list of keys `[seconds, speed]`: seconds after the start of the turn, and degrees per second. The first key is at 0: the speed the turn starts with. At least two keys, in order of time.
- **Between two keys the speed changes smoothly** from one to the other, without a kink; after the last key it stays. Half-way between two keys it is half-way between their speeds.
- **The angle follows from the speeds:** the node turns from wherever it is by what they add up to. `dur` is how long the key lasts; left out, it ends at its last key. It may not end before it.
- A speed may be 0, where the node rests, and negative, where it turns the other way: a key from a speed to 0 slows to rest, a key through 0 swings back.
- `speeds` stands in for `to`, `speed`, `profile`, `ramp` and `overshoot`.
- **Keys join without a step** where the speed is the same on both sides: a `'steady'` key at 90 degrees a second, then `speeds` that start at 90, then a `'steady'` key at the last of them.
- **In step with a travel.** A roller of radius `r` under a belt turns `speed / r` radians a second: give it the keys of the travel with each speed times `180 / (π × r)`, and it turns exactly as far as a thing on the belt rolls.
- The motion review judges it as any turn: a start at speed from rest in view is an `abrupt-start`.

### Size along one axis

`scaleTo` with a number changes the size evenly. With `to: [sx, sy]` it changes the node along its own axes, for good: `sx` times as wide and `sy` times as high as authored, about `pivot`.

```ts
rect({ id: 'bar', at: [0, 420], w: 46, h: 60, fill: 'mid.ocean' }),
// timeline
scaleTo('bar', { at: 2, to: [1, 2.8], pivot: [0, 30] }),            // 2.8 times as high, its lower edge in place: it grows, shoots past and settles
scaleTo('bar', { at: 4.4, to: [1, 2], pivot: [0, 30], dur: 0.5 }),  // down a step: keys chain from what is reached
scaleTo('card', { at: 6, to: [0.04, 1], dur: 0.3, overshoot: 0 }),  // a card turned edge-on
scaleTo('drop', { at: 7, to: [1.25, 0.8], pivot: [0, 40] }),        // it sags: lower and wider, and stays so
```

- `pivot` is the point that stays in place, in the node's own units from its origin: `[0, h / 2]` is the lower edge of a rect, `[-w / 2, 0]` its left end. Left out, it is the origin. `pivot` goes with `to: [sx, sy]` only.
- **The axes are the node's own:** a bar that is turned grows along its own length. Everything in the node (its children, its light, its glow) takes the change with it. Its corners stretch with it too: give a bar that grows far a small corner radius.
- **Keys chain** among themselves, each from the width and height reached at its moment, with the `overshoot` (0.15) and the `dur` (0.6) of `scaleTo`. A key may name another pivot: the picture does not jump, and from then on the new point stays in place.
- It plays on top of the even size, the pops and the bumps of the node, and of its moves and turns. Each factor is 0.01 to 100: a side never passes through nothing.
- A label points at the edge the shape has now, and a link ends there. What else reads the outline of the node keeps its authored proportions: a shape that others are clipped to, a cover, the frame checks.
- For shapes, groups, eyes, strokes and texts; not for a label, and not for a rigid body.
- The motion review judges the change as a change of size: with `overshoot: 0` it starts at full speed and is reported as an `abrupt-start`.

### Size on a profile

`scaleTo` by itself is a thing that grows by itself: it is at its new size after a third of `dur`, shoots past it and settles. A thing that comes nearer, or falls away from the viewer, changes its size as it changes its place. Keyed with a move, the size that settles reads as a thing that inflates and then slides. With a `profile` the change has no overshoot and its speed is spread as a move's is.

```ts
// It comes nearer: its place and its size from rest to rest, together.
moveTo('crate', { at: 2, to: [-120, 160], dur: 1.8, profile: 'ease', arc: 0 }),
scaleTo('crate', { at: 2, to: 3, dur: 1.8, profile: 'ease' }),
// It falls away from a viewer above: slowly at first, then faster, and it is gone when the change ends.
scaleTo('leaf', { at: 5, to: 0.15, dur: 1.4, profile: 'in', ramp: 0.5 }),
fadeTo('leaf', { at: 6, to: 0, dur: 0.4 }),
// A bar that fills at one speed, under way when the shot starts.
scaleTo('bar', { at: -1, to: [1, 4], pivot: [0, 30], dur: 9, profile: 'steady' }),
```

| Option of `scaleTo` | Default | Meaning |
|---|---|---|
| `profile` | none | `'ease'`: from rest to rest. `'in'`: from rest, and on at speed. `'out'`: in at speed, and down to rest. `'steady'`: one speed from the first frame to the last. A change of size with a profile has no `overshoot` |
| `ramp` | `0.3` | the share of `dur` an eased end takes, for `'ease'`, `'in'` and `'out'` (0.02 to 0.5) |

- **The size runs evenly between its two values,** along the profile: half-way through a `'steady'` change from 1 to 3 it is 2. It is at `to` exactly at `at + dur`, and never past it. (Without a profile the size runs as a ratio.)
- **In step with a move.** Give the `scaleTo` the `at`, `dur`, `profile` and `ramp` of the node's `moveTo` or `travel`: at every frame the node has covered the same share of its way and of its change of size. With `arc: 0` every point of the node then goes along a straight line, toward one vanishing point or away from it, which is what coming nearer looks like.
- It cannot follow a move that settles (`'settle'`, the profile of a `moveTo` that names none), a `hop`, or a `travel` with `speeds`: give the move a plain profile.
- **Keys chain** as any `scaleTo`: each starts from the size reached at its moment, and keys with and without a profile mix. Two keys join without a step where their steady stretches change the size as fast: `(to - from) / dur / (1 - ramp / 2)` a second for `'in'` and `'out'`, `(to - from) / dur` for `'steady'`. An `'in'` key and then an `'out'` key is a change with two eased ends of different lengths.
- With `to: [sx, sy]` each side runs evenly on the profile, about `pivot`.
- The change is the `grow` or the `shrink` event that any `scaleTo` is.
- The motion review judges it as any change of size, by the travel of the edge of the node. `'ease'` between two rests is clean, unless a small `ramp` leaves most of the change at one speed. `'steady'`, `'in'` and `'out'` between two rests in view are reported: as `mechanical` where most of the change is at one speed, as an `abrupt-start` or an `abrupt-stop` where a short one starts or stops at its top speed. They are for a thing that enters, leaves, appears or vanishes while it changes; where a stop at speed is the point (it lands), mark it with `intended`.

### An outline that changes

The `points` of a `region` and of a `stroke` are set once; `scaleTo` changes proportions, not form, and a cross-fade of two shapes dissolves one into the other. `reshape` turns one form into another in place: a square softens into the coast of an island, two banks of earth smooth into one long low embankment.

```ts
// A square as eight points, clockwise from its top-left corner, and a coast with as many, from the same place.
const SQUARE: Vec2[] = [[-100, -100], [0, -100], [100, -100], [100, 0], [100, 100], [0, 100], [-100, 100], [-100, 0]];
const COAST: Vec2[] = [[-160, -60], [0, -140], [150, -90], [220, 10], [120, 110], [-20, 70], [-140, 120], [-230, 20]];
region({ id: 'isle', fill: 'dark.indigo', points: SQUARE, smooth: 0 }),
stroke({ id: 'shore', points: SQUARE, closed: true, smooth: 0, color: 'accent.aqua', dash: [0, 16] }),
// timeline
reshape('isle', { at: 2, dur: 2.4, points: COAST, smooth: 1 }),     // every corner runs to its place on the coast, and the edges round off
reshape('shore', { at: 2, dur: 2.4, points: COAST, smooth: 1 }),    // the dotted line on its edge goes with it
```

| Option of `reshape` | Default | Meaning |
|---|---|---|
| `at` | required | seconds: when the change starts |
| `points` | required | the new outline: as many points as the node has. The point at each place in the list runs straight to the point at that place in the new list |
| `dur` | `1.2` | seconds it takes, 0.1 at least |
| `smooth` | as it is | how the points are joined when the key ends: `0` straight edges, `1` a smooth curve. It runs there with the points |
| `profile`, `ramp` | `'ease'`, `0.3` | how the change is spread, as for a move: `'ease'` from rest to rest, `'steady'`, `'in'`, `'out'` |

- **For a `region` and a `stroke`.** Other shapes have no list of points: build the form as a region (a square is four points with `smooth: 0`; give it more points along its sides so that it can become a coast).
- **Point for point.** Give the new outline the same way round as the first and from the same place. A region keeps its points clockwise whichever way they are given, so two outlines given the same way round match; one given the other way round is read backwards.
- **The change lasts, and keys chain:** each starts from the outline reached at its moment, also when the key before it is still under way. To come back, reshape to the first points.
- **A region stays a region all the way.** Its outline may not cross itself and may not turn inside out, at the end or on the way; the shot is refused with the share of the way at which it would. Move the points, or reshape in two steps.
- **One shape, one light, all the way:** the shadow, the rim, the highlight and the glow are those of the outline of each frame. Between two outlines the middle and the size the light works with run evenly from those of the first to those of the second.
- **What reads the outline follows it:** a label points at the edge it has now, a link ends there, what is clipped to it is drawn inside it, a cover hides what it covers now, and a `level` fills the form it has.
- A stroke that is half drawn on stays half drawn: its share is of the line it has. Its dashes and the lights that run along it follow the line.
- It plays on top of the moves, turns, sizes and fades of the node. Children of a region keep their places.
- A `reshape` makes no event. The motion review judges it as a move, on the channel `outline`: the travel of the point that goes farthest. `'steady'` between two rests in view is `mechanical`; while an outline changes, the node counts as life in the frame.

**Two outlines that were not made for each other.** A `reshape` wants as many points in both outlines, from the same place and the same way round. Two outlines that come from elsewhere (the edge of a thing at two moments, a small ring and the ragged ground it grows into) have neither. `matchPoints` gives both, and `reachedAt` says when the outline, on its way, gets to a place, so that what stands there can appear as the edge passes it:

```ts
import { matchPoints, reachedAt } from 'skink3-engine';
// A yard of five corners and the ground it grows into, of eleven: nothing in common but the place.
const YARD: Vec2[] = [[-60, -50], [40, -70], [80, 10], [10, 60], [-70, 30]];
const GROUND: Vec2[] = [[-300, -120], [-120, -230], [60, -180], [240, -240], [330, -60], [260, 80], [320, 200], [90, 170], [-80, 250], [-250, 160], [-340, 20]];
const [yard, ground] = matchPoints(YARD, GROUND, { points: 60 });
const GROW = { at: 2, dur: 4 };
const HUT: Vec2 = [200, 40];
region({ id: 'town', fill: 'mid.mist', points: yard, smooth: 0 }),
rect({ id: 'hut', at: HUT, w: 18, h: 14, fill: 'accent.amber' }),
// timeline
reshape('town', { ...GROW, points: ground }),
popIn('hut', { at: GROW.at + GROW.dur * (reachedAt(yard, ground, HUT) ?? 1) }),   // the hut comes up as the edge of the town passes its place
```

- **`matchPoints(from, to, { points?, closed? })`** returns the two outlines, each as the same number of points a set share of its own length apart. Both are turned clockwise; the first starts at its first point, and the second where the points have the least way to go in all. So neither the place a list starts from nor the way round it is given matters.
  - `points`: how many; unless given, as many as the outline with more has, and 24 at least. 4000 at most, as a flat region takes (600 for a lit one). The points are spread evenly, so a corner of the outline falls between two of them: give a few times the number of its corners, and `smooth: 0` keeps them sharp enough.
  - `closed: false`: for two lines that are not closed (the `points` of an open `stroke`): matched from their first points to their last.
  - It does not promise that a region stays a region on the way. It does for an outline and one round it, or two of a like place and form; where the shot is refused, give more points or reshape in two steps.
- **`reachedAt(from, to, place, { profile?, ramp? })`** returns the share of the `dur` of that `reshape`, 0 to 1, at which the outline first holds `place`: `0` when the first outline holds it already, `undefined` when the last does not.
  - `from` and `to` are the outlines as the `region` and its `reshape` have them, point for point; `profile` and `ramp` are those of the `reshape`, when it has others than the defaults.
  - It takes the outline with straight edges (`smooth: 0`); under a rounded one the edge passes a moment earlier or later.

### A node that follows a function of time

The moves above bring curves of their own. Some motion is nobody's curve but the subject's: the corner of a wire frame that is turned in four dimensions and projected, a body on an orbit that winds inward, a ring that grows as a square root does, the outline of a sheet that curls into a tube. `drive` hands a node to a function that the scene computes.

```ts
// A body on an orbit that winds inward, and behind it a trail: a line through the places it had.
const orbit = (t: number): Vec2 => [(300 - 20 * t) * Math.cos(1.5 * t), (190 - 13 * t) * Math.sin(1.5 * t)];
const tail = (t: number): Vec2[] => [0, 1, 2, 3, 4, 5].map((i) => orbit(t - 0.1 * i));
circle({ id: 'body', at: orbit(0), r: 24, fill: 'accent.aqua' }),
stroke({ id: 'trail', points: tail(0), color: 'accent.aqua', opacity: 0.5 }),
// timeline
drive('body', { dur: 8, by: (t) => ({ at: orbit(t) }) }),
drive('trail', { dur: 8, by: (t) => ({ points: tail(t) }) }),
```

| Option of `drive` | Default | Meaning |
|---|---|---|
| `at` | `0` | seconds: when the key starts |
| `dur` | required | seconds it lasts, one frame at least |
| `by` | | a function of the seconds since the key starts. It returns what the node is at that moment: an object with any of the channels below |
| `samples` | | instead of `by`: the values themselves, per channel a list with one value per sample, evenly spaced over `dur`, two at least. For a track that was computed elsewhere |

| Channel | What it sets | For |
|---|---|---|
| `at` | the place: `[x, y]` in the parent's space, or `[x, y, z]` for a node listed in a perspective layer | placed nodes; not a rigid body |
| `rotation` | degrees, clockwise | placed nodes; not an eye, not a rigid body |
| `scale` | a factor of the authored size, 0 and up | placed nodes and labels; not a rigid body |
| `opacity` | 0..1 | every node but an emitter |
| `depth` | the place in the draw order of the layer (see `layer`) | nodes listed directly in a layer |
| `points` | the outline of a region or the line of a stroke: as many points as the node has | regions and strokes |

- **The shot keeps samples, not the function.** `by` is called once for every frame of the key, when `drive()` runs, and the key holds what it returned. The shot stays plain data, and the same scene gives the same frames. So the function must be pure: no clock and no `Math.random`; the same seconds, the same answer. It returns the same channels every time.
- **`samples` are played back smoothly.** A frame that falls on a sample takes it exactly; a frame between two samples takes a smooth curve through them. With `by`, every frame of the key falls on a sample.
- **Before the key the node is as authored; after it, it stays as the last sample left it.** Two drives of one channel of one node may not overlap in time. A key may start before the shot.
- **A channel is driven or keyed, not both.** A driven place takes no `moveTo`, `hop` or `travel`; a driven rotation no `turnTo`; a driven scale no `scaleTo` (pops and bumps still multiply in); a driven opacity no `fadeTo`. To add such a move, put the node in a group and move the group.
  - Driven points are the exception. A flat outline (a region, a stroke) may have `reshape` and `swap` keys as well. While one of its drives runs, the drive holds it; at every other moment its keys do, as if it had no drive. A key that falls while a drive runs shows once the drive has ended. A mouth that talks between expressions is made so (see [CHARACTERS.md](CHARACTERS.md), "Talk"). Points of the space are driven or keyed, not both.
- **Sticks that stay joined.** Make the corners of a frame groups with nothing in them, drive their places, and join them with `link`s (`bend: 0`, `gap: 0`). Each stick runs from corner to corner at every frame, wherever the corners go, and is as long as they are apart.
- **Driven points.** The node keeps its number of points. A region is the outline of each frame, with the light of that outline, and what reads the outline (a label, a link, a clip, a cover) follows it. A driven outline is not checked for crossing itself: where it does, both lobes are filled, as a sheet looks that turns over. An outline or a line without size is not drawn at that frame.
- **A fading trail** is two or three strokes through the same places, the longer ones fainter; a path drawn ahead is a stroke of its own that does not move.
- A drive makes no event and no sound.
- **The motion review judges a driven node like any other.** The engine knows only the samples: a function that leaps is a `jump`, one that starts or stops at full speed is `abrupt-start` or `abrupt-stop`, and one speed between two rests in view is `mechanical`. Ease the function itself, for example with `u * u * (3 - 2 * u)` of the share of its way. A function that leaves zero with a vertical slope, as a square root does, is a pop: fade the node in over those frames. Driven points are judged on the channel `outline`, by the travel of the point that goes farthest. A driven corner with nothing in it is judged while a link that holds on to it is seen, and a stick between driven corners counts as life in the frame.
- One key holds 6 million numbers at most: 100 driven points for 500 seconds.

`examples/drive/scene.ts` shows a sheet that curls, an orbit with its trail and a ring whose size follows a square root.

### Opacity

Every shape, group, eye, label, link and emitter has an `opacity` (default 1) that `fadeTo` animates. How it combines:

- **A faded node fades as one picture.** The node and everything in it (its automatic light, its children, their children) are drawn first and then faded together, so parts that overlap inside it do not show through each other: a half-faded creature does not reveal its body through its eyes.
- **Opacity multiplies down the tree.** A child at 0.5 inside a parent at 0.5 ends up at 0.25. A child cannot be more visible than its parent.
- **Glow fades too.** The halo of a glowing shape and the lift of the background behind it are scaled by the shape's opacity down the tree.
- **A link takes the fainter of its two nodes**, times its own opacity.
- At opacity 0 a node and its whole subtree are not drawn.
- Particles are not children of anything and do not fade with a node. An emitter has an `opacity` of its own that `fadeTo` keys, and its particles fade as one picture (see Particles that fade); or stop it (`until`, a `rateTo` to 0).
- Opacity is only a look. A faded rigid body still collides, and a faded label's string still has to fit.

A translucent shape is simply a shape with `opacity` below 1, for example a soft field under a diagram: `circle({ id: 'field', r: 150, fill: 'mid.violet', lit: false, opacity: 0.2 })`.

### A colour key

`fillTo` changes what colour a shape is: a lamp that comes on, a light that turns from one meaning to another, a thing that warms up. The fill eases from the colour it has at `at` to another colour of the palette, and stays there.

```ts
circle({ id: 'lamp', r: 40, fill: 'dark.indigo', glow: 0.6 }),
// timeline
fillTo('lamp', { at: 2, to: 'accent.amber' }),                  // 0.6 s, eased
fillTo('lamp', { at: 5, to: 'accent.coral', dur: 1.2, profile: 'steady' }),
```

- `to` is a reference to the palette, as every colour of a scene is; a raw colour is refused, and so is a colour the palette does not have.
- It blends round the colour wheel, as a background key does: amber to coral passes through the warm hues, not through grey.
- `profile` is `'ease'` (default), `'in'`, `'out'` or `'steady'`, with a `ramp` as a move has; `'settle'` is refused. `dur` is 0.05 to 600 s.
- **Keys chain:** each starts from the colour the fill has at its moment, also when the one before is still under way.
- Everything drawn from the fill follows it: the shadow crescent, the rim, the highlight, the halo of its glow and the lift of the background. A shape keyed to a colour is drawn exactly as a shape made in that colour.
- It targets a shape. A group and a text have no fill of their own and are refused; a stroke and a link have a colour, which `colorTo` keys.
- The contrast review judges the shape by the fill it has at each frame. The motion review flags a fill that pops: one that changes a channel by a third of its range in one frame (see Motion review). A changing fill is life in the frame. A colour key makes no sound.
- **Gradients.** `to` may be a gradient (`linear()`, `radial()`; see Gradients): every stop eases to its new colour and opacity, round the colour wheel, and the geometry eases too. A gradient runs only to one of its own kind and number of stops; one given by `from` and `to` only to one given so, a radial one with `center` or `r` only to one that gives them too, and a key that gives no geometry keeps the one there is. A plain fill keyed to a gradient starts as that gradient in its one colour; a gradient keyed to a plain colour runs to that colour at every stop. `colorTo` takes them on a stroke alike; a link and a layer of a globe take colours only.

#### The colour of a line

`colorTo` is the colour key of a line, a `stroke` or a `link`: it changes the `color` it was made with, as `fillTo` changes the fill of a shape. A broad run of light that is stopped dims in its own colour; a wire warms up.

```ts
stroke({ id: 'run', points: [[-860, 380], [-200, 220], [100, 200]], color: 'accent.azure', width: 70, glow: 0.6 }),
link({ id: 'wire', from: 'lampA', to: 'lampB', color: 'dark.navy', width: 12 }),
// timeline
colorTo('run', { at: 4.2, to: 'dark.still', dur: 0.8 }),     // it dims where it stands
colorTo('wire', { at: 2, to: 'accent.amber', dur: 1.2 }),
```

- Its options are those of `fillTo`: `to` a colour of the palette, `dur` (0.6), `profile` (`'ease'`), `ramp` (0.3). It blends round the colour wheel, and keys chain from the colour reached.
- Everything drawn from the colour of the line follows it: the line, as far as it is drawn, with its dashes; its glow; the side of a wall (`rise`) that has no `side` of its own, and its openings when they have no colour of their own; and the lights of `pulse` that have no colour of their own (a stroke without `pulseColor`, a link whose `pulseColor` is its `color`). A line keyed to a colour is drawn exactly as a line made in that colour. A `pulseColor` of another colour stays as it is.
- It goes with every other key of a line: `drawOn`, `widthTo`, `solidTo`, `reshape`, `pulse`, `fadeTo`.
- It targets a stroke or a link; a shape is refused with a pointer to `fillTo`, and `fillTo` on a line with a pointer to `colorTo`.
- The contrast review judges a stroke by the colour it has at each frame. The motion review judges it on the channel `fill`, as a fill: a change of a third of the range of a channel in one frame is a `jump`, on a stroke or a link that is seen. A changing colour is life in the frame. It makes no sound.

### An instant change: `swap`, `show`, `hide`

A drawing of a character changes at once, on a frame, as an animator's does: a mouth from one shape to the next as it talks, eyes shut and open, a face that turns, a prop that is there and then gone. `swap` changes a node's fill or outline at once, `show` and `hide` its visibility. Each takes its value on the first frame at or after `at`, at any frame of the shot, and keeps it.

```ts
region({ id: 'mouth', points: closed, fill: 'deep.night' }),
// timeline
swap('mouth', { at: 1.37, points: open }),                         // the outline, point for point
swap('mouth', { at: 1.52, points: closed, fill: 'accent.coral' }), // the outline and the fill on one frame
hide('frown', { at: 2 }), show('smile', { at: 2 }),                 // one drawing for another
show('ghost', { at: 3, to: 0.5 }),                                  // to a given opacity
```

- `swap` takes `fill`, `points` or both. `fill` is a colour of the palette: a shape's fill, a stroke's or a link's colour (what `fillTo` and `colorTo` key). `points` is the new outline of a region or a stroke, as many points as it has, with `smooth` if it changes too (what `reshape` keys). `show` takes `to`, the opacity (1), and `hide` nothing more; they target a shape, a group, an eye, a stroke, a text, a label or a link.
- **Keys chain** with the keys of their channel: a `fadeTo` after a `hide` starts from 0, a `fillTo` after a `swap` from the swapped colour, a `reshape` after it from the swapped outline.
- **The motion review takes it as intended.** The step a swap makes on its frame, of the opacity, the fill or the outline it changes, is no `jump`, `abrupt-start` or `abrupt-stop`; `skink3 motion` lists the instant changes ("instant changes (swap, show, hide): 3, taken as intended, not as jumps: mouth outline at frame 83, ..."). The same step made any other way (a `drive`, a short `fadeTo`) is still a `jump`, and so is a step of another channel on the same frame. A node shown in the middle of its move (one of two drawings shown in turn) is judged with the steps it took unseen, as if it had been seen all along; those steps are never judged themselves.
- It makes no sound and takes no `sound`: place one with `sfx`. A shot without one is the data and the picture it was.

### `stagger(ids, { at, each, order? }, make)`

The same intent for a group, each a little later than the one before:

```ts
...stagger(['n0', 'n1', 'n2'], { at: 1, each: 0.1 }, (id, at) => popIn(id, { at })),
...stagger(nodeIds, { at: 6.5, each: 0.1 }, (id, at, i) => moveTo(id, { at, to: places[i] })),
```

`order` is `'forward'` (default), `'reverse'`, `'center-out'` or `'edges-in'`. `make` may return one key or an array of keys.

## A perspective layer

A layer is flat: its nodes lie in one plane, and the camera of the shot slides and zooms that plane. The option `perspective` gives a layer a space of three dimensions, and a camera of its own that looks into it: a ground seen at an angle, a camera that rises over it or moves in, things that pass in front of each other.

```ts
layer({
  id: 'room', depth: 0,
  perspective: { aim: [0, 120, 0], distance: 2000, tilt: 20 },
  nodes: [
    // A ground with a map on it, lying in the space: everything in the group is drawn in its plane.
    group({ id: 'floor', at: [0, 260, 0], plane: 'floor', depth: 4000, children: [
      rect({ id: 'ground', w: 1500, h: 1100, fill: 'deep.ink', lit: false }),
      region({ id: 'island', points: ISLAND, fill: 'mid.jade', lit: false }),
    ] }),
    // An ordinary node at a place of the space: it stands upright on the island and faces the camera.
    circle({ id: 'post', at: [-360, 200, 110], r: 60, fill: 'accent.coral' }),
  ],
}),
// timeline: the camera rises and goes round, then moves in
perspectiveTo('room', { at: 1, dur: 5, tilt: 50, turn: 25 }),
perspectiveTo('room', { at: 7, dur: 3, distance: 1300 }),
```

**The space.** x runs to the right and y down, as on the stage, and z away from the viewer, in stage units. A place in it is `[x, y, z]`; a place of two numbers has z 0.

**The camera of the layer** is the option `perspective`: `true`, or an object with any of these.

| Option | Default | Meaning |
|---|---|---|
| `aim` | `[0, 0, 0]` | the point of the space the camera looks at. It is drawn at the origin of the layer |
| `distance` | `1600` | how far the camera stands from that point |
| `tilt` | `0` | degrees it looks down by: 0 level, 90 straight down on the ground; negative from below |
| `turn` | `0` | degrees it has gone round the point, to the left: at 90 it stands on the left, and what was at the back is on the left of the picture |
| `lens` | the `distance` | the zoom of the picture: a thing is drawn `lens / d` times its size, where `d` is how far it is in front of the camera. With the default, what stands at `aim` has its own size |
| `focus` | none | a focus by distance, `{ far?, near?, at? }`: what lies at the focus is sharp, a thing behind it or in front of it softer the farther off (see Focus by distance) |

With `perspective: true` a node at z 0 is drawn exactly where a flat layer draws it; a node twice as far from the camera is half as large and half as far from the middle. The camera of the shot (its drift, its path, `cameraTo`, `zoomTo`) moves the picture of the layer as it moves any layer, by the layer's `depth`.

**`perspectiveTo(layerId, { at, dur?, aim?, distance?, tilt?, turn?, lens?, profile?, ramp? })`** moves the camera of the layer at a moment. Give at least one of `aim`, `distance`, `tilt`, `turn`, `lens`; what is left out stays. `dur` is 1.6 s unless given (0.05 at least, or 0 on the frame of a cut), `profile` is `'ease'` (also `'steady'`, `'in'`, `'out'`, with `ramp` 0.3). Keys chain: each takes over from where the camera is at its moment, also when the key before it is still under way.

- `tilt` and `turn` change the angle on the scene in one move: from a level view to a look straight down, or round a thing while its near parts slide across its far ones.
- `distance` is a dolly: the camera moves in or out, and what is near grows faster than what is far. `lens` is a zoom: everything grows alike. Both run as ratios: a move from 1600 to 400 passes 800 half-way.
- `aim` slides the view through the space.

**What stands in the space.** Only the nodes listed directly in the layer's `nodes` have a place in the space. Everything inside them is flat, in the plane of its parent.

| A node listed in the layer | What it is in the space |
|---|---|
| a shape, a group, an eye, a stroke, a text | a flat picture that stands at its place, `at: [x, y, z]`, and faces the camera, at the size its distance gives it. Its children go with it |
| a group with `plane` | a plane of the space through its place: everything in it is drawn in that plane, in perspective |
| a region or a stroke whose `points` are `[x, y, z]` | an outline or a line through those points of the space, measured from its place and seen through the camera at every frame |
| a link | a line between the pictures of its two nodes |
| a label, an emitter | flat, as in any layer: their places are places of the picture. They are drawn over everything else |

`moveTo` takes a place of three numbers for such a node (`to: [x, y, z]`; the third rides the move). With two numbers the node keeps its z, as it does under `hop` and `travel`. `drive` sets a place of three numbers in the same way.

**A group that lies in a plane.** `plane` names the plane:

| `plane` | The plane | Its front |
|---|---|---|
| `'floor'` | level. Its x runs to the right, its y toward the viewer: a map drawn in it has its top at the back | its top |
| `'wall'` | upright, across the view. Its x runs to the right, its y down | the side toward the viewer |
| `'side'` | upright, along the view. Its x runs away from the viewer, its y down | the side toward the right |
| `{ x, y }` | any: two directions of the space, at right angles, along which its x and its y run | the side from which x and y read as on the stage |

- Everything in the group is authored flat, in the units of the plane, and drawn through the picture the camera has of that plane: shapes with their light, strokes, texts, clipping and levels.
- The place of the group is the place of the plane in the space, and its moves move the plane. Its `rotation` and `scale` act in the plane.
- Seen from behind, a plane is drawn mirrored, as a pane of glass is; `back: false` leaves it out then. A plane the camera looks along has no picture. A plane is drawn while its place is in front of the camera. What of it lies behind the camera is cut off where the plane passes the camera, alike for its fill, its shapes, its strokes with their dashes and pulses, its links, eyes and texts: nothing of it comes back over the horizon. So a camera may start low over a wide floor, with things on it in front of the eye and behind it, and rise to look straight down: each thing comes into the picture as it passes in front of the camera. What lies wholly in front is drawn as it always was. When the camera of the shot pushes in or moves so far that the whole frame lies beyond the horizon of a plane, nothing of it can be seen and it is left out; what the layer draws before and after it is drawn as ever, at any zoom.
- A group in a plane takes no `follow`, `upright` or `clipTo`, and a node is clipped only to a shape of its own plane.
- What reads a place (a label's tail, a link's end, an eye that looks) gets the place of a node in a plane where it is drawn.

**A hinge.** `turnTo` with `about: 'x'` or `'y'` turns such a group about its own x or y axis, out of its plane: a card that falls flat, the faces of a box that fold down, a shape that is lifted off the ground and turned over. The hinge runs through the place of the group, so put its `at` on the hinge and its children beside it.

```ts
group({ id: 'card', at: [400, 260, 300], plane: 'wall', children: [rect({ id: 'face', at: [0, -170], w: 300, h: 340, fill: 'mid.rose' })] }),
turnTo('card', { at: 5, to: 90, about: 'x', dur: 1.6, profile: 'ease' }),    // it falls back on its bottom edge and lies face up
```

- `to` is degrees from the plane as authored. A positive turn about x lifts the edge at its +y toward its front; a positive turn about y lifts the edge at its +x.
- `speed`, `speeds`, `dur`, `profile` and `overshoot` are those of any turn. Turns about x, turns about y and turns in the plane are three chains of their own.

**Depth haze: `fog`.** `fog: { color, near, far, amount?, fade? }` on a group with `plane` turns what the group draws toward `color` (a palette colour) with its distance from the camera, measured along the camera's line of sight in units of the layer: not at all nearer than `near`, more and more up to `far` along a smooth curve, and `amount` of the way (0..1, default 1) at `far` and beyond. The far land of a tilted map fades into the air, its near land stays clear, and the fog moves with the camera. The plane is drawn into a picture of its own and the haze laid over it, so it tints the plane's fill, its shapes, its bodies and their shadows alike, and fades the glow on it. Left out, a plane is drawn as it always was.

- **`fade: { near, far }`: the plane fades out with distance.** Drawn whole up to `near`, it fades out to nothing at `far` along the same curve, so what lies behind it (the background of the shot, a sky) shows through. A map that ends at the edge of its data no longer ends in a straight line across the picture: put `far` a little short of the distance of that edge, and the far land melts into the sky. Left out, the plane ends where its things end.

**A ground: `ground`.** A group with `plane` may name a relief among its own children as the ground of the plane: `ground: 'hills'`. The relief is then drawn raised: its hills stand up as the camera sees them, at its own `vertical`, a near hill hiding the slope behind it. And everything the group lists after it stands on the ground: a ship, a tree, a house, a body with a `rise` at the height of the ground under its place; a travel rides up and over the hills; a region (a lake, a field) and a stroke (a road, a river, a wall's line) follow the ground point by point, cut into pieces about a cell of the grid long. What the group lists before the relief lies flat, under it.

```ts
group({ id: 'map', plane: 'floor', ground: 'hills', fog: { color: 'light.haze', near: 2000, far: 5000, amount: 0.8, fade: { near: 4600, far: 5200 } }, children: [
  rect({ id: 'sea', w: 6000, h: 4000, fill: 'mid.ocean', lit: false }),            // flat, under the ground
  relief({ id: 'hills', w: 6000, h: 4000, heights: DEM, vertical: 1.5, dark: 'deep.ink', bright: 'light.cream', tints: TINTS, feather: 300 }),
  ...logRoad({ id: 'road', path: ROAD, width: 40, step: 10, bed: 'dark.earth', log: ['mid.wood', 'light.wood'], round: true, share: 0.9, jitter: 0.5, rails: false }),
  houses({ id: 'town', within: TOWN, step: 24, seed: 2, roofs: ['accent.roof'], side: 'light.wall', rise: 8, roof: { kind: 'mixed', pitch: 0.45 } }),
  group({ id: 'ships', sort: 'depth', children: SHIPS }),                          // each travels the flat ROAD and rides the hills
] }),
```

- **A height, once.** The height of the ground is the relief's own, at its `vertical`: the hills are drawn, and things stand, at the same exaggeration. A path with heights adds its heights to the ground's; give a travel the flat path, and it rides the ground.
- **A finer relief over a coarser one:** `ground: ['hills', 'city']`, the finer listed after the coarser in the group. Each is drawn raised by its own heights; where the finer lies, things stand on it, blended into the coarser over its `feather`. Blend the finer grid's heights into the coarser one's toward its edges (a map library's `blendGrid`), so the two meet in height as well as in shade.
- **What it does not do.** The ground hides the plane behind its hills, but not the things that stand on it: a ship behind a hill is drawn over the hill. A body stands on the ground at its place and does not lean with the slope; a body larger than a cell of the grid sits level on it. The shadows of a group's bodies lie level at the foot of each body unless its `cast` says `ground: true` (see Bodies in a group). A stroke with heights of its own (a path with heights) keeps them and is not laid on the ground. Nothing but a relief listed directly in the group can be its ground, and only a group with `plane` takes one.
- **Its cost.** Each pixel of a raised relief walks a ray from the camera down to the ground: a field over the whole frame costs about 0.1 s more a frame at 1080p than a flat one. Left out, a plane is drawn as it always was.

**Focus by distance: `focus`.** A street, a row or a wall that runs deep into the picture is sharp near the focus and soft toward its far end; a thing that comes down the street toward the camera sharpens as it comes to the focus, and softens again as it passes nearer.

```ts
layer({ id: 'street', depth: 0, perspective: { aim: [0, 60, 1400], distance: 1400, tilt: 6, focus: { far: 4, near: 30 } }, nodes: [road, wall, ...posts, ...carts] }),
```

The depth of a thing is its distance from the camera, along the line of sight, over the distance of the focus, less 1, as the depth of a layer is: 1 for a thing twice as far as the focus, 3 for one four times as far, -0.5 for one halfway to the camera. It is blurred by `far` units of the layer per unit of depth behind the focus, and by `near` per unit in front of it, as the camera's `focus` blurs a layer by its depth.

| Option | Default | Meaning |
|---|---|---|
| `far` | `0` | blur per unit of depth behind the focus, 0..100 |
| `near` | `0` | blur per unit of depth in front of it, 0..400 |
| `at` | the camera's distance | how far from the camera the focus lies. Left out: the camera's distance from its aim at each frame, so what the camera looks at stays sharp as `perspectiveTo` moves it in or out |

Give `far` or `near` above 0; a focus that blurs nothing is refused.

- **What is blurred:** each node listed in the layer, by the distance of its place, and each child of a group that lies in a plane, by the distance of its place on the plane. Each is one picture: the parts of a group go soft together. The plane itself is not one picture, so a floor's dashes, a wall's panels and the bodies that stand on a ground are blurred each by its own distance.
- **At every frame:** a thing that travels in the space, or a camera that moves, changes the blur with the distance.
- **A thing long in depth** (a road, a wall) is blurred alike all along, by its place. Build it of pieces along its length (stretches, panels, dashes) and each is blurred by its own distance.
- **Its own blur adds:** a node's own `soft` and the focus's blur add as two blurs one after the other do. The layer's `blur` (and `blurTo`) still blurs all of the layer on top.
- **Its cost:** each blurred node is drawn into a picture of its own and blurred. A street of some sixty blurred nodes draws several times slower than the same street sharp.
- **The motion review** has nothing to add: the blur follows the motion of the nodes and of the layer's camera, which it already judges.
- The focus is not keyed: it stays at `at`, or at the camera's distance. A pull of focus over the whole layer is `blurTo`.

**Bodies taller than the camera is high: `tall`.** A body in a plane (a shape with a `rise`) is held under the camera: it is drawn at most 0.9 of the camera's height over the plane, its roof included, so a tower on a map seen from low down is cut short. `tall: true` on the group with `plane` draws such a body whole: the part of it above the camera's height is seen from below, the underside of its roof where it shows, and what would come round behind the camera is left out. Its shadow is that of the body as high as it is held. Bodies placed on the top of a tall body, and strokes with a rise, are still held. Without `tall` a body is drawn as it always was.

**A shape that stands up: `stands`.** `stands: true` on a shape in a plane stands it up from the plane, flat, as a sail, a flag or a sign does. Its own x runs along the plane, turned with its `rotation`; its own y runs straight up, so the points with a negative y stand over its place: `polygon({ id: 'sail', points: [[-30, 0], [40, 0], [-10, -90]], stands: true, ... })` is a lateen sail on a hull. Seen from the side it shows its whole shape; turned toward the camera it narrows to an edge. It is not a body and takes no `rise`. Outside a plane it is drawn as any shape.

**A region and a stroke through points of the space.** Give `points` of three numbers: a ramp, the face of a box, a path that climbs. The points of a region run clockwise as its front is seen; `back: false` leaves it out when it is seen from behind. Such a node takes no `level`, no `idle` and no `reshape`; `drive` moves its points (`points: [[x, y, z], ...]`). The whole of a stroke is as wide as a flat stroke at the distance of its middle.

**What is drawn over what.** The nodes listed in the layer are drawn farthest first, by the distance of each one's place from the camera, whatever the order of the list; what is equally far keeps the order of the list. A node is ordered as a whole, by its place, and nodes that pass through each other are not cut. So give a ground that lies under everything a large `depth` (it is added to the distance), and drive the `depth` of a thing where its place alone orders it wrongly. A link is as far as the middle between its two nodes.

**The motion review** judges the camera of the layer as it judges the camera of the shot, under the subject `(perspective:<layer id>)`: a move without an ease at one end is `abrupt-start` or `abrupt-stop`, on the channel `position` (its slide), `rotation` (its tilt and its turn) or `scale` (its dolly and its zoom). Name it in `intended` by that subject. The nodes are judged on what they do in the space, not on what the camera does with their picture: a set that only the camera moves is still a hold of the frame (`dead-area`), and a thing that turns on a hinge or follows a drive is life.

**What it does not do.**

- The light of a shape is the light of the shot, in the picture of the node; in a plane it is flattened with the plane. There is no light of the space. Only the bodies of a group with `cast` throw shadows, and only on their plane (see Bodies in a group: shadows, depth order, detail); draw any other shadow as links or as a region on the ground and drive it. A shape or a stroke in a plane may stand up from it with `rise`, as the top of a body, with a roof and openings if it is given them (see A height: bodies that stand on the ground).
- Nothing but a plane is cut at the camera. A node whose place, or one of whose points of the space, is nearer than 2 % of the lens in front of the camera, or behind it, is not drawn at that frame.
- Rigid bodies are refused in a perspective layer: the physics bake is flat. Springs (`follow`, `sway`) work on the picture, so a move of the layer's camera sets them swinging.
- The focus by distance blurs a thing as a whole, by its place, never a plane point by point. Without `focus`, the `blur` of the layer applies to all of it, and one node or one group, also in a plane, is blurred by its own `soft`. A plane fades by distance with `fog`.

`examples/space/scene.ts` shows a floor with a map, a wire cube of driven corners with its shadow, a moon that passes in front of a globe and behind it, a card on a hinge, a ramp, and a camera that rises, goes round and moves in.

### A painted set in depth: plates on planes, camera moves and standees

A set painted as a few flat pictures, each at its own depth, under a camera that moves in the space: it dollies in, goes round the character, rises. What is near slides past what is far, and the character is not glued to the painting. Each picture is one plane of the set: a far backdrop of the sky and the land, cards of the middle (trees, buildings, a fence), props, a ground that lies flat, and things in front of the character that the focus blurs.

```ts
const SET = { aim: [0, 150, 0], distance: 1600, tilt: 6, focus: { far: 3, near: 30 } };
const moves = perspectiveMoves('set', SET, [dolly({ at: 0, to: 1250 }), orbit({ at: 3, by: 15 }), crane({ at: 6, dur: 2, by: 140 })]);
const probe = shot({ ...SPEC, layers: [layer({ id: 'set', perspective: SET, nodes: [] })], timeline: [...moves.keys] });
const back = planeFit(probe, { layer: 'set', place: [0, 0, 6000] });
const hero = standee({ id: 'hero', at: [0, 300, 0], front: heroFront.node, right: heroSide.node, camera: moves, shadow: { color: 'deep.shade', r: 70 } });
layer({ id: 'set', depth: 0, perspective: SET, nodes: [
  group({ id: 'back', at: [0, 0, 6000], plane: 'wall', children: [image({ id: 'sky', src: SKY, ...back })] }),
  group({ id: 'fence', at: [0, 300, 700], plane: 'wall', children: [image({ id: 'rails', src: FENCE, w: 4200, h: 700, at: [0, -350] })] }),
  hero.ground, hero.node,
  image({ id: 'grass', src: GRASS, w: 1400, h: 500, at: [500, 300 - 250, -500] }),
] }),
// timeline: ...moves.keys, ...hero.keys
```

- **A plate in a perspective layer.** `image()` listed directly in the layer stands at its `at` `[x, y, z]` facing the camera, as any node does, sized by its distance and blurred by the focus. In a group with `plane` it lies in that plane and is drawn through its map, foreshortened, as the plane's other children are: a backdrop on a `wall`, a ground on the `floor`. Its `mask` there is points of its own; a mask by a region of the layer is refused. A picture on a keyed matte (a prop, a fence, trees) is a card whose clear pixels show what lies behind.
- **A rect that covers a move: `planeFit(shot, { layer, place, plane?, from?, to?, margin?, bounds? })`** gives `{ at, w, h }` in the units of the plane, from `place`: the rect of the plane through `place` (`'wall'` unless given; `'floor'`, `'side'` or `{ x, y }`, as a group's `plane`) that the camera of the layer and the camera of the shot see at any frame from `from` to `to` seconds (the whole shot unless given), grown by `margin` (`PLANE_FIT_DEFAULTS`: 0.04). `image({ id, src, ...planeFit(...) })` in `group({ at: place, plane })` shows no edge on any frame of the move. A plane the camera sees to its horizon (a ground) needs `bounds: [x0, y0, x1, y1]`, the part of the plane the rect stays in, where another plate takes over (what is seen past them does not widen the rect); without them it is refused, and so is a flat layer. A picture keeps its proportions and covers its rect: give a card on a matte the proportions of its picture and the size that covers the fit.
- **Where it is drawn: `planeCorners(shot, { layer, at, place, plane?, rect })`** (in the tools) gives the four corners of such a rect at a moment, in units of the frame: the corner at the least x and y of the plane first, then along x, the far one and along y. A picture painted on the frame of that moment is laid back on the plane by these four points.
- **The moves of the camera: `perspectiveMoves(layerId, start, moves)`** returns `{ keys, at(t), end }`: the keys of `perspectiveTo` that make the moves, the camera of the layer at a moment as the engine draws it, and when the last move ends. `start` is the layer's `perspective`. The moves (`CAMERA_MOVE_DEFAULTS`: 3 s, eased, a ramp of 0.3, slow enough for a setup of 2.5 to 4 s):
  - `dolly({ at, dur?, by?, to?, profile?, ramp? })`: toward the aim by `by` units (negative backs away) or to a distance `to`; the lens stays, so what is near grows faster than what is far. Neither given: a push in by 15 % of the distance.
  - `orbit({ at, by, dur?, around?, profile?, ramp? })`: round the vertical through `around` (the aim at its start unless given) by `by` degrees, to the left as the viewer sees it (as `turn`), still looking where it looked. About 10 to 20 degrees reads as a move round the character without showing the edges of the cards.
  - `crane({ at, by, dur?, keep?, profile?, ramp? })`: up by `by` units (negative: down). With `keep` (true) it keeps its aim and looks down more as it rises; `keep: false` raises the aim with it.
  - `truck({ at, by, dur?, profile?, ramp? })`: to the camera's right by `by` units, its aim with it.

  A move alone that one key makes exactly (a dolly, a truck, an orbit round the aim, a crane with `keep: false`) is that one key; moves that overlap, an orbit round another point and a crane that keeps its aim are made of keys four frames long along the way. Each move starts from the camera the moves before it leave; moves that overlap add up. The layer's other keys of `perspectiveTo` are not counted.
- **A character in the space: `standee({ id, at, front, right?, left?, frontRight?, frontLeft?, quarter?, side?, camera, shadow?, turn? })`** returns `{ node, ground, keys }`. `node` is a card at `at` `[x, y, z]` that faces the camera, holding the views in groups `<id>.front`, `<id>.front-right`, `<id>.right`, `<id>.front-left` and `<id>.left`; each view is drawn with its feet at `[0, 0]`, so the feet stay on the ground at `at` at every frame, whatever the camera does. As the camera goes round it (`camera`: what `perspectiveMoves` gives), its angle on the ground from straight in front (from -z) decides the view, a ladder on each side: going round to the left, past `quarter` degrees (`STANDEE_DEFAULTS`: 10) `frontRight` (the character turned three quarters to the right of the screen), past `side` `right` (turned to the right of the screen); going round to the right, `frontLeft` and `left`. `side` is 35 on a side with three quarters and 15 on one without (it must be at least 2 past `quarter`); a camera that comes back shows the view before a degree short of the angle. A swap is a cartoon turn (`turn`, `STANDEE_DEFAULTS.turn`): over `frames` frames (7; 6 to 30, whole) the card squashes in x about its feet, faster and faster, to `narrow` of its width (0.3) in two fifths of them (at least three), the drawing is swapped at the narrowest, and it springs back with `overshoot` (0.12) over the rest (fewer than four frames to spring back end at speed: the motion review calls it an abrupt stop); swaps whose turns would overlap make one turn, narrow before the first and back after the last; `turn: false` swaps on a bare frame. `keys` are those swaps (`show` and `hide`) and the turns (`scaleTo` of the card with `to: [sx, sy]`), made by themselves wherever the camera's move crosses the angle. `ground` is a soft disc of `shadow.color`, `shadow.r` units across its half (`opacity` 0.45, `soft` 14), lying in the floor plane at `at`, drawn just before the card; `null` without `shadow`. Nothing of the character is changed: a figure's or a person's keys act on it as before.
- **What is drawn over what.** Cards are ordered by the distance of their places, plus their `depth`. The place of a wide card is its middle, and as the camera goes round, the middle of a wide card behind can come nearer to it than the middle of a narrower one in front (a long fence and a prop before it, a ground and the fence at its edge). So give each plane of a set a `depth` step far larger than the set, far to near (60000 the backdrop, 50000 the trees, 40000 the ground, 30000 the fence, 20000 the props, -20000 what is in front), and leave the characters at 0: their order then holds at every frame.
- **The review of its plates.** The motion review follows a plate in a plane through the map of its plane at each frame: `plate-edge` where the frame shows past the edge of its picture, `plate-upsample` where a pixel of its picture is drawn over more than 1.5 pixels of the frame (where the plane is nearest). An edge of a picture that is clear there (alpha under 16 within two pixels) shows nothing behind it and is not reported, in a flat layer too. The far edge of a ground that a backdrop hides is marked with `intended`.

## A globe

`globe({ id, r, fill, view?, spin?, layers?, light?, lights?, air?, shade?, at?, depth?, rotation?, scale?, opacity?, children?, sound? })` draws a round body seen from far away: the Earth, the Moon, any planet whose surface is given as outlines. It is a shape (a disc of radius `r`, filled with `fill`, the sea or the bare ground) with the outlines of its surface on the side that faces the viewer, turned so that the place `view` ([lon, lat] in degrees) faces the viewer at the start and turning east about its axis at `spin`. The outlines come from real data: skink3-geo's `globe.mjs` writes a body's polygons in degrees (the land, lakes and ice of the Earth from Natural Earth, the maria of the Moon from the LROC Global Mare Boundaries), and a scene passes their rings to `layers`. The engine holds no outlines and no colours of its own.

```ts
const EARTH = JSON.parse(readFileSync(new URL('./earth.json', import.meta.url), 'utf8'));
globe({ id: 'earth', at: [-360, 40], r: 400, fill: 'dark.navy', view: [0, 22], spin: [[0, 0], [2, 5]],
  layers: [{ rings: EARTH.land, fill: 'mid.jade' }, { rings: EARTH.ice, fill: 'light.snow' },
    { rings: CLOUDS, fill: 'light.snow', opacity: 0.55, drift: 1.5, soft: 0.012 }],
  light: { from: -150, lit: 0.62, night: 'deep.ink' },
  lights: { points: EARTH.towns, color: 'light.cream' },              // [lon, lat] or [lon, lat, weight]
  air: { color: 'mid.ocean' },
  children: [
    stroke({ id: 'belt', points: COIL, color: 'accent.amber', width: 5, drawn: 0 }),   // a line on the surface
    circle({ id: 'port', at: [-9.1, 38.7], r: 10, fill: 'accent.coral' }),              // a thing at a place
    group({ id: 'craft', at: [-40, 50, 10], children: [...] }),                         // 10 units over the surface
  ] }),
// in the timeline:
drawOn('belt', { at: 1, dur: 7 }),
travel('craft', { at: 0.5, path: ROUND, orient: true, speeds: [[0, 1], [1.5, 40], [8, 40], [9.2, 1]] }),
```

- **The view.** `view: [lon, lat]` is the place in the middle of the disc at the start; `[0, 90]` looks down on the north pole, `[0, -90]` on the south one. The view is orthographic: the disc shows one half of the body, the edge (the limb) is where the surface turns away.
- **The turn.** `spin` is in degrees per second, east (as the Earth turns: what faces the viewer moves from left to right as the viewer sees it, counter-clockwise round the north pole seen from above it); a negative spin turns west. Keys `[[seconds, degrees per second], ...]` (at least two, the first at 0, in order) change it smoothly, as the `speeds` of a travel do: `[[0, 0], [2, 5]]` starts at rest and turns 5 degrees a second after 2 s. At most 360 degrees a second. The globe's `rotation` turns the whole disc, light and all, in the frame, as for any node; `spin` turns its surface under the light.
- **Layers.** Each `{ rings, fill, opacity?, drift?, soft? }` is painted in order over the disc: `rings` is a list of outlines, each a list of `[lon, lat]`, outer rings counter-clockwise seen from outside and holes clockwise (as skink3-geo writes them), filled non-zero, so a hole in a ring is open and two clouds that overlap make one. An edge is followed along the sphere (a ring may cross the 180th meridian or go round a pole). `drift` turns a layer east over the body, in degrees per second, on top of the spin (clouds that drift); `soft` blurs its edges by that share of the radius (0..0.2). An opaque layer gets a hairline of its own colour along its edges, which closes the seams where polygons that were thinned apart meet.
- **Keys on a layer.** A layer with an `id` (unique in the shot, as a node's) takes `fadeTo` and `fillTo` as a shape does: one band of the surface brightens on a word and dims again, while the globe holds or turns. Keys chain; nothing else (a move, a turn, a size) is keyed on a layer. A layer faded below 0.9 loses, gradually, the hairline of its own colour that closes the seams between its polygons. The motion review judges a keyed layer's opacity and fill for a jump as a shape's, while its globe is seen and some of the layer faces the viewer, and counts its change as life where the globe is. A globe whose layers have no keys is drawn as it was.

```ts
globe({ id: 'planet', r: 380, fill: 'dark.navy', layers: BANDS.map((rings, k) => ({ id: `band-${k}`, rings, fill: 'mid.teal' })) }),
// timeline
fillTo('band-2', { at: 3, to: 'light.cream', dur: 0.5 }), fillTo('band-2', { at: 4.5, to: 'mid.teal', dur: 0.8 }),
```

- **Clouds and patches.** `globeBlob({ at, r, points?, wobble?, stretch?, seed? })` returns a ring of `[lon, lat]` round a place: a soft, uneven patch `r` degrees of arc across its half, `points` (28) points, waves `wobble` (0.25) deep, `stretch` (1) times wider east to west than north to south, from the seeded stream of `seed` (1), the same every time.
- **The light.** `light: { from?, lit?, night, amount?, soft? }`: the sun lights the body from `from` degrees (as a relief's light: 0 from the right, -90 from the top; -135 by default), and `lit` is the share of the disc's width in the light (0 a new moon, 0.5 a half, 1 full; 0.7). The rest is the night side, in `night` at `amount` (0.8), past a terminator as soft as `soft` (0.05 of the radius). A crescent is a small `lit`. The light stays where it is while the body turns: the surface moves through the day into the night. Left out, the body is lit all over and has no night. `shade` (0.25) darkens the disc toward its edge, least where the light falls, so that it reads as a ball.
- **Lights on the night side.** `lights: { points, color, size?, amount? }`: places `[lon, lat]` or `[lon, lat, weight]` (the towns of the Earth, weight its people in millions) drawn as small glowing dots, `size` (1.5) units across their half times the square root of the weight (up to four times), at `amount` (0.9). They shine only on the night side, fading in past the terminator and out toward the edge, and need a `light`.
- **Air.** `air: { color, width?, amount? }`: a thin soft rim round the disc, `width` units wide (3 % of the radius), brighter on the lit side, at `amount` (0.7).
- **Things on it.** A child of a globe stands on it. Its `at` is `[lon, lat]`, or `[lon, lat, height]` in units over the surface; it rides the turn, fades out as it reaches the edge, and is hidden on the far side (one high over the surface shows a little past the edge, as it would). Its `rotation` is its heading, 0 east and 90 north: a `travel` with `orient` along a path of `[lon, lat]` faces along its way, and `moveTo`, `travel` and their keys move it from place to place. It keeps its size (a thing near the edge is not foreshortened) and is not darkened by the night. A group on a globe holds ordinary children in its own space.
- **Lines on it.** A `stroke` among its children is a line on the surface: its `points` are `[lon, lat]`, joined as on a map (a longitude may run on past 180, so a line can go round several times: `[0, 0]` to `[1080, 10]` is three turns side by side). It turns with the globe, its part on the far side is hidden, and `drawOn` draws it on along its places. It has no `at`, `rotation`, `scale` or height of its own, no `dash`, `rise` or `pulse`, and nothing moves, reshapes or drives it.
- **Where it goes.** A globe stands in a flat layer, or directly in a perspective layer; it refuses a group that lies in a plane (it is seen from far away, straight on). Lights refuse a globe without a light; a light without a `night` colour is refused; a ring of fewer than three different places is refused; a child under the surface (a negative height) is refused.
- **The review.** The motion review judges the turn as the rotation of the globe, at its radius: keys that take it from rest to speed within a frame or two are an `abrupt-start` on the globe, keys a second or two long are sound, and a turning globe keeps its part of the frame alive. Things on it are judged where they are drawn, riding the turn; a thing hidden behind the disc is not judged while it is hidden. The contrast review samples a line on a globe along its visible parts.
- **Its cost.** The outlines are clipped to the near side at every frame. The example `examples/globe` (the Earth at 1:110m and the Moon, about 23 000 points of outline and 1500 lights) draws a 1080p frame in about 50 ms on the CPU, less than the example `examples/space`.
- Left out, nothing is drawn differently: a scene without a globe is the data it was.

## A world map

A flat map of the whole world seen at once, with the outline of every country, or of one country among its neighbours, is drawn with nodes the engine already has: each country a flat `region`, its borders strokes, a shading a clip. The outlines come from real data: skink3-geo's `world.mjs` builds a map from Natural Earth's admin-0 countries (the whole world on the Equal Earth projection, or the countries of a box round a place, on the plane of its region), with every country by its code, each land border once and the large lakes, all thinned together so that two neighbours share their border point for point. Its `worldOnStage(view, world)` puts the map on the stage of a view (`fitView`): every outline in stage units, cut to the view and a margin, a border still the same points in both its countries, no outline crossing itself. A scene, or a script beside it, writes those outlines to a file the scene reads. The engine holds no outlines and no colours of its own.

```ts
const MAP = JSON.parse(readFileSync(new URL('./world.json', import.meta.url), 'utf8'));   // worldOnStage's output
const flat = (id, rings, fill) => rings.map((points, i) => region({ id: `${id}-${i}`, points, smooth: 0, fill, lit: false }));
const PICKED = ['bra', 'cod', 'idn'];                                                       // countries by their codes
layer({ id: 'map', depth: 0, nodes: [
  region({ id: 'sea', points: MAP.sea, smooth: 0, fill: 'dark.sea', lit: false }),          // the edge of the world
  ...flat('land', MAP.land, 'mid.sand'),                                                     // under the countries: no seams
  ...MAP.countries.flatMap((c) => flat(c.id, c.rings, 'mid.sand')),
  circle({ id: 'spread', at: [12, -14], r: 13, soft: 1.6, fill: 'accent.coral', lit: false, opacity: 0 }),
  group({ id: 'wash', clipTo: 'spread', opacity: 0.5, children: flat('wash', MAP.land, 'accent.coral') }),
  ...PICKED.map((id) => group({ id: `deep-${id}`, opacity: 0, children: flat(`deep-${id}`, MAP.countries.find((c) => c.id === id).rings, 'accent.ember') })),
  ...flat('lake', MAP.lakes, 'mid.lake'),                                                    // water over the land and its wash
  group({ id: 'borders', opacity: 0.5, children: MAP.borders.flatMap((b) => b.lines.map((points, i) => stroke({ id: `border-${b.id}-${i}`, points, smooth: 0, color: 'dark.border', width: 1.1 }))) }),
] }),
// in the timeline:
scaleTo('spread', { at: 0.3, to: 90, dur: 5.6, profile: 'ease' }),                         // the shading spreads over the land
stagger(PICKED.map((id) => `deep-${id}`), { at: 4.4, each: 0.22 }, (id, at) => fadeTo(id, { at, to: 0.95, dur: 0.9 })),
```

- **Countries.** Each ring of a country is a flat `region` with `smooth: 0` and `lit: false`, which takes up to 4000 points (the largest land of the whole world on a stage 1800 wide has about 3200). A region has no holes: an enclave is a country of its own, drawn after the one round it, and the inland seas (`gaps`) and the lakes are drawn over the land. Pick countries by their codes (`fra`, `bra`: Natural Earth's, in lower case).
- **No seams.** Two regions that meet along one edge leave a faint line of the background where their antialiased edges overlap. Draw the land as one under the countries, in a colour near theirs, and the line blends into it; the borders drawn over them close it.
- **A shading that spreads.** The land again, in the shading's colour, in a group clipped to an invisible soft circle (`clipTo` a shape with `soft`), which `scaleTo` grows: the shading fades out across the circle's edge and spreads with it. A group per country picked, faded in on a `stagger`, deepens them to their real borders; `fillTo` turns one country's own region to another colour.
- **Borders.** The map's `borders`, each land border once, as `stroke`s with `smooth: 0`, faint over the countries. Fade them as one group, not each stroke: a stroke with an `opacity` of its own is drawn as a layer of its own, and the 330 borders of the world, each faded, drew a frame more than ten times slower on the CPU. A country's own outline is a closed stroke along its ring: `drawOn` draws it round.
- **One country among its neighbours.** A map of a box (`world.mjs --bbox`) fitted to cover the stage (a little closer, `zoom: 1.04`, so the land still fills the frame when the camera aims at the country) holds every country of the box, cut to its edge: the country in the middle whole, its neighbours as far as the frame reaches. It has no edge of the world: a rectangle of sea behind the land. Tints picked so that no two neighbours share one come from the map's `borders`.
- **Its cost.** The example `examples/world` (the whole world: about 18 000 points of countries, 11 000 of land drawn twice, 3800 of borders, about 1300 nodes) draws a 1080p frame in about a tenth of a second on the CPU, less on the GPU. A clip to a shape with more than a few hundred points needs `clipMask` (see Clipping); a soft circle does not.
- The example `examples/world` holds both: `scene.ts` (the whole world, a shading spreading from the Gulf of Guinea, the equator and the countries it crosses) and `country.ts` (Slovenia among its neighbours, its border drawn round it and its name inside it); `prepare.mjs` writes their outlines from the library's examples.
- **More layers of the library.** Where a map asks for them, skink3-geo also gives the first-level divisions of its countries, thinned with them so that a division's outer edge is its country's outline point for point (`--divisions`, at 1:10m; `worldOnStage` puts them on the stage with their borders), Natural Earth's rivers by rank or name and its towns with their people (`--rivers`, `--towns`), and a shading by category of water risk from WRI's Aqueduct (`--water-risk`; `waterRiskOnStage`, each category a `fillRings` clipped to the land), each with its credit in `SOURCES.md` (the library's README, "A world map"). The engine draws them with the nodes above: a division a flat `region` over its country, a river a `stroke`, a town a small disc at `view.project(town.at)`.
- **Areas and past coasts.** A world map's features file can also join countries into one outline, cut a piece off a country along a parallel, a meridian or a line drawn through places, and lay the coast of a past year, given as data, over today's land with what was added and lost since (`areas`, `coasts`; `worldOnStage(view, world, { areas: true, coasts: true })` thins them with the countries, so an area's coast is its country's point for point; the library's README, "Areas: joined and cut" and "Past coasts"). The engine draws them with the nodes above: an area or the added land a flat `region` over the countries, the shore of then a `stroke`.
- Nothing in the engine changed for it: a scene without a world map is the data it was.

## Springs: secondary motion

`follow` (any shape, group or label) and `sway` (a capsule with `origin: 'start'`; a group's `sway: { tip, spring }`) take a preset name or `{ f, z, r }`:

| Preset | f (Hz) | z (damping) | r (response) | Feel |
|---|---|---|---|---|
| `'heavy'` | 1.1 | 0.9 | 0 | slow to start, no overshoot |
| `'light'` | 3.2 | 0.55 | 0.4 | quick and tidy, a small overshoot |
| `'springy'` | 2.4 | 0.26 | 0 | bounces a few times before it settles |
| `'viscous'` | 0.8 | 1.4 | 0 | lags as if in honey, never overshoots |

`f` is how fast it reacts, `z` below 1 overshoots, `r` above 0 reacts at once and below 0 anticipates.

- `follow`: the node's position chases the place it would have without the spring. Give it to a child of a moving node (a satellite, an ornament) or to a label.
- `sway`: the stick keeps its first end and its length, and the spring turns it. A group that sways turns about its place, as a stick from there to its `tip` would.
  - It leans against the sideways travel of its free end: back when its parent moves, behind the turn when its parent turns. The free end trails by the distance it travels in `1 / (2π f)` seconds, so a softer spring (a lower `f`) leans more.
  - When the parent stops, the stick swings back, passes its rest direction and settles, the way `f`, `z` and `r` say.
  - It never turns more than 57° away from its rest direction, whatever the parent does and whatever the numbers are: a jump of the parent, a pop or a bump cannot make it snap or whip round. At a sustained high speed it leans about 44°.
  - The lean it follows changes no faster than 6 radians a second, so a parent that jumps or reverses within a frame swings the stick over in a few frames instead of flicking it.
  - It is at rest when it appears: what the parent does while the stick has no size leaves no swing behind.
  - A shake of its layer jolts it: the shake moves the picture of the layer, the stick takes that as a jolt of what holds it, swings and settles. A layer the shake leaves still leaves it still.
  - A group's `breeze` (units a second) is air blowing past it, in gusts drawn from the shot's seed. Every swaying group of a shot feels the same gusts, each a moment apart, so a row of them sways as one wind goes through.

Springs are simulated in the bake; nothing about them is left to the renderer.

## Rigid bodies

```ts
rect({ id: 'floor', at: [0, 400], w: 600, h: 36, fill: 'dark.indigo', body: { kind: 'fixed' } }),
circle({ id: 'ball', at: [0, -300], r: 30, fill: 'accent.coral', body: { kind: 'dynamic', release: 2.5, spin: 90 } }),
```

- `{ kind: 'fixed' }` never moves; other bodies land on it.
- `{ kind: 'kinematic', friction?, restitution? }` moves by its keys, not by the simulation (see Kinematic bodies below).
- `{ kind: 'dynamic', release, velocity?, spin?, density?, friction?, restitution?, appear? }` stays where the scene put it until `release` (seconds), then the simulation takes it over. Before its release it does not collide with anything. `velocity` (units per second) and `spin` (degrees per second) apply at the release.
- While it waits for its release a body is drawn where the scene put it, glow included: a hundred glowing pieces that wait above the frame light the top of it. `appear: 'release'` leaves a body undrawn until it is released; the simulation is the same either way.
- `release` may be negative, down to minus the shot's `physics.prewarm`. The world then starts that many seconds before frame 0, and such a body is already falling, or already at rest, when the shot opens. Contacts from before frame 0 are not recorded.
- Bodies must be listed directly in a layer, and all bodies of a shot must be in the same layer.
- The collider is the shape itself (a blob uses its convex hull).
- Every contact is recorded with its time, place and peak impulse; `skink3 bake` prints how many. Emitters can react to them with `onContact`. The sound of a shot is built from them too (see Sound).
- Put a body where it has room at its release: one that is released inside another body or inside a wall is pushed out over a few frames, in view. The physics review reports it as an overlap that starts at the release.
- A body is a solid thing only as far as its own shape goes. Children drawn past that shape, and a pop or a bump (which change the picture, not the collider), are not part of what collides.
- A faded body still collides, and so does a fixed body with `opacity: 0`. That is how a container is drawn by other shapes around invisible walls; draw it where the walls are.
- Gravity, damping, friction and restitution are set for the whole shot (`physics`); a body can override friction and restitution, not gravity or damping. The damping is a drag on the velocity: without anything in touch a body follows `dv/dt = gravity - linearDamping × v`, so a fall levels off at the speed `gravity / linearDamping`. With `gravity: 0` nothing falls, and with both dampings at 0 a body keeps the velocity and the spin of its release.
- A dynamic body cannot be taken out of the world, steered or slowed once it is released, and collisions cannot be filtered. Something that should travel at a set speed along a set way is not a dynamic body: use `travel`, and make it a kinematic body if it should push what it meets.
- For a content that should reach an exact level, use a shape with a `level`: a pile of bodies ends where the simulation puts it.

### Kinematic bodies

A kinematic body is moved by the keys of its node, not by the simulation: it pushes and carries the dynamic bodies it meets, and nothing they do moves it. A blade that drives into a heap and shoves it aside, a pan that sinks as things drop into it and carries them down, a paddle, a lid, a lift.

```ts
rect({ id: 'blade', at: [-860, 232], w: 36, h: 150, fill: 'accent.amber', body: { kind: 'kinematic' } }),
rect({ id: 'ground', at: [0, 330], w: 1900, h: 60, fill: 'dark.indigo', body: { kind: 'fixed' } }),
// timeline: along the ground, eased, with no arc
moveTo('blade', { at: 0.5, to: [-80, 232], dur: 4, profile: 'ease', arc: 0 }),
```

- **It follows its keys:** `moveTo`, `hop`, `travel` (along a path, rolled or oriented), `turnTo`, a `drive` of its place or its rotation, and `idle`. Its place and its turn are those of its keys at every step of the simulation, so it is drawn exactly where the keys put it.
- **It pushes and carries.** A dynamic body it meets is pushed out of its way; one that rests on it rides with it, by friction, as it moves and turns. A body asleep in its way is woken before it is reached. `friction` and `restitution` are its own, as a dynamic body's are.
- **Its contacts are recorded** as any body's: `onContact`, `skink3 bake` and the sound of the shot read them.
- **It meets no fixed body and no other kinematic one:** they pass through each other. A blade driven along the ground keeps its lower edge at or below the top of the ground, so nothing slips under it. A move along the ground takes `arc: 0`: `moveTo` arcs by default.
- **What it presses against a fixed body is crushed into it.** A body caught between a kinematic body and a wall cannot get out, and is pushed into one or through it: the physics review finds it as an overlap or a tunnelling. Leave room, or stop the move short.
- It takes no `scaleTo`, no `drive` of its size, and no `follow` or `sway`: its collider is its shape, at its size.
- Before frame 0, while the world prewarms, it stands where its keys put it at the start.
- The motion review judges it on its keys as a keyed node: one speed between two rests is `mechanical`, so ease its moves. The physics review takes it as a wall that moves (see Physics review).

Joints, dynamic bodies driven by animation before their release (a kinematic body is keyed throughout), goal forces and seed search are not built yet.

## Generating content in a scene

A scene is ordinary TypeScript, so loops and helper functions are fine. For anything random use the engine's seeded generator, never `Math.random`:

```ts
import { Rng } from 'skink3-engine';
const rng = new Rng(SEED, 'scatter');            // the same seed and name always give the same numbers
const at: [number, number] = [rng.range(-800, 800), rng.range(-400, 400)];
```

`Rng` has `next()`, `range(lo, hi)`, `int(lo, hi)`, `sign()`, `pick(list)`, `gauss()`, `shuffle(list)` and `stream(name)` for an independent sub-stream.

Other helpers a scene may call:

| Helper | What it gives |
|---|---|
| `mix(a, b, t)` | the blend of two `#RRGGBB` colours, `t` of the way from `a` to `b` |
| `hexToHsv(hex)`, `lightness(hex)` | the hue, saturation and value of a colour; its CIE L* |
| `resolveColor(palette, ref)`, `checkPalette(palette)` | the colour of a palette reference; the laws a palette breaks |
| `ease(name, t)` | an easing of `EASINGS` at `t` in 0..1 |
| `rampProgress(u, a, b)`, `profilePeak(profile, ramp)` | the progress of a plain profile with eased ends of the shares `a` and `b`; its peak speed as a multiple of the mean |
| `moveTimes(options)` | the moments of a move (see Moves) |
| `pathLength(path)`, `pathTable(path)`, `pathAt(table, distance)` | the length of a free-form path `{ points, closed, smooth }`, its table, and the point at a distance along it |
| `matchPoints(from, to)`, `reachedAt(from, to, place)` | two outlines as the same number of points, matched for a `reshape`; the share of that change at which the outline first holds a place (see An outline that changes) |
| `new Noise(seed, name)` | seeded smooth noise between -1 and 1: `n1(x)`, `n2(x, y)` |
| `frameToSeconds(frame)`, `secondsToFrame(seconds)` | a frame as a moment, and the frame that shows a moment |

### Dressing a map

A map seen as a picture (a city on its ground, a coast, a valley) is more than its outlines: its water has a surface, its woods are many small crowns, its fields are parcels, its town is roofs. These functions build that dressing from outlines the scene gives, on the stage (as a map pipeline fits its layers to it), out of ordinary nodes. They hold no colour: every colour is a palette reference the scene passes, and a shadow is cast only when the scene gives its colour. What they scatter comes from `Rng` streams of their `seed` (a number or a string), so the same options give the same nodes in every run. They are opt-in and change nothing else.

```ts
const at = scatter({ within: SHORE, avoid: [LAKE], step: 40, seed: 1 });      // places on a jittered lattice
group({ id: 'map', plane: 'floor', children: [
  ...water({ id: 'lake', rings: [LAKE], fill: 'mid.ocean', shallow: 'mid.jade', glint: 'light.snow', band: 10,
    sheen: [[0, 0, 200, 80]], ripples: { step: 90, len: 30, seed: 3 } }),
  ...woods({ id: 'wood', within: [WOOD], avoid: [LAKE], step: 26, r: 10, seed: 1, crowns: ['mid.jade', 'dark.navy'], under: 'deep.ink', shadow: 'deep.abyss' }),
  trees({ id: 'bank', bounds: [-900, -500, 900, 500], step: 18, r: 6, seed: 2, crowns: ['mid.jade'], keep: (p) => distTo(p, [LAKE]) < 40, shadow: 'deep.abyss' }),
  flecks({ id: 'grain', bounds: [-900, -500, 900, 500], avoid: [LAKE], step: 30, len: 9, seed: 4, colors: ['light.snow', 'deep.ink'] }),
  parcels({ id: 'fields', within: FARMS, step: 60, turn: 20, seed: 5, fills: ['mid.jade', 'mid.mist'], rows: 'dark.navy' }),
  houses({ id: 'town', within: TOWN, avoid: [LAKE], step: 22, turn: 12, seed: 6, roofs: ['accent.coral', 'mid.rose'], side: 'dark.plum', rise: 8, shadow: 'deep.abyss' }),
  ...logRoad({ id: 'road', path: smoothLine(ROUTE, 5), width: 20, step: 12, bed: 'dark.plum', log: 'mid.rose', rail: 'light.cream' }),
] }),
...locator({ id: 'where', at: [700, -380], w: 300, h: 200, land: LAND, country: COUNTRY, spot: [690, -390],
  sea: 'dark.navy', landFill: 'mid.mist', countryFill: 'mid.violet', frame: 'light.cream', mark: 'accent.coral', shadow: 'deep.abyss' }),
```

- **`water({ id, rings, shores?, fill, shallow, glint, band, smooth?, sheen?, ripples? })`** returns a list: each outline as a `region` (ids `id`, `id1`, `id2`, ..., `backdrop`), three bands of `shallow` water `band` units wide inside the shore, broad faint ovals of sheen (`[x, y, rx, ry]` each) on the first outline, ripples (short arcs of `glint` `step` apart and about `len` long, each drifting on an `idle` of its own, over the first outline or over `ripples.within`; `opacity` 0.45), and a thin `glint` shore line. All of it is clipped to the water and nothing is blurred, so no glow spills over the land. `shores`, open lines, replace the outlines as the shore where a map's edge cuts the water, so that no shore runs along the cut. `smooth` 0.3.
- **`woods({ id, within, avoid?, step, r, seed, crowns, under?, shadow?, ground?, bounds?, jitter? })`** returns a soft shade of `under` on the ground under the woods (when given) and a group of round crowns `step` apart (`jitter` 0.45 of a step), each a low dome of radius 0.75 to 1.25 `r` in one of `crowns`, drawn far to near (`sort: 'depth'`).
- **`trees({ id, bounds, avoid?, step, r, seed, crowns, keep?, shadow?, ground? })`**: crowns standing alone or in short rows, at the places of a lattice over `bounds` that `keep(p, random)` keeps (a bank: `distTo(p, [RIVER]) < 40`; a meadow: `patches(...)`; `random()` is a seeded number in 0..1).
- **`flecks({ id, bounds, avoid?, step, len, seed, colors, opacity? })`**: a quiet texture of the ground, short strokes tilted up to 25 degrees, in `colors` by turns; `opacity` 0.3. In a plane seen at a tilt they shrink with the distance, which gives the floor its depth.
- **`parcels({ id, within, avoid?, step, aspect?, turn?, seed, fills, rows?, opacity?, bounds?, keep? })`**: fields on a lattice turned `turn` degrees, cells `step` by `aspect` (0.7) times that, each parcel a little smaller than its cell so the ground between reads as hedges and tracks; only whole parcels inside `within`; with `rows`, about three in ten are striped (vineyards, furrows). `opacity` 0.9.
- **`houses({ id, within, avoid?, step, turn?, seed, roofs, side, rise, street?, bounds?, jitter?, keep?, shadow?, ground?, roof? })`**: a town as a fabric of small houses, each a block `rise` (0.75 to 1.35 of it) high under a hipped roof in one of `roofs`, on a turned lattice with a street every `street` (4) rows and `street + 1` columns, drawn far to near; `jitter` 0.12. `roof: { kind?, pitch?, contrast? }` shapes the roofs: `kind` `'hip'`, `'gable'` (a ridge along the longer side) or `'mixed'` (about half each), `pitch` the roof's height as a share of the house's shorter side (0.45 is steep enough to read from far; left out, 0.6 of its walls), `contrast` how far its lit and shaded slopes lie from its colour (up to 2). A town reads as roofs when they are saturated and darker or warmer than the walls and the ground they stand on; pale roofs on pale walls on a pale ground read as boxes. Left out, the houses are what they always were.
- **`logRoad({ id, path, width, step, bed, log, rail?, round?, share?, jitter?, seed?, rails? })`** returns a bed of earth along `path` (a dense line: `smoothLine`), logs laid across it about every `step` units, and a pale rail along each side. A corduroy road of round logs side by side: `round: true` (each log a lit stick with round ends, so it has a lit and a shaded side, laid at an even `step`), `share: 0.9` (a log's thickness as a share of the step; 0.38), `jitter` 0..1 (each log a little longer or shorter, out of line and turned; with `seed`), `log` a list of colours each log takes one of, and `rails: false`. Left out, the road is what it always was.
- **`locator({ id, at, w, h, land, country?, spot, sea, landFill, countryFill?, frame, mark, shadow? })`** returns an inset: a panel of `sea` with a `frame` border, the region's `land` and the `country` (outlines already fitted to the panel) clipped to it, and a dot of `mark` with a halo on the `spot`; a soft `shadow` under the panel when given.
- With `shadow`, the bodies of woods, trees and houses cast short soft shadows in that colour (a group's `cast`); without it, none.
- **`ground: true`, with `shadow`: the shadows lie on the ground of the plane** (the group's `cast.ground`, see Bodies in a group): on a hillside each follows the slope from the foot of its body instead of lying level at the height of the foot. The dressing must stand in a plane with a ground, listed after its relief; elsewhere the shot is refused, and so is `ground` without `shadow`. Left out (or `false`), the shadows lie as they always did.

```ts
group({ id: 'land', plane: 'floor', ground: 'hills', children: [relief({ id: 'hills', ... }),
  houses({ ...TOWN_OPTIONS, shadow: 'deep.abyss', ground: true }), trees({ ...BANK_OPTIONS, shadow: 'deep.abyss', ground: true })] })
```
- **`fabric({ id, blocks, fills, seed?, squares?, square?, streets?, street?, least?, clear?, shadow?, rim?, lift?, dir?, detail?, part? })`** returns `{ node, parts }`: the fabric of a city from its blocks (see The fabric of a city).
- **Geometry.** `inside(p, ring)`: whether a point lies in an outline (even-odd). `distTo(p, rings)`: the distance to the nearest edge of outlines. `scatter({ within, avoid?, step, aspect?, turn?, jitter?, seed, bounds? })`: the places of a lattice `step` apart (rows `aspect` times that), turned `turn` degrees, each moved at random by up to `jitter` (0.35) of a step, inside `within`, out of `avoid`, over `bounds`. `oval(rx, ry, turn?, n?)`: an oval's outline of `n` (40) points. `smoothLine(points, step)`: a Catmull-Rom line through the points, as points about `step` apart. `patches({ cell, share, r, seed? })`: a mask, true in round patches in about `share` of the cells of a lattice `cell` wide, `r` to 1.8 `r` across their half.
- A dressing refuses a step so small that it would try more than 400 000 places.
- For the ground itself, `relief` draws a grid of heights in its light (see Nodes).

#### The fabric of a city

A city seen whole on its map reads as itself by its fabric: its blocks as they are, irregular, the lanes between them, its main streets, its open squares and its landmarks standing out. A lattice of equal houses reads as a grid. `fabric` draws a city from its blocks, outlines on the stage: skink3-geo's blocks of a city (`blocks` of its spec, from the streets of OpenStreetMap or OpenHistoricalMap or from a plan traced by hand, fitted to the stage with `blocksOnStage`, which merges the blocks across lanes too narrow to see at that size), or any outlines a scene has.

```ts
const city = fabric({
  id: 'town', blocks: BLOCKS, fills: ['accent.roof', 'accent.tile', 'accent.clay'], seed: 7,
  squares: SQUARES, square: 'mid.square', streets: MAIN.map((line) => ({ line, width: 12 })), street: 'light.cream', least: 2,
  clear: [HALL_SITE], shadow: 'deep.shade', rim: 'light.rim', lift: 2, dir: 50,
  detail: { scale: 0.9, least: 2 }, part: ([x, y]) => (Math.atan2(y, x) > 0 ? 'south' : 'north'),
});
group({ id: 'floor', plane: 'floor', children: [land, river, city.node, hall, ...boats] }),
// timeline: a quarter that grows in
fadeTo('town-south', { at: -1, to: 0, dur: 0.5 }), fadeTo('town-south', { at: 3, to: 1, dur: 2.5 }),
```

| Option | Default | Meaning |
|---|---|---|
| `blocks` | required | the blocks, closed outlines on the stage, as many as the city has, each of any number of points |
| `fills` | required | the tone of the blocks, or a list of tones; each block takes one, drawn from `seed` (0): the same block keeps its tone whatever the detail |
| `squares`, `square` | none | open squares, outlines drawn in `square` over the blocks of their part: a square that a block closes round is no hole of it, and shows; it fades with its part |
| `streets`, `street`, `least` | none | the main streets, `{ line, width }` each, drawn over the blocks in `street`, straight from point to point; `least` holds their width on screen, as a stroke's does |
| `clear` | none | outlines of sites kept clear: a block whose middle lies in one is left out, for a landmark drawn over the fabric |
| `shadow`, `rim`, `lift`, `dir` | none, none, `1.5`, `45` | the blocks again under them, `lift` units toward `dir` degrees (0 right, 90 down) in `shadow`, and the other way in `rim`: a block reads as raised, lit on one side and shaded on the other. The shadow is drawn whole in its colour (a dark tone of the ground): an opacity of its own would cost a picture of the frame |
| `detail` | `{ scale: 1, least: 1.5 }` | the level of detail: `scale` is how many pixels of a frame 1920 wide a unit of the stage is drawn at in the nearest view of the fabric; a block smaller there than a square `least` pixels across is left out, and every outline is drawn to within a third of a pixel |
| `part` | one part, `all` | a function of the middle of a block that names its part (a whole number, or letters, digits, `-` and `_`): the blocks of each part are a group of their own, `<id>-<part>`, to fade or fill as one |

- **What it is.** A group `id` of flat fills (`fillRings`): for each part its rim, its shadow, a fill for each tone and its squares, each fill holding as many outlines as 4000 points take; then the main streets. A city of two thousand blocks is a few dozen nodes, a few paths a frame. All outlines are turned one way round, so that blocks that touch share their colour.
- **`parts`** are the ids of the groups of the parts, in the order they are drawn: a city that grows (a part fades in after another), one that empties (`fadeTo` to 0, part by part), one whose quarters change colour (`fillTo` each tone's fill). Fade a part, not its fills one by one.
- **On a map that moves and holds.** Its fills lie in a plane as any region does, on its ground point by point. A layer that samples a backdrop (`sampledBackdrop`) keeps it as a picture while the camera holds; while the camera moves it is drawn whole, at the cost of a few paths.
- **The level of detail is chosen once,** for the nearest view the fabric is seen in. For a deep zoom into the city, make two fabrics, a coarse one for the wide view and a fine one for the close view, and fade one into the other.
- **Its cost,** measured at 1080p on the GPU of one machine: a city of 1700 blocks (9300 points) with its squares, streets, shadow and rim, at a tilt of 44 degrees with the camera moving, draws in a quarter of the time of a lattice of 3600 houses with their roofs and shadows over the same ground, or less. On a raised ground its outlines are laid on the ground point by point at every frame, as any region's are.
- `examples/city` shows it with the other features of a map: a relief from a picture, a channel whose dashes flow, boats that keep their size on screen and a lens that follows one.

## Checks

`skink3 check <scene>` runs, for every language of the string tables:

| Check | Fails when |
|---|---|
| palette | a rule that the palette declares for itself is broken (see Rules of a palette); a palette without rules has none to break |
| strings | a used key is missing or empty in a language |
| glyphs | a string that is used holds, in a language, a character that none of the bundled fonts has (see Fonts); the marks of a run in a second ink are not characters of the text |
| text fit: overflow | the string of a label or of a text does not fit its `maxWidth` and `maxLines` even at `minSize` |
| text fit: off-frame | a shown label or text comes closer than 12 units to the frame edge at any sampled frame |
| text fit: overlap | two shown labels or texts overlap at any sampled frame |
| text fit: covers-node (**warning**) | a shown label covers a shape or an eye of its own layer other than its target (and the target's own children and parents), at any sampled frame |
| sound (only with `--bank <bank.json>`) | a node, an intent or an `sfx()` names a sound key that the bank does not know (see Sound) |

A warning is printed with the label, the language, the node and the time ("label "a" [de]: covers node "n3" from 6.50 s to 8.20 s"), and does not fail the checks: sometimes a label over a shape is intended. Nodes fainter than 0.25 and labels fainter than 0.5 are not counted, and neither is a shape marked `backdrop: true` (ground, a wall: things that are there to have labels in front of them). Frames are sampled ten times a second, so a touch shorter than that can be missed.

`skink3 check` also runs the motion review and the physics review and shows each in short form: the number of findings by kind, the worst five, and a pointer to `skink3 motion` or `skink3 physics`. For a shot that turns it on, it runs the contrast review as well and prints every finding of it. They are warnings and never fail the checks.

`skink3 render` runs the palette, string, glyph and text checks for the language it renders, prints any warnings, and stops if a check fails (`--force` renders anyway). It does not run the reviews.

`npm run check` in the engine repository also runs `tsc --noEmit` and the unit tests.

## Motion review

Nobody has to watch the video to find out whether the motion is smooth. `skink3 motion <scene>` evaluates the shot at every frame without drawing and reports, as text and as JSON:

| Finding | What it is |
|---|---|
| `jump` | a teleport or a pop: position, rotation, size, opacity, level, a fill, the width or colour of a line, or the light of a relief, out of line with the frames around it |
| `abrupt-start`, `abrupt-stop` | a move with no ease at one end |
| `mechanical` | a move between two rests at constant speed |
| `too-fast` | travel of half the node's own size per frame or more, sustained: it strobes at 60 fps |
| `spring-ringing`, `spring-no-overshoot` | a spring that swings far too long, or a bouncy one that never passes its place |
| `dead-area` | nothing moves on its own in the frame for more than 4 s, or in a sixth of it for more than 6 s |

`skink3 trail` and `skink3 graph` draw pictures in which time is visible: a node at every k-th frame in one image, and its speed over time. `skink3 motion --pictures` draws both for the worst findings.

A finding that is what you want is marked in the scene, with the reason; the report then leaves it out of the warnings and lists it as honoured:

```ts
shot({
  // ...
  intended: [intended('plug', 'abrupt-start', 'it is shot out of the tube')],
});
```

The report also describes the life of the background, findings or not: the median drift of the camera and its zoom, how far the camera travels and the box it stays in, how fast every layer slides across the screen, and for every emitter how many particles are in frame and how fast they travel on their own. A background is alive when the camera drifts in the norm (0.3–0.7 px per frame), the layers slide at different speeds, and the particles move. A shot with zoom keys (`zoomTo`) gets one more line: the zoom at both ends of every key, and the drift of the camera while it runs.

Things to know when you write a scene:

- With `anticipation: 0` and `overshoot: 0` a `moveTo` is a plain ease-out: it starts at full speed. The same holds for `turnTo`, `scaleTo`, `openTo` and `widthTo` with `overshoot: 0`. The review reports that as `abrupt-start`. Keep one of the two above 0 unless the start is hidden or meant, or use the profile `'ease'`.
- Keep a small thing slow: under half of its own size per frame.
- What is wholly behind a `cover`, or wholly outside the shape it is clipped to, is not judged: put a start or a stop that should not be seen behind one, instead of marking it as intended.
- A hop leaves and lands at speed without a finding; a `'steady'` move or travel is a flow only if it enters and leaves the picture, or starts and ends out of sight.
- The shadow of a body whose height is keyed, in a group with `cast`, is judged on the channel `shadow`: the travel of its end, which is `cast.length` times the change of the height; with `cast.ground`, times how much longer the ground makes the shadow of its top (more down a slope, less up one).
- A height that changes (`riseTo`) is the move of the top on screen, judged on the channel `position` (in a plane of a perspective layer on `scale` as well, since the top grows as it comes nearer): raised within a few frames it is an `abrupt-start` and an `abrupt-stop`, at one speed between two rests `mechanical`, and with the default `'ease'` there is nothing to report. While it changes the node counts as life.
- A heat haze is judged on its ripples, on the channel `haze`: the finer ones drifting half their own size per frame or more, and 6 px, strobe (`too-fast`) while the haze moves the picture by a pixel or more. A haze that moves the picture by 0.1 px per frame or more keeps the regions of the frame it covers alive; one with `speed: 0` does not. Particles drawn as streaks are measured along the streak: half their size plus its length per frame or more strobes, so a streak of 1/30 s or longer never does.
- A particle that fades (`fade`) is judged, and counts as life, only while it is seen: its opacity times the emitter's at least 0.05; one whose opacity runs by 0.004 a frame or more is life however slowly it drifts. An emitter's `opacity` (`fadeTo`) is judged for a jump, on the channel `opacity`, while some of its particles are seen. A `rateTo` has no finding of its own: its particles are judged as any.
- A node that follows a `drive` is judged on its samples like any other node, and the camera of a perspective layer under the subject `(perspective:<layer id>)` (see A node that follows a function of time, A perspective layer).
- A pull of focus (`blurTo`) is judged under the subject `(focus:<layer id>)`, on the channel `focus`: how far the blur radius changes in a frame, at the zoom of the layer, as the travel of a blurred edge. A pull over a few frames is a `jump` or an `abrupt-start`; one at one speed that starts and stops at 3 px a frame or more is an `abrupt-start` and an `abrupt-stop`. An eased pull of a second or more is far below that. A pull is the camera's, so it is not the life of the background: it does not keep a `dead-area` away.
- A globe's turn is judged as its rotation, at its radius: a `spin` key that takes it from rest to speed within a frame or two is an `abrupt-start` on the globe. Things on a globe are judged where they are drawn, riding the turn; a keyed layer by its id, for a pop of its opacity or its fill (see A globe).
- A hard cut (`cut`) is a seam: each side is judged as a shot of its own, and nothing that changes across it is a finding (see A hard cut inside a shot).
- An instant change (`swap`, `show`, `hide`) is intended: its step on its frame is no finding, and the report lists it. A shake (`shake`) is laid over the camera, which is judged without it (see An instant change, A shake).
- A node moved through a group that draws nothing of its own is judged on the group: its speed against the size of what the group holds. A peak of fewer than six frames above the strobing limit is not reported; look at `skink3 graph` for a fast move that matters.
- Dashes that flow along a stroke (`flow`) are judged on the channel `flow`: running half of their period (a dash and a gap) or more in a frame, they strobe (`too-fast`). While they run, the stroke is life where it lies.
- A light keyed on a relief (`sunTo`) is judged on the channel `light`, the degrees it turns in a frame: 6 or more in one frame flash the field and throw its shadows about (`jump`). While it turns 0.01 degrees a frame or more, the relief is life (see A light that moves over a relief: `sunTo`).
- A node clipped to several shapes (`clipTo: [ids]`) is judged where it is inside any of them; wholly outside them all it is not judged.
- A symbol that keeps its size on screen (`screen`) is judged at the size it is drawn; its growing and shrinking with the zoom is the camera's. The picture in a lens is judged on the channel `lens` of the lens: sliding half the width of the lens or more in a frame (the node it follows moving fast, times its `zoom`) it strobes (`too-fast`).

The full guide, with how to read a trail and a graph, every threshold, and what the review cannot tell: [MOTION-REVIEW.md](MOTION-REVIEW.md).

## Physics review

Whether the rigid bodies behave like solid things is checked from the bake, without drawing. `skink3 physics <scene>` reports, as text and as JSON:

| Finding | What it is |
|---|---|
| `overlap` | two bodies sunk into each other deeper than a soft contact gives, for long enough to be seen |
| `tunnelling` | a body that passed through a fixed or a kinematic body, or through a gap between two fixed bodies that is narrower than itself |
| `escape` | a body that lay on something and ends below every fixed body, still falling |
| `jitter` | a body at rest that keeps swinging back and forth by half a pixel or more |
| `unsettled` | a pile that still travels at the end of the shot, two seconds or more after the last body landed |
| `energy-spike` | speed that neither gravity nor anything in touch can have given |
| `unseen-hit` | a seen body whose path is bent by a body that is not drawn: it bounces off nothing |
| `not-finite` | a baked position, or the streak of a particle, that is not a number |

`skink3 physics --pictures` draws the worst findings: a close-up of the frames with the bodies ringed, a ghost trail, or a speed graph. A finding that is what you want is marked with `intended()`, as for the motion review:

```ts
shot({
  // ...
  intended: [intended(crumbIds, 'escape', 'the crumbs fall out of the picture')],
});
```

Things to know when you write a scene with bodies:

- Release bodies apart from each other and clear of the walls.
- Let the walls of a container overlap where they meet. A gap narrower than a body is a place where a loaded pile can press one through.
- Give a pile time: the review asks for rest two seconds after the last body landed. If the shot must end earlier, the pile may still travel, and that is not reported.
- A body that is meant to leave the picture and fall forever is reported as an escape only if it lay on something first and is seen leaving. Mark it as intended, or fade it out before it leaves.
- What is not seen is not reported: a body that is faded out, has no size or is outside the frame.
- A dynamic body collides from its release on, drawn or not. One that is faded out or has not popped in yet, in the way of bodies that are seen, makes them bounce off nothing.
- A kinematic body is a wall that moves. A body sunk into it or passed through it is measured against its motion; a pile that rides on it while it moves is not unsettled; and what it touches may take up to twice its speed, as from any body in touch. A body crushed between it and a fixed body is an overlap or a tunnelling: leave room.

The full guide, with every threshold, how to read the pictures, and what the review cannot tell: [PHYSICS-REVIEW.md](PHYSICS-REVIEW.md).

## Contrast review

Things must not blend into what is behind them. The contrast review says when a named node does, without drawing anything. It is off unless a shot turns it on, and its two thresholds are the production's: the engine has none.

```ts
shot({
  // ...
  contrast: { nodes: ['hero', 'ball', 'title'], lightness: 18, colour: 24 },
});
```

| Option of `contrast` | Default | Meaning |
|---|---|---|
| `nodes` | required | ids of the nodes that are held: shapes, strokes, texts and labels. For a group, name the shapes in it |
| `lightness` | required | the least difference in lightness that is enough by itself: CIE L*, 0 to 100 |
| `colour` | required | the least difference in colour that is enough by itself: hue and saturation together, as the distance in the a*b* plane of CIELAB |
| `edge` | `0.5` | the share of the node's outline that has to blend |
| `seconds` | `0.5` | how long it has to last |

- **A node blends** where it differs from what is seen beside it by less than `lightness` **and** by less than `colour`. Either difference alone tells two things apart: a light thing on a dark ground, or a red thing on a green ground of one lightness.
- **What is behind** is what a viewer sees next to the outline of the node: the topmost thing drawn there, in its layer or in another, each in the haze of its depth; or the background of the frame, with its gradient and its vignette, as a `backgroundTo` has made it by then. A stroke and the letters of a text are held against what lies under them; letters on a box of their own, and the letters of a label, against that box. A label is held twice: its box against what is round it, its letters against its box. The runs of a second ink (`runInk`) are held as a part of their own, `run`, against the same ground as the other letters.
- **Only what is seen is judged:** not a node that is hidden or outside the frame, and not the part of its outline that something drawn later covers. A node that is not opaque shows its ground through itself, and is judged as it looks.
- `skink3 check` prints the review after the other two (`contrast: ok (3 node(s) held: lightness 18, colour 24)`) and each finding as a warning of the kind `low-contrast`, with the share of the outline, the two colours, their two differences and the frames. Findings never fail the checks.
- **To choose the thresholds,** `colourDistance(hexA, hexB)` returns `{ lightness, colour }` for two colours, and `resolveColor(palette, 'dark.ground')` the colour of a reference. Two neighbouring dark blues are about 3 and 16 apart; an amber accent on a dark ground about 60 and 130. Where the line runs between what must pass and what must not is the production's rule.
- A finding that is meant is marked like any other: `intended('ghost', 'low-contrast', 'it is a ghost')`.
- **It reads flat colours,** as the palette and the depth of a layer give them. The light on a shape (its shadow and its rim), blur, glow and the lift of the background are left out; clips, levels, squashes and a size changed along one axis are followed. Frames are sampled ten times a second, and an outline at 24 places.

## Sound

A shot can have a sound track of its own: sound effects that mark what happens in the picture. The engine makes it from two things: the **events** of the shot, which it reads from the scene and its bake, and a **bank** of sounds that a production brings. The engine holds no sound files.

**A film is never crowded with sound.** A sound marks an event that matters; it is not a click every second. Only what is seen sounds, small and slow moves are silent, and a crowd of events sounds as a few. So most events make no sound, and the rules of the bank say which do.

Sound changes no pixel. A sound key is not part of the scene hash, so it never re-bakes a shot, and a shot with sound renders the frames it rendered without.

```
skink3 events <scene>                    every event of the shot          -> out/<shot>/events.json
skink3 sfx <scene> --bank bank.json      the track and its report         -> out/<shot>/<shot>_sfx.wav, out/<shot>/sfx.json
skink3 sfx <scene> --bank bank.json --sheet    also the sound sheet       -> out/<shot>/sfx_sheet.png
skink3 check <scene> --bank bank.json    also fails on a sound key the bank does not know
```

### Sound in the scene

```ts
circle({ id: 'marble', r: 30, fill: 'accent.amber', sound: 'marble' }),   // a node: its voice
// timeline
popIn('marble', { at: 1 }),                                    // sounds as the bank decides
hop('marble', { at: 2, to: [200, 0], sound: 'boing' }),        // an intent that names the sound of its start
bump('marble', { at: 3, sound: false }),                       // an intent that is silent
sfx('chime', { at: 6.5 }),                                   // a sound placed by hand
sfx('marble', { at: 7, node: 'marble', gain: 0.7 }),
```

- **A node takes `sound: '<key>'`:** its voice, which is what its intents and its contacts sound like. Every kind of node takes it: shapes, groups, eyes, links, labels, emitters. A key looks like a string key: lower-case parts joined by `.`, `_` or `-`.
- **An intent takes `sound`.** `false` mutes everything the intent does. A key names the sound of the event at its start (the take-off of a hop, the start of a `drawOn`); the arrival keeps the sound it would have.
- **`sfx(key, { at, node?, gain? })`** is a key of the timeline that places a sound at a moment, for example on a word of the narration. It always sounds. With `node` (a shape, a group, an eye or a label) it is panned to where that node is. `gain` (default 1) multiplies the gain the bank gives the sound. `at` is 0 or later.
- With a bank, `skink3 check --bank` fails on a key the bank does not know, as it fails on a missing string.

### Events

Every key of the timeline is an event, and so are every recorded contact of the rigid bodies and every burst of an emitter. `skink3 events` writes them all.

| Kind | What makes it | Its moment |
|---|---|---|
| `appear`, `disappear` | `popIn`, `popOut` of a shape, a group or an eye | `at` |
| `label` | `popIn` of a label or of a text | `at` |
| `move` | `moveTo`, `travel`, the take-off of a `hop` | `at` |
| `land` | the landing of a `hop` | `at + dur` |
| `turn` | `turnTo` | `at` |
| `grow`, `shrink` | `scaleTo`, by whether the node gets larger or smaller | `at` |
| `fade` | `fadeTo` | `at` |
| `level` | `levelTo` | `at` |
| `bump`, `squash` | `bump`, `squash` | `at` |
| `draw`, `connect` | `drawOn`: the link or the stroke starts to be drawn, and the line reaches its far node, or the share it is drawn to | `at`, and `at + dur` |
| `pulse` | a `pulse` arrives at the far node of its link, or at the end of its way along a stroke | `at + dur` |
| `open`, `blink` | `openTo`, `blink` | `at` |
| `contact` | two rigid bodies hit each other | the frame of the impact |
| `burst` | an emitter bursts: one of its `bursts`, or one set off by a contact (`onContact`) | `at`, or the frame of the contact |
| `sfx` | `sfx()` | `at` |

An event has these fields:

| Field | Meaning |
|---|---|
| `id` | `<kind>:<node>@<frame>`, with `#2`, `#3` for more of the same: unique in the shot and the same from run to run |
| `kind`, `frame`, `time` | the moment falls on a frame: `time` is `frame / 60` seconds |
| `dur` | seconds the action lasts from that moment; 0 for an instant: a landing, an arrival, a contact, a burst |
| `node`, `key` | the node, and its sound key (null without one). The node of a contact is a dynamic body, a seen one first |
| `sound` | what the scene asked for this event: `false`, or the key of a sound. Left out when it asked for nothing |
| `gain` | a placed sound: the gain the scene gave it |
| `impulse` | a contact: its peak impulse, as the bake records it. A burst set off by a contact has it too |
| `other`, `otherKey` | a contact: the other body and its sound key |
| `count` | a burst: its particles |
| `size` | largest size on screen during the action, in px of a 1080p frame: the diameter of the circle that holds the node and what is in it; the length of a link, and of a stroke that is drawn on or that a light runs along; for a burst the diameter of a disc as large as all its particles together |
| `speed` | peak speed on screen during the action, in px per frame, the camera left out: of the node, of the end of a link that is drawn on, of a pulse |
| `x`, `y` | where it is on screen at that moment, in px from the top-left corner of the frame |
| `seen` | whether it is seen at some frame of the action |
| `peakFrame`, `peakTime` | a move: its fastest moment (see "A sound fitted to a move") |
| `from`, `to` | a move: where the node is on screen on its first and on its last frame, as `[x, y]` |
| `distance` | a move: the length of its way on screen, in px, the camera left out |
| `track` | a move: where the node is on screen on every frame of it, as a list of `[x, y]` from its first frame to its last |

- **Seen** means what it means in the motion review: drawn, at least 5 % opaque, reaching into the frame, and not wholly behind a `cover` or outside the shape it is clipped to. A contact is seen when its body is seen and the place where the two touch is in the frame; a burst when it is in the frame. A placed sound counts as seen.
- **A move** is the `move` of a `moveTo`, of a `travel` and of the take-off of a `hop`. It carries its motion; its last frame is the end of its `dur`, or the last frame of the shot when that comes first.
- A `solidTo`, a `countTo`, a `bendTo`, a `widthTo`, a `reshape`, a `cameraTo`, a `zoomTo` and a `backgroundTo` are no events.
- **What is no event:** the camera, springs, idle wander, particles in flight (the `rate` of an emitter), and the blinks an eye makes by itself. They make no sound. A fade, a turn, the lids of an eye and a blink the timeline asks for are events, of kinds that are silent unless a bank maps them to a sound.
- A key that starts before the shot has no start in it: a travel that is under way at frame 0 is no `move`. An arrival after the last frame is no event either.

### The bank of sounds

A bank is a JSON file that lies next to its sounds:

```json
{
  "about": "any note",
  "gain": 1,
  "sounds": {
    "pop":          { "file": "kit/pop.wav", "gain": 0.8 },
    "tick":         { "file": ["kit/tick-1.wav", "kit/tick-2.wav"], "pitchJitter": 1 },
    "marble.contact": { "file": "story/marble.wav", "priority": 1 },
    "chime":        { "file": "story/chime.wav" }
  },
  "kinds": { "appear": "pop", "label": "pop", "contact": "tick", "move": null },
  "curves": { "size": [[24, 0.5], [320, 1]] },
  "rules": { "gap": 0.5, "starts": 4, "startsWindow": 10 }
}
```

- Only `sounds` is required. A field the engine does not know is refused, so a misspelt rule is found.
- **`sounds`** holds each sound by its key.
  - `file` is a path relative to the bank, or a list of paths: takes of one sound, of which each use picks one by the seed.
  - `gain` (default 1) is the gain of the sound; 1 is as recorded.
  - `pitchJitter` (0.5) tunes each use up or down by at most that many semitones, and `gainJitter` (0.1) makes it louder or softer by at most that share of its gain: two repeats do not sound the same.
  - `priority` (0): see the rules below.
  - `rules`: rules of its own for its events, in place of the rules of the bank; see "Rules of a sound".
  - `anchor`, `peakAt`, `pan`, `pick`: how the sound is fitted to a move; see "A sound fitted to a move".
- **A file is a PCM WAV:** integer samples of 8, 16, 24 or 32 bits, or float samples of 32 or 64 bits; mono or stereo; any sample rate (a take is brought to 48 kHz when it is used). A compressed file (MP3, OGG, ADPCM in a WAV) is refused with a message: convert it first.
- **`kinds`** maps a kind of event to the key of a sound: what such an event sounds like when nothing else decides. A kind that is left out, or mapped to `null`, is silent.
- **`gain`** (1) is the gain of the whole track.

**One event makes one sound.** Which one:

1. The scene decides first: `sound: false` on the intent mutes it; a key on the intent, or in `sfx()`, names the sound.
2. Then the voice of the node (for a contact: of either body): the sound `<voice>.<kind>`, when the bank has it. `marble.contact` is what a node with `sound: 'marble'` sounds like when it hits something.
3. Then the kind: when the bank maps it to nothing, the event is silent.
4. Otherwise the sound `<voice>`, when the bank has it, and only without one the sound the bank maps the kind to. So a contact of a node with a voice of its own plays that voice, and not the sound of the kind as well.

A bank knows the key of a node when it has the sound `<key>` or a sound `<key>.<kind>`. A key on an intent, and the key of `sfx()`, must be a sound of the bank by that name.

**Curves** turn what is seen of an event into gain. A curve is a list of points `[x, gain]` in rising order of x, joined by straight lines and held flat beyond its ends.

| Curve | Against | For | Default |
|---|---|---|---|
| `size` | the size on screen, px | every event but a placed sound | `[[24, 0.5], [320, 1]]` |
| `speed` | the peak speed, px per frame | moves and landings | `[[4, 0.6], [40, 1]]` |
| `impulse` | the impulse | contacts and the bursts they set off | `[[0.25, 0.4], [2, 1]]` |

The gain of a sound in the track is the `gain` of the bank × the `gain` of the sound × its curves × its jitter. For a placed sound it is the `gain` of the bank × the `gain` of the sound × the `gain` of `sfx()` × its jitter.

**Rules** keep the track from being crowded. Each has a default in the engine (`SOUND_RULES`), chosen to be quiet rather than busy; a bank changes the ones it names.

| Rule | Default | An event is not heard when | In the report |
|---|---|---|---|
| (always) | | it is not seen | `unseen` |
| `minSize` | `24` px | it is smaller than this on screen | `small` |
| `minSpeed` | `4` px per frame | it is a move or a landing and slower than this at its peak | `slow` |
| `minImpulse` | `0.25` | it is a contact, or a burst set off by one, and weaker than this | `weak` |
| `mergeWindow` | `0.08` s | another event of its kind is closer than this and matters more: the two sound as one | `merged` |
| `kindGap`, `kindGaps` | `1` s, `{}` | a sound of its kind starts closer than this. `kindGaps` sets the gap of single kinds: `{ "contact": 0.4 }` | `kind-gap` |
| `crowdVoices`, `crowdWindow` | `2` in `5` s | its kind already has that many sounds within such a window | `crowd` |
| `gap` | `0.5` s | another sound starts closer than this, whatever its kind | `gap` |
| `starts`, `startsWindow` | `4` in `10` s | that many sounds already start within such a window, whatever their kinds | `starts` |
| `voices` | `3` | that many sounds are already heard at that moment | `voices` |

Two more rules do not drop anything: `priority` (below), and `pan` (default `0.6`): how far to a side a sound at the edge of the frame is panned, 0 for the middle, 1 for hard left or right.

- The rules are applied in the order of the table. A window or a gap of 0 turns its rule off.
- The rules are the same for every event, unless the sound of the event has rules of its own (below).
- A sound the scene named on an intent is not held to the three thresholds: it was asked for, whatever the size of the thing. It is held to all the other rules.
- **A placed sound always sounds.** No rule drops an `sfx()`, and the other events make room for it.
- **What matters more keeps its sound.** Where a rule has to choose between events, they rank in this order:
  1. a sound placed with `sfx()`;
  2. a sound the scene named on an intent;
  3. the `priority` the bank gives the sound, the higher first: give the sounds of a story's own things one above 0, and they go before the sounds of the kinds;
  4. the place of the kind in `rules.priority`;
  5. the gain, the stronger first; then the earlier event.
- `rules.priority` lists kinds of events from the one that matters most. The default is `land`, `contact`, `appear`, `disappear`, `label`, `connect`, `pulse`, `burst`, `grow`, `shrink`, `level`, `squash`, `bump`, `draw`, `move`, `turn`, `fade`, `open`, `blink`: what hits and what arrives, then what changes, then what merely moves. A bank names the kinds it wants first; the rest follow in the order of the default.
- A burst set off by a contact is an event of its own at the moment of that contact. With a `gap` above 0 only one of the two is heard.

### Rules of a sound

The rules of the bank treat every event alike. A sound may set rules of its own for its events, in `rules` of the sound:

```json
"marble.contact": {
  "file": ["story/marble-1.wav", "story/marble-2.wav", "story/marble-3.wav"],
  "pitchJitter": 2,
  "gainJitter": 0.25,
  "rules": { "minSize": 0, "minImpulse": 0.05, "mergeWindow": 0, "kindGap": 0, "crowdWindow": 0, "starts": 12, "startsWindow": 1, "voices": 8, "apart": true }
}
```

| In `rules` of a sound | What it sets | In the report |
|---|---|---|
| `minSize`, `minSpeed`, `minImpulse` | the thresholds, for its events | `small`, `slow`, `weak` |
| `mergeWindow` | the window in which its events sound as one | `merged` |
| `kindGap` | the least gap between two of its sounds | `kind-gap` |
| `crowdVoices`, `crowdWindow` | how many of its sounds may start within such a window | `crowd` |
| `starts`, `startsWindow` | its own cap: at most `starts` of its sounds start within any `startsWindow` seconds (the window of the bank when it names none). There is no such cap unless it names one | `sound-starts` |
| `voices` | at most this many of its sounds are heard at once. There is no such cap unless it names one | `sound-voices` |
| `apart` | `true`: its sounds stand apart from the limits of the whole track | |

- **A sound with `rules` is thinned by itself.** Its events are merged, spaced and counted among themselves, and no longer with the other events of their kind: the marbles above and the other contacts of the shot neither merge with each other nor crowd each other out. This holds for an empty `rules: {}` too.
- A rule it does not name has the value of the bank. `kindGaps` of the bank is for kinds, and is not read for it. A field that is not in the table is refused: `gap`, `priority` and `pan` are the bank's.
- The rules belong to the sound that is played: those of `marble` are for every event of that voice that has no sound of its own, those of `marble.contact` for its contacts.
- A sound's own cap and voices are applied after the crowd, and before the limits of the whole track.
- **`apart: true`** takes its sounds out of the limits of the whole track: they are not held to the `gap`, `starts` and `voices` of the bank, and they do not count toward them. The other sounds of the track, its **accents**, are then exactly what they are without it. A sound that stands apart has nothing but its own `starts` and `voices` to cap it, so set them.
- A sound placed with `sfx()` is an accent whatever the rules of its sound: it always sounds, and it is counted.

**A shower.** Under the rules of the bank a pour of many small things is one sound or two: the gaps and the crowd see to that, and a single tick does not say that forty marbles fell. The entry above makes the pour heard as it is seen:

- every impact sounds on the frame of its contact (`mergeWindow` and `kindGap` of 0; `crowdWindow` of 0 turns the crowd off), small and weak ones too (`minSize`, `minImpulse`);
- up to 12 of them start in any second and 8 are heard at once; where the cap has to choose, the harder impacts keep their sound;
- the gain of each impact comes from its impulse, on the `impulse` curve, and `pitchJitter`, `gainJitter` and several takes keep two impacts from sounding the same;
- `apart` keeps the pour from taking the place of the accents.

A **shower** is a run of a sound that stands apart: starts that follow each other by less than a second. The report counts a shower as one thing, with its starts, its length and its busiest second, and the sound sheet gives it one tile. With about 8 to 12 starts a second single impacts are still heard; a sound of about a tenth of a second suits that.

### A sound fitted to a move

A whoosh that is not fitted to what moves reads as noise. So a move says how it goes, and a sound of the bank can be laid on it: its loudest point on the fastest moment of the move, its pan going across with the node, its length near the length of the move.

```json
"panel.move": {
  "file": ["story/whoosh-short.wav", "story/whoosh.wav", "story/whoosh-long.wav"],
  "anchor": "peak",
  "pan": "follow",
  "pick": "duration"
}
```

A node with `sound: 'panel'` then whooshes when a `moveTo`, a `travel` or a `hop` moves it.

| In a sound | Default | What it does |
|---|---|---|
| `anchor` | `"start"` | the moment of its event the sound is placed on. `"start"`: the sound starts where the event starts. `"peak"`: the loudest point of the sound lands on the fastest moment of the move. `"end"`: the loudest point lands where the action ends |
| `peakAt` | measured | seconds into the take of its loudest point: one number, or a list with one for each take. Left out, it is measured from the take |
| `pan` | `"fixed"` | `"fixed"`: the sound is panned where it is placed. `"follow"`: its pan moves with the node over the length of the sound |
| `pick` | `"seed"` | how a use picks one of several takes. `"seed"`: by the seed of the shot. `"duration"`: the take whose length is nearest the duration of the event, the earlier of two that are as near |

- **The fastest moment of a move** is in its event (`peakFrame`, `peakTime`). The fastest frames of a move are those within a tenth of its highest speed on screen. Among them the moment is the frame on which the node is nearest the middle of the frame. So a thing that crosses the frame at one speed has its moment where it passes the middle; a move from rest to rest has it in the middle of its fast stretch; one that comes in at speed and brakes has it just before it brakes; one that leaves from rest has it as soon as it is at speed.
- **The loudest point of a take,** when `peakAt` does not give it, is the middle of the stretch around its loudest 30 ms in which the take stays within 1 dB of them: the top of a swell, the middle of a burst. Give `peakAt` when a take has two tops, or when its accent is not its loudest part.
- With `"peak"` or `"end"` the sound starts before the moment it is placed on, by `peakAt` (less when it is tuned up). A sound that would start before the shot is heard from inside its take, faded in over 10 ms.
- An event that is not a move has no fastest moment: `"peak"` places the loudest point on the frame of the event itself. That holds for `sfx()` too: the loudest point of such a sound lands on its `at`.
- **`"follow"`** reads the way of the move (`track`): before the move the pan is where the move starts, after it where the move ends. The power stays the same while the pan moves. An event without a way, which is every event but a move, is panned where it is.
- A sound that is placed on the peak or on the end, and does not follow, is panned where the node is on that frame.
- **`"duration"`** compares the length of each take as recorded with the `dur` of the event. A take is not stretched: give the sound takes of a few lengths. The gain still comes from the speed of the move, on the `speed` curve.
- The rules of the bank count a sound at the moment of its event, whatever its anchor: the gaps and the caps are about the starts of events. Only the voices at once are counted by when the sounds are heard.
- A bank that uses none of these fields gives the track it gave before, byte for byte.

### The track

- **48 kHz, stereo, 24-bit PCM WAV, exactly as long as the shot:** 800 samples for every frame.
- A sound starts on the first sample of the frame of its event. With the anchor `"peak"` or `"end"` it is its loudest point that lands on the first sample of the frame it is placed on.
- **Pan follows x on screen,** with constant power; in the middle of the frame both channels have the gain of the sound. A sound stays where it is placed, unless its pan follows the node.
- A sound that is still heard when the shot ends is cut there, with a fade of 10 ms.
- **The same scene, bank and seed give the same bytes.** The jitter of a sound comes from the seed of the shot and the id of its event, so an event more or less does not change the others.
- Nothing is limited or compressed. The report gives the peak of the mix and the number of samples that had to be held at full scale; when there are any, lower the gains.

The report is printed, and written in full to `out/<shot>/sfx.json`:

| In the report | Meaning |
|---|---|
| `events`, `heard` | the events of the shot, and how many of them are heard |
| `starts`, `startsPerMinute` | the accents: the sounds that the limits of the whole track count, which is every sound but those that stand apart; and how many of them start per minute of the shot |
| `mostStarts`, `startsWindow` | the most accents that start within any stretch of `startsWindow` seconds: the window of the rule `starts` |
| `mostVoicesAtOnce` | the most accents heard at one moment |
| `showerStarts`, `showers` | the sounds that stand apart, and their runs. A shower has its `sound`, the `id`, `node` and `time` of its first start, its `seconds` (to the end of its last sound), its `starts`, and `mostStartsInASecond` and `mostVoicesAtOnce` |
| `silent`, `muted` | events of kinds the bank keeps silent; events the scene muted |
| `dropped` | for each rule (`unseen`, `small`, `slow`, `weak`, `merged`, `kind-gap`, `crowd`, `sound-starts`, `sound-voices`, `gap`, `starts`, `voices`) the events it took out, each with the event that is heard instead where the rule names one |
| `byKind` | for each kind: its events, and how many of them are heard |
| `voices` | every sound of the track: the id of its event, its time and kind, the `node` it comes from (null for a sound placed by hand without one), the sound and its take, gain, pitch, pan and length; for a sound of a shower also `shower`, its place in `showers`. `time` is when the sound starts to be heard. A sound placed by its loudest point also has `anchor` (`peak` or `end`) and `at`, the moment that point lands on; a pan that moves has `panTo`, where it is when the sound ends (`pan` is where it starts) |
| `peak`, `clipped` | the largest sample of the mix (1 is full scale), and the samples above it |
| `rules`, `soundRules` | the rules as they were applied; the rules that sounds set for themselves, by the key of the sound |

The printed report lists the accents one by one, each with its node, and every shower in one line. A sound that is fitted says so in its line: `pan -0.27 to -0.60`, and `its loudest point on the peak, 4.20 s; take 1, 0.69 s`.

### The sound sheet

```
skink3 sfx <scene> --bank bank.json --sheet [--cols 4] [--tile 480]      -> out/<shot>/sfx_sheet.png
```

The sheet shows which event each sound belongs to, for an author who cannot hear the track. It has one tile for every sound, in order of time:

- **The picture** is the frame the sound is placed on: where it starts, or, with the anchor `"peak"` or `"end"`, where its loudest point lands.
- **A ring** goes around the node the sound comes from, where it is on that frame, as large as the node gets during the event. A link and an emitter get a small ring at the place of the event: the end of the link, the place of the burst. A sound placed by hand without a `node` has no ring.
- **Written on the tile** are the time, the frame and the key of the sound; then the kind of event and the id of the node (`placed by hand` without one), and for a contact the other body: `contact  marble-3 on jar`.
- **A move has an arrow:** the way of the node from the first frame of the move to its last, with a head where it ends. A move of less than 40 px has none.
- **A sound placed by its loudest point** says so in a third line: `loudest on the peak of 2.00-2.80 s`, with the span of the move. The ring is then where the node is at that moment, on its way along the arrow.
- **A shower is one tile,** at its first start, with a dashed ring and a line of its own: `shower: 40 starts in 3.5 s`.

Read it tile by tile. Is the ring on the thing a viewer would take for the source of that sound at that moment, and does the sound suit what the thing does there? For a whoosh: is the ring where the thing is at its fastest, and does the arrow show a move a viewer sees? A sound whose ring holds nothing a viewer sees act is a sound to mute (`sound: false`) or to move. A pour that shows as a few single tiles is a few accents: give its sound `rules`, and set it `apart`.

- An `appear` starts while its node is still invisible, so its ring is empty on that frame: it marks where the node is about to be.
- The writing is in the bottom-left corner of a tile, and in the top-left one when the ring is down there.
- The sheet holds at most 60 tiles, the first in time, and the command says how many sounds are left out. `--cols` sets the tiles in a row, `--tile` the width of a tile in px.
- With `--out` the sheet is `<out>.sheet.png`, next to the track.

### What sound does not do

- No narration, no music and no mix of a film: the track of a shot holds its sound effects and nothing else.
- No reverb, no filter, no change of a sound over its length.
- A sound follows its node only as a move with `pan: "follow"`; any other stays where it is placed. It cannot loop for as long as something lasts, and it is not stretched to the length of a move: the bank picks among takes.
- Nothing is heard of what a shot's last sound would do after the shot: a film that puts its shots end to end cuts each track at the cut.

## Command line

```
skink3 <command> <scene module> [options]

check   the palette's own rules, string tables, glyphs and text fit in every language; the reviews in short   [--bank <bank.json>]
bake    simulate physics, springs and particles; write the cache        [--force]
still   frames as PNG          --frame <n[,n...]> | --time <s[,s...]>   [--hash] [--alone]
guide   a plate's layout       --time <s> [--margin 0.04] [--layers <id[,id...]>]   out/<shot>/guide_<frame>_<lang>.png (plateFit)
strip   a motion strip         --from <frame> [--count 12] [--step 2] [--cols 6] [--tile 480] [--crop x,y,w,h] [--alone]
sheet   a contact sheet        [--cols 6] [--rows 5] [--frames n,n,...] [--lang a,b] [--tile 480] [--crop x,y,w,h] [--alone]
render  an mp4                 [--workers n] [--chunk f] [--from f] [--to f] [--encoder x264|nvenc] [--hashes] [--reuse-scene] [--force]
motion  the motion review      [--pictures [--top 3]]                   report as text, and as JSON in out/<shot>/motion.json
physics the physics review     [--pictures [--top 3]]                   report as text, and as JSON in out/<shot>/physics.json
rig     the characters' rig    [--from f] [--to f] | [--time s,s]       fails on a part that changed shape (CHARACTERS.md, The rig check)
trail   a ghost trail          --node <id[,id...]> [--from f] [--to f] | [--time s,s]  [--every k] [--space stage|screen]
graph   a speed graph          --node <id> | --camera   [--from f] [--to f] | [--time s,s]
events  the events of the shot                                           as JSON in out/<shot>/events.json
sfx     the sound track        --bank <bank.json> [--sheet [--cols 4] [--tile 480]]   a WAV, and its report as JSON in out/<shot>/sfx.json
queue   the machine's render queue: memory, or places on macOS   (takes no scene module)

common  --lang <tag>  --width <px> (default 1920)  --cpu  --out <file>  --cache <dir>
```

- Inside the engine repository the command is `node bin/skink3.mjs`; from a repository that depends on the engine it is `npx skink3`.
- Output goes to `./out/<shot id>/`, the bake cache to `./cache/`, both relative to the directory the command is run from.
- `still`, `guide`, `strip`, `sheet`, `render`, `check`, `motion`, `physics`, `rig`, `trail`, `graph`, `events` and `sfx` bake first if the cache is missing or stale.
- `check --bank <bank.json>` also holds the sound keys of the shot against that bank; `sfx` writes `out/<shot>/<shot>_sfx.wav`, or the file `--out` names, with its report next to it; `sfx --sheet` also writes the sound sheet, `out/<shot>/sfx_sheet.png`: which event each sound belongs to (see Sound).
- `--crop` is in stage units with the origin at the **top-left** corner of the frame (unlike scene coordinates).
- `sheet --lang en,x-long --frames 700,880` puts the same frames side by side in several languages: the way to review a translation.
- `--hash` and `--hashes` print or write the SHA-256 of each frame's raw RGBA pixels, for determinism checks.
- `render --reuse-scene` builds an expensive scene module once for the parent render. Each chunk compiles the same description, including localized strings, from a temporary file created after the parent checks the scene. Workers verify the entire file's digest, engine version, source path and compiled scene hash. A worker falls back to loading the source if the description cannot be shared. The temporary file belongs to one render and is removed when its workers finish or fail.
- `--alone` (`still`, `strip`, `sheet`): every frame is the frame a still of it alone draws, whatever the process drew before it. Without it that holds as well: every path the engine keeps from frame to frame is drawn as a copy of each frame's own, and a small curved path that is not convex (the crescents of a small lit shape) as a copy of each frame's own past ten segments, so what the drawing library kept of it in another frame, by its object or by its points, is not used. With it, each frame after the first waits until the GPU has rested that long (`GPU_FORGETS_MS`, 1.25 s), so a still of 21 frames takes about 25 s longer. A still of one frame is alone anyway. Every other command refuses it; a render draws its frames in a row (see "The render queue").
- `render` reports its progress: a line rewritten in place on a terminal, a line every five seconds otherwise.
- If one render worker fails, the others are stopped at once, no further chunk is started, the partial files are removed, and the command exits with code 1 and a message naming the worker's frame range.
- Drawing processes share machine-wide resources. See "The render queue" below.

### The render queue

Every drawing process of the machine passes one queue before it loads its scene. The queue is chosen by the system: Windows and Linux use the memory queue, and macOS uses the place queue. `SKINK3_QUEUE=memory` or `SKINK3_QUEUE=places` overrides the choice, for tests and emergencies. Both keep their state in `SKINK3_SLOT_DIR`, each in a file of its own, under the same lock.

The memory queue (Windows and Linux):

- Each group can draw with four workers across renders, stills, strips, contact sheets and review images. Use `--group` or `SKINK3_RENDER_GROUP` to set its name. Otherwise a checked-in `.skink3-render.json` can assign one group to related scenes, including language versions. Scene paths in an unconfigured project each have their own group.
- A repository policy has a `namespace` and an ordered `groups` array. Each rule has a `path` regular expression and a `group` template. Captures in the path can be used as `$1`, `$2` and so on. Paths start at the checkout root and use forward slashes. The first matching rule applies. Equivalent worktrees share the same group when they use the same namespace and rule. A linked Git worktree without a local policy can use its primary checkout's policy.
- Workers reserve estimated peak RAM and VRAM in one machine-wide transaction before scene loading. An encoder's buffers, frame readback, and review sheets contribute to the estimates. The default floors are 5 GiB available physical RAM and 2 GiB available VRAM. Set `SKINK3_FREE_RAM_GB` and `SKINK3_FREE_VRAM_GB` to change them. Windows committed virtual memory and pagefile headroom are separate measurements outside this guard. The reservation holds through the last draw and encoder exit.
- Live GPU memory comes from NVIDIA's NVML device-wide free-memory reading via `nvidia-smi`. It includes observed memory pressure from other applications on that device. Set `SKINK3_GPU_INDEX` when more than one NVIDIA GPU is visible. The index must match the device used to draw or encode. Under Windows WDDM the queue charges the full active VRAM estimates because the NVIDIA reading offers no reliable per-process attribution. When live readings are unavailable, `SKINK3_GPU_BUDGET_GB` sets a static capacity for all active VRAM estimates and the floor. Size it to allow for other applications' VRAM use. CPU drawing with x264 requires no VRAM. If Skia can only use its CPU backend, its automatic fallback still works.
- Admission deducts outstanding reservations from observed available memory. It charges a reservation in full when the sample cannot attribute existing use to it. Other applications can allocate memory after sampling. A worker reports an observed floor breach and can finish work covered by its lease. Further work requiring the scarce resource waits until admission fits. If a worker needs to enlarge its estimate and no capacity remains, it fails and the render removes its partial chunks. Short work can use spare capacity while an older request waits. Once the older request has waited three seconds, it gets priority on the resource it needs.
- `skink3 queue` shows free memory, outstanding reservations, active and waiting workers, and their groups. All checkouts share `SKINK3_SLOT_DIR`, which defaults to `%LOCALAPPDATA%\skink3\render-slots` on Windows or `~/.cache/skink3/render-slots` on other systems, using `XDG_CACHE_HOME` when set. Keep the same budget and floors for checkouts sharing the queue. Finish draws on the previous slot-based engine before switching to this one.
- `--chunk` sets a chunk's maximum length (900 frames at 1920 wide and 225 at 3840). `--chunk 0` requests one chunk per worker. The scheduler preserves GPU and CPU chunk boundaries. The legacy `SKINK3_RENDER_SLOTS` setting still influences GPU chunk boundaries. Chunk boundaries can affect a few curved-edge pixels in GPU output, and each chunk starts with a key frame.

The place queue (macOS). A Mac's CPU and GPU share one memory, the shared GPU limits drawing long before memory does, and the count of free pages leaves out the memory macOS reclaims at once. So this queue counts drawing processes, not memory:

- Each drawing process takes one place in one of two lanes. The long lane holds a render's chunk workers and drawing commands of more than 60 frames; `SKINK3_MAC_RENDERS` sets its size (default 4). The short lane holds drawing commands of at most 60 frames: stills, strips, sheets, the pictures of `motion` and `physics`, the sound sheet, trails and graphs; `SKINK3_MAC_SHORT` sets its size (default 4). Each lane is first come, first served, so short work never waits behind long work. A render's parent process draws nothing and takes no place; each of its workers takes a long place. Commands that draw nothing pass at once.
- There are no memory estimates and no VRAM budget: the GPU draws through Metal. `--group` and `SKINK3_RENDER_GROUP` still name the work in `skink3 queue`, but they limit nothing.
- No new place is granted while macOS reports memory pressure above normal (`kern.memorystatus_vm_pressure_level` above 1). The request waits and says so; it never fails for it. The level is read at most every 500 ms for all processes. A level that cannot be read admits as normal pressure does.
- A place whose process has died is freed. If it registered an encoder, the place is held until that encoder exits too.
- `render --workers` defaults to 1, one long place per render. A larger `--workers` still works, with each worker taking a long place. Chunk boundaries follow `--workers` and `--chunk` as on the other systems.
- `skink3 queue` shows the size of each lane, its holders and its waiting requests, with their commands, and the memory pressure.

Example repository policy:

```json
{
  "namespace": "example-studio",
  "groups": [
    { "path": "^films/([^/]+)(?:/|$)", "group": "$1" }
  ]
}
```

## From another repository

A production repository depends on a checkout of the engine (`"skink3-engine": "file:../skink3-engine"`), keeps its own scenes, palettes and string tables, and imports from the package name:

```ts
import { shot, layer, circle } from 'skink3-engine';
```

Run `npm ci` in the engine checkout too. The dependency must stay a link (npm's default for a `file:` directory); a copy inside `node_modules` cannot be loaded, because Node does not strip types there. For type checking, a `tsconfig.json` with `"module": "nodenext"`, `"allowImportingTsExtensions": true`, `"noEmit": true` and `"skipLibCheck": true` works.

## Programmatic use

Everything the command line does is exported: `compileShot`, `bakeShot`, `ensureBake`, `evaluate`, `runChecks`, `frameRaw`, `framePng`, `plateGuide` (`guide`), `renderSheet`, `renderParallel` (with `renderPlan` and `chunkFrames`, how it splits a render), `loadShot`, for the motion review `sampleMotion`, `reviewMotion`, `formatMotionReport`, `renderTrail`, `renderGraph`, `motionPictures`, and for the physics review `reviewPhysics`, `formatPhysicsReport`, `physicsPictures`, `renderCloseUp`. `evaluate(compiled, bake, frame, lang)` returns the display list of a frame and is a pure function. `alone: true` in the options of `frameRaw`, `framePng` and `renderSheet` is `--alone`.

What a test or a tool of a production usually reads:

```ts
import { bakeShot, compileShot, computeWorld, evaluate, flatItems, FPS, posesFromBake } from 'skink3-engine';

const c = compileShot(spec);            // spec: what shot() returned
const bake = await bakeShot(c);         // in memory; ensureBake(c, cacheDir) uses the cache on disk
```

| What | Where |
|---|---|
| length | `c.frames` (frame *n* is the moment *n* / `FPS`) |
| a node | `c.byId.get(id)`: `index`, `node` (the data the factory returned), `layer`, `parent`, `bodySlot`, `springSlot`, `emitterSlot` (-1 when it has none) |
| slots | `c.bodies`, `c.springs`, `c.emitters`: node indices by slot; the same order as `bake.header.bodies`, `.springs`, `.emitters` (node ids) |
| a rigid body at a frame | `bake.bodyX(slot, frame)`, `bake.bodyY(slot, frame)`, `bake.bodyRot(slot, frame)` (radians), in the units of the bodies' layer |
| contacts | `bake.header.events`: `{ frame, time, a, b, x, y, impulse }` per contact, in order of time; `a` and `b` are node ids, `x`, `y` the place in the layer, `impulse` the peak normal impulse |
| particles of an emitter at a frame | `bake.particlesAt(slot, frame)`: `x, y, radius, colour index` per particle, in the layer's units |
| any node at a frame | `computeWorld(c, frame, posesFromBake(bake))[index]`: `{ x, y, rot, scale }` in the space of the node's **layer** (not the screen; `rot` in radians). For a label: the tip of its tail |
| what is drawn at a frame | `evaluate(c, bake, frame, lang).layers[i].items`, a tree in draw order; `flatItems(items)` opens the groups. A leaf has `kind` (`'shape'`, `'eye'`, `'link'`, `'label'`, `'particles'`), `node` (the compiled node: `node.id`), and for shapes and eyes `xf` (as above) and `alpha` (its opacity down the tree); an eye also has `look` and `open`. A node that is hidden is simply not in the list |
| a layer on screen | `evaluate(...).layers[i].view`: `{ zoom, tx, ty }`, screen = layer × zoom + (tx, ty) |
| the style defaults | `PHYSICS_DEFAULTS`, `CAMERA_DEFAULTS` |
| the hard cuts | `c.cuts`: the first frame of each picture after the first, in order (left out without a cut); `sampleMotion(...).seams` marks them |

`evaluate` wraps what it draws in four kinds of items besides the leaves: `'group'` (a node that is not fully opaque, with its `opacity`), `'clip'` (nodes drawn inside the outline of a shape), `'stretch'` (a node that is being squashed) and `'plane'` (what lies in a plane of a perspective layer, with the `map` of that plane at the frame). `flatItems` opens all four; what it takes out of a plane it gives as the layer sees it (`seenThrough(item, map)`).

For a perspective layer, `c.spatial` says that the shot has one and `c.layers[i].persp` is the track of its camera. `eyeOf(perspAt(track, seconds))` is the camera at a moment; `project(eye, [x, y, z])` gives where a point of the space is drawn on the layer (`x`, `y`), how large one unit is there (`k`; 0: not drawn) and how far it is (`far`). `planeMap(eye, origin, axes)` and `planePoint(map, [u, v])` do the same for a point of a plane. `computeWorld(c, frame, poses, places)` with `places = newPlaces(c)` also fills in where the nodes lie in the space (`places.point`, three numbers per node index) and in their planes (`places.flat`, `places.planes`), and `drawOrder(c, layer, seconds, places)` gives the node indices of a layer that orders what it draws, in draw order.

For the render queue, `queueKind()` says which queue the machine uses (`'memory'` or `'places'`). `queueConfig()` reads the environment and `queueState(config)` reports the memory queue's usage; `placesConfig()` and `placesState(config)` do the same for the place queue, and `acquirePlace(config, { what, lane })` takes a place in the `'long'` or `'short'` lane. Wrap a drawing process in `acquireRenderLease(config, { group, what, memory })` before loading its scene: it takes the queue of the machine, and in the place queue a short place when `short` is set, a long one otherwise, and none when `draws` is false. Call `verify()` after loading and around expensive rendering phases, register any encoder with `trackChild(pid)`, and call `release()` in a finally block. `renderParallel` accepts a `group` that its child workers inherit. Older assemblers can still call `startMasterGpuJob()`. It returns `null` because their render workers now reserve shared memory individually.

For colour, `checkPalette(palette)` returns the rules of a palette that are broken, `colourDistance(a, b)` the difference of two colours in lightness and in colour, and `reviewContrast(c, bake)` the contrast review of a shot that asks for one (null otherwise); `runChecks(c, bake, langs, { contrast: true })` adds it to the checks.

For text, `BUNDLED_FONTS` lists the bundled families in the order they are tried for a character, `fontOf(char)` and `missingGlyphs(text)` answer from their character maps, and `checkGlyphs(c, langs)` is the check `runChecks` makes of the strings a shot uses.

For subtitles, `cuesFromWords(words, options)` turns the word timings of a narration (`[{ w: 'Hello.', start: 0, end: 0.4 }, ...]`) into subtitle cues: lines of a set length, breaks at the ends of sentences and at pauses. Its options, with their defaults: `maxChars` (42) a line, `maxLines` (2) a cue, and `pause` (0.5), the seconds of silence at which a cue ends. A full stop ends a sentence unless the word is made of initials, single letters with full stops ("J.P.", "U.S.", "e.g."), or is one of `abbreviations`: the words the language of the narration writes with a full stop ("Mr.", "St."), each with its stop, listed by the caller. The engine has no list of its own, and none is the default. `minSeconds` (1): a cue stays that long when the next one leaves room, and a cue that cannot (a lone word after a pause, with the next sentence right behind it) is joined to its neighbour in the same sentence when the two fit one cue; `minSeconds: 0` leaves every cue as it was cut. `formatSrt`, `formatVtt` and `formatYtt` write the cues out; see `src/text/subtitles.ts`. `formatYtt(cues, { color, edge, ... })` needs the colour of the text and of its outline: the engine has no colour of its own for a subtitle.

For sound, `sceneEvents(c, bake)` returns the events of a shot, `loadBank(file)` reads a bank, and `renderSound(c, bake, bank)` returns the track (`wav`: the bytes of the WAV file), its `plan` and its `report`. `planSound`, `mixVoices`, `readWav` and `writeWav` are the steps it is made of; `SOUND_RULES` and `SOUND_CURVES` are the defaults. `showersOf(plan.voices)` gives the showers of a plan, `takePeak(take)` measures the loudest point of a take, and `renderSoundSheet(c, bake, plan, options)` draws the sound sheet (`soundTiles`, `tileCaption`, `tileRing` and `tileArrow` are what is on it). See `src/audio`.

## What is not there yet

No dissolves or wipes between shots (a hard cut inside one shot is `cut`), no narration, no music and no mix of a film's sound, no keys anchored to words, no bubbles, no scripts beyond Latin, Cyrillic and Greek, no right-to-left text, no double arrows or geometric shapes in the bundled fonts, no soft bodies, ropes with weight, flocks or fluids, no motion blur (particles can be drawn as streaks), no blending of overlapping moves, no size that follows a move which settles, a hop or keys of speed (a size on a profile follows the plain profiles), no corners with different radii, no bodies that are keyed until they are let go (a kinematic body is keyed throughout) and none that can be retired, no way for a scene to follow a baked quantity (the height of a pile), no solid bodies with faces that hide each other (a body with a `rise` is a top over one flat side, drawn in the order of the list), no cast shadows and no light in the space of a perspective layer, no shadow of a group cast onto a wall, no texture or grain on a fill, no globe seen from close by (a globe is seen from far away, its things on it keep their size), no heights on a globe, no raster plate on a globe, no plate review that takes clips or what is drawn over a plate into account, no turn of a standee between its drawings (its front, three quarters and side are swapped at the narrowest of a squash), no motion smear on its turn, and no fabric of a city that changes its level of detail by itself through a deep zoom (two fabrics, faded one into the other, do it). See the roadmap in the README.
