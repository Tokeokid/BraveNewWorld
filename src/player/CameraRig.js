import { Euler, Quaternion, Vector3 } from 'three';
import { CAMERA, PLAYER, WORLD } from '../core/Config.js';
import { clamp, damp } from '../core/MathUtils.js';

/**
 * Camera placement and smoothing for every view in the game.
 *
 * The critical detail is *where* smoothing happens. A camera that lerps toward
 * its target in world space will visibly lag and shudder inside a vehicle
 * moving at 250 m/s, because it is chasing a target that moves metres between
 * frames. So when the subject is inside a `MovingFrame`, the rig smooths in
 * that frame's **local** space and applies the vehicle transform afterwards.
 * The cabin then appears perfectly rock-steady no matter how fast the aircraft
 * is travelling, while the world outside still streams past the windows.
 */

export const CameraMode = {
  FIRST: 'first',
  THIRD: 'third',
};

const _euler = new Euler(0, 0, 0, 'YXZ');
const _v = new Vector3();
const _v2 = new Vector3();
const _q = new Quaternion();

export class CameraRig {
  constructor(camera, world) {
    this.camera = camera;
    this.world = world;
    this.mode = CameraMode.FIRST;

    /** Frame the smoothed state is currently expressed in (null = world). */
    this.frame = null;
    this.localPos = new Vector3();
    this.localQuat = new Quaternion();
    this._initialised = false;

    this.thirdDistance = CAMERA.THIRD_PERSON_DISTANCE;
    this.targetFov = CAMERA.FOV;
    this.baseFov = CAMERA.FOV;
    this.currentFov = CAMERA.FOV;
    this.shake = 0;
    this._shakeTime = 0;
    this._roll = 0;
  }

  toggleMode() {
    this.mode = this.mode === CameraMode.FIRST ? CameraMode.THIRD : CameraMode.FIRST;
    return this.mode;
  }

  setMode(mode) {
    this.mode = mode;
  }

  setBaseFov(fov) {
    this.baseFov = fov;
  }

  /** Adds a decaying camera shake impulse (impacts, rotor wash, touchdown). */
  addShake(amount) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** Rebases the smoothed camera state into a different frame without a jump. */
  _setFrame(frame) {
    if (this.frame === frame) return;
    if (this._initialised) {
      // Convert current local state to world, then into the new frame.
      const worldPos = _v.copy(this.localPos);
      const worldQuat = _q.copy(this.localQuat);
      if (this.frame) {
        worldPos.applyMatrix4(this.frame.matrix);
        worldQuat.premultiply(this.frame.object.quaternion);
      }
      if (frame) {
        frame.sync();
        worldPos.applyMatrix4(frame.inverse);
        worldQuat.premultiply(frame.object.quaternion.clone().invert());
      }
      this.localPos.copy(worldPos);
      this.localQuat.copy(worldQuat);
    }
    this.frame = frame;
  }

  /**
   * @param {number} dt
   * @param {object} source `{ frame, position, quaternion, fov, snap }` where
   *   position/quaternion are expressed in `frame` (or world if frame is null).
   */
  applySource(dt, source) {
    this._setFrame(source.frame || null);

    if (!this._initialised || source.snap) {
      this.localPos.copy(source.position);
      this.localQuat.copy(source.quaternion);
      this._initialised = true;
    } else {
      const posRate = source.positionSmoothing ?? 26;
      const rotRate = source.rotationSmoothing ?? 30;
      this.localPos.x = damp(this.localPos.x, source.position.x, posRate, dt);
      this.localPos.y = damp(this.localPos.y, source.position.y, posRate, dt);
      this.localPos.z = damp(this.localPos.z, source.position.z, posRate, dt);
      const slerpT = 1 - Math.exp(-rotRate * dt);
      this.localQuat.slerp(source.quaternion, slerpT);
    }

    // Compose with the frame transform to get the final world camera pose.
    if (this.frame) {
      this.frame.localToWorld(this.localPos, _v);
      this.camera.position.copy(_v);
      this.camera.quaternion.copy(this.frame.object.getWorldQuaternion(_q)).multiply(this.localQuat);
    } else {
      this.camera.position.copy(this.localPos);
      this.camera.quaternion.copy(this.localQuat);
    }

    // Field of view eases toward the requested value (speed effects).
    const wantFov = source.fov ?? this.baseFov;
    this.currentFov = damp(this.currentFov, wantFov, 6, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this._applyShake(dt);
  }

  _applyShake(dt) {
    if (this.shake <= 0.0005) {
      this.shake = 0;
      return;
    }
    this._shakeTime += dt * 34;
    const s = this.shake * this.shake * 0.09;
    this.camera.position.x += Math.sin(this._shakeTime * 1.7) * s;
    this.camera.position.y += Math.sin(this._shakeTime * 2.3 + 1.1) * s;
    this.camera.position.z += Math.sin(this._shakeTime * 1.9 + 2.4) * s;
    this.shake = damp(this.shake, 0, 4.5, dt);
  }

  /** Builds the camera source for a player on foot (or walking in a cabin). */
  buildPlayerSource(player, dt) {
    _euler.set(player.pitch, player.yaw, player.leanRoll + this._roll, 'YXZ');
    const quat = new Quaternion().setFromEuler(_euler);

    if (this.mode === CameraMode.FIRST || player.state === 'freefall' || player.state === 'parachute') {
      const pos = new Vector3(player.position.x, player.position.y + player.eyeHeight + player.viewBob, player.position.z);
      return {
        frame: player.frame,
        position: pos,
        quaternion: quat,
        fov: this.baseFov + clamp(player.speed - 8, 0, 45) * 0.32,
        positionSmoothing: player.frame ? 60 : 34,
        rotationSmoothing: 999, // look input should never feel damped
      };
    }

    // Third person: a boom behind the head, pulled in by terrain and walls.
    const head = new Vector3(player.position.x, player.position.y + player.eyeHeight, player.position.z);
    const dir = new Vector3(0, 0, 1).applyQuaternion(quat);
    let distance = this.thirdDistance;

    if (!player.frame) {
      distance = this._clampBoomToWorld(head, dir, distance);
    } else if (player.frame.collider) {
      distance = this._clampBoomToInterior(head, dir, distance, player.frame.collider);
    }

    const pos = head.clone().addScaledVector(dir, distance);
    pos.y += CAMERA.THIRD_PERSON_HEIGHT * 0.18;

    return {
      frame: player.frame,
      position: pos,
      quaternion: quat,
      fov: this.baseFov + clamp(player.speed - 8, 0, 45) * 0.28,
      positionSmoothing: 16,
      rotationSmoothing: 999,
    };
  }

  /** Steps along the boom and stops it before it enters terrain or a building. */
  _clampBoomToWorld(head, dir, maxDistance) {
    const { field, colliders } = this.world;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * maxDistance;
      _v2.copy(head).addScaledVector(dir, d);
      const terrainY = field.height(_v2.x, _v2.z);
      if (_v2.y < terrainY + 0.45) return Math.max(0.6, ((i - 1) / steps) * maxDistance);
      if (colliders && colliders.contains(_v2.x, _v2.y, _v2.z)) {
        return Math.max(0.6, ((i - 1) / steps) * maxDistance);
      }
    }
    return maxDistance;
  }

  _clampBoomToInterior(head, dir, maxDistance, collider) {
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * maxDistance;
      _v2.copy(head).addScaledVector(dir, d);
      if (!collider.isInsideBounds(_v2, -0.25)) {
        return Math.max(0.5, ((i - 1) / steps) * maxDistance);
      }
    }
    return maxDistance;
  }

  /** Keeps the near plane sensible: tight indoors, generous at altitude. */
  updateClipping(altitude, insideVehicle) {
    const near = insideVehicle ? 0.08 : clamp(0.15 + altitude * 0.0006, 0.15, 3.5);
    if (Math.abs(this.camera.near - near) > 0.01) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }

  /** True if the camera is currently below the water surface. */
  isUnderwater(water) {
    if (!water) return false;
    return this.camera.position.y < water.waveHeight(this.camera.position.x, this.camera.position.z) - 0.05;
  }
}
