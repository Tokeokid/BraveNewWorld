/**
 * Shared axis-aligned box collision resolution.
 *
 * Used by both `InteriorCollider` (vehicle interiors, in local space) and
 * `WorldColliders` (buildings and props, in world space) so there is exactly
 * one implementation of the rules that decide what counts as a floor, a wall
 * or a step — the two must behave identically or walking from a jetway into a
 * cabin would feel like a different game.
 */

const EPS = 1e-4;

export function makeContactResult() {
  return {
    grounded: false,
    groundY: -Infinity,
    groundKind: null,
    hitWall: false,
    ceiling: false,
  };
}

/**
 * Resolves an axis-aligned player box (footprint `2*radius`, `height` tall,
 * `pos` at the feet) against `boxes`, mutating `pos` and cancelling `vel`
 * along resolved axes.
 *
 * @param {Array} boxes items with `min[3]`, `max[3]` and optional `kind`
 */
export function resolveAgainstBoxes(boxes, pos, vel, radius, height, stepHeight, result) {
  result.grounded = false;
  result.groundY = -Infinity;
  result.groundKind = null;
  result.hitWall = false;
  result.ceiling = false;
  if (!boxes || boxes.length === 0) return result;

  // Several passes: resolving one box can push the player into another, and
  // corners in particular need a second look before they settle.
  for (let iter = 0; iter < 4; iter++) {
    let resolvedAny = false;

    const pMinX = pos.x - radius;
    const pMaxX = pos.x + radius;
    const pMinY = pos.y;
    const pMaxY = pos.y + height;
    const pMinZ = pos.z - radius;
    const pMaxZ = pos.z + radius;

    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      const bmin = box.min;
      const bmax = box.max;
      if (
        pMinX >= bmax[0] ||
        pMaxX <= bmin[0] ||
        pMinY >= bmax[1] ||
        pMaxY <= bmin[1] ||
        pMinZ >= bmax[2] ||
        pMaxZ <= bmin[2]
      ) {
        continue;
      }

      const dxPos = bmax[0] - pMinX;
      const dxNeg = pMaxX - bmin[0];
      const dyPos = bmax[1] - pMinY;
      const dyNeg = pMaxY - bmin[1];
      const dzPos = bmax[2] - pMinZ;
      const dzNeg = pMaxZ - bmin[2];

      const px = dxPos < dxNeg ? dxPos : -dxNeg;
      const py = dyPos < dyNeg ? dyPos : -dyNeg;
      const pz = dzPos < dzNeg ? dzPos : -dzNeg;

      const ax = Math.abs(px);
      const ay = Math.abs(py);
      const az = Math.abs(pz);

      // Step-up allowance: low obstacles (door sills, kerbs, the lip between
      // train cars) lift the player rather than blocking them.
      const topGap = bmax[1] - pos.y;
      if (topGap > EPS && topGap <= stepHeight && ay > (ax < az ? ax : az)) {
        pos.y = bmax[1];
        if (vel.y < 0) vel.y = 0;
        result.grounded = true;
        if (bmax[1] > result.groundY) {
          result.groundY = bmax[1];
          result.groundKind = box.kind || 'solid';
        }
        resolvedAny = true;
        continue;
      }

      if (ay <= ax && ay <= az) {
        pos.y += py;
        if (py > 0) {
          result.grounded = true;
          if (bmax[1] > result.groundY) {
            result.groundY = bmax[1];
            result.groundKind = box.kind || 'solid';
          }
          if (vel.y < 0) vel.y = 0;
        } else {
          result.ceiling = true;
          if (vel.y > 0) vel.y = 0;
        }
      } else if (ax <= az) {
        pos.x += px;
        vel.x = 0;
        result.hitWall = true;
      } else {
        pos.z += pz;
        vel.z = 0;
        result.hitWall = true;
      }
      resolvedAny = true;
    }

    if (!resolvedAny) break;
  }

  return result;
}
