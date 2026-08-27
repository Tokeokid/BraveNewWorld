import { WORLD } from '../core/Config.js';
import { clamp, distToSegment2D, fbm, lerp, ridge, smoothstep } from '../core/MathUtils.js';
import { PathNetwork } from './PathNetwork.js';
import { computeBiomeWeights } from './BiomeWeights.js';

/**
 * The single source of truth for the shape of the world.
 *
 * `height(x, z)` is a pure analytic function evaluated identically by the mesh
 * builder, the player's collision, vehicle suspension, scatter placement and
 * the map. There is no separate collision geometry anywhere in the project,
 * so terrain and physics can never drift apart and any LOD can be swapped in
 * without changing what the player stands on.
 *
 * Height is built in three ordered layers:
 *   1. `rawHeight`  — pure fractal noise: continent, mountains, dunes, seabed.
 *   2. flat zones   — city blocks, runways, marina basin blended into the noise.
 *   3. path carving — roads and rails cut cuttings and raise embankments.
 *
 * Each layer only reads the layer below it, which is what keeps the whole
 * pipeline single-pass and free of circular dependencies.
 */

const MOUNT_AXIS = [
  { x: 780, z: -4750 },
  { x: 2600, z: -3600 },
  { x: 4350, z: -2050 },
];

const NORTH_RIDGE = [
  { x: -3900, z: -3500 },
  { x: -1600, z: -4250 },
];

export class TerrainField {
  constructor(seed = WORLD.SEED) {
    this.seed = seed;
    this.paths = new PathNetwork();
    /** @type {Array} */
    this.flatZones = [];
    /** Subset of `flatZones` re-applied after path carving. */
    this.hardZones = [];
    this.baked = false;
    this._pathSample = { influence: 0, elevation: 0, type: null, path: null, offset: 0, dist: 0 };
  }

  // ---------------------------------------------------------------- layer 1

  /** Distance-based landmass mask with a noisy coastline. 1 = inland, 0 = sea. */
  landMask(x, z) {
    const d = Math.hypot(x, z);
    const warp = fbm(x * 0.00016, z * 0.00016, 4, 2.1, 0.5, this.seed + 41);
    const lobes = fbm(x * 0.00042, z * 0.00042, 3, 2.0, 0.5, this.seed + 87);
    const radius = WORLD.ISLAND_RADIUS * (1 + warp * 0.24 + lobes * 0.07);
    return smoothstep(radius + 850, radius - 950, d);
  }

  /** Gaussian-ish falloff around the main alpine spine. */
  mountainMask(x, z) {
    let best = Infinity;
    for (let i = 0; i < MOUNT_AXIS.length - 1; i++) {
      const a = MOUNT_AXIS[i];
      const b = MOUNT_AXIS[i + 1];
      const r = distToSegment2D(x, z, a.x, a.z, b.x, b.z);
      if (r.distSq < best) best = r.distSq;
    }
    const d = Math.sqrt(best);
    const wobble = fbm(x * 0.0007, z * 0.0007, 3, 2.0, 0.5, this.seed + 300) * 620;
    return smoothstep(3150 + wobble, 240, d);
  }

  northRidgeMask(x, z) {
    const a = NORTH_RIDGE[0];
    const b = NORTH_RIDGE[1];
    const d = Math.sqrt(distToSegment2D(x, z, a.x, a.z, b.x, b.z).distSq);
    const wobble = fbm(x * 0.0009, z * 0.0009, 3, 2.0, 0.5, this.seed + 512) * 380;
    return smoothstep(1650 + wobble, 200, d);
  }

  /**
   * The arid basin, sitting on the solid eastern plain between the coast and
   * the foothills — deliberately not centred on the map's south-east corner,
   * which the coastline noise turns into open water.
   */
  desertMask(x, z) {
    const d = Math.hypot((x - 2750) * 0.9, (z - 1150) * 1.0);
    const wobble = fbm(x * 0.0006, z * 0.0006, 3, 2.0, 0.5, this.seed + 900) * 780;
    return smoothstep(2900 + wobble, 620, d);
  }

  /** Pure fractal terrain with no gameplay modifications applied. */
  rawHeight(x, z) {
    const land = this.landMask(x, z);

    // Sea floor: shelf near the coast dropping to an abyssal plain offshore.
    const offshore = smoothstep(0.55, 0.0, land);
    const seabed =
      -14 -
      118 * offshore * offshore +
      fbm(x * 0.0009, z * 0.0009, 3, 2.0, 0.5, this.seed + 71) * 16 * offshore;

    if (land <= 0.0005) return seabed;

    const base = fbm(x * 0.00034, z * 0.00034, 4, 2.0, 0.5, this.seed + 5) * 58;
    // Hills flatten out toward the coast so beaches read as beaches.
    const coastal = smoothstep(0.18, 0.62, land);
    const hills = fbm(x * 0.0013, z * 0.0013, 4, 2.1, 0.5, this.seed + 19) * 24 * coastal;
    const detail = fbm(x * 0.0062, z * 0.0062, 3, 2.0, 0.5, this.seed + 33) * 3.4 * coastal;

    const mMask = this.mountainMask(x, z);
    let mountains = 0;
    if (mMask > 0.001) {
      const r = ridge(x * 0.00052, z * 0.00052, 6, 2.05, 0.5, this.seed + 61);
      const shaped = Math.pow(clamp(r, 0, 1), 1.35);
      mountains = shaped * 1340 * Math.pow(mMask, 1.2);
    }

    const nMask = this.northRidgeMask(x, z);
    let northHills = 0;
    if (nMask > 0.001) {
      const r = ridge(x * 0.00085, z * 0.00085, 5, 2.0, 0.5, this.seed + 143);
      northHills = Math.pow(clamp(r, 0, 1), 1.3) * 640 * Math.pow(nMask, 1.25);
    }

    const dMask = this.desertMask(x, z);
    let dunes = 0;
    if (dMask > 0.001) {
      // Long transverse dunes: stretched noise plus a directional ripple.
      const dn = fbm(x * 0.0011, z * 0.0026, 4, 2.0, 0.5, this.seed + 210);
      const ripple = Math.sin(x * 0.0042 + fbm(x * 0.0008, z * 0.0008, 2, 2, 0.5, this.seed + 4) * 5);
      dunes = (dn * 22 + ripple * 9) * dMask;
    }

    // Deserts sit low and flat, so suppress the generic hill layer there.
    const hillSuppress = 1 - dMask * 0.72;

    const landHeight =
      9 + base * (1 - dMask * 0.4) + hills * hillSuppress + detail * hillSuppress + mountains + northHills + dunes;

    return lerp(seabed, landHeight, land);
  }

  // ---------------------------------------------------------------- layer 2

  /**
   * Registers a region that gets levelled into the terrain (city plate,
   * runway, marina basin). `height` may be `'auto'` to adopt the natural
   * ground level at the zone centre, resolved during bake.
   */
  addFlatZone(zone) {
    const z = {
      shape: zone.shape || 'circle',
      x: zone.x,
      z: zone.z,
      radius: zone.radius ?? 100,
      halfX: zone.halfX ?? zone.radius ?? 100,
      halfZ: zone.halfZ ?? zone.radius ?? 100,
      rotation: zone.rotation ?? 0,
      falloff: zone.falloff ?? 140,
      height: zone.height ?? 'auto',
      minHeight: zone.minHeight ?? -Infinity,
      /**
       * A "hard" zone is re-applied *after* road and rail carving, so nothing
       * can cut through it. Runways and the marina basin need this: an access
       * road that merely grazes the falloff would otherwise put a ramp across
       * the runway, or fill the harbour in with an embankment.
       */
      hard: zone.hard ?? false,
      id: zone.id || `zone${this.flatZones.length}`,
    };
    z._cos = Math.cos(-z.rotation);
    z._sin = Math.sin(-z.rotation);

    // Resolve the target elevation immediately. It depends only on the raw
    // noise, so it can be settled the moment the zone is registered — and it
    // must be, because route planning reads `zonedHeight` before `bake()`
    // runs. Deferring it left the planner sampling NaN over every levelled
    // site, which silently made those areas unreachable.
    this._resolveZone(z);

    this.flatZones.push(z);
    if (z.hard) this.hardZones.push(z);
    return z;
  }

  /** Settles a zone's target elevation from the underlying raw terrain. */
  _resolveZone(zone) {
    if (zone.height === 'auto') {
      // Average a ring of samples so one noisy vertex cannot tilt a runway.
      let sum = 0;
      let count = 0;
      const r = Math.min(zone.radius, Math.max(zone.halfX, zone.halfZ)) * 0.6;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        sum += this.rawHeight(zone.x + Math.cos(ang) * r, zone.z + Math.sin(ang) * r);
        count++;
      }
      sum += this.rawHeight(zone.x, zone.z) * 2;
      count += 2;
      zone.resolvedHeight = Math.max(zone.minHeight, sum / count);
    } else {
      zone.resolvedHeight = Math.max(zone.minHeight, zone.height);
    }
    return zone.resolvedHeight;
  }

  /**
   * Distance from a point to the edge of a zone's levelled surface: positive
   * outside, negative within. Used by the route planner to hold routes a real
   * distance clear of the runway and harbour, and by tests to assert it.
   */
  zoneDistance(zone, x, z) {
    const dx = x - zone.x;
    const dz = z - zone.z;
    if (zone.shape === 'rect') {
      const lx = dx * zone._cos - dz * zone._sin;
      const lz = dx * zone._sin + dz * zone._cos;
      const ox = Math.abs(lx) - zone.halfX;
      const oz = Math.abs(lz) - zone.halfZ;
      if (ox <= 0 && oz <= 0) return Math.max(ox, oz);
      return Math.hypot(Math.max(ox, 0), Math.max(oz, 0));
    }
    return Math.hypot(dx, dz) - zone.radius;
  }

  /** Influence of a flat zone at a point: 1 inside, easing to 0 across falloff. */
  _zoneInfluence(zone, x, z) {
    const dx = x - zone.x;
    const dz = z - zone.z;
    if (zone.shape === 'rect') {
      const lx = dx * zone._cos - dz * zone._sin;
      const lz = dx * zone._sin + dz * zone._cos;
      const ox = Math.abs(lx) - zone.halfX;
      const oz = Math.abs(lz) - zone.halfZ;
      const outside = Math.hypot(Math.max(ox, 0), Math.max(oz, 0));
      if (ox <= 0 && oz <= 0) return 1;
      return smoothstep(zone.falloff, 0, outside);
    }
    const d = Math.hypot(dx, dz);
    if (d <= zone.radius) return 1;
    return smoothstep(zone.radius + zone.falloff, zone.radius, d);
  }

  /**
   * Strongest levelled-zone influence at a point, 0 outside every zone and 1
   * on the levelled surface itself.
   *
   * Scatter placement needs this. It already avoided roads and rail by way of
   * `samplePath`, but a runway, an apron and the city plate are flat *zones*,
   * not paths — so nothing kept vegetation off them, and the airfield grew
   * bushes across the full length of the runway.
   */
  zoneInfluence(x, z) {
    let strongest = 0;
    for (let i = 0; i < this.flatZones.length; i++) {
      const inf = this._zoneInfluence(this.flatZones[i], x, z);
      if (inf > strongest) strongest = inf;
      if (strongest >= 1) break;
    }
    return strongest;
  }

  /** Terrain with flat zones applied but before road/rail carving. */
  zonedHeight(x, z) {
    let h = this.rawHeight(x, z);
    for (let i = 0; i < this.flatZones.length; i++) {
      const zone = this.flatZones[i];
      const inf = this._zoneInfluence(zone, x, z);
      if (inf > 0.0005) h = lerp(h, zone.resolvedHeight, inf);
    }
    return h;
  }

  // ---------------------------------------------------------------- layer 3

  /** Bakes path elevations against the levelled terrain. Call once after setup. */
  bake() {
    for (const zone of this.flatZones) {
      if (zone.resolvedHeight === undefined) this._resolveZone(zone);
    }
    this.paths.bake((x, z) => this.zonedHeight(x, z));
    this.baked = true;
  }

  /** Final world height at a position, including every layer. */
  height(x, z) {
    let h = this.zonedHeight(x, z);
    if (!this.baked) return h;

    const s = this.paths.sample(x, z, this._pathSample);
    const pathInfluence = s.influence;
    if (pathInfluence > 0.0005) h = lerp(h, s.elevation, pathInfluence);

    // Hard zones (runways, the harbour basin) are re-applied after carving so
    // nothing can cut a ramp across them — but they yield to a carriageway.
    // The airfield perimeter road legitimately runs along the apron boundary,
    // and letting the zone win there put a 2 m step through the tarmac. The
    // route planner keeps roads out of the zone interiors, so deferring to the
    // road surface wherever it is present is always the right call.
    if (pathInfluence < 0.9995) {
      for (let i = 0; i < this.hardZones.length; i++) {
        const zone = this.hardZones[i];
        const inf = this._zoneInfluence(zone, x, z) * (1 - pathInfluence);
        if (inf > 0.0005) h = lerp(h, zone.resolvedHeight, inf);
      }
    }
    return h;
  }

  /** Surface normal via central differences. */
  normal(x, z, out = { x: 0, y: 1, z: 0 }, eps = 1.2) {
    const hL = this.height(x - eps, z);
    const hR = this.height(x + eps, z);
    const hD = this.height(x, z - eps);
    const hU = this.height(x, z + eps);
    const nx = hL - hR;
    const nz = hD - hU;
    const ny = 2 * eps;
    const len = Math.hypot(nx, ny, nz) || 1;
    out.x = nx / len;
    out.y = ny / len;
    out.z = nz / len;
    return out;
  }

  /** Slope in radians from vertical. 0 = flat ground. */
  slope(x, z, eps = 1.2) {
    const n = this.normal(x, z, undefined, eps);
    return Math.acos(clamp(n.y, -1, 1));
  }

  // ---------------------------------------------------------------- climate

  /** Temperature in [0,1]: warm to the south, cold at altitude. */
  temperature(x, z, h) {
    const lat = clamp(0.5 + z / 9000, 0, 1);
    const noise = fbm(x * 0.00021, z * 0.00021, 3, 2.0, 0.5, this.seed + 601) * 0.16;
    const altitude = clamp(h / 1100, 0, 1) * 0.95;
    return clamp(lat * 0.9 + 0.12 + noise - altitude, 0, 1);
  }

  /** Moisture in [0,1]: wet in the north-west, arid in the south-east. */
  moisture(x, z) {
    const gradient = clamp(0.5 - (x * 0.6 + z * 0.55) / 11000, 0, 1);
    const noise = fbm(x * 0.00027, z * 0.00027, 4, 2.0, 0.5, this.seed + 733) * 0.3;
    const desert = this.desertMask(x, z);
    return clamp(gradient * 0.85 + 0.15 + noise - desert * 0.55, 0, 1);
  }

  /**
   * Full surface description used by the mesh builder, scatter system and HUD.
   * Biome membership is a *weight vector*, never a discrete tile id — this is
   * what makes region transitions continuous rather than gridded.
   */
  surface(x, z, out = {}) {
    const h = this.height(x, z);
    const n = this.normal(x, z, out.normal || (out.normal = { x: 0, y: 1, z: 0 }));
    const slope = Math.acos(clamp(n.y, -1, 1));
    const temp = this.temperature(x, z, h);
    const moist = this.moisture(x, z);

    const w = out.weights || (out.weights = {});
    computeBiomeWeights(h, slope, temp, moist, w);

    out.height = h;
    out.slope = slope;
    out.temperature = temp;
    out.moisture = moist;
    return out;
  }

  /** Convenience: is this position underwater? */
  isWater(x, z) {
    return this.height(x, z) < WORLD.SEA_LEVEL;
  }

  /** Path influence lookup (used by scatter to keep roads clear). */
  samplePath(x, z) {
    return this.paths.sample(x, z, this._pathSample);
  }
}
