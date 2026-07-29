import { BufferAttribute, BufferGeometry, Color, LineBasicMaterial, LineSegments } from 'three';

/**
 * Wireframe visualisation of collision volumes, for the debug overlay.
 *
 * Draws the world collision boxes near the player and, when the player is
 * inside a vehicle, that vehicle's interior colliders in its own local space.
 * Because the interior wireframe is parented to the vehicle's group, it moves
 * with the cabin for free and shows exactly what the player is being resolved
 * against — which is the whole point of having it.
 *
 * Everything is rebuilt into a single `LineSegments` per source, so switching
 * it on costs two draw calls rather than one per box.
 */

const BOX_EDGES = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function boxCorners(min, max, out, offset) {
  let i = offset;
  for (let c = 0; c < 8; c++) {
    out[i++] = c & 1 ? max[0] : min[0];
    out[i++] = c & 2 ? max[1] : min[1];
    out[i++] = c & 4 ? max[2] : min[2];
  }
  return i;
}

/** Builds a LineSegments geometry from a list of `{min,max}` boxes. */
function buildWireframe(boxes) {
  const positions = new Float32Array(boxes.length * BOX_EDGES.length * 2 * 3);
  const corners = new Float32Array(24);
  let p = 0;

  for (const box of boxes) {
    boxCorners(box.min, box.max, corners, 0);
    for (const [a, b] of BOX_EDGES) {
      positions[p++] = corners[a * 3];
      positions[p++] = corners[a * 3 + 1];
      positions[p++] = corners[a * 3 + 2];
      positions[p++] = corners[b * 3];
      positions[p++] = corners[b * 3 + 1];
      positions[p++] = corners[b * 3 + 2];
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(positions.subarray(0, p), 3));
  return geo;
}

export class DebugView {
  constructor(scene) {
    this.scene = scene;
    this.enabled = false;

    this.worldLines = new LineSegments(
      new BufferGeometry(),
      new LineBasicMaterial({ color: new Color(0x51e0a8), depthTest: false, transparent: true, opacity: 0.7 })
    );
    this.worldLines.frustumCulled = false;
    this.worldLines.renderOrder = 999;
    this.worldLines.visible = false;
    scene.add(this.worldLines);

    this.interiorLines = new LineSegments(
      new BufferGeometry(),
      new LineBasicMaterial({ color: new Color(0xffb454), depthTest: false, transparent: true, opacity: 0.8 })
    );
    this.interiorLines.frustumCulled = false;
    this.interiorLines.renderOrder = 999;
    this.interiorLines.visible = false;
    scene.add(this.interiorLines);

    this._interiorParent = null;
    this._lastCentre = { x: NaN, z: NaN };
    this._lastCollider = null;
    this.stats = { worldBoxes: 0, interiorBoxes: 0 };
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.worldLines.visible = enabled;
    this.interiorLines.visible = enabled;
    if (!enabled) this._detachInterior();
    this._lastCentre.x = NaN;
    this._lastCollider = null;
  }

  _detachInterior() {
    if (this._interiorParent) {
      this._interiorParent.remove(this.interiorLines);
      this.scene.add(this.interiorLines);
      this._interiorParent = null;
    }
  }

  update(game) {
    if (!this.enabled) return;
    const player = game.player;
    const world = player.worldPosition;

    // World colliders near the player, refreshed only when they move a way.
    if (!Number.isFinite(this._lastCentre.x) || Math.hypot(world.x - this._lastCentre.x, world.z - this._lastCentre.z) > 20) {
      this._lastCentre.x = world.x;
      this._lastCentre.z = world.z;
      const range = 60;
      const near = game.colliders.query(world.x - range, world.z - range, world.x + range, world.z + range);
      this.worldLines.geometry.dispose();
      this.worldLines.geometry = buildWireframe(near);
      this.stats.worldBoxes = near.length;
    }

    // Interior colliders, parented into the vehicle so they move with it.
    const vehicle = game.vehicles ? game.vehicles.currentVehicle(player) : null;
    const collider = vehicle ? vehicle.interior : null;

    if (collider !== this._lastCollider) {
      this._lastCollider = collider;
      this.interiorLines.geometry.dispose();
      if (collider) {
        this.interiorLines.geometry = buildWireframe(collider.boxes);
        this.stats.interiorBoxes = collider.boxes.length;
        this._detachInterior();
        this.scene.remove(this.interiorLines);
        vehicle.root.add(this.interiorLines);
        this._interiorParent = vehicle.root;
      } else {
        this.interiorLines.geometry = new BufferGeometry();
        this.stats.interiorBoxes = 0;
        this._detachInterior();
      }
    } else if (collider && this.stats.interiorBoxes !== collider.boxes.length) {
      // Box count changed — a door opened or closed.
      this.interiorLines.geometry.dispose();
      this.interiorLines.geometry = buildWireframe(collider.boxes);
      this.stats.interiorBoxes = collider.boxes.length;
    }
  }

  dispose() {
    this._detachInterior();
    this.scene.remove(this.worldLines);
    this.scene.remove(this.interiorLines);
    this.worldLines.geometry.dispose();
    this.interiorLines.geometry.dispose();
  }
}
