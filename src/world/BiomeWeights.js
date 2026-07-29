import { clamp, smoothstep } from '../core/MathUtils.js';

/**
 * The single definition of how height, slope and climate become biome weights.
 *
 * This is imported by the terrain field (gameplay, HUD), the chunk builder
 * (vertex colours) and the world atlas (map image). It lives on its own,
 * dependency-free, specifically so those three can never disagree — an earlier
 * revision duplicated the rules and the map immediately drifted out of step
 * with what the player was standing on.
 *
 * Weights always sum to 1, and every term is a `smoothstep`, which is what
 * makes regions blend continuously instead of tiling.
 */

/** Elevation at which permanent snow begins to appear on cold slopes. */
export const SNOW_LINE = 540;

/**
 * @param {object} out reusable weight object, mutated and returned
 */
export function computeBiomeWeights(h, slope, temp, moist, out = {}) {
  const wOcean = smoothstep(0.8, -1.4, h);
  const wBeach = smoothstep(-1.2, 1.0, h) * smoothstep(7.5, 3.0, h) * smoothstep(0.55, 0.2, slope);
  const landAmount = clamp(1 - wOcean - wBeach, 0, 1);

  // Snow: cold high ground, plus an unconditional cap on the highest peaks.
  const snow =
    smoothstep(SNOW_LINE, SNOW_LINE + 260, h) * smoothstep(0.34, 0.14, temp) + smoothstep(760, 1000, h);
  const rock = clamp(Math.max(smoothstep(0.52, 0.86, slope), smoothstep(340, 620, h)), 0, 1);
  const desert = clamp(smoothstep(0.45, 0.12, moist) * smoothstep(0.42, 0.66, temp), 0, 1);
  const forest = clamp(smoothstep(0.42, 0.72, moist) * smoothstep(0.12, 0.3, temp), 0, 1);

  const sSnow = clamp(snow, 0, 1);
  const sRock = clamp(rock * (1 - sSnow), 0, 1);
  const remain = clamp(1 - sSnow - sRock, 0, 1);
  const sDesert = desert * remain;
  const sForest = forest * (1 - desert) * remain;
  const sGrass = clamp(remain - sDesert - sForest, 0, 1);

  const total = sSnow + sRock + sDesert + sForest + sGrass || 1;
  const k = landAmount / total;

  out.ocean = wOcean;
  out.beach = wBeach;
  out.snow = sSnow * k;
  out.rock = sRock * k;
  out.desert = sDesert * k;
  out.forest = sForest * k;
  out.grass = sGrass * k;
  return out;
}
