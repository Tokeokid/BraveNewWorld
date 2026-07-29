import { ClampToEdgeWrapping, DataTexture, FloatType, LinearFilter, RedFormat } from 'three';
import { WORLD } from '../core/Config.js';
import { BIOMES } from './Biomes.js';
import { weightsAt } from './TerrainChunk.js';
import { clamp } from '../core/MathUtils.js';

/**
 * A single low-resolution bake of the entire world, produced once at load.
 *
 * It yields two products from one pass:
 *   - a float height texture the ocean shader samples to shade shallows and
 *     draw a foam line exactly where land meets water, and
 *   - an RGBA canvas used as the world map image in the UI.
 *
 * Generating both together means the map and the water can never disagree
 * about where the coastline is, and costs one traversal instead of two.
 * The bake is stepped across frames so the loading screen stays responsive.
 */

const RESOLUTION = 384;

export class WorldAtlas {
  constructor(field, resolution = RESOLUTION) {
    this.field = field;
    this.res = resolution;
    this.heights = new Float32Array(resolution * resolution);
    this.pixels = new Uint8ClampedArray(resolution * resolution * 4);
    this.row = 0;
    this.complete = false;

    this.texture = new DataTexture(this.heights, resolution, resolution, RedFormat, FloatType);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.needsUpdate = true;

    this.canvas = null;
    this.minHeight = Infinity;
    this.maxHeight = -Infinity;
  }

  /** World metres covered by one atlas texel. */
  get texelSize() {
    return WORLD.SIZE / this.res;
  }

  /** Processes up to `rows` scanlines. Returns true when the bake is done. */
  step(rows = 12) {
    if (this.complete) return true;
    const res = this.res;
    const scale = WORLD.SIZE / res;
    const end = Math.min(res, this.row + rows);

    for (let j = this.row; j < end; j++) {
      const wz = -WORLD.HALF + (j + 0.5) * scale;
      for (let i = 0; i < res; i++) {
        const wx = -WORLD.HALF + (i + 0.5) * scale;
        const h = this.field.height(wx, wz);
        const idx = j * res + i;
        this.heights[idx] = h;
        if (h < this.minHeight) this.minHeight = h;
        if (h > this.maxHeight) this.maxHeight = h;

        // Slope from neighbouring samples at atlas resolution.
        const hx = this.field.height(wx + scale, wz);
        const hz = this.field.height(wx, wz + scale);
        const slope = Math.atan(Math.hypot(h - hx, h - hz) / scale);
        const temp = this.field.temperature(wx, wz, h);
        const moist = this.field.moisture(wx, wz);
        const w = weightsAt(h, slope, temp, moist, this.field, wx, wz);

        let r = 0;
        let g = 0;
        let b = 0;
        for (const id of Object.keys(w)) {
          const weight = w[id];
          if (weight <= 0.002) continue;
          const c = BIOMES[id].color;
          r += c.r * weight;
          g += c.g * weight;
          b += c.b * weight;
        }

        if (h < WORLD.SEA_LEVEL) {
          // Ocean shading for the map: deeper water reads darker and bluer.
          const depth = clamp(-h / 90, 0, 1);
          r = 0.14 * (1 - depth) + 0.05 * depth;
          g = 0.34 * (1 - depth) + 0.13 * depth;
          b = 0.45 * (1 - depth) + 0.29 * depth;
        } else {
          // Cheap relief shading from a fixed north-west light.
          const shade = clamp(1 - (hx - h) / (scale * 0.35), 0.55, 1.45);
          r *= shade;
          g *= shade;
          b *= shade;
        }

        const po = idx * 4;
        this.pixels[po] = Math.round(clamp(r, 0, 1) * 255);
        this.pixels[po + 1] = Math.round(clamp(g, 0, 1) * 255);
        this.pixels[po + 2] = Math.round(clamp(b, 0, 1) * 255);
        this.pixels[po + 3] = 255;
      }
    }

    this.row = end;
    if (this.row >= res) {
      this.complete = true;
      this.texture.needsUpdate = true;
      this._buildCanvas();
    }
    return this.complete;
  }

  get progress() {
    return this.row / this.res;
  }

  _buildCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = this.res;
    canvas.height = this.res;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(this.res, this.res);
    img.data.set(this.pixels);
    ctx.putImageData(img, 0, 0);
    this.canvas = canvas;
  }

  /** Bilinear height lookup from the bake — fast but coarse. */
  sampleHeight(x, z) {
    const res = this.res;
    const fx = clamp(((x + WORLD.HALF) / WORLD.SIZE) * res - 0.5, 0, res - 1);
    const fz = clamp(((z + WORLD.HALF) / WORLD.SIZE) * res - 0.5, 0, res - 1);
    const x0 = Math.floor(fx);
    const z0 = Math.floor(fz);
    const x1 = Math.min(x0 + 1, res - 1);
    const z1 = Math.min(z0 + 1, res - 1);
    const tx = fx - x0;
    const tz = fz - z0;
    const h00 = this.heights[z0 * res + x0];
    const h10 = this.heights[z0 * res + x1];
    const h01 = this.heights[z1 * res + x0];
    const h11 = this.heights[z1 * res + x1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  /** Converts world XZ into normalised map UV in [0,1]. */
  worldToUv(x, z) {
    return { u: (x + WORLD.HALF) / WORLD.SIZE, v: (z + WORLD.HALF) / WORLD.SIZE };
  }

  dispose() {
    this.texture.dispose();
  }
}
