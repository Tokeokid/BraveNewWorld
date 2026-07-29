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

  clear() {
    this.boxes.length = 0;
    this.bounds.length = 0;
  }
}
