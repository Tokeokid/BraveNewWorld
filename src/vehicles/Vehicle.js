import { Group, Quaternion, Vector3 } from 'three';
import { MovingFrame } from '../platform/MovingFrame.js';
import { InteriorCollider } from '../platform/InteriorCollider.js';
import { PLAYER } from '../core/Config.js';
import { clamp, damp } from '../core/MathUtils.js';

/**
 * Base class for everything the player can ride.
 *
 * A vehicle is three things bolted together:
 *   1. a `Group` in the scene carrying its visual geometry,
 *   2. a `MovingFrame` making that group a local coordinate space, and
 *   3. an `InteriorCollider` describing what is solid inside it.
 *
 * Subclasses supply geometry, a movement model and a control scheme; seats,
 * cameras, doors, interaction points, entry and exit, autopilot and recovery
 * are all handled here so the six vehicles cannot drift apart in behaviour.
 *
 * The pay-off is that "walk around inside while it moves" is not a feature any
 * individual vehicle implements. It falls out of the frame, so the jet cabin,
 * the train and the yacht's saloon all get it for free and identically.
 */

/**
 * Drops a player's control of any vehicle other than `keep`.
 *
 * Lives here rather than on the manager so that `enter` can guarantee the
 * invariant "a player operates at most one vehicle" no matter who calls it —
 * including scripted boarding that bypasses the interaction system.
 */
export function releaseControlOf(player, keep = null) {
  const current = player.operating;
  if (current && current !== keep) current.releaseControl(player);
}

export const VehicleState = {
  PARKED: 'parked',
  ACTIVE: 'active',
  AUTOPILOT: 'autopilot',
};

let nextVehicleId = 0;

export class Vehicle {
  /**
   * @param {object} opts
   *   `id`, `name`, `type` identify the vehicle to the UI and map.
   *   `world` gives access to the terrain field, water and colliders.
   */
  constructor(opts) {
    this.id = opts.id || `vehicle${nextVehicleId++}`;
    this.name = opts.name || 'Vehicle';
    this.type = opts.type || 'generic';
    this.world = opts.world;

    this.root = new Group();
    this.root.name = this.id;

    this.interior = new InteriorCollider();
    this.frame = new MovingFrame(this.root, { id: this.id, collider: this.interior });

    /**
     * Seats. `local` is the player's *feet* position in vehicle space;
     * `eyeHeight` is how far the eye sits above it (lower when seated).
     */
    this.seats = [];
    /** Points the player can stand when they leave a seat but stay aboard. */
    this.standPoints = [];
    /** Named exterior camera rigs: `{ id, offset:Vector3, distance }`. */
    this.cameraViews = [];
    /** Contextual interaction points, in vehicle-local space. */
    this.interactions = [];

    this.state = VehicleState.PARKED;
    /** The player currently operating this vehicle, or null. */
    this.operator = null;
    /** Seat the operator occupies. */
    this.operatorSeat = null;
    this.doorsOpen = false;
    this.autopilot = false;
    this.enginesOn = false;
    this.lightsOn = false;

    /** World-space linear velocity, maintained by subclasses. */
    this.velocity = new Vector3();
    this.speed = 0;

    /** Where to put the vehicle if it needs resetting. */
    this.homePosition = new Vector3();
    this.homeHeading = 0;

    this._tmp = new Vector3();
    this._tmp2 = new Vector3();
    this._quat = new Quaternion();
  }

  // ------------------------------------------------------------------ setup

  addSeat(seat) {
    const entry = {
      id: seat.id,
      label: seat.label || seat.id,
      role: seat.role || 'passenger',
      local: new Vector3(seat.x, seat.y, seat.z),
      yaw: seat.yaw ?? 0,
      eyeHeight: seat.eyeHeight ?? 1.18,
      /** Where the player stands when they get out of this seat. */
      standLocal: seat.stand ? new Vector3(seat.stand.x, seat.stand.y, seat.stand.z) : null,
    };
    this.seats.push(entry);
    return entry;
  }

  getSeat(id) {
    return this.seats.find((s) => s.id === id) || null;
  }

  get pilotSeat() {
    return this.seats.find((s) => s.role === 'pilot') || this.seats[0] || null;
  }

  /**
   * @param {object} view `{ id, label, offset:{x,y,z}, orbit:boolean }`
   *   An orbiting view is positioned by the player's look direction; a fixed
   *   one is rigidly attached, which suits chase and wing cameras.
   */
  addCameraView(view) {
    this.cameraViews.push({
      id: view.id,
      label: view.label || view.id,
      offset: new Vector3(view.offset.x, view.offset.y, view.offset.z),
      distance: view.distance ?? 12,
      orbit: view.orbit ?? true,
      lookAt: view.lookAt ? new Vector3(view.lookAt.x, view.lookAt.y, view.lookAt.z) : new Vector3(0, 1, 0),
    });
    return this.cameraViews[this.cameraViews.length - 1];
  }

  /**
   * @param {object} spec `{ id, label, key, local:{x,y,z}, radius, action,
   *   available(vehicle, player), fromOutside, fromInside }`
   */
  addInteraction(spec) {
    const entry = {
      id: spec.id,
      label: spec.label,
      key: spec.key || 'E',
      /**
       * Which input action fires this interaction. Defaults to the generic
       * "interact" (E). Without it every interaction fired on E regardless of
       * the key it advertised — so pressing E to leave the flight deck also
       * triggered the autopilot toggle sitting next to it, silently switching
       * the autopilot off at the exact moment the player was relying on it.
       */
      inputAction: spec.inputAction || 'interact',
      local: new Vector3(spec.local.x, spec.local.y, spec.local.z),
      radius: spec.radius ?? 2.6,
      action: spec.action,
      available: spec.available || (() => true),
      fromOutside: spec.fromOutside ?? false,
      fromInside: spec.fromInside ?? true,
      priority: spec.priority ?? 0,
    };
    this.interactions.push(entry);
    return entry;
  }

  /** Convenience for the common "board here" point on the outside. */
  addBoardingPoint(spec) {
    return this.addInteraction({
      ...spec,
      fromOutside: true,
      fromInside: false,
      radius: spec.radius ?? 3.4,
    });
  }

  // -------------------------------------------------------------- transform

  get position() {
    return this.root.position;
  }

  /**
   * Heading about world Y.
   *
   * Backed directly by the transform rather than by a shadow field, so a
   * subclass that steers by writing `this.heading` and one that writes
   * `root.rotation.y` cannot disagree. The setter is not optional: without it
   * an assignment throws in strict mode, which is exactly how the yacht failed
   * to construct at all.
   */
  get heading() {
    return this.root.rotation.y;
  }

  set heading(value) {
    this.root.rotation.y = value;
  }

  setPose(position, heading) {
    this.root.position.copy(position);
    this.root.rotation.set(0, heading, 0);
    this.root.updateMatrixWorld(true);
    this.frame.resetHistory();
  }

  /** Marks the current pose as where `reset()` should return the vehicle to. */
  markHome() {
    this.homePosition.copy(this.root.position);
    this.homeHeading = this.root.rotation.y;
  }

  worldPointOf(local, out = new Vector3()) {
    return this.frame.localToWorld(local, out);
  }

  // ------------------------------------------------------------ enter/exit

  /**
   * Seats the player. Because `Player.attachTo` rebases position, velocity and
   * yaw through the frame, this works identically whether the vehicle is
   * parked on the apron or in level flight at 250 m/s.
   */
  enter(player, seatId) {
    const seat = seatId ? this.getSeat(seatId) : this.pilotSeat;
    if (!seat) return false;

    // Release whatever this player was operating before.
    //
    // Without this a player who boards a second vehicle without formally
    // getting out of the first remains the operator of both, and every control
    // input goes to whichever the manager happens to find first — so the
    // vehicle they are actually sitting in silently ignores them.
    releaseControlOf(player, this);

    this.frame.sync();
    player.eyeHeight = seat.eyeHeight;
    player.sitIn(this, seat, this.frame);
    player.yaw = seat.yaw;
    player.pitch = 0;

    if (seat.role === 'pilot') {
      this.operator = player;
      this.operatorSeat = seat;
      player.operating = this;
      if (this.state === VehicleState.PARKED) this.state = VehicleState.ACTIVE;
      this.onTakeControl(player);
    }
    this.onEnter(player, seat);
    return true;
  }

  /** Gives up control without moving the player. */
  releaseControl(player) {
    if (this.operator !== player) return;
    this.operator = null;
    this.operatorSeat = null;
    if (player.operating === this) player.operating = null;
    if (this.state === VehicleState.ACTIVE) this.state = VehicleState.PARKED;
    this.onReleaseControl(player);
  }

  /** Leaves the seat but stays aboard, walking in the vehicle's local space. */
  standUp(player) {
    const seat = player.seat;
    const target = (seat && seat.standLocal) || this.standPoints[0];
    if (!target) return false;

    this.releaseControl(player);
    player.eyeHeight = PLAYER.EYE_HEIGHT;
    player.standUpInside(target);
    this.onStandUp(player);
    return true;
  }

  /** Puts the player back into the world beside the vehicle. */
  exit(player, world) {
    const spot = this.findExitSpot(player, world);
    this.releaseControl(player);
    player.eyeHeight = PLAYER.EYE_HEIGHT;
    player.exitTo(spot.position, spot.yaw);
    if (this.state === VehicleState.ACTIVE && !this.autopilot) this.state = VehicleState.PARKED;
    this.onExit(player);
    return true;
  }

  /**
   * Chooses somewhere safe to stand outside.
   *
   * Tries each exit point in turn and rejects any that would drop the player
   * inside terrain, inside a building, or into deep water — the classic ways a
   * vehicle exit strands someone. Falls back to the roof of the vehicle rather
   * than ever placing them underground.
   */
  findExitSpot(player, world) {
    const field = world.field;
    const candidates = this.exitOffsets();
    const worldPos = new Vector3();

    for (const offset of candidates) {
      this.frame.localToWorld(offset, worldPos);
      const ground = field.height(worldPos.x, worldPos.z);
      const overWater = ground < 0.5;
      if (overWater) continue;
      if (worldPos.y - ground > 3.5) continue; // airborne or on a bridge
      if (world.colliders && world.colliders.contains(worldPos.x, ground + 1.0, worldPos.z)) continue;
      return { position: new Vector3(worldPos.x, ground, worldPos.z), yaw: this.heading };
    }

    // Nothing beside the vehicle works: put the player on top of it.
    const fallback = this.roofPoint();
    this.frame.localToWorld(fallback, worldPos);
    return { position: worldPos.clone(), yaw: this.heading };
  }

  /** Local-space positions to try when getting out, nearest door first. */
  exitOffsets() {
    return [new Vector3(-2.4, 0, 0), new Vector3(2.4, 0, 0), new Vector3(0, 0, -4), new Vector3(0, 0, 4)];
  }

  roofPoint() {
    return new Vector3(0, 2.4, 0);
  }

  // ------------------------------------------------------------------ hooks

  onEnter() {}
  onExit() {}
  onStandUp() {}
  onTakeControl() {}
  onReleaseControl() {}

  /** Per-frame movement. Subclasses override; always call `super.update`. */
  update(dt, game) {
    // Last line of defence against a non-finite transform. One NaN anywhere in
    // a vehicle's maths propagates into its frame matrix, and from there into
    // the position of any player standing inside it — losing both. Catching it
    // here turns a lost vehicle into a visible recovery.
    if (!this._poseIsFinite()) {
      console.error(`[${this.id}] non-finite transform detected; recovering.`);
      this.reset();
    }

    this._updateInteriorLights(game);
    this.root.updateMatrixWorld(true);
    this.frame.sync(dt);
    this.speed = this.velocity.length();
  }

  /**
   * Shows interior lighting only when someone can actually see it.
   *
   * Three.js costs every visible light on every lit fragment, so a fleet whose
   * cabins are permanently lit taxes the whole scene even when the player is
   * kilometres away. Hiding the group removes the lights from the render
   * entirely — an invisible object is skipped before its lights are gathered.
   */
  _updateInteriorLights(game) {
    if (!this.interiorLights || !game) return;
    const aboard = game.player && game.player.frame === this.frame;
    const near = this.root.position.distanceToSquared(game.engine.camera.position) < 60 * 60;
    const want = !!(aboard || near);
    if (this.interiorLights.visible !== want) this.interiorLights.visible = want;
  }

  _poseIsFinite() {
    const p = this.root.position;
    const r = this.root.rotation;
    return (
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      Number.isFinite(p.z) &&
      Number.isFinite(r.x) &&
      Number.isFinite(r.y) &&
      Number.isFinite(r.z)
    );
  }

  /** Called when the player asks to recover this vehicle. */
  reset() {
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.autopilot = false;
    const ground = this.world.field.height(this.homePosition.x, this.homePosition.z);
    this.setPose(new Vector3(this.homePosition.x, Math.max(this.homePosition.y, ground), this.homePosition.z), this.homeHeading);
    this.state = VehicleState.PARKED;
    this.onReset();
  }

  onReset() {}

  // --------------------------------------------------------------- controls

  /** Routed from the game loop when this vehicle has an operator. */
  handleInput() {}

  /** Rows shown in the contextual controls panel while operating. */
  controlHints() {
    return [];
  }

  /** Readouts shown in the instrument panel. */
  readouts() {
    return [];
  }

  /** Status chips (autopilot, gear, engine). */
  chips() {
    return [];
  }

  /** Entries contributed to the world map. */
  mapMarker() {
    return {
      id: `vehicle-${this.id}`,
      x: this.root.position.x,
      z: this.root.position.z,
      kind: 'vehicle',
      label: this.name,
    };
  }

  // ---------------------------------------------------------------- helpers

  /** Smoothly rolls a value toward a target, frame-rate independent. */
  static approach(current, target, rate, dt) {
    return damp(current, target, rate, dt);
  }

  /** Signed forward speed along the vehicle's own heading. */
  forwardSpeed() {
    this._tmp.set(0, 0, -1).applyQuaternion(this.root.quaternion);
    return this.velocity.dot(this._tmp);
  }

  /** Height of the ground (or sea) beneath the vehicle. */
  groundHeight(x = this.root.position.x, z = this.root.position.z) {
    return this.world.field.height(x, z);
  }

  /** Altitude above ground level in metres. */
  altitudeAGL() {
    const ground = Math.max(this.groundHeight(), 0);
    return this.root.position.y - ground;
  }

  /** Clamps the vehicle inside the playable world. */
  clampToWorld(halfExtent) {
    const p = this.root.position;
    p.x = clamp(p.x, -halfExtent, halfExtent);
    p.z = clamp(p.z, -halfExtent, halfExtent);
  }
}
