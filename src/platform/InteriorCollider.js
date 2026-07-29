import { clamp } from '../core/MathUtils.js';
import { makeContactResult, resolveAgainstBoxes } from './BoxCollision.js';

/**
 * Axis-aligned box collision **in a vehicle's local space**.
 *
 * Because interiors are authored in the vehicle's own coordinate system, the
 * boxes stay axis-aligned no matter how the vehicle is banking or turning —
 * a jet in a 20-degree roll needs no rotated collision maths at all. The
 * transform is handled once, by MovingFrame, outside of this class.
 *
 * The player is approximated as an axis-aligned box (footprint 2r, height h).
 * For interior geometry — flat floors, flat walls, rectangular furniture —
 * this is both cheaper and more stable than capsule/OBB tests, and it cannot
 * produce the "wedge" jitter a capsule gets in a tight corner.
 */

export class InteriorCollider {
  constructor() {
    /** @type {{min:number[], max:number[], kind:string, id:string}[]} */
    this.boxes = [];
    /** Solid volumes the player must remain inside (e.g. a fuselage tube). */
    this.bounds = [];
  }

  /**
   * @param {object} b `{x,y,z}` centre and `{sx,sy,sz}` full extents, or
   *   explicit `min`/`max` arrays. `kind` tags the surface for footsteps.
   */
  addBox(b) {
    const min = b.min
      ? b.min.slice()
      : [b.x - b.sx / 2, b.y - b.sy / 2, b.z - b.sz / 2];
    const max = b.max
      ? b.max.slice()
      : [b.x + b.sx / 2, b.y + b.sy / 2, b.z + b.sz / 2];
    const box = { min, max, kind: b.kind || 'solid', id: b.id || `box${this.boxes.length}` };
    this.boxes.push(box);
    return box;
  }

  /** Convenience: a floor slab of negligible thickness below `y`. */
  addFloor(x, z, sx, sz, y, thickness = 0.4, kind = 'floor') {
    return this.addBox({ x, y: y - thickness / 2, z, sx, sy: thickness, sz, kind });
  }

  /** Convenience: a wall running along X or Z. */
  addWall(x, z, sx, sz, y, height, kind = 'wall') {
    return this.addBox({ x, y: y + height / 2, z, sx, sy: height, sz, kind });
  }

  /**
   * A volume the player is confined *within*. Used for fuselage/hull shells so
   * the player can never leave the interior through a gap in the furniture.
   */
  addBounds(b) {
    this.bounds.push({
      min: [b.x - b.sx / 2, b.y - b.sy / 2, b.z - b.sz / 2],
      max: [b.x + b.sx / 2, b.y + b.sy / 2, b.z + b.sz / 2],
      id: b.id || `bounds${this.bounds.length}`,
    });
  }

  /** True if a point is inside any `bounds` volume (or if there are none). */
  isInsideBounds(p, margin = 0) {
    if (this.bounds.length === 0) return true;
    for (const b of this.bounds) {
      if (
        p.x >= b.min[0] - margin &&
        p.x <= b.max[0] + margin &&
        p.y >= b.min[1] - margin &&
        p.y <= b.max[1] + margin &&
        p.z >= b.min[2] - margin &&
        p.z <= b.max[2] + margin
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Resolves a player box against every collider.
   *
   * `pos` is the player's *feet* position and is modified in place; `vel` has
   * the component along each resolved axis cancelled. Returns contact flags.
   *
   * Resolution is iterative and always picks the axis of least penetration,
   * with a step-up allowance so the player walks over low sills and door
   * thresholds instead of being stopped dead by them.
   */
  resolve(pos, vel, radius, height, stepHeight = 0.45, result = makeContactResult()) {
    return resolveAgainstBoxes(this.boxes, pos, vel, radius, height, stepHeight, result);
  }

  /**
   * Pulls a point back inside the nearest bounds volume. Used as a safety net
   * when a vehicle manoeuvre would otherwise squeeze the player through a wall.
   */
  clampToBounds(pos, radius, height, margin = 0.05) {
    if (this.bounds.length === 0) return false;
    if (this.isInsideBounds(pos, 0.2)) return false;

    let best = null;
    let bestDist = Infinity;
    for (const b of this.bounds) {
      const cx = clamp(pos.x, b.min[0], b.max[0]);
      const cy = clamp(pos.y, b.min[1], b.max[1]);
      const cz = clamp(pos.z, b.min[2], b.max[2]);
      const d = (pos.x - cx) ** 2 + (pos.y - cy) ** 2 + (pos.z - cz) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    if (!best) return false;

    pos.x = clamp(pos.x, best.min[0] + radius + margin, best.max[0] - radius - margin);
    pos.y = clamp(pos.y, best.min[1] + margin, best.max[1] - height - margin);
    pos.z = clamp(pos.z, best.min[2] + radius + margin, best.max[2] - radius - margin);
    return true;
  }

  /** Highest surface directly beneath a point, or null. Used for safe spawns. */
  floorUnder(x, z, y, radius = 0.3) {
    let best = null;
    for (const box of this.boxes) {
      if (x + radius < box.min[0] || x - radius > box.max[0]) continue;
      if (z + radius < box.min[2] || z - radius > box.max[2]) continue;
      if (box.max[1] > y + 0.05) continue;
      if (best === null || box.max[1] > best) best = box.max[1];
    }
    return best;
  }

  /**
   * Height of the floor the player would stand on at a local position, or
   * `null` if they could not stand there at all — either because there is no
   * floor within stepping range, or because furniture occupies the space
   * their body would need.
   */
  standableFloor(x, z, opts = {}) {
    const radius = opts.radius ?? 0.34;
    const height = opts.height ?? 1.8;
    const stepHeight = opts.stepHeight ?? 0.55;
    const baseY = opts.y ?? 0;

    let floor = null;
    for (const b of this.boxes) {
      if (x + radius <= b.min[0] || x - radius >= b.max[0]) continue;
      if (z + radius <= b.min[2] || z - radius >= b.max[2]) continue;
      if (b.max[1] <= baseY + stepHeight && (floor === null || b.max[1] > floor)) floor = b.max[1];
    }
    if (floor === null) return null;

    for (const b of this.boxes) {
      if (x + radius <= b.min[0] || x - radius >= b.max[0]) continue;
      if (z + radius <= b.min[2] || z - radius >= b.max[2]) continue;
      if (b.min[1] < floor + height - 0.02 && b.max[1] > floor + 0.04) return null;
    }
    return floor;
  }

  /**
   * Finds somewhere the player can actually stand, as near as possible to a
   * preferred spot.
   *
   * Boarding at a nominal "middle of the car" position is not safe: in the
   * bar lounge the middle is occupied by stools, and dropping the player
   * there wedged them so thoroughly that movement input did nothing at all —
   * which is indistinguishable, in play, from the controls being broken.
   *
   * @returns {{x:number,y:number,z:number}|null}
   */
  findStandingSpot(preferred, opts = {}) {
    const step = opts.step ?? 0.22;
    const maxRadius = opts.maxRadius ?? 3.2;

    const direct = this.standableFloor(preferred.x, preferred.z, opts);
    if (direct !== null) return { x: preferred.x, y: direct, z: preferred.z };

    // Spiral outward: rings of increasing radius, sampled around each ring.
    for (let r = step; r <= maxRadius; r += step) {
      const samples = Math.max(8, Math.round((2 * Math.PI * r) / step));
      for (let i = 0; i < samples; i++) {
        const angle = (i / samples) * Math.PI * 2;
        const x = preferred.x + Math.cos(angle) * r;
        const z = preferred.z + Math.sin(angle) * r;
        const floor = this.standableFloor(x, z, opts);
        if (floor !== null) return { x, y: floor, z };
      }
    }
    return null;
  }

  /**
   * Finds a lateral offset with a completely unobstructed straight run
   * between two Z positions.
   *
   * Connectivity alone is not enough for an interior. A flood fill will
   * happily thread a route that jinks around a stool, but the player walks in
   * whatever direction they are facing — they hold W and stop dead against the
   * furniture, which feels like the controls have failed rather than like an
   * obstacle. A carriage aisle needs to be *straight*, and this is what makes
   * that a property the tests can check.
   *
   * @returns {number|null} the clear offset, or null if there is no straight run
   */
  findStraightAisle(zFrom, zTo, opts = {}) {
    const xMin = opts.xMin ?? -1.2;
    const xMax = opts.xMax ?? 1.2;
    const xStep = opts.xStep ?? 0.08;
    const zStep = opts.zStep ?? 0.16;

    let best = null;
    let bestScore = Infinity;
    for (let x = xMin; x <= xMax; x += xStep) {
      let clear = true;
      for (let z = zFrom; z <= zTo; z += zStep) {
        if (this.standableFloor(x, z, opts) === null) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      // Prefer the aisle nearest the centreline, so it lines up with the
      // gangway aperture between carriages.
      const score = Math.abs(x - (opts.preferX ?? 0));
      if (score < bestScore) {
        bestScore = score;
        best = x;
      }
    }
    return best;
  }

  /**
   * Grid flood-fill answering "can the player actually get from A to B in
   * here?".
   *
   * Interiors are authored by hand, and it is remarkably easy to place a
   * table or a bulkhead that looks fine but leaves a 40 cm gap the player
   * cannot squeeze through — which reads in play as completely broken
   * controls rather than as an obstruction. This makes walkability something
   * the test suite can assert instead of something a human has to notice.
   *
   * @param {{x,z}} from start position in local space
   * @param {{x,z}} to   destination
   * @param {object} opts `{ y, radius, height, stepHeight, cell }`
   * @returns {{ reachable:boolean, visited:number, cells:number }}
   */
  findWalkable(from, to, opts = {}) {
    const radius = opts.radius ?? 0.34;
    const height = opts.height ?? 1.8;
    const stepHeight = opts.stepHeight ?? 0.55;
    const cell = opts.cell ?? 0.18;
    const baseY = opts.y ?? 0;

    // Work out the region to search from the bounds, or from the boxes.
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const source = this.bounds.length ? this.bounds : this.boxes;
    for (const b of source) {
      minX = Math.min(minX, b.min[0]);
      maxX = Math.max(maxX, b.max[0]);
      minZ = Math.min(minZ, b.min[2]);
      maxZ = Math.max(maxZ, b.max[2]);
    }
    if (!Number.isFinite(minX)) return { reachable: false, visited: 0, cells: 0 };

    const cols = Math.ceil((maxX - minX) / cell) + 1;
    const rows = Math.ceil((maxZ - minZ) / cell) + 1;
    const toCol = (x) => clamp(Math.round((x - minX) / cell), 0, cols - 1);
    const toRow = (z) => clamp(Math.round((z - minZ) / cell), 0, rows - 1);

    // Shares `standableFloor` with `findStandingSpot`, so "can I stand here"
    // means exactly the same thing to the pathfinder and to the spawner.
    const standOpts = { radius, height, stepHeight, y: baseY };
    const floorAt = (col, row) => this.standableFloor(minX + col * cell, minZ + row * cell, standOpts);

    const startCol = toCol(from.x);
    const startRow = toRow(from.z);
    const goalCol = toCol(to.x);
    const goalRow = toRow(to.z);

    const startFloor = floorAt(startCol, startRow);
    if (startFloor === null) return { reachable: false, visited: 0, cells: cols * rows };

    const seen = new Uint8Array(cols * rows);
    const floors = new Float32Array(cols * rows);
    const queue = [startCol + startRow * cols];
    seen[queue[0]] = 1;
    floors[queue[0]] = startFloor;
    let visited = 0;

    while (queue.length) {
      const index = queue.pop();
      visited++;
      const col = index % cols;
      const row = (index - col) / cols;
      if (col === goalCol && row === goalRow) {
        return { reachable: true, visited, cells: cols * rows };
      }
      const here = floors[index];
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const nc = col + dc;
        const nr = row + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const nIndex = nc + nr * cols;
        if (seen[nIndex]) continue;
        const floor = floorAt(nc, nr);
        if (floor === null) continue;
        if (Math.abs(floor - here) > stepHeight) continue;
        seen[nIndex] = 1;
        floors[nIndex] = floor;
        queue.push(nIndex);
      }
    }

    return { reachable: false, visited, cells: cols * rows };
  }

  clear() {
    this.boxes.length = 0;
    this.bounds.length = 0;
  }
}
