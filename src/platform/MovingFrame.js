import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

/**
 * A moving, rotating local coordinate space that the player can stand inside.
 *
 * This is the single mechanism behind every walkable vehicle in the project —
 * the airborne jet cabin, the moving train, and the yacht below decks all use
 * exactly this class. It exists because the naive approach (keep the player in
 * world space and add the vehicle's velocity each frame) accumulates error,
 * fights collision resolution, and jitters visibly at speed.
 *
 * Instead, while attached, the player's position, velocity and collision are
 * *entirely local*. The vehicle's motion is applied once per frame by a single
 * matrix multiply at the very end. A cabin at 250 m/s and a cabin parked on
 * the apron run identical code, so there is no speed at which behaviour can
 * change and nothing to tune.
 *
 * Detaching converts local velocity back to world space and adds the frame's
 * own velocity at the player's position (including the tangential term from
 * rotation), so stepping off a moving platform carries momentum correctly.
 */

const _v = new Vector3();
const _v2 = new Vector3();
const _q = new Quaternion();

export class MovingFrame {
  /**
   * @param {Object3D} object the vehicle root whose transform defines the space
   * @param {object} [opts]
   */
  constructor(object, opts = {}) {
    /** @type {Object3D} */
    this.object = object || new Object3D();
    this.id = opts.id || this.object.name || 'frame';
    /** @type {import('./InteriorCollider.js').InteriorCollider|null} */
    this.collider = opts.collider || null;

    /** World-space linear velocity of the frame origin. */
    this.velocity = new Vector3();
    /** World-space angular velocity (rad/s). */
    this.angularVelocity = new Vector3();

    this.matrix = new Matrix4();
    this.inverse = new Matrix4();
    this._prevMatrix = new Matrix4();
    this._prevPos = new Vector3();
    this._prevQuat = new Quaternion();
    this._hasPrev = false;

    this.sync();
  }

  /**
   * Refreshes cached matrices from the object's current transform and derives
   * linear/angular velocity by differencing against the previous frame.
   *
   * Deriving velocity here — rather than trusting each vehicle to report it —
   * means teleports, autopilot corrections and physics all produce correct
   * carry-over momentum without any per-vehicle bookkeeping.
   */
  sync(dt = 0) {
    this.object.updateWorldMatrix(true, false);
    this.matrix.copy(this.object.matrixWorld);
    this.inverse.copy(this.matrix).invert();

    const pos = _v.setFromMatrixPosition(this.matrix);
    const quat = _q.setFromRotationMatrix(this.matrix);

    if (this._hasPrev && dt > 1e-6) {
      this.velocity.subVectors(pos, this._prevPos).divideScalar(dt);

      // Angular velocity from the quaternion delta: q_delta = q * inv(q_prev).
      const dq = quat.clone().multiply(this._prevQuat.clone().invert());
      if (dq.w < 0) {
        dq.x = -dq.x;
        dq.y = -dq.y;
        dq.z = -dq.z;
        dq.w = -dq.w;
      }
      const sinHalf = Math.hypot(dq.x, dq.y, dq.z);
      if (sinHalf > 1e-8) {
        const angle = 2 * Math.atan2(sinHalf, dq.w);
        this.angularVelocity.set(dq.x, dq.y, dq.z).multiplyScalar(angle / sinHalf / dt);
      } else {
        this.angularVelocity.set(0, 0, 0);
      }
    }

    this._prevPos.copy(pos);
    this._prevQuat.copy(quat);
    this._prevMatrix.copy(this.matrix);
    this._hasPrev = true;
  }

  /**
   * Called after a teleport or respawn so the next `sync` does not report a
   * colossal velocity from the position discontinuity.
   */
  resetHistory() {
    this._hasPrev = false;
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.sync();
  }

  localToWorld(localVec, out = new Vector3()) {
    return out.copy(localVec).applyMatrix4(this.matrix);
  }

  worldToLocal(worldVec, out = new Vector3()) {
    return out.copy(worldVec).applyMatrix4(this.inverse);
  }

  /** Rotates a direction (no translation) from local into world space. */
  localToWorldDir(localDir, out = new Vector3()) {
    out.copy(localDir);
    out.applyMatrix4(this.matrix);
    out.sub(_v2.setFromMatrixPosition(this.matrix));
    return out;
  }

  /** Rotates a direction from world into local space. */
  worldToLocalDir(worldDir, out = new Vector3()) {
    const origin = _v2.setFromMatrixPosition(this.matrix);
    out.copy(worldDir).add(origin).applyMatrix4(this.inverse);
    return out;
  }

  /**
   * World velocity of the material point of this frame currently at
   * `worldPoint`: v = v_origin + omega x r. This is what makes stepping off a
   * turning platform throw the player in the right direction.
   */
  pointVelocity(worldPoint, out = new Vector3()) {
    _v.setFromMatrixPosition(this.matrix);
    out.subVectors(worldPoint, _v);
    out.cross(this.angularVelocity).multiplyScalar(-1);
    out.add(this.velocity);
    return out;
  }

  /** World-space "up" of this frame — the local +Y axis. */
  up(out = new Vector3()) {
    return out.set(this.matrix.elements[4], this.matrix.elements[5], this.matrix.elements[6]).normalize();
  }

  /** World gravity expressed in this frame's local axes. */
  localGravity(gravity, out = new Vector3()) {
    out.set(0, -gravity, 0);
    const e = this.inverse.elements;
    const x = out.x * e[0] + out.y * e[4] + out.z * e[8];
    const y = out.x * e[1] + out.y * e[5] + out.z * e[9];
    const z = out.x * e[2] + out.y * e[6] + out.z * e[10];
    return out.set(x, y, z);
  }

  /** Yaw of the frame about world Y, used to keep the camera aligned. */
  get yaw() {
    const e = this.matrix.elements;
    return Math.atan2(e[8], e[10]);
  }
}
