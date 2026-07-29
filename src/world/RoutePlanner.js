import { WORLD } from '../core/Config.js';

/**
 * Automatic road and rail alignment.
 *
 * Hand-authored waypoints were the original approach and they do not survive
 * contact with procedural terrain: a straight line between two towns happily
 * runs up a 1000 m massif or across a bay, and no amount of downstream grade
 * limiting can rescue a route that was never drivable. The result was
 * kilometre-long embankments where the smoothing tried to reconcile the two.
 *
 * So routes are *searched* instead. A* over a coarse grid finds the cheapest
 * alignment between anchors, where cost punishes steep ground, high ground and
 * water. Roads tolerate more climb than rail, which is why the two naturally
 * take different lines across the island — exactly as they would in reality.
 *
 * The resulting cell path is then simplified back into a handful of control
 * points, which the existing Chaikin smoothing and Lipschitz grade limiter
 * turn into the final alignment.
 */

const CELL = 96;

/** How far routes must stay clear of reserved surfaces, in metres. */
const CLEARANCE = 320;

export class RouteGrid {
  constructor(field, extent = 6600) {
    this.field = field;
    this.extent = extent;
    this.size = Math.ceil((extent * 2) / CELL);
    this.heights = new Float32Array(this.size * this.size);
    /** Per-cell "keep out" weight from hard-levelled zones. */
    this.reserved = new Float32Array(this.size * this.size);

    for (let j = 0; j < this.size; j++) {
      const z = -extent + (j + 0.5) * CELL;
      for (let i = 0; i < this.size; i++) {
        const x = -extent + (i + 0.5) * CELL;
        const k = j * this.size + i;
        // Sample the *pre-carve* terrain: routes should respond to the natural
        // landscape, not to each other.
        this.heights[k] = field.zonedHeight(x, z);

        // Hard zones — runways, the harbour basin — are reserved ground.
        // Flat, level and cheap to cross is exactly what makes a runway
        // attractive to a shortest-path search, so it has to be told
        // explicitly not to lay the coast highway down the centreline.
        //
        // The keep-out extends CLEARANCE beyond the paved surface. Using the
        // zone's own blend falloff was not enough: the highway simply hugged
        // the boundary, ending up 17 m from the runway edge.
        let reserved = 0;
        for (const zone of field.hardZones) {
          const distance = field.zoneDistance(zone, x, z);
          reserved = Math.max(reserved, 1 - Math.min(1, Math.max(0, distance) / CLEARANCE));
        }
        this.reserved[k] = reserved;
      }
    }
  }

  toCell(x, z) {
    return {
      i: Math.round((x + this.extent) / CELL - 0.5),
      j: Math.round((z + this.extent) / CELL - 0.5),
    };
  }

  toWorld(i, j) {
    return { x: -this.extent + (i + 0.5) * CELL, z: -this.extent + (j + 0.5) * CELL };
  }

  inBounds(i, j) {
    return i >= 0 && j >= 0 && i < this.size && j < this.size;
  }

  heightAt(i, j) {
    return this.heights[j * this.size + i];
  }
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * A* between two grid cells.
 *
 * @param {RouteGrid} grid
 * @param {object} opts
 *   `maxGrade`   the grade above which cost rises steeply
 *   `gradeCost`  multiplier on excess grade — high for rail, lower for road
 *   `waterCost`  penalty per metre travelled below the waterline
 *   `minLand`    elevation considered dry
 *   `altitudeCost` gentle preference for staying low
 */
function findPath(grid, start, goal, opts) {
  const size = grid.size;
  const total = size * size;
  const gScore = new Float64Array(total).fill(Infinity);
  const fScore = new Float64Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);

  const idx = (i, j) => j * size + i;
  const startIdx = idx(start.i, start.j);
  const goalIdx = idx(goal.i, goal.j);

  const heuristic = (i, j) => Math.hypot(i - goal.i, j - goal.j) * CELL;

  gScore[startIdx] = 0;
  fScore[startIdx] = heuristic(start.i, start.j);

  // Binary heap keyed on fScore.
  const heap = [startIdx];
  const heapPush = (v) => {
    heap.push(v);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (fScore[heap[p]] <= fScore[heap[c]]) break;
      const t = heap[p];
      heap[p] = heap[c];
      heap[c] = t;
      c = p;
    }
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let p = 0;
      for (;;) {
        const l = p * 2 + 1;
        const r = l + 1;
        let m = p;
        if (l < heap.length && fScore[heap[l]] < fScore[heap[m]]) m = l;
        if (r < heap.length && fScore[heap[r]] < fScore[heap[m]]) m = r;
        if (m === p) break;
        const t = heap[p];
        heap[p] = heap[m];
        heap[m] = t;
        p = m;
      }
    }
    return top;
  };

  let guard = 0;
  while (heap.length && guard++ < total * 12) {
    const current = heapPop();
    if (current === goalIdx) break;
    if (closed[current]) continue;
    closed[current] = 1;

    const ci = current % size;
    const cj = (current - ci) / size;
    const ch = grid.heights[current];

    for (const [di, dj] of NEIGHBOURS) {
      const ni = ci + di;
      const nj = cj + dj;
      if (!grid.inBounds(ni, nj)) continue;
      const nIdx = idx(ni, nj);
      if (closed[nIdx]) continue;
      // Through routes treat reserved ground as solid rather than merely
      // expensive. Pricing it instead was tried and backfires: costs large
      // enough to deter the search also dwarf the distance heuristic, so A*
      // degenerates towards Dijkstra, exceeds its iteration guard and returns
      // whatever partial path it had — which ran straight down the runway.
      if (opts.blockReserved && grid.reserved[nIdx] > 0.35) continue;

      const nh = grid.heights[nIdx];
      const dist = Math.hypot(di, dj) * CELL;
      const grade = Math.abs(nh - ch) / dist;

      let cost = dist;
      // Steep ground is expensive, and disproportionately so past the limit.
      const excess = Math.max(0, grade - opts.maxGrade);
      cost += dist * (grade * opts.gradeCost * 0.35 + excess * excess * opts.gradeCost * 40);
      // Prefer low ground: keeps routes in valleys rather than over shoulders.
      cost += Math.max(0, nh) * opts.altitudeCost;
      // Water is traversable but very costly, so short causeways are allowed
      // across an inlet while a long sea crossing never wins.
      if (nh < opts.minLand) cost += dist * opts.waterCost * (1 + (opts.minLand - nh) * 0.08);
      // Reserved ground is passable — an apron spur has to reach the terminal
      // somehow — but expensive enough that a through route detours around it.
      cost += grid.reserved[nIdx] * opts.reservedCost;

      const tentative = gScore[current] + cost;
      if (tentative < gScore[nIdx]) {
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + heuristic(ni, nj);
        cameFrom[nIdx] = current;
        heapPush(nIdx);
      }
    }
  }

  if (cameFrom[goalIdx] === -1 && goalIdx !== startIdx) return null;

  const cells = [];
  let node = goalIdx;
  while (node !== -1) {
    const i = node % size;
    const j = (node - i) / size;
    cells.push({ i, j });
    if (node === startIdx) break;
    node = cameFrom[node];
  }
  cells.reverse();
  return cells;
}

/** Perpendicular distance from p to the line ab, for path simplification. */
function pointLineDistance(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.z - a.z);
  return Math.abs(dz * p.x - dx * p.z + b.x * a.z - b.z * a.x) / len;
}

/** Ramer–Douglas–Peucker simplification. */
function simplify(points, tolerance) {
  if (points.length < 3) return points.slice();
  let maxDist = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = pointLineDistance(points[i], points[0], points[points.length - 1]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }
  if (maxDist <= tolerance) return [points[0], points[points.length - 1]];
  const left = simplify(points.slice(0, index + 1), tolerance);
  const right = simplify(points.slice(index), tolerance);
  return left.slice(0, -1).concat(right);
}

const PRESETS = {
  road: {
    maxGrade: 0.07,
    gradeCost: 9,
    waterCost: 26,
    minLand: 2.5,
    altitudeCost: 0.9,
    reservedCost: 9000,
    blockReserved: true,
    tolerance: 55,
  },
  rail: {
    maxGrade: 0.02,
    gradeCost: 34,
    waterCost: 40,
    minLand: 3.5,
    altitudeCost: 1.5,
    reservedCost: 11000,
    blockReserved: true,
    tolerance: 70,
  },
};

/**
 * Plans a route through a list of anchor positions.
 *
 * @param {RouteGrid} grid
 * @param {{x:number,z:number}[]} anchors
 * @param {'road'|'rail'} kind
 * @param {boolean} closed whether to return to the first anchor
 */
export function planRoute(grid, anchors, kind = 'road', closed = false, overrides = null) {
  const opts = overrides ? { ...PRESETS[kind], ...overrides } : PRESETS[kind];
  const snapped = anchors.map((a) => snapToPassable(grid, a, opts));
  const legs = [];
  let failures = 0;

  const count = closed ? snapped.length : snapped.length - 1;
  for (let i = 0; i < count; i++) {
    const from = snapped[i];
    const to = snapped[(i + 1) % snapped.length];
    const cells = findPath(grid, grid.toCell(from.x, from.z), grid.toCell(to.x, to.z), opts);
    if (!cells) {
      // A straight line ignores every constraint the planner exists to
      // enforce, so this is a loud failure rather than a quiet degradation.
      console.error(
        `[RoutePlanner] FAILED to find a ${kind} route from ${from.x.toFixed(0)}, ${from.z.toFixed(0)} ` +
          `to ${to.x.toFixed(0)}, ${to.z.toFixed(0)}. Falling back to a direct line, which may cross ` +
          `water or reserved ground. Check the anchors in Routes.js.`
      );
      failures++;
      legs.push([from, to]);
      continue;
    }
    legs.push(cells.map((c) => grid.toWorld(c.i, c.j)));
  }

  // Concatenate legs, dropping the duplicated junction point between them.
  const merged = [];
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    merged.push(...(i === 0 ? leg : leg.slice(1)));
  }
  if (closed && merged.length > 2) merged.pop();

  const simplified = simplify(merged, opts.tolerance);
  const result = simplified.length >= 2 ? simplified : merged;
  result.planningFailures = failures;
  return result;
}

/**
 * Nudges an anchor onto ground the search can actually use: dry, and — for
 * through routes — outside any reserved keep-out.
 *
 * The reserved check matters more than it looks. An anchor that lands inside
 * the airfield keep-out makes its legs unsolvable, and the fallback is a
 * straight line, so a single misplaced landmark quietly laid the coast highway
 * across the runway. Snapping out first means the route stays sane even if a
 * landmark is later moved on top of one.
 */
function snapToPassable(grid, anchor, opts) {
  const usable = (i, j) => {
    if (!grid.inBounds(i, j)) return false;
    if (grid.heightAt(i, j) < opts.minLand + 1.5) return false;
    if (opts.blockReserved && grid.reserved[j * grid.size + i] > 0.35) return false;
    return true;
  };

  const cell = grid.toCell(anchor.x, anchor.z);
  if (usable(cell.i, cell.j)) return anchor;

  let best = null;
  let bestD = Infinity;
  const range = 30;
  for (let dj = -range; dj <= range; dj++) {
    for (let di = -range; di <= range; di++) {
      if (!usable(cell.i + di, cell.j + dj)) continue;
      const d = di * di + dj * dj;
      if (d < bestD) {
        bestD = d;
        best = grid.toWorld(cell.i + di, cell.j + dj);
      }
    }
  }
  if (!best) {
    console.warn(
      `[RoutePlanner] no usable ground near anchor ${anchor.x.toFixed(0)}, ${anchor.z.toFixed(0)}; using it as given.`
    );
  }
  return best || anchor;
}

/** Diagnostics for the planner, used by tests and the dev script. */
export function describeRoute(grid, points, kind = 'road') {
  const opts = PRESETS[kind];
  let underwater = 0;
  let maxGrade = 0;
  let length = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    length += d;
    const ha = grid.field.zonedHeight(a.x, a.z);
    const hb = grid.field.zonedHeight(b.x, b.z);
    if (ha < WORLD.SEA_LEVEL || hb < WORLD.SEA_LEVEL) underwater += d;
    maxGrade = Math.max(maxGrade, Math.abs(hb - ha) / Math.max(d, 1));
  }
  return { length, underwater, maxGrade, limit: opts.maxGrade, points: points.length };
}
