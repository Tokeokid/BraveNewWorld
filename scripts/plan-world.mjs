/**
 * World layout planner (development tool, not shipped in the build).
 *
 * Searches the raw heightfield for positions that actually satisfy what each
 * landmark needs — a flat dry plain for the runway, sheltered water beside the
 * shore for the marina, a genuine cape for the lighthouse — and prints the
 * coordinates to paste into `Config.PLACES`.
 *
 * Hand-picking these from a contour map is how the first pass put a runway
 * half in the sea. Solving for them against the terrain is reproducible and
 * survives a change of seed.
 *
 *   node scripts/plan-world.mjs
 */

import { TerrainField } from '../src/world/TerrainField.js';
import { WORLD } from '../src/core/Config.js';

const field = new TerrainField(WORLD.SEED);

const h = (x, z) => field.rawHeight(x, z);

/** Relief across a rectangle, used to judge how buildable a site is. */
function relief(x, z, halfX, halfZ, step = 60) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = -halfX; i <= halfX; i += step) {
    for (let j = -halfZ; j <= halfZ; j += step) {
      const v = h(x + i, z + j);
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  return { min, max, relief: max - min };
}

/** Shortest distance to land, sampled radially. */
function distanceToLand(x, z, maxR = 1600) {
  for (let r = 60; r <= maxR; r += 60) {
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      if (h(x + Math.cos(ang) * r, z + Math.sin(ang) * r) > 2) return r;
    }
  }
  return Infinity;
}

/** Generic search: scan a disc around a hint and score every candidate. */
function search(hint, score, radius = 2600, step = 80) {
  let best = null;
  for (let dz = -radius; dz <= radius; dz += step) {
    for (let dx = -radius; dx <= radius; dx += step) {
      if (dx * dx + dz * dz > radius * radius) continue;
      const x = hint.x + dx;
      const z = hint.z + dz;
      const s = score(x, z, Math.hypot(dx, dz));
      if (s === null) continue;
      if (!best || s > best.score) best = { x, z, score: s };
    }
  }
  return best;
}

const results = {};

// --- airfield: a long, flat, dry site -------------------------------------
results.airport = search(
  { x: -3300, z: 800 },
  (x, z, d) => {
    const r = relief(x, z, 1500, 380, 120);
    if (r.min < 6) return null; // any part in the sea disqualifies it
    return -r.relief * 3 - d * 0.004 - Math.abs(r.min - 25) * 0.2;
  },
  2200,
  100
);

// --- city: level coastal ground with real waterfront -----------------------
results.city = search(
  { x: -1750, z: 3200 },
  (x, z, d) => {
    const r = relief(x, z, 620, 520, 90);
    if (r.min < 3) return null;
    const coast = nearestWater(x, z, 1500);
    if (coast === Infinity) return null;
    return -r.relief * 2.2 - d * 0.003 - Math.abs(coast - 750) * 0.02;
  },
  1800,
  90
);

// --- marina: sheltered water close to the city shoreline -------------------
function nearestWater(x, z, maxR = 2000) {
  for (let r = 80; r <= maxR; r += 80) {
    for (let a = 0; a < 24; a++) {
      const ang = (a / 24) * Math.PI * 2;
      if (h(x + Math.cos(ang) * r, z + Math.sin(ang) * r) < -1.5) return r;
    }
  }
  return Infinity;
}

// --- lighthouse: the most exposed headland on the south coast -------------
results.lighthouse = search(
  { x: 1800, z: 4200 },
  (x, z, d) => {
    const height = h(x, z);
    if (height < 4 || height > 90) return null;
    // Reward being surrounded by water: a genuine cape, not an inland hill.
    let water = 0;
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      if (h(x + Math.cos(ang) * 420, z + Math.sin(ang) * 420) < 0) water++;
    }
    if (water < 8) return null;
    return water * 12 + z * 0.004 - d * 0.002;
  },
  2200,
  80
);

// --- observatory: a high, accessible ridge --------------------------------
results.observatory = search(
  { x: 1400, z: -2200 },
  (x, z, d) => {
    const height = h(x, z);
    // High enough to feel like a summit, low enough that a road can reach it.
    if (height < 190 || height > 360) return null;
    const r = relief(x, z, 130, 130, 45);
    return height * 0.3 - r.relief * 2.2 - d * 0.006;
  },
  1700,
  70
);

// --- desert heart: low, dry, solid ground, well clear of the plains --------
results.desert = search(
  { x: 2750, z: 1150 },
  (x, z, d) => {
    const r = relief(x, z, 800, 800, 140);
    if (r.min < 6) return null;
    if (field.moisture(x, z) > 0.3) return null;
    if (field.desertMask(x, z) < 0.7) return null;
    return -r.relief * 1.2 - d * 0.005;
  },
  1500,
  80
);

// --- highest ground, for the alpine landmark ------------------------------
results.mountains = search(
  { x: 3000, z: -3000 },
  (x, z) => h(x, z),
  2600,
  80
);

// --- forest heart: wet, moderate ground -----------------------------------
results.forest = search(
  { x: -2500, z: -2350 },
  (x, z, d) => {
    const height = h(x, z);
    if (height < 12 || height > 320) return null;
    return field.moisture(x, z) * 100 - d * 0.006;
  },
  1600,
  80
);

// --- central plains -------------------------------------------------------
results.plains = search(
  { x: -1600, z: 1300 },
  (x, z, d) => {
    const r = relief(x, z, 500, 500, 100);
    if (r.min < 8) return null;
    // Genuinely temperate meadow, not the fringe of the arid basin.
    if (field.moisture(x, z) < 0.45) return null;
    return -r.relief - d * 0.005;
  },
  1300,
  80
);

console.log('\nSuggested PLACES (paste into src/core/Config.js):\n');
for (const [key, value] of Object.entries(results)) {
  if (!value) {
    console.log(`  ${key}: NO VALID SITE FOUND`);
    continue;
  }
  const height = h(value.x, value.z);
  console.log(
    `  ${key.padEnd(12)} x: ${Math.round(value.x)}, z: ${Math.round(value.z)}   ` +
      `(ground ${height.toFixed(1)} m, moisture ${field.moisture(value.x, value.z).toFixed(2)})`
  );
}

if (results.city) {
  const c = results.city;
  const waterDist = nearestWater(c.x, c.z, 2500);
  console.log(`\n  city waterfront: nearest open water ${Math.round(waterDist)} m away`);

  // Marina: the closest sheltered water to the city that is near the shore.
  const marina = search(
    { x: c.x, z: c.z + 700 },
    (x, z, d) => {
      const depth = h(x, z);
      if (depth > -2 || depth < -60) return null;
      const land = distanceToLand(x, z, 900);
      if (land > 420) return null;
      return -land * 0.4 - d * 0.05;
    },
    1500,
    60
  );
  if (marina) {
    console.log(
      `  marina       x: ${Math.round(marina.x)}, z: ${Math.round(marina.z)}   ` +
        `(seabed ${h(marina.x, marina.z).toFixed(1)} m, land ${Math.round(distanceToLand(marina.x, marina.z))} m away)`
    );
  } else {
    console.log('  marina: NO VALID SITE FOUND');
  }
}
console.log('');
