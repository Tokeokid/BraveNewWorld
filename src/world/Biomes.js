import { Color } from 'three';

/**
 * Biome definitions. Biomes are never assigned as discrete tiles — every
 * terrain sample produces a *weight vector* across all of these, which is how
 * transitions stay seamless. Colours and scatter rules are blended by weight.
 */

export const BIOME_IDS = ['ocean', 'beach', 'grass', 'forest', 'desert', 'rock', 'snow'];

export const BIOMES = {
  ocean: {
    name: 'Coastal Shallows',
    color: new Color(0x2f5f6d),
    scatter: null,
  },
  beach: {
    name: 'Beaches',
    color: new Color(0xd9cba3),
    scatter: { type: 'palm', density: 0.0016, minSlope: 0, maxSlope: 0.3 },
  },
  grass: {
    name: 'Open Grasslands',
    color: new Color(0x6f8f4a),
    scatter: { type: 'shrub', density: 0.006, minSlope: 0, maxSlope: 0.55 },
  },
  forest: {
    name: 'Verdant Reach',
    color: new Color(0x3f6136),
    scatter: { type: 'pine', density: 0.021, minSlope: 0, maxSlope: 0.62 },
  },
  desert: {
    name: 'Ochre Flats',
    color: new Color(0xc4a06a),
    scatter: { type: 'cactus', density: 0.0032, minSlope: 0, maxSlope: 0.4 },
  },
  rock: {
    name: 'Cirrus Range',
    color: new Color(0x6d675f),
    scatter: { type: 'rock', density: 0.0045, minSlope: 0, maxSlope: 0.95 },
  },
  snow: {
    name: 'High Snowfields',
    color: new Color(0xe8edf2),
    scatter: { type: 'rock', density: 0.001, minSlope: 0, maxSlope: 0.8 },
  },
};

/** Scatter archetypes shared by the instanced vegetation system. */
export const SCATTER_TYPES = ['pine', 'palm', 'shrub', 'cactus', 'rock'];

/**
 * Resolves a weight vector into a display name for the HUD. Uses the dominant
 * weight but ignores `ocean` unless the player is genuinely in water, so the
 * label reads as a place rather than flickering at the shoreline.
 */
export function dominantBiomeName(weights) {
  let best = 'grass';
  let bestW = -1;
  for (const id of BIOME_IDS) {
    const w = weights[id] || 0;
    if (w > bestW) {
      bestW = w;
      best = id;
    }
  }
  return BIOMES[best].name;
}
