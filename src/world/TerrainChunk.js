import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import { BIOMES } from './Biomes.js';
import { computeBiomeWeights } from './BiomeWeights.js';
import { clamp, hash2, smoothstep } from '../core/MathUtils.js';

/**
 * Builds a single terrain cell.
 *
 * Heights are sampled once into a bordered grid, and normals are then derived
 * from that grid by finite differences. That keeps the cost at exactly one
 * `height()` evaluation per vertex instead of the five a naive per-vertex
 * normal lookup would need — the difference between a 30 ms and a 150 ms
 * build for a level-0 cell.
 *
 * Each cell also carries a downward skirt around its rim. Neighbouring cells
 * at different LOD levels disagree along shared edges by up to a few metres;
 * the skirt fills that gap with vertical geometry so no crack is ever visible,
 * which is far cheaper than true index stitching and has no seams to maintain.
 */

const BIOME_ORDER = ['ocean', 'beach', 'grass', 'forest', 'desert', 'rock', 'snow'];

export function buildChunkGeometry(field, originX, originZ, size, res) {
  const step = size / (res - 1);
  const gridRes = res + 2; // one-vertex border for normals
  const heights = new Float32Array(gridRes * gridRes);

  for (let j = 0; j < gridRes; j++) {
    const wz = originZ + (j - 1) * step;
    for (let i = 0; i < gridRes; i++) {
      const wx = originX + (i - 1) * step;
      heights[j * gridRes + i] = field.height(wx, wz);
    }
  }

  const skirtDepth = Math.max(6, size * 0.08);
  const vertCount = res * res + res * 4;
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);

  let minY = Infinity;
  let maxY = -Infinity;
  const inv2step = 1 / (2 * step);

  for (let j = 0; j < res; j++) {
    const wz = originZ + j * step;
    for (let i = 0; i < res; i++) {
      const wx = originX + i * step;
      const gi = (j + 1) * gridRes + (i + 1);
      const h = heights[gi];
      const idx = j * res + i;
      const o = idx * 3;

      positions[o] = wx;
      positions[o + 1] = h;
      positions[o + 2] = wz;
      if (h < minY) minY = h;
      if (h > maxY) maxY = h;

      const hL = heights[gi - 1];
      const hR = heights[gi + 1];
      const hD = heights[gi - gridRes];
      const hU = heights[gi + gridRes];
      let nx = (hL - hR) * inv2step;
      let nz = (hD - hU) * inv2step;
      const len = Math.hypot(nx, 1, nz);
      nx /= len;
      nz /= len;
      const ny = 1 / len;
      normals[o] = nx;
      normals[o + 1] = ny;
      normals[o + 2] = nz;

      // Slope from the same grid — avoids a second normal evaluation.
      const slope = Math.acos(clamp(ny, -1, 1));
      writeVertexColor(field, wx, wz, h, slope, colors, o);
    }
  }

  // Index the interior grid.
  const quadCount = (res - 1) * (res - 1);
  const IndexArray = vertCount > 65535 ? Uint32Array : Uint16Array;
  const indices = new IndexArray(quadCount * 6 + (res - 1) * 4 * 6);
  let p = 0;
  for (let j = 0; j < res - 1; j++) {
    for (let i = 0; i < res - 1; i++) {
      const a = j * res + i;
      const b = a + 1;
      const c = a + res;
      const d = c + 1;
      indices[p++] = a;
      indices[p++] = c;
      indices[p++] = b;
      indices[p++] = b;
      indices[p++] = c;
      indices[p++] = d;
    }
  }

  // Skirt vertices: copies of the four edges pushed straight down.
  let sv = res * res;
  const edgeStart = { south: sv, north: sv + res, west: sv + res * 2, east: sv + res * 3 };

  const pushSkirt = (srcIdx, dstIdx) => {
    const so = srcIdx * 3;
    const dov = dstIdx * 3;
    positions[dov] = positions[so];
    positions[dov + 1] = positions[so + 1] - skirtDepth;
    positions[dov + 2] = positions[so + 2];
    normals[dov] = normals[so];
    normals[dov + 1] = normals[so + 1];
    normals[dov + 2] = normals[so + 2];
    colors[dov] = colors[so];
    colors[dov + 1] = colors[so + 1];
    colors[dov + 2] = colors[so + 2];
  };

  for (let i = 0; i < res; i++) pushSkirt(i, edgeStart.south + i);
  for (let i = 0; i < res; i++) pushSkirt((res - 1) * res + i, edgeStart.north + i);
  for (let j = 0; j < res; j++) pushSkirt(j * res, edgeStart.west + j);
  for (let j = 0; j < res; j++) pushSkirt(j * res + (res - 1), edgeStart.east + j);

  const stitch = (topA, topB, botA, botB, flip) => {
    if (flip) {
      indices[p++] = topA;
      indices[p++] = botA;
      indices[p++] = topB;
      indices[p++] = topB;
      indices[p++] = botA;
      indices[p++] = botB;
    } else {
      indices[p++] = topA;
      indices[p++] = topB;
      indices[p++] = botA;
      indices[p++] = topB;
      indices[p++] = botB;
      indices[p++] = botA;
    }
  };

  for (let i = 0; i < res - 1; i++) {
    stitch(i, i + 1, edgeStart.south + i, edgeStart.south + i + 1, false);
    stitch((res - 1) * res + i, (res - 1) * res + i + 1, edgeStart.north + i, edgeStart.north + i + 1, true);
    stitch(i * res, (i + 1) * res, edgeStart.west + i, edgeStart.west + i + 1, true);
    stitch(i * res + res - 1, (i + 1) * res + res - 1, edgeStart.east + i, edgeStart.east + i + 1, false);
  }

  sv += res * 4;

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions, 3));
  geo.setAttribute('normal', new BufferAttribute(normals, 3));
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  geo.setIndex(new BufferAttribute(indices, 1));

  const cx = originX + size * 0.5;
  const cz = originZ + size * 0.5;
  const cy = (minY + maxY) * 0.5;
  const radius = Math.hypot(size * 0.71, (maxY - minY) * 0.5 + skirtDepth);
  geo.boundingSphere = new Sphere(new Vector3(cx, cy, cz), radius);

  return { geometry: geo, minY, maxY };
}

const tmpWeights = {};
const tmpSurface = { weights: tmpWeights, normal: { x: 0, y: 1, z: 0 } };

/**
 * Blends biome colours by weight and adds a little stateless per-position
 * variation so large flat regions never read as a single flat fill.
 */
function writeVertexColor(field, wx, wz, h, slope, out, offset) {
  const temp = field.temperature(wx, wz, h);
  const moist = field.moisture(wx, wz);
  const w = weightsAt(h, slope, temp, moist);

  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < BIOME_ORDER.length; i++) {
    const id = BIOME_ORDER[i];
    const weight = w[id];
    if (weight <= 0.001) continue;
    const c = BIOMES[id].color;
    r += c.r * weight;
    g += c.g * weight;
    b += c.b * weight;
  }

  // Roads and rail corridors tint toward asphalt / ballast.
  const pathInfo = field.samplePath(wx, wz);
  if (pathInfo.influence > 0.01) {
    const surfaceMix = smoothstep(0.15, 0.75, pathInfo.influence);
    if (pathInfo.type === 'rail') {
      r = r * (1 - surfaceMix) + 0.32 * surfaceMix;
      g = g * (1 - surfaceMix) + 0.29 * surfaceMix;
      b = b * (1 - surfaceMix) + 0.26 * surfaceMix;
    } else {
      r = r * (1 - surfaceMix) + 0.19 * surfaceMix;
      g = g * (1 - surfaceMix) + 0.19 * surfaceMix;
      b = b * (1 - surfaceMix) + 0.2 * surfaceMix;
    }
  }

  const variation =
    (hash2(Math.floor(wx * 0.35), Math.floor(wz * 0.35), 77) - 0.5) * 0.075 +
    (hash2(Math.floor(wx * 0.04), Math.floor(wz * 0.04), 21) - 0.5) * 0.09;

  out[offset] = clamp(r + variation, 0, 1);
  out[offset + 1] = clamp(g + variation, 0, 1);
  out[offset + 2] = clamp(b + variation * 0.7, 0, 1);
}

/**
 * Convenience wrapper around the shared weight rules that reuses a single
 * scratch object — the chunk builder calls this once per vertex, so allocating
 * here would produce hundreds of thousands of short-lived objects per cell.
 */
export function weightsAt(h, slope, temp, moist) {
  return computeBiomeWeights(h, slope, temp, moist, tmpWeights);
}

export { tmpSurface };
