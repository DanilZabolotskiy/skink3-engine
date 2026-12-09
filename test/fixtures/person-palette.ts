// The palette of the people fixtures: skins, clothes and hair over a dark ground.

import { definePalette, hsv } from '../../src/index.ts';

export const palette = definePalette({
  deep: { ink: hsv(240, 0.7, 0.14), night: hsv(250, 0.8, 0.2), coal: hsv(240, 0.3, 0.16) },
  dark: { ground: hsv(258, 0.6, 0.34), slate: hsv(220, 0.4, 0.3), brown: hsv(24, 0.6, 0.3), olive: hsv(70, 0.5, 0.35), chestnut: hsv(25, 0.62, 0.36), umber: hsv(20, 0.55, 0.42) },
  mid: { ocean: hsv(214, 0.7, 0.75), jade: hsv(160, 0.6, 0.6), rose: hsv(330, 0.6, 0.75), mist: hsv(250, 0.35, 0.62), clay: hsv(16, 0.6, 0.7), denim: hsv(220, 0.55, 0.62), grey: hsv(230, 0.08, 0.62), tan: hsv(24, 0.45, 0.82), cocoa: hsv(22, 0.55, 0.6), ginger: hsv(14, 0.75, 0.7) },
  accent: { amber: hsv(42, 0.85, 0.98), coral: hsv(8, 0.72, 0.95), aqua: hsv(176, 0.72, 0.9), lime: hsv(90, 0.6, 0.85), red: hsv(354, 0.75, 0.88), gold: hsv(44, 0.55, 0.92) },
  light: { snow: hsv(222, 0.05, 0.99), sky: hsv(205, 0.25, 0.95), sand: hsv(40, 0.2, 0.96), peach: hsv(28, 0.2, 0.98), beige: hsv(25, 0.32, 0.95), silver: hsv(230, 0.05, 0.82) },
});

/** The skins and hair colours of the fixtures. */
export const SKINS = ['light.peach', 'light.beige', 'mid.tan', 'mid.cocoa', 'dark.umber'] as const;
export const HAIRS = ['deep.coal', 'dark.chestnut', 'accent.gold', 'mid.ginger', 'light.silver'] as const;

/** The face every person of the fixtures has. */
export const FACE = { ink: 'deep.ink', white: 'light.snow', eyes: 'oval', iris: 'dark.brown' } as const;
