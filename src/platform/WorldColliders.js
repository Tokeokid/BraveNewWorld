import { makeContactResult, resolveAgainstBoxes } from './BoxCollision.js';

/**
 * World-space static collision (buildings, jetty pilings, hangars, rocks).
 *
 * The world holds thousands of these across 16 km, so they are bucketed into a
 * uniform grid and only the handful near the player is ever tested. It shares
 * `resolveAgainstBoxes` with vehicle interiors so stepping from a kerb onto a
 * yacht deck behaves identically on both sides.
 */

const CELL = 32;

export class WorldColliders {
  constructor() {
    this.boxes = [];
    this.grid = new Map();
    this._candidates = [];
    this._seen = new Set();
  }

  static key(cx, cz) {
    return cx * 73856093 ^ cz * 19349663;
  }

  /** `{x,y,z}` centre with `{sx,sy,sz}` extents. Returns the stored box. */
  add(b) {
    const box = {
      min: [b.x - b.sx / 2, b.y - b.sy / 2, b.z - b.sz / 2],
      max: [b.x + b.sx / 2, b.y + b.sy / 2, b.z + b.sz / 2],
      kind: b.kind || 'solid',
      id: b.id || `wb${this.boxes.length}`,
    };
    this.boxes.push(box);
    this._index(box);
    return box;
  }

  _index(box) {
    const cx0 = Math.floor(box.min[0] / CELL);
    const cx1 = Math.floor(box.max[0] / CELL);
    const cz0 = Math.floor(box.min[2] / CELL);
    const cz1 = Math.floor(box.max[2] / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const k = WorldColliders.key(cx, cz);
        let bucket = this.grid.get(k);
        if (!bucket) {
          bucket = [];
          this.grid.set(k, bucket);
        }
        bucket.push(box);
      }
    }
  }

  /** Collects boxes overlapping a query AABB, de-duplicated across cells. */
  query(minX, minZ, maxX, maxZ) {
    const out = this._candidates;
    out.length = 0;
    this._seen.clear();
    const cx0 = Math.floor(minX / CELL);
    const cx1 = Math.floor(maxX / CELL);
    const cz0 = Math.floor(minZ / CELL);
    const cz1 = Math.floor(maxZ / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const bucket = this.grid.get(WorldColliders.key(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (this._seen.has(b)) continue;
          this._seen.add(b);
          out.push(b);
        }
      }
    }
    return out;
  }

  resolve(pos, vel, radius, height, stepHeight, result = makeContactResult()) {
    const pad = radius + 1.5;
    const candidates = this.query(pos.x - pad, pos.z - pad, pos.x + pad, pos.z + pad);
    return resolveAgainstBoxes(candidates, pos, vel, radius, height, stepHeight, result);
  }

  /** True if a point is inside any solid box — used by stuck detection. */
  contains(x, y, z) {
    const candidates = this.query(x, z, x, z);
    for (const b of candidates) {
      if (x >= b.min[0] && x <= b.max[0] && y >= b.min[1] && y <= b.max[1] && z >= b.min[2] && z <= b.max[2]) {
        return true;
      }
    }
    return false;
  }

  clear() {
    this.boxes.length = 0;
    this.grid.clear();
  }

  get count() {
    return this.boxes.length;
  }
}
