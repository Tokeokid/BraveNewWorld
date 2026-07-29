import { clamp, distToSegment2D, lerp, smoothstep } from '../core/MathUtils.js';

/**
 * Roads and railways are authored as 2D polylines and then "baked" against the
 * terrain: each path is resampled at a fixed spacing, its elevation is read
 * from the underlying land, smoothed, and gradient-limited so routes climb at
 * believable grades instead of following every bump.
 *
 * The baked elevation is then fed *back* into the terrain height function,
 * which is what carves cuttings and raises embankments. Because the bake reads
 * the pre-carve terrain, the process is single-pass and non-circular.
 *
 * A uniform grid index keeps `sample()` at a handful of segment tests, which
 * matters because it runs for every terrain vertex in the world.
 */

const GRID_CELL = 128;

/** Extra blend distance per metre of cut or fill, and its ceiling. */
const FLARE_RATIO = 1.7;
const FLARE_CAP = 240;

/**
 * Weight used when blending elevations from overlapping routes.
 *
 * Deep cuttings flare their influence out by hundreds of metres, which means
 * a railway can still be faintly "felt" from the middle of a nearby road. A
 * gentle weight let that bleed a couple of metres of the railway's elevation
 * into the road surface. Raising influence to the eighth power makes a
 * carriageway (influence 1) overwhelmingly dominant while still averaging
 * smoothly where two routes genuinely meet at a junction, both at full
 * influence.
 */
function sharpWeight(influence) {
  const i2 = influence * influence;
  const i4 = i2 * i2;
  return i4 * i4;
}

export class Path {
  constructor(opts) {
    this.id = opts.id;
    this.type = opts.type || 'road';
    /** Carriageway half-width — fully flattened inside this. */
    this.halfWidth = opts.halfWidth ?? 7;
    /** Blend distance outside the carriageway back to natural terrain. */
    this.shoulder = opts.shoulder ?? 22;
    /** Maximum gradient as a ratio (rise/run). */
    this.maxGrade = opts.maxGrade ?? 0.07;
    /** Smoothing passes applied to node elevations. */
    this.smoothing = opts.smoothing ?? 24;
    /** Minimum elevation, used to keep causeways above the waterline. */
    this.minElevation = opts.minElevation ?? 1.8;
    this.closed = opts.closed ?? false;
    this.spacing = opts.spacing ?? 20;

    this.controlPoints = opts.points.map((p) => ({ x: p.x, z: p.z }));
    /** @type {{x:number,z:number,y:number,dist:number}[]} */
    this.nodes = [];
    this.length = 0;
  }

  /** Resamples the control polyline into evenly spaced nodes, with corner smoothing. */
  resample() {
    const pts = this.controlPoints.slice();
    if (this.closed && pts.length > 2) pts.push(pts[0]);

    // Chaikin-style corner rounding so vehicles and rails do not hit hard kinks.
    let work = pts;
    const rounds = this.type === 'rail' ? 4 : 3;
    for (let r = 0; r < rounds; r++) {
      const out = [];
      if (!this.closed) out.push(work[0]);
      for (let i = 0; i < work.length - 1; i++) {
        const a = work[i];
        const b = work[i + 1];
        out.push({ x: lerp(a.x, b.x, 0.25), z: lerp(a.z, b.z, 0.25) });
        out.push({ x: lerp(a.x, b.x, 0.75), z: lerp(a.z, b.z, 0.75) });
      }
      if (!this.closed) out.push(work[work.length - 1]);
      else out.push(out[0]);
      work = out;
    }

    // Arc-length resample onto *exactly* uniform spacing.
    //
    // Uniformity is not cosmetic: the gradient limiter, `pointAt()` and the
    // train's position-along-track all assume every node is the same distance
    // apart. The requested spacing is therefore adjusted slightly so that a
    // whole number of nodes fits the path, rather than leaving a short
    // remainder segment at the end (which for a closed loop would put a
    // near-zero-length step at the seam and make grades appear infinite).
    const cum = [0];
    for (let i = 0; i < work.length - 1; i++) {
      cum.push(cum[i] + Math.hypot(work[i + 1].x - work[i].x, work[i + 1].z - work[i].z));
    }
    const total = cum[cum.length - 1];
    const count = Math.max(this.closed ? 8 : 2, Math.round(total / this.spacing));
    const step = total / count;
    this.spacing = step;

    // A closed loop omits the duplicate final node; the wrap from the last
    // node back to node 0 is itself exactly one `step`.
    const nodeCount = this.closed ? count : count + 1;
    const nodes = new Array(nodeCount);
    let seg = 0;
    for (let i = 0; i < nodeCount; i++) {
      const d = i * step;
      while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
      const spanLen = cum[seg + 1] - cum[seg];
      const f = spanLen > 1e-9 ? (d - cum[seg]) / spanLen : 0;
      const a = work[seg];
      const b = work[seg + 1];
      nodes[i] = { x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f), y: 0, dist: d };
    }

    this.nodes = nodes;
    this.length = this.closed ? count * step : total;
  }

  /** Reads terrain elevations, then smooths and gradient-limits them. */
  bakeElevations(sampleHeight) {
    const n = this.nodes;
    for (const node of n) {
      node.natural = sampleHeight(node.x, node.z);
      node.y = Math.max(this.minElevation, node.natural);
    }

    // Iterative smoothing (wraps for closed loops).
    const tmp = new Float64Array(n.length);
    for (let pass = 0; pass < this.smoothing; pass++) {
      for (let i = 0; i < n.length; i++) {
        const iPrev = i === 0 ? (this.closed ? n.length - 1 : 0) : i - 1;
        const iNext = i === n.length - 1 ? (this.closed ? 0 : n.length - 1) : i + 1;
        tmp[i] = (n[iPrev].y + n[i].y * 2 + n[iNext].y) * 0.25;
      }
      for (let i = 0; i < n.length; i++) n[i].y = tmp[i];
    }

    this._limitGradient();
    this._measureEarthworks();
  }

  /**
   * Records how far each node sits above or below the natural ground, and
   * derives the flare — how far past the shoulder the terrain blend reaches.
   *
   * Without this, a route forced 100 m into a ridge carves a slot with
   * vertical walls, because the blend width is fixed at a few tens of metres.
   * Widening the blend in proportion to the depth turns the same cutting into
   * a broad saddle, which is both what real earthworks look like and what
   * erosion would have made of the pass anyway.
   */
  _measureEarthworks() {
    let worst = 0;
    for (const node of this.nodes) {
      node.cut = node.y - (node.natural ?? node.y);
      const magnitude = Math.abs(node.cut);
      node.flare = Math.min(FLARE_CAP, magnitude * FLARE_RATIO);
      if (magnitude > worst) worst = magnitude;
    }
    this.maxFlare = Math.min(FLARE_CAP, worst * FLARE_RATIO);
    this.maxReach = this.halfWidth + this.shoulder + this.maxFlare;
  }

  /**
   * Gradient limiting in two stages: adaptive smoothing, then an exact
   * Lipschitz projection as a guarantee.
   *
   * Two earlier approaches both failed, in instructive ways. Local pairwise
   * relaxation diffuses only about sqrt(passes) nodes per run, so long climbs
   * stayed far over the limit however many passes it was given. Taking the
   * midpoint of the cut and fill envelopes *is* provably legal, but it is
   * driven entirely by the single highest and lowest points on the route: it
   * flattened a railway that varies from 4 m to 155 m into a constant 130 m
   * embankment, technically compliant and visually absurd.
   *
   * A moving average whose window grows until the limit is met is legal but
   * blunt: the window needed for the steepest section gets applied to the
   * whole route, so a railway crossing one 130 m ridge had its entire 23 km
   * loop averaged into a uniform embankment.
   *
   * What works is relaxation with multigrid strides. Each pass nudges the two
   * ends of an over-steep span apart by half the excess — the exact projection
   * onto that one constraint — and cycling those projections converges into
   * the feasible set. Doing it at strides of 128, 64, … 1 nodes is what makes
   * it practical: coarse strides move a long climb bodily in a handful of
   * passes, where single-node relaxation would need tens of thousands. Flat
   * sections are never touched, so the route stays on the terrain everywhere
   * it legally can and only lifts where the ground is genuinely too steep.
   */
  _limitGradient() {
    const n = this.nodes;
    const N = n.length;
    if (N < 2) return;
    const maxRise = this.maxGrade * this.spacing;
    const minY = this.minElevation;

    // Stage 1 — multigrid relaxation onto the grade constraint.
    const smoothed = new Float64Array(N);
    for (let i = 0; i < N; i++) smoothed[i] = Math.max(n[i].y, minY);

    const strides = [];
    for (let s = 1; s < N / 2; s *= 2) strides.push(s);
    strides.reverse();

    for (let round = 0; round < 14; round++) {
      for (const s of strides) {
        const limit = s * maxRise;
        const count = this.closed ? N : N - s;
        for (let pass = 0; pass < 6; pass++) {
          let touched = false;
          for (let i = 0; i < count; i++) {
            const j = (i + s) % N;
            const d = smoothed[j] - smoothed[i];
            const ad = d < 0 ? -d : d;
            if (ad > limit) {
              const excess = (ad - limit) * 0.5 * (d < 0 ? -1 : 1);
              smoothed[i] += excess;
              smoothed[j] -= excess;
              touched = true;
            }
          }
          if (!touched) break;
        }
      }

      for (let i = 0; i < N; i++) {
        if (smoothed[i] < minY) smoothed[i] = minY;
      }

      let worst = 0;
      const edges = this.closed ? N : N - 1;
      for (let i = 0; i < edges; i++) {
        const d = Math.abs(smoothed[(i + 1) % N] - smoothed[i]);
        if (d > worst) worst = d;
      }
      if (worst <= maxRise * 1.0005) break;
    }

    // Stage 2 — exact Lipschitz projection.
    //   `upper` is the greatest legal profile lying below the smoothed line
    //   (pure cutting); `lower` the least legal profile above it and above
    //   the waterline (pure embankment). Min, max and the mean of Lipschitz
    //   functions are Lipschitz, so the blend below is provably compliant.
    const upper = new Float64Array(N);
    const lower = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      upper[i] = smoothed[i];
      lower[i] = Math.max(smoothed[i], minY);
    }

    // Two laps are enough for a closed loop: a constraint propagates one node
    // per step, and forward plus backward sweeps cover the circumference.
    const laps = this.closed ? 2 : 1;

    for (let lap = 0; lap < laps; lap++) {
      for (let i = 1; i < N; i++) upper[i] = Math.min(upper[i], upper[i - 1] + maxRise);
      if (this.closed) upper[0] = Math.min(upper[0], upper[N - 1] + maxRise);
    }
    for (let lap = 0; lap < laps; lap++) {
      for (let i = N - 2; i >= 0; i--) upper[i] = Math.min(upper[i], upper[i + 1] + maxRise);
      if (this.closed) upper[N - 1] = Math.min(upper[N - 1], upper[0] + maxRise);
    }

    for (let lap = 0; lap < laps; lap++) {
      for (let i = 1; i < N; i++) lower[i] = Math.max(lower[i], lower[i - 1] - maxRise);
      if (this.closed) lower[0] = Math.max(lower[0], lower[N - 1] - maxRise);
    }
    for (let lap = 0; lap < laps; lap++) {
      for (let i = N - 2; i >= 0; i--) lower[i] = Math.max(lower[i], lower[i + 1] - maxRise);
      if (this.closed) lower[N - 1] = Math.max(lower[N - 1], lower[0] - maxRise);
    }

    // Where the two envelopes cross, `lower` wins — staying out of the water
    // matters more than minimising earthworks.
    for (let i = 0; i < N; i++) {
      const mid = (upper[i] + lower[i]) * 0.5;
      n[i].y = Math.max(lower[i], Math.min(upper[i], mid));
    }
  }

  /** Largest deviation between the finished route and the natural ground. */
  maxEarthworks(sampleHeight) {
    let worst = 0;
    for (const node of this.nodes) {
      worst = Math.max(worst, Math.abs(node.y - sampleHeight(node.x, node.z)));
    }
    return worst;
  }

  /** World position and heading at a distance along the path (wraps if closed). */
  pointAt(distance) {
    const n = this.nodes;
    if (n.length < 2) return { x: 0, y: 0, z: 0, heading: 0, index: 0 };
    let d = distance;
    if (this.closed) {
      d = ((d % this.length) + this.length) % this.length;
    } else {
      d = clamp(d, 0, this.length);
    }

    // Nodes are evenly spaced, so the index is a direct division.
    const fi = d / this.spacing;
    let i0 = Math.floor(fi);
    let f = fi - i0;
    if (i0 >= n.length - 1) {
      if (this.closed) {
        i0 = n.length - 1;
      } else {
        i0 = n.length - 2;
        f = 1;
      }
    }
    const a = n[i0];
    const b = n[(i0 + 1) % n.length];
    const x = lerp(a.x, b.x, f);
    const y = lerp(a.y, b.y, f);
    const z = lerp(a.z, b.z, f);
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    return { x, y, z, heading, index: i0 };
  }
}

export class PathNetwork {
  constructor() {
    /** @type {Path[]} */
    this.paths = [];
    this.grid = new Map();
    this.baked = false;
  }

  add(opts) {
    const path = new Path(opts);
    path.resample();
    this.paths.push(path);
    return path;
  }

  get(id) {
    return this.paths.find((p) => p.id === id) || null;
  }

  /**
   * Bakes every path and builds the lookup grid.
   *
   * Paths are baked in registration order, and each one reads a height
   * function that already includes the routes baked before it. That staging is
   * what makes junctions line up: a spur road meeting the main highway samples
   * the highway's finished elevation and joins it, instead of independently
   * following the raw hillside and leaving a step at the intersection.
   *
   * Register the most constrained routes first — the railway tolerates the
   * least grade, so roads should conform to it rather than the reverse.
   */
  bake(sampleHeight, reconcilePasses = 2) {
    this.grid.clear();
    this.baked = false;
    const done = [];
    const scratch = { influence: 0, elevation: 0, type: null, path: null, offset: 0, dist: 0 };

    for (const path of this.paths) {
      path.bakeElevations((x, z) => {
        const base = sampleHeight(x, z);
        if (done.length === 0) return base;
        const s = this._sampleSubset(x, z, done, scratch);
        return s.influence > 0.0005 ? lerp(base, s.elevation, s.influence) : base;
      });
      done.push(path);
    }

    this.buildIndex();
    this.baked = true;

    // Reconciliation: re-bake every route against *all* the others, not just
    // the ones registered before it.
    //
    // A single staged pass leaves the first-registered route ignorant of the
    // later ones, so at a level crossing the railway held its own line while
    // the road conformed — and since each is grade-limited independently, the
    // two surfaces still met 15 m apart. Repeating the bake lets both give a
    // little until they agree, which is what makes a level crossing look like
    // a crossing instead of a step.
    for (let pass = 0; pass < reconcilePasses; pass++) {
      for (const path of this.paths) {
        path.bakeElevations((x, z) => {
          const base = sampleHeight(x, z);
          const s = this.sample(x, z, scratch, path);
          return s.influence > 0.0005 ? lerp(base, s.elevation, s.influence) : base;
        });
      }
      this.buildIndex();
    }
  }

  /** Un-indexed influence lookup over a subset of paths, used during bake. */
  _sampleSubset(x, z, subset, out) {
    out.influence = 0;
    out.elevation = 0;
    let weightSum = 0;
    let elevSum = 0;
    let maxInfluence = 0;

    for (const path of subset) {
      const n = path.nodes;
      const last = path.closed ? n.length : n.length - 1;
      for (let i = 0; i < last; i++) {
        const a = n[i];
        const b = n[(i + 1) % n.length];
        const reach = path.halfWidth + path.shoulder + Math.max(a.flare || 0, b.flare || 0);
        if (Math.min(a.x, b.x) - reach > x || Math.max(a.x, b.x) + reach < x) continue;
        if (Math.min(a.z, b.z) - reach > z || Math.max(a.z, b.z) + reach < z) continue;
        const r = distToSegment2D(x, z, a.x, a.z, b.x, b.z);
        if (r.distSq > reach * reach) continue;
        const inf = smoothstep(reach, path.halfWidth, Math.sqrt(r.distSq));
        if (inf <= 0) continue;
        const w = sharpWeight(inf);
        weightSum += w;
        elevSum += w * lerp(a.y, b.y, r.t);
        if (inf > maxInfluence) maxInfluence = inf;
      }
    }

    if (weightSum > 0) {
      out.influence = maxInfluence;
      out.elevation = elevSum / weightSum;
    }
    return out;
  }

  buildIndex() {
    this.grid.clear();
    for (let p = 0; p < this.paths.length; p++) {
      const path = this.paths[p];
      const n = path.nodes;
      const last = path.closed ? n.length : n.length - 1;
      for (let i = 0; i < last; i++) {
        const a = n[i];
        const b = n[(i + 1) % n.length];
        // Index with this segment's own flared reach, so deep cuttings claim
        // the wider footprint they actually influence.
        const reach = path.halfWidth + path.shoulder + Math.max(a.flare || 0, b.flare || 0);
        const minX = Math.min(a.x, b.x) - reach;
        const maxX = Math.max(a.x, b.x) + reach;
        const minZ = Math.min(a.z, b.z) - reach;
        const maxZ = Math.max(a.z, b.z) + reach;
        const cx0 = Math.floor(minX / GRID_CELL);
        const cx1 = Math.floor(maxX / GRID_CELL);
        const cz0 = Math.floor(minZ / GRID_CELL);
        const cz1 = Math.floor(maxZ / GRID_CELL);
        for (let cx = cx0; cx <= cx1; cx++) {
          for (let cz = cz0; cz <= cz1; cz++) {
            const key = cx * 73856093 ^ cz * 19349663;
            let bucket = this.grid.get(key);
            if (!bucket) {
              bucket = [];
              this.grid.set(key, bucket);
            }
            bucket.push(p, i);
          }
        }
      }
    }
  }

  /**
   * Returns the strongest path influence at a world position.
   * `influence` is 1 on the carriageway, falling to 0 at the shoulder edge.
   */
  sample(x, z, out = { influence: 0, elevation: 0, type: null, path: null, offset: 0, dist: 0 }, exclude = null) {
    out.influence = 0;
    out.elevation = 0;
    out.type = null;
    out.path = null;
    out.offset = 0;
    out.dist = 0;
    if (!this.baked) return out;

    const cx = Math.floor(x / GRID_CELL);
    const cz = Math.floor(z / GRID_CELL);
    const bucket = this.grid.get(cx * 73856093 ^ cz * 19349663);
    if (!bucket) return out;

    // Elevation is an influence-weighted blend across every nearby segment,
    // not simply the closest one. At a junction two routes are both at full
    // influence, and picking a winner would put a visible step across the
    // intersection; blending merges them smoothly instead.
    let weightSum = 0;
    let elevSum = 0;
    let bestInfluence = 0;

    for (let k = 0; k < bucket.length; k += 2) {
      const path = this.paths[bucket[k]];
      if (path === exclude) continue;
      const i = bucket[k + 1];
      const a = path.nodes[i];
      const b = path.nodes[(i + 1) % path.nodes.length];
      const reach = path.halfWidth + path.shoulder + Math.max(a.flare || 0, b.flare || 0);
      const r = distToSegment2D(x, z, a.x, a.z, b.x, b.z);
      if (r.distSq > reach * reach) continue;
      const d = Math.sqrt(r.distSq);
      const influence = smoothstep(reach, path.halfWidth, d);
      if (influence <= 0) continue;

      const w = sharpWeight(influence);
      weightSum += w;
      elevSum += w * lerp(a.y, b.y, r.t);

      if (influence > bestInfluence) {
        bestInfluence = influence;
        out.type = path.type;
        out.path = path;
        out.offset = d;
        out.dist = a.dist + r.t * path.spacing;
      }
    }

    if (weightSum > 0) {
      out.influence = bestInfluence;
      out.elevation = elevSum / weightSum;
    }
    return out;
  }
}
