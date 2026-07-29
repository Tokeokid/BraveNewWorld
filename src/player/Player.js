import { Vector3 } from 'three';
import { PLAYER, WORLD } from '../core/Config.js';
import { clamp, damp } from '../core/MathUtils.js';
import { makeContactResult } from '../platform/BoxCollision.js';
import { bus } from '../core/EventBus.js';

/**
 * Kinematic character controller.
 *
 * The important design decision here is that `position` and `velocity` are
 * expressed in whatever space the player currently occupies: world space when
 * free, and the *vehicle's local space* while attached to a `MovingFrame`.
 *
 * That single choice is what makes walking through an airborne jet or a moving
 * train work. Movement input, gravity, collision and the camera all run in the
 * same space, so the cabin is — as far as this code is concerned — a small
 * room that happens to be somewhere else in the world. There is no velocity
 * compensation, no per-frame position patching, and nothing that degrades as
 * the vehicle speeds up.
 */

export const PlayerState = {
  WALK: 'walk',
  SEATED: 'seated',
  FREEFALL: 'freefall',
  PARACHUTE: 'parachute',
};

export class Player {
  /**
   * @param {object} world `{ field, colliders, water }`
   */
  constructor(world) {
    this.world = world;

    /** Feet position. World space, or frame-local while attached. */
    this.position = new Vector3(0, 0, 0);
    this.velocity = new Vector3();
    /** Cached world-space feet position, refreshed every update. */
    this.worldPosition = new Vector3();
    this.worldVelocity = new Vector3();

    this.yaw = 0;
    this.pitch = 0;

    /** @type {import('../platform/MovingFrame.js').MovingFrame|null} */
    this.frame = null;
    this.state = PlayerState.WALK;

    this.grounded = false;
    this.groundKind = 'grass';
    this.inWater = false;
    this.waterDepth = 0;
    this.swimming = false;
    this.sprinting = false;
    this.speed = 0;

    /** Vehicle the player is currently operating or riding, if any. */
    this.vehicle = null;
    this.seat = null;
    /** Vehicle this player is currently the operator of, if any. */
    this.operating = null;

    this.eyeHeight = PLAYER.EYE_HEIGHT;
    this.radius = PLAYER.RADIUS;
    this.height = PLAYER.HEIGHT;

    this._contact = makeContactResult();
    this._wish = new Vector3();
    this._tmp = new Vector3();
    this._tmp2 = new Vector3();
    this._localGravity = new Vector3(0, -PLAYER.GRAVITY, 0);
    this._coyote = 0;
    this._jumpBuffer = 0;
    this._stepDistance = 0;
    this._bobPhase = 0;
    this.viewBob = 0;
    /** Extra roll applied to the camera, driven by strafing. */
    this.leanRoll = 0;
    this._stuckTimer = 0;
    this._lastGoodPosition = new Vector3();
  }

  // ------------------------------------------------------------- attachment

  /**
   * Moves the player into a vehicle's local space, preserving world position.
   * @param {import('../platform/MovingFrame.js').MovingFrame} frame
   */
  attachTo(frame) {
    if (this.frame === frame) return;
    const worldPos = this.getWorldPosition(this._tmp).clone();
    const worldVel = this.getWorldVelocity(this._tmp2).clone();
    const worldYaw = this.getWorldYaw();

    this.frame = frame;
    frame.sync();
    frame.worldToLocal(worldPos, this.position);

    // Velocity relative to the platform, expressed in local axes.
    const platformVel = frame.pointVelocity(worldPos, new Vector3());
    worldVel.sub(platformVel);
    frame.worldToLocalDir(worldVel, this.velocity);

    // Keep the view pointing the same way in the world by rebasing yaw.
    this.yaw = worldYaw - frame.yaw;
    bus.emit('player:attached', { frame });
  }

  /** Returns the player to world space, carrying platform momentum with them. */
  detach() {
    if (!this.frame) return;
    const frame = this.frame;
    const worldPos = this.getWorldPosition(new Vector3());
    const worldVel = this.getWorldVelocity(new Vector3());
    const worldYaw = this.getWorldYaw();

    this.frame = null;
    this.position.copy(worldPos);
    this.velocity.copy(worldVel);
    this.yaw = worldYaw;
    bus.emit('player:detached', { frame });
  }

  getWorldPosition(out = new Vector3()) {
    if (this.frame) return this.frame.localToWorld(this.position, out);
    return out.copy(this.position);
  }

  getWorldVelocity(out = new Vector3()) {
    if (!this.frame) return out.copy(this.velocity);
    const worldPos = this.frame.localToWorld(this.position, this._tmp);
    this.frame.localToWorldDir(this.velocity, out);
    out.add(this.frame.pointVelocity(worldPos, this._tmp2));
    return out;
  }

  /** Yaw in world space, accounting for the frame's own heading. */
  getWorldYaw() {
    return this.frame ? this.yaw + this.frame.yaw : this.yaw;
  }

  /** Eye position in world space. */
  getEyePosition(out = new Vector3()) {
    if (this.frame) {
      this._tmp.copy(this.position);
      this._tmp.y += this.eyeHeight + this.viewBob;
      return this.frame.localToWorld(this._tmp, out);
    }
    out.copy(this.position);
    out.y += this.eyeHeight + this.viewBob;
    return out;
  }

  // ------------------------------------------------------------------- look

  updateLook(input, settings) {
    const { dx, dy } = input.takeMouseDelta();
    if (dx === 0 && dy === 0) return;
    const sens = PLAYER.MOUSE_SENSITIVITY * (settings.mouseSensitivity ?? 1);
    this.yaw -= dx * sens;
    this.pitch -= dy * sens * (settings.invertY ? -1 : 1);
    this.pitch = clamp(this.pitch, -Math.PI / 2 + 0.02, Math.PI / 2 - 0.02);
    // Keep yaw bounded so long sessions cannot lose float precision.
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    else if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  // ----------------------------------------------------------------- update

  update(dt, input, opts = {}) {
    const allowMove = opts.allowMove !== false;

    if (this.frame) this.frame.sync(dt);

    switch (this.state) {
      case PlayerState.SEATED:
        this._updateSeated(dt);
        break;
      case PlayerState.FREEFALL:
        this._updateFreefall(dt, input, allowMove);
        break;
      case PlayerState.PARACHUTE:
        this._updateParachute(dt, input, allowMove);
        break;
      default:
        this._updateWalk(dt, input, allowMove);
        break;
    }

    this.getWorldPosition(this.worldPosition);
    this.getWorldVelocity(this.worldVelocity);
    this.speed = this.worldVelocity.length();
  }

  _updateSeated(dt) {
    // The vehicle owns the player's position while seated; just track it.
    // `seat.local` is the authoritative seat position in vehicle space.
    if (this.seat && this.seat.local && this.frame) {
      this.position.copy(this.seat.local);
      this.velocity.set(0, 0, 0);
    }
    this.viewBob = damp(this.viewBob, 0, 8, dt);
    this.leanRoll = damp(this.leanRoll, 0, 8, dt);
    this.grounded = true;
  }

  /** Horizontal move direction from input, in the player's current space. */
  _wishDirection(input, out) {
    const f = input.axis('back', 'forward');
    const r = input.axis('left', 'right');
    if (f === 0 && r === 0) {
      out.set(0, 0, 0);
      return out;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // Forward is -Z at yaw 0, matching Three.js camera convention.
    out.set(-sin * f + cos * r, 0, -cos * f - sin * r);
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }

  _updateWalk(dt, input, allowMove) {
    const wish = allowMove ? this._wishDirection(input, this._wish) : this._wish.set(0, 0, 0);
    this.sprinting = allowMove && input.isDown('sprint') && !this.swimming;

    // Gravity direction: world down, expressed in the current space. Inside a
    // banking aircraft this correctly tilts, so the player leans into a turn.
    let gx = 0;
    let gy = -PLAYER.GRAVITY;
    let gz = 0;
    if (this.frame) {
      this.frame.localGravity(PLAYER.GRAVITY, this._localGravity);
      gx = this._localGravity.x;
      gy = this._localGravity.y;
      gz = this._localGravity.z;
    }

    const targetSpeed = this.sprinting ? PLAYER.RUN_SPEED : PLAYER.WALK_SPEED;
    const accel = this.grounded ? PLAYER.ACCEL_GROUND : PLAYER.ACCEL_AIR;

    if (this.swimming) {
      this._updateSwim(dt, input, wish, allowMove);
    } else {
      // Horizontal acceleration toward the wish velocity.
      const wishVx = wish.x * targetSpeed;
      const wishVz = wish.z * targetSpeed;
      this.velocity.x += (wishVx - this.velocity.x) * clamp(accel * dt, 0, 1);
      this.velocity.z += (wishVz - this.velocity.z) * clamp(accel * dt, 0, 1);

      if (this.grounded && wish.lengthSq() < 0.01) {
        const f = clamp(PLAYER.FRICTION * dt, 0, 1);
        this.velocity.x -= this.velocity.x * f;
        this.velocity.z -= this.velocity.z * f;
      }

      this.velocity.x += gx * dt;
      this.velocity.y += gy * dt;
      this.velocity.z += gz * dt;

      // Jump with coyote time and input buffering — both are what make a
      // first-person jump feel responsive rather than unreliable.
      this._coyote = this.grounded ? 0.12 : Math.max(0, this._coyote - dt);
      if (allowMove && input.wasPressed('jump')) this._jumpBuffer = 0.16;
      else this._jumpBuffer = Math.max(0, this._jumpBuffer - dt);

      if (this._jumpBuffer > 0 && this._coyote > 0) {
        this.velocity.y = PLAYER.JUMP_VELOCITY;
        this._jumpBuffer = 0;
        this._coyote = 0;
        this.grounded = false;
        bus.emit('player:jump');
      }
    }

    if (this.velocity.y < -PLAYER.TERMINAL_VELOCITY) this.velocity.y = -PLAYER.TERMINAL_VELOCITY;

    this.position.addScaledVector(this.velocity, dt);

    if (this.frame) this._collideInterior(dt);
    else this._collideWorld(dt);

    this._updateViewEffects(dt, wish);
  }

  _updateSwim(dt, input, wish, allowMove) {
    const swimSpeed = 3.1;
    this.velocity.x += (wish.x * swimSpeed - this.velocity.x) * clamp(6 * dt, 0, 1);
    this.velocity.z += (wish.z * swimSpeed - this.velocity.z) * clamp(6 * dt, 0, 1);

    // Buoyancy holds the head just above the surface; Space swims up.
    const surface = this.world.water ? this.world.water.waveHeight(this.position.x, this.position.z) : WORLD.SEA_LEVEL;
    const targetY = surface - this.height * 0.72;
    const rise = (targetY - this.position.y) * 5.5;
    this.velocity.y = damp(this.velocity.y, clamp(rise, -4, 4), 5, dt);
    if (allowMove && input.isDown('jump')) this.velocity.y += 7 * dt;
    if (allowMove && input.isDown('crouch')) this.velocity.y -= 7 * dt;
  }

  /** Collision against the terrain heightfield plus world static boxes. */
  _collideWorld(dt) {
    const { field, colliders, water } = this.world;

    if (colliders) {
      colliders.resolve(this.position, this.velocity, this.radius, this.height, PLAYER.STEP_HEIGHT, this._contact);
    } else {
      this._contact.grounded = false;
      this._contact.groundY = -Infinity;
    }

    const terrainY = field.height(this.position.x, this.position.z);
    let grounded = this._contact.grounded;
    let groundKind = this._contact.groundKind;

    if (this.position.y <= terrainY + 0.02) {
      // Standing on ground: snap up and kill downward velocity.
      const slope = field.slope(this.position.x, this.position.z, 1.0);
      this.position.y = terrainY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      grounded = true;
      groundKind = groundKind || this._terrainKind(this.position.x, this.position.z, terrainY);

      // Slopes past the limit cannot be stood on — slide downhill instead.
      if (slope > PLAYER.MAX_SLOPE) {
        const n = field.normal(this.position.x, this.position.z);
        const slideAccel = PLAYER.GRAVITY * Math.sin(slope) * 0.85;
        this.velocity.x += n.x * slideAccel * dt;
        this.velocity.z += n.z * slideAccel * dt;
        grounded = false;
      }
    } else if (this._contact.grounded && this.position.y <= this._contact.groundY + 0.02) {
      this.position.y = this._contact.groundY;
    }

    // Water state.
    if (water) {
      const surface = water.waveHeight(this.position.x, this.position.z);
      this.waterDepth = surface - terrainY;
      const submersion = surface - this.position.y;
      this.inWater = submersion > 0.1 && this.waterDepth > 0.1;
      const wasSwimming = this.swimming;
      this.swimming = this.inWater && submersion > this.height * 0.78;
      if (this.swimming && !wasSwimming) bus.emit('player:splash', { position: this.worldPosition });
      if (this.swimming) grounded = false;
    } else {
      this.inWater = false;
      this.swimming = false;
    }

    this.grounded = grounded;
    if (groundKind) this.groundKind = groundKind;

    this._trackStuck(dt, terrainY);
  }

  /** Collision inside a vehicle, entirely in the frame's local space. */
  _collideInterior(dt) {
    const collider = this.frame.collider;
    if (!collider) {
      this.grounded = true;
      return;
    }
    collider.resolve(this.position, this.velocity, this.radius, this.height, PLAYER.STEP_HEIGHT, this._contact);
    this.grounded = this._contact.grounded;
    this.groundKind = this._contact.groundKind || 'interior';

    // Contact probe.
    //
    // Box resolution only reports "grounded" while the player is actually
    // *overlapping* a surface, but a player standing still ends each frame
    // resting exactly on top of one, where the overlap test is false. The flag
    // therefore flickered off every other frame, which cost ground friction
    // and acceleration and made walking around a cabin feel like ice. A small
    // downward probe settles it.
    if (!this.grounded) {
      const floor = collider.standableFloor(this.position.x, this.position.z, {
        radius: this.radius,
        height: this.height,
        stepHeight: PLAYER.STEP_HEIGHT,
        y: this.position.y,
      });
      if (floor !== null && this.position.y - floor <= 0.08 && this.velocity.y <= 0.01) {
        this.position.y = floor;
        this.velocity.y = 0;
        this.grounded = true;
        this.groundKind = 'interior';
      }
    }

    // Safety net: if a violent manoeuvre squeezed the player past the shell,
    // pull them back inside rather than letting them fall out of the world.
    if (collider.clampToBounds(this.position, this.radius, this.height)) {
      this.velocity.multiplyScalar(0.2);
      bus.emit('player:interior-recovered', { frame: this.frame });
    }

    this.inWater = false;
    this.swimming = false;
    this._stuckTimer = 0;
  }

  _terrainKind(x, z, h) {
    if (h < 1.0) return 'sand';
    const path = this.world.field.samplePath(x, z);
    if (path.influence > 0.55) return path.type === 'rail' ? 'gravel' : 'asphalt';
    if (h > 700) return 'snow';
    return 'grass';
  }

  /**
   * Detects the player being wedged inside geometry or below the terrain and
   * remembers the last known-good spot so recovery has somewhere to go.
   */
  _trackStuck(dt, terrainY) {
    const belowTerrain = this.position.y < terrainY - 1.5;
    const inSolid = this.world.colliders
      ? this.world.colliders.contains(this.position.x, this.position.y + this.height * 0.5, this.position.z)
      : false;
    if (belowTerrain || inSolid) {
      this._stuckTimer += dt;
    } else {
      this._stuckTimer = 0;
      if (this.grounded) this._lastGoodPosition.copy(this.position);
    }
    if (this._stuckTimer > 1.2) {
      this.recover();
    }
  }

  _updateViewEffects(dt, wish) {
    const horizontal = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizontal > 0.4) {
      const rate = this.sprinting ? 11.5 : 8.2;
      this._bobPhase += dt * rate * clamp(horizontal / PLAYER.RUN_SPEED, 0.35, 1.2);
      this.viewBob = Math.sin(this._bobPhase) * 0.045 * clamp(horizontal / PLAYER.RUN_SPEED, 0, 1);

      this._stepDistance += horizontal * dt;
      const stride = this.sprinting ? 2.05 : 1.55;
      if (this._stepDistance > stride) {
        this._stepDistance = 0;
        bus.emit('player:footstep', { kind: this.groundKind, running: this.sprinting });
      }
    } else {
      this.viewBob = damp(this.viewBob, 0, 9, dt);
    }

    // Slight camera lean when strafing, damped so it never feels twitchy.
    const strafe = wish.x * Math.cos(this.yaw) - wish.z * Math.sin(this.yaw);
    this.leanRoll = damp(this.leanRoll, clamp(-strafe, -1, 1) * 0.022, 7, dt);
  }

  // -------------------------------------------------------------- freefall

  _updateFreefall(dt, input, allowMove) {
    // Skydiving: strong drag toward a terminal velocity, with body-steering.
    const terminal = 58;
    const wish = allowMove ? this._wishDirection(input, this._wish) : this._wish.set(0, 0, 0);

    this.velocity.y -= PLAYER.GRAVITY * dt;
    const vy = this.velocity.y;
    const drag = (vy * vy) / (terminal * terminal);
    if (vy < 0) this.velocity.y += PLAYER.GRAVITY * drag * dt;

    const steer = 16;
    this.velocity.x += wish.x * steer * dt;
    this.velocity.z += wish.z * steer * dt;
    const horiz = Math.hypot(this.velocity.x, this.velocity.z);
    const maxHoriz = 24;
    if (horiz > maxHoriz) {
      this.velocity.x *= maxHoriz / horiz;
      this.velocity.z *= maxHoriz / horiz;
    }
    // Air resistance bleeds horizontal speed when not actively steering.
    const bleed = clamp(0.7 * dt, 0, 1);
    this.velocity.x -= this.velocity.x * bleed * (wish.x === 0 ? 1 : 0.25);
    this.velocity.z -= this.velocity.z * bleed * (wish.z === 0 ? 1 : 0.25);

    this.position.addScaledVector(this.velocity, dt);
    this.grounded = false;
    this._checkSkydiveLanding(dt);
  }

  _updateParachute(dt, input, allowMove) {
    // A and D steer the canopy by pulling a riser, so they *turn* rather than
    // strafe. Steering a parachute with the mouse alone would be a strange way
    // to fly one, and the keys otherwise did almost nothing under canopy.
    if (allowMove) {
      const steer = input.axis('left', 'right');
      if (steer !== 0) this.yaw -= steer * 0.95 * dt;
    }

    const wish = allowMove ? this._wishDirection(input, this._wish) : this._wish.set(0, 0, 0);
    const descentRate = 5.4;
    const glideSpeed = 11.5;

    this.velocity.y = damp(this.velocity.y, -descentRate + (input.isDown('jump') ? 1.6 : 0), 3.2, dt);

    // Canopy drive: forward airspeed under the player's heading, with the
    // ability to flare or brake by pulling back.
    const forwardX = -Math.sin(this.yaw);
    const forwardZ = -Math.cos(this.yaw);
    const drive = allowMove ? clamp(0.55 + wish.z * -0.45, 0.15, 1) : 0.55;
    const targetVx = forwardX * glideSpeed * drive + wish.x * 3.5;
    const targetVz = forwardZ * glideSpeed * drive + wish.z * 0;
    this.velocity.x = damp(this.velocity.x, targetVx, 1.9, dt);
    this.velocity.z = damp(this.velocity.z, targetVz, 1.9, dt);

    this.position.addScaledVector(this.velocity, dt);
    this.grounded = false;
    this._checkSkydiveLanding(dt);
  }

  /** Shared landing test for freefall and canopy descent. */
  _checkSkydiveLanding(dt) {
    const { field, water } = this.world;
    const terrainY = field.height(this.position.x, this.position.z);
    const surface = water ? water.waveHeight(this.position.x, this.position.z) : WORLD.SEA_LEVEL;
    const groundY = Math.max(terrainY, terrainY < WORLD.SEA_LEVEL ? surface - this.height * 0.72 : -Infinity);

    this.altitudeAboveGround = this.position.y - Math.max(terrainY, WORLD.SEA_LEVEL);

    if (this.position.y <= groundY + 0.05) {
      this.position.y = groundY;
      const impact = -this.velocity.y;
      this.velocity.set(0, 0, 0);
      this.state = PlayerState.WALK;
      this.grounded = true;
      bus.emit('player:landed', { impact, hard: impact > 18, water: terrainY < WORLD.SEA_LEVEL });
    }
  }

  // ------------------------------------------------------------- transitions

  /** Enters freefall from the player's current world position and velocity. */
  beginFreefall(initialVelocity) {
    this.releaseVehicleControl();
    if (this.frame) this.detach();
    this.state = PlayerState.FREEFALL;
    if (initialVelocity) this.velocity.copy(initialVelocity);
    this.grounded = false;
    bus.emit('player:freefall');
  }

  deployParachute() {
    if (this.state !== PlayerState.FREEFALL) return false;
    this.state = PlayerState.PARACHUTE;
    // Immediate but not instantaneous deceleration reads as canopy inflation.
    this.velocity.y = Math.max(this.velocity.y, -22);
    bus.emit('player:parachute-open');
    return true;
  }

  /**
   * Takes a seat in a vehicle.
   * @param {object} seat a seat record from `Vehicle.addSeat`, whose position
   *   lives in `seat.local` (a Vector3 in the vehicle's own space).
   */
  sitIn(vehicle, seat, frame) {
    this.vehicle = vehicle;
    this.seat = seat;
    if (frame) this.attachTo(frame);
    this.state = PlayerState.SEATED;
    this.velocity.set(0, 0, 0);
    if (seat && seat.local) {
      this.position.copy(seat.local);
      if (seat.yaw !== undefined) this.yaw = seat.yaw;
    }
  }

  /**
   * Places the player at an explicit position *inside* a frame, standing.
   *
   * Distinct from `attachTo`, which preserves world position: this is for
   * boarding by teleport, where the whole point is to choose the local spot —
   * the middle of the lounge, say — rather than to keep the player wherever
   * they happened to be standing.
   */
  enterFrameAt(frame, localPosition, localYaw = 0) {
    this.releaseVehicleControl();
    this.frame = frame;
    this.vehicle = null;
    this.seat = null;
    this.eyeHeight = PLAYER.EYE_HEIGHT;
    this.state = PlayerState.WALK;
    frame.sync();
    this.position.copy(localPosition);
    this.velocity.set(0, 0, 0);
    this.yaw = localYaw;
    this._stuckTimer = 0;
    this.getWorldPosition(this.worldPosition);
    bus.emit('player:boarded', { frame });
  }

  /** Leaves a seat but stays inside the vehicle, walking in its local space. */
  standUpInside(localPosition) {
    this.state = PlayerState.WALK;
    this.seat = null;
    if (localPosition) this.position.copy(localPosition);
    this.velocity.set(0, 0, 0);
  }

  /** Leaves the vehicle entirely, landing at a world position. */
  exitTo(worldPosition, worldYaw) {
    if (this.frame) this.detach();
    this.vehicle = null;
    this.seat = null;
    this.state = PlayerState.WALK;
    this.position.copy(worldPosition);
    this.velocity.set(0, 0, 0);
    if (worldYaw !== undefined) this.yaw = worldYaw;
  }

  /** Gives up control of whatever vehicle this player was operating. */
  releaseVehicleControl() {
    if (this.operating && typeof this.operating.releaseControl === 'function') {
      this.operating.releaseControl(this);
    }
    this.operating = null;
  }

  /** Hard teleport in world space, clearing all momentum. */
  teleport(worldPosition, worldYaw) {
    this.releaseVehicleControl();
    if (this.frame) this.detach();
    this.position.copy(worldPosition);
    this.velocity.set(0, 0, 0);
    this.state = PlayerState.WALK;
    this.vehicle = null;
    this.seat = null;
    if (worldYaw !== undefined) this.yaw = worldYaw;
    this._stuckTimer = 0;
    this.getWorldPosition(this.worldPosition);
    bus.emit('player:teleported', { position: this.worldPosition.clone() });
  }

  /**
   * The "unstuck" action. Lifts the player to the surface at their current
   * location, preferring the last position they were legitimately standing on.
   */
  recover() {
    if (this.frame) {
      const collider = this.frame.collider;
      if (collider) {
        const floor = collider.floorUnder(this.position.x, this.position.z, this.position.y + 3, this.radius);
        this.position.y = (floor ?? 0) + 0.05;
        this.velocity.set(0, 0, 0);
        this._stuckTimer = 0;
        bus.emit('player:recovered', { inVehicle: true });
        return;
      }
    }
    const { field } = this.world;
    let x = this.position.x;
    let z = this.position.z;
    if (this._lastGoodPosition.lengthSq() > 0) {
      x = this._lastGoodPosition.x;
      z = this._lastGoodPosition.z;
    }
    // Never drop the player into the sea during a recovery.
    if (field.height(x, z) < WORLD.SEA_LEVEL + 1) {
      const search = this._findDryLand(x, z);
      x = search.x;
      z = search.z;
    }
    this.state = PlayerState.WALK;
    this.position.set(x, field.height(x, z) + 0.6, z);
    this.velocity.set(0, 0, 0);
    this._stuckTimer = 0;
    this.getWorldPosition(this.worldPosition);
    bus.emit('player:recovered', { inVehicle: false });
  }

  /** Spirals outward looking for the nearest point above sea level. */
  _findDryLand(x, z) {
    const { field } = this.world;
    for (let r = 60; r <= 3200; r *= 1.6) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const px = x + Math.cos(ang) * r;
        const pz = z + Math.sin(ang) * r;
        if (field.height(px, pz) > WORLD.SEA_LEVEL + 2.5) return { x: px, z: pz };
      }
    }
    return { x: 0, z: 0 };
  }

  /** Height above the ground (or sea) directly below, in metres. */
  getAltitudeAboveGround() {
    const world = this.getWorldPosition(this._tmp);
    const terrainY = this.world.field.height(world.x, world.z);
    return world.y - Math.max(terrainY, WORLD.SEA_LEVEL);
  }
}
