// Smoke: soft puffs that rise, grow and fade, drifting on a slow swirl. An emitter of puffs with the settings that
// make it read as smoke; any option of an emitter given here wins over them.

import { emitter } from '../scene/build.ts';
import type { EmitterNode } from '../scene/types.ts';

type EmitterOptions = Parameters<typeof emitter>[0];

/** The settings of smoke, before the options given: puffs born at a little below full and fading out as they grow. */
export const SMOKE_DEFAULTS = {
  rate: 5,
  size: [24, 56],
  life: [2.6, 4],
  direction: -90,
  spread: 26,
  speed: [45, 85],
  gravity: [0, -16],
  drag: 0.5,
  fade: [0.6, 0],
  turbulence: { strength: 24, scale: 220, speed: 0.25 },
} as const;

/**
 * Smoke: an emitter of soft puffs (`shape: 'puff'`) that rise, grow to their size and fade away. Give its id and
 * colours; the rest are the settings above, and any option of `emitter` overrides them (at, attach, area, rate, from,
 * until, prewarm, ...).
 */
export function smoke(o: Omit<EmitterOptions, 'size' | 'life'> & Partial<Pick<EmitterOptions, 'size' | 'life'>>): EmitterNode {
  return emitter({
    ...SMOKE_DEFAULTS,
    size: [...SMOKE_DEFAULTS.size],
    life: [...SMOKE_DEFAULTS.life],
    speed: [...SMOKE_DEFAULTS.speed],
    gravity: [...SMOKE_DEFAULTS.gravity],
    fade: [...SMOKE_DEFAULTS.fade],
    turbulence: { ...SMOKE_DEFAULTS.turbulence },
    shape: 'puff',
    sizing: 'grow',
    ...o,
  } as EmitterOptions);
}
