# Principles

These rules hold for every part of the engine and for every scene built with it.

**The switch to the new graphics** (the owner, 2026-12-09). The engine moves from simple forms to cartoon characters built from parts, with ink outlines, cel light, faces that talk, rich animated sets and a cut every 2.5–4 s. The engine is changed, not extended beside itself: old scenes need not render the same, and a default changes where the new look needs it. Determinism, general code, English, exact pins and commits by explicit paths stay.

## 1. Characters from parts, flawless motion

The engine draws cartoon characters and rich sets (the owner, 2026-12-09; it drew only simple forms before). Drawing must be perfect, so motion must be perfect too: no glitches, no crooked or unclear movement. A character is built from parts, and each part is simple enough that its correct motion is computed, not guessed.

- **Parts.** A head, a body, limbs drawn as one smooth stroke through their joints, gloved hands of three fingers and a thumb, shoes, and a face: brows, eyes and a mouth that talks. Every part has an ink outline and cel light (principle 5); a group of parts can share one outline, so where a limb crosses the body there is no seam.
- **Hands are gloves.** A hand has three fingers and a thumb, and no more. It takes one of a few poses (relaxed, open, wave, flat, fist, thumbs up, grip, point), each a fixed drawing, and changes between them at once, on a frame; its fingers never cross or tangle. A mitten (a palm and a thumb) is the simpler hand, for far crowds.
- **Limbs bend in the right way.** A limb that reaches for a place is solved (two segments, analytic), so a hand lands where it is sent and a knee or an elbow never bends backwards. A walk keeps each shoe planted while it carries weight.
- **Faces act.** Brows, eyes and a mouth make an expression; the mouth follows the voice. An expression changes at once on a frame (`swap`), as an animator's drawing does, and that change is intended, not a jump.
- **Motion stays flawless.** Poses come with anticipation, overshoot and settle; secondary motion is on springs; a held object follows the hand that grips it. Where viewers know precisely how something moves and the engine cannot yet move it right, the scene does not show that motion.
- **Sets are rich.** Gradients, soft light on walls, depth of field and a living background are part of the look; a chalk-like texture of a stroke is allowed where it is drawn by hand.

## 2. Determinism

- Frame *n* is a pure function of the scene description, the bake cache and *n*.
- Everything with history (physics, particles, springs, flocks) is simulated in a bake step with a fixed timestep and fixed seeds, and stored per frame.
- Dependency versions are pinned exactly. Rapier snapshots are not compatible across versions, so the bake cache is keyed by engine and physics versions.
- Consequences: any single frame can be rendered for review, chunks render in parallel on all cores, and "before / after" comparisons work pixel by pixel.

## 3. Text is data (multilingual by design)

- Scenes contain no on-screen text, only keys into per-language string tables.
- Labels, bubbles, titles and counters size and wrap themselves to the string. Pre-render checks catch overflow and overlaps in every language.
- Fonts are open (OFL) and cover the needed scripts: Latin, Cyrillic, Hangul, CJK, right-to-left Arabic, Devanagari and others. Noto is the fallback family.
- A translated narration has different durations, so shot timing and word-anchored events are re-derived from each language's voice. Physics is re-baked deterministically with the same seeds.
- Each language gets its own subtitles. Re-rendering a language is one command.

## 4. Motion like an animator

- A scene states intents. The engine turns them into curves with anticipation, arcs, overshoot and settle, and staggers reactions across groups.
- Secondary motion comes from second-order dynamics on rig nodes (frequency, damping, response), with presets such as heavy, light, springy and viscous.
- Solvers are tuned for readability: lower gravity, more drag, softer impacts, slower than real.
- Chaos is directed: a body follows animation until it is released, goal forces guide it in the last moments, and a seed search picks the take that fits the composition.
- **Some changes are instant on purpose.** A drawing that changes on a frame (an expression, a hand pose, a thing that appears or goes) is stated with `swap`, `show` or `hide`, and the motion review takes it as intended. A step in any other motion is still a jump.
- **An impact shakes.** `shake` moves the camera, or a layer by its weight, on a seeded curve that decays: the same scene gives the same pixels.

## 5. Cel light from the shape

- One light direction per shot.
- **Cel light:** a shape takes two tones, its fill and its shade, parted by a terminator that is hard or soft. There is no glossy highlight by default; a scene may ask for one.
- The shade comes from the shape and the light, never drawn by hand: the shape minus the shape shifted toward the light, or its soft-edged form; deep shades stack. A rim of light, where a scene asks for it, is the shape minus the shape shifted away.
- **Ink outlines** are strokes of a constant width on screen, at any zoom; a group of parts can be outlined as one silhouette.
- Shades are darker and more saturated; lights are lighter and less saturated. The hue each leans to is the palette's to set.
- Sets may take a soft cel light and gradients. Glowing things get a line, a halo and a lift of the background.

## 6. Measured look and pace

Target norms (checked with `tools/metrics` on renders):

| Metric | Target |
|---|---|
| Frame rate | true 60 fps, no duplicated frames in motion |
| Fully static frame pairs | 3–9 %; no hold longer than ~4 s |
| Camera drift (median) | 0.3–0.7 px per frame at 1080p |
| A camera setup | holds 2.5–4 s, mostly with a slow push in |
| Cuts | at the starts of phrases of the narration |
| Texture | clean vector and gradients; a chalk-like texture on strokes drawn by hand is allowed |

These are norms of motion, pace and the frame. Colour has none here: it is the production's (principle 10). `tools/metrics` still measures the tone of any video, as numbers to compare, not to obey.

## 7. Checks that can be trusted

- A check reports what a viewer would see as wrong, and nothing else. A finding on a sound shot is a bug of the check; so is a defect that it has no finding for.
- Every kind of finding is proven by a test that plants its defect and by sound scenes next to it that must stay clean.
- **The physics checks grow with the physics.** Any change to the physics of the engine (a new kind of body, a solver, a constraint, a setting) updates the physics review and its tests in the same piece of work: the geometry it works out, the detectors that apply, a planted defect and a sound scene for what is new. The list of what follows from which change is in [PHYSICS-REVIEW.md](PHYSICS-REVIEW.md#when-the-physics-changes).

## 8. A reference that follows the code

- [QUICK-REFERENCE.md](QUICK-REFERENCE.md) is the page a scene author reads instead of the whole guide: every feature with its defaults and an example, the command line, how to read the reviews, and an index of the guide by question.
- **Whoever adds or changes a feature updates it in the same commit:** an export for scenes, an option or its default, a command or a flag of the CLI, a kind of finding, a section of the guide. The guide ([SCENES.md](SCENES.md)) gets the full text.
- **A test holds it to the code.** `test/quick-reference.test.ts` fails and names what is missing, runs every example, and holds every default the page shows against the engine.
- **It stays short.** The same test caps its length. What does not fit goes to the guide, and the page points to the section.

## 9. Sound in measure

- **A film is never crowded with sound.** A sound marks an event that matters; it is not a click every second.
- Only what is seen sounds. Small and slow moves are silent. A crowd of events sounds as a few.
- One event makes one sound.
- **A pour may be heard as it is seen.** Where the crowd is the point of the picture, a sound can stand apart from the limits and be a shower of impacts, beside the accents and never in their place.
- **A sound fits what it sounds for.** The whoosh of a move has its loudest point on the fastest moment of the move, goes across with the thing and lasts about as long. The engine reads the motion from the scene; how a sound is laid on it is data of the bank.
- **Every sound has an event the author can see.** The report names the node of each sound, and the sound sheet shows the frame and the node it belongs to: an author who cannot hear checks the track by eye.
- The engine holds no sounds: a production brings its bank. The limits (thresholds, gaps, caps, priorities) are data of the bank, and the defaults in the engine are quiet rather than busy.
- Sound never changes a pixel or a bake.

## 10. Colour belongs to the production

- **The engine holds no colour and no rule about colour.** A palette is the scheme of a channel or of a series. Every colour of a frame is one of the shot's palette or derived from one; none is written in the engine code that draws a frame. A test scans the sources for one.
- **Rules are the production's.** A production may declare rules for its palette, and thresholds for the contrast of its shots, in its own palettes and shots. With none declared the engine checks none.
- A role of a palette is a name, not a band of lightness or of hue.
- Review pictures (graphs, trails, close-ups, sheets) have colours of their own: they are no frame of a video.
- One default remains, for a palette that does not name its own: the two hues the automatic light leans to. A palette replaces them with `tones`.
