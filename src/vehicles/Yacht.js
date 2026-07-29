import { BoxGeometry, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PointLight, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Vehicle } from './Vehicle.js';
import { clamp, damp } from '../core/MathUtils.js';
import { WORLD } from '../core/Config.js';
import { bus } from '../core/EventBus.js';

/**
 * The Halcyon — a motor yacht.
 *
 * The hull is *bound to the sea surface*: its height comes from the same wave
 * function the ocean shader draws with, and its attitude from that surface's
 * normal blended with heel from the turn. It is never integrated vertically
 * and cannot leave the water, so it behaves like a boat rather than like a car
 * driven onto a blue plane.
 *
 * Steering is rudder-based and only bites when there is water flowing past it,
 * which gives the yacht its characteristic refusal to turn from rest.
 *
 * Two decks are walkable — the aft cockpit and the saloon below the bridge —
 * using the same `MovingFrame` machinery as the train and the jet, so the
 * player can walk around while it is under way.
 */

const SPEC = {
  length: 29,
  beam: 7.2,
  maxSpeed: 17.5,
  boostSpeed: 24,
  thrust: 2.6,
  reverseThrust: 1.2,
  drag: 0.17,
  rudderRate: 2.0,
  maxRudder: 0.55,
  turnAuthority: 0.5,
  draft: 1.3,
};

const DECK_Y = 2.0;
const BRIDGE_Y = 4.6;
const HALF_L = SPEC.length / 2;
const HALF_B = SPEC.beam / 2;

export class Yacht extends Vehicle {
  constructor(opts) {
    super({ ...opts, type: 'yacht', name: opts.name || 'Halcyon' });

    this.forward = 0;
    this.rudder = 0;
    this.rudderTarget = 0;
    this.heading = 0;
    this.heel = 0;
    this.trim = 0;
    this.throttleInput = 0;
    this.reverseInput = 0;
    this.boosting = false;

    this._buildGeometry();
    this._defineSeats();
    this._defineInteractions();

    this._waveNormal = { x: 0, y: 1, z: 0 };
  }

  // --------------------------------------------------------------- geometry

  _box(sx, sy, sz, x, y, z) {
    const geo = new BoxGeometry(sx, sy, sz);
    geo.translate(x, y, z);
    return geo;
  }

  _buildGeometry() {
    const hullMat = new MeshStandardMaterial({ color: new Color(0xf1eee4), roughness: 0.36, metalness: 0.14 });
    const darkMat = new MeshStandardMaterial({ color: new Color(0x18232f), roughness: 0.44, metalness: 0.4 });
    const teakMat = new MeshStandardMaterial({ color: new Color(0xa9814f), roughness: 0.78 });
    const glassMat = new MeshStandardMaterial({
      color: new Color(0x8fb9d0),
      roughness: 0.06,
      metalness: 0.2,
      transparent: true,
      opacity: 0.36,
    });
    const trimMat = new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.3, metalness: 0.85 });
    const softMat = new MeshStandardMaterial({ color: new Color(0x2c4450), roughness: 0.9 });
    this.materials = { hullMat, darkMat, teakMat, glassMat, trimMat, softMat };

    const hull = [];
    const dark = [];
    const teak = [];
    const glass = [];
    const trim = [];
    const soft = [];

    // Hull: a tapered box, narrowing and rising toward the bow.
    for (let i = 0; i < 8; i++) {
      const t = i / 8;
      const z = -HALF_L + t * SPEC.length;
      const taper = 1 - Math.pow(clamp((-z - 4) / (HALF_L - 4), 0, 1), 1.7) * 0.72;
      const segLength = SPEC.length / 8 + 0.05;
      hull.push(this._box(SPEC.beam * taper, 3.1, segLength, 0, DECK_Y - 1.55, z + segLength / 2));
    }
    // Boot stripe and rubbing strake.
    for (const side of [-1, 1]) {
      trim.push(this._box(0.12, 0.16, SPEC.length - 6, side * (HALF_B - 0.1), DECK_Y - 0.42, 1.5));
    }

    // Main deck.
    teak.push(this._box(SPEC.beam - 0.4, 0.1, SPEC.length - 2.5, 0, DECK_Y, 0.6));

    // Superstructure: saloon box with a flybridge above.
    hull.push(this._box(SPEC.beam - 1.3, 2.45, 13.0, 0, DECK_Y + 1.28, -2.0));
    hull.push(this._box(SPEC.beam - 2.6, 1.5, 8.4, 0, BRIDGE_Y + 0.78, -2.6));
    // Flybridge deck and windscreen.
    teak.push(this._box(SPEC.beam - 2.4, 0.1, 9.0, 0, BRIDGE_Y, -2.4));
    glass.push(this._box(SPEC.beam - 2.7, 1.15, 0.1, 0, BRIDGE_Y + 0.72, -6.9));

    // Saloon glazing.
    for (const side of [-1, 1]) {
      glass.push(this._box(0.1, 1.15, 10.5, side * (HALF_B - 0.66), DECK_Y + 1.42, -2.0));
    }
    glass.push(this._box(SPEC.beam - 1.5, 1.2, 0.1, 0, DECK_Y + 1.42, -8.45));

    // Bow rails and radar arch.
    for (const side of [-1, 1]) {
      trim.push(this._box(0.07, 0.9, 9.0, side * (HALF_B - 0.55), DECK_Y + 0.5, -9.5));
      dark.push(this._box(0.16, 2.0, 0.16, side * 1.9, BRIDGE_Y + 2.4, 1.4));
    }
    dark.push(this._box(4.1, 0.18, 0.4, 0, BRIDGE_Y + 3.3, 1.4));

    // Swim platform at the stern.
    teak.push(this._box(SPEC.beam - 2.2, 0.16, 1.9, 0, DECK_Y - 0.75, HALF_L + 0.6));

    // Cockpit furniture on the aft deck.
    soft.push(this._box(SPEC.beam - 2.4, 0.5, 0.9, 0, DECK_Y + 0.36, 9.6));
    soft.push(this._box(SPEC.beam - 2.4, 0.7, 0.18, 0, DECK_Y + 0.85, 10.1));
    teak.push(this._box(1.6, 0.08, 0.9, 0, DECK_Y + 0.62, 8.3));

    // Helm console on the flybridge.
    dark.push(this._box(1.9, 0.75, 0.6, 0, BRIDGE_Y + 0.45, -6.1));
    trim.push(this._box(1.7, 0.05, 0.45, 0, BRIDGE_Y + 0.84, -6.1));
    const wheel = new CylinderGeometry(0.3, 0.3, 0.05, 16);
    wheel.rotateX(1.2);
    wheel.translate(0, BRIDGE_Y + 1.0, -6.45);
    trim.push(wheel);
    soft.push(this._box(0.75, 0.5, 0.6, 0, BRIDGE_Y + 0.3, -5.1));
    soft.push(this._box(0.75, 0.7, 0.16, 0, BRIDGE_Y + 0.85, -4.8));

    // Saloon furnishings.
    soft.push(this._box(0.9, 0.45, 3.4, -HALF_B + 1.35, DECK_Y + 0.34, -2.6));
    soft.push(this._box(0.2, 0.65, 3.4, -HALF_B + 0.98, DECK_Y + 0.85, -2.6));
    teak.push(this._box(0.9, 0.08, 1.6, HALF_B - 1.35, DECK_Y + 0.62, -2.6));
    soft.push(this._box(0.7, 0.45, 0.7, HALF_B - 1.35, DECK_Y + 0.34, -0.8));
    teak.push(this._box(1.0, 1.7, 0.5, -HALF_B + 1.3, DECK_Y + 0.95, -7.2));

    this._addMerged(hull, hullMat, true);
    this._addMerged(dark, darkMat, true);
    this._addMerged(teak, teakMat, false);
    this._addMerged(glass, glassMat, false);
    this._addMerged(trim, trimMat, false);
    this._addMerged(soft, softMat, false);

    this._buildInterior();
  }

  _addMerged(parts, material, castShadow) {
    if (!parts.length) return;
    const merged = mergeGeometries(parts, false);
    if (!merged) return;
    const mesh = new Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    for (const p of parts) p.dispose();
  }

  /**
   * Walkable areas: the aft cockpit, the saloon and the flybridge.
   *
   * As with the carriages, furniture is kept clear of a central lane so the
   * player can walk fore and aft in a straight line rather than having to
   * pick their way around the coffee table.
   */
  _buildInterior() {
    const c = this.interior;

    // Main deck walking surface, from the swim platform to the foredeck.
    c.addFloor(0, 0.6, SPEC.beam - 0.6, SPEC.length - 2.0, DECK_Y + 0.05, 0.4, 'deck');
    // Bulwarks so the player cannot simply walk off the side.
    for (const side of [-1, 1]) {
      c.addWall(side * (HALF_B - 0.2), 0.6, 0.4, SPEC.length - 2.0, DECK_Y + 0.05, 1.1, 'rail');
    }
    c.addWall(0, -HALF_L + 1.2, SPEC.beam, 0.4, DECK_Y + 0.05, 1.2, 'rail');
    c.addWall(0, HALF_L + 1.6, SPEC.beam, 0.4, DECK_Y - 0.7, 1.0, 'rail');

    // Saloon side walls, leaving the fore and aft ends open.
    for (const side of [-1, 1]) {
      c.addWall(side * (HALF_B - 0.65), -2.0, 0.24, 13.0, DECK_Y + 0.05, 2.4, 'panel');
    }
    // Saloon furniture, all outboard of the walking lane.
    c.addBox({ x: -HALF_B + 1.35, y: DECK_Y + 0.34, z: -2.6, sx: 0.9, sy: 0.7, sz: 3.4, kind: 'furniture' });
    c.addBox({ x: HALF_B - 1.35, y: DECK_Y + 0.5, z: -2.6, sx: 0.9, sy: 0.9, sz: 1.6, kind: 'furniture' });
    c.addBox({ x: -HALF_B + 1.3, y: DECK_Y + 0.95, z: -7.2, sx: 1.0, sy: 1.7, sz: 0.5, kind: 'furniture' });
    // Cockpit seating aft.
    c.addBox({ x: 0, y: DECK_Y + 0.36, z: 9.9, sx: SPEC.beam - 2.4, sy: 0.9, sz: 1.4, kind: 'furniture' });

    // Flybridge: reached by a companionway; modelled as a raised platform.
    c.addFloor(0, -2.4, SPEC.beam - 2.4, 9.0, BRIDGE_Y + 0.05, 0.4, 'deck');
    for (const side of [-1, 1]) {
      c.addWall(side * (HALF_B - 1.3), -2.4, 0.3, 9.0, BRIDGE_Y + 0.05, 1.0, 'rail');
    }
    c.addBox({ x: 0, y: BRIDGE_Y + 0.45, z: -6.1, sx: 1.9, sy: 0.9, sz: 0.6, kind: 'console' });

    // Companionway steps from the main deck up to the flybridge.
    for (let i = 0; i < 5; i++) {
      c.addBox({
        x: HALF_B - 1.0,
        y: DECK_Y + 0.35 + i * 0.52,
        z: 2.6 + i * 0.55,
        sx: 1.1,
        sy: 0.2,
        sz: 0.55,
        kind: 'step',
      });
    }

    c.addBounds({ x: 0, y: DECK_Y + 2.2, z: 0, sx: SPEC.beam + 1.0, sy: 8.0, sz: SPEC.length + 4.0 });

    // Saloon and cockpit lighting, so below decks is not a black box.
    this.interiorLights = new Group();
    this.root.add(this.interiorLights);
    for (const z of [-5.0, 0.0, 8.5]) {
      const light = new PointLight(0xffe8c8, 22, 12, 1.5);
      light.position.set(0, DECK_Y + 2.1, z);
      this.interiorLights.add(light);
    }
  }

  _defineSeats() {
    this.addSeat({
      id: 'helm',
      label: 'Helm',
      role: 'pilot',
      x: 0,
      y: BRIDGE_Y + 0.1,
      z: -5.1,
      yaw: 0,
      eyeHeight: 1.05,
      stand: { x: 0, y: BRIDGE_Y + 0.1, z: -3.4 },
    });
    this.addSeat({
      id: 'saloon',
      label: 'Saloon',
      role: 'passenger',
      x: -HALF_B + 1.35,
      y: DECK_Y + 0.65,
      z: -2.6,
      yaw: Math.PI / 2,
      eyeHeight: 0.85,
      stand: { x: 0, y: DECK_Y + 0.1, z: -2.6 },
    });

    this.addCameraView({ id: 'chase', label: 'Chase', offset: { x: 0, y: 4.5, z: 0 }, distance: 30 });
    this.addCameraView({ id: 'wide', label: 'Wide', offset: { x: 0, y: 8, z: 0 }, distance: 55 });
  }

  _defineInteractions() {
    for (const side of [-1, 1]) {
      this.addBoardingPoint({
        id: `board-${side}`,
        label: 'Board the Halcyon',
        local: { x: side * (HALF_B + 0.6), y: DECK_Y, z: 1.5 },
        radius: 4.5,
        priority: 1,
        action: (vehicle, player) => vehicle.boardPlayer(player),
      });
    }
    // Boarding from the swim platform at the stern.
    this.addBoardingPoint({
      id: 'board-stern',
      label: 'Board the Halcyon',
      local: { x: 0, y: DECK_Y - 0.7, z: HALF_L + 0.8 },
      radius: 4.5,
      priority: 1,
      action: (vehicle, player) => vehicle.boardPlayer(player),
    });

    this.addInteraction({
      id: 'helm-take',
      label: 'Take the helm',
      local: { x: 0, y: BRIDGE_Y + 0.1, z: -5.4 },
      radius: 2.4,
      priority: 3,
      fromInside: true,
      available: (vehicle) => vehicle.operator === null,
      action: (vehicle, player) => vehicle.enter(player, 'helm'),
    });

    this.addInteraction({
      id: 'helm-leave',
      label: 'Leave the helm',
      local: { x: 0, y: BRIDGE_Y + 0.1, z: -5.1 },
      radius: 3.0,
      priority: 3,
      fromInside: true,
      available: (vehicle, player) => vehicle.operator === player,
      action: (vehicle, player) => vehicle.standUp(player),
    });

    this.addInteraction({
      id: 'disembark',
      label: 'Step ashore',
      local: { x: 0, y: DECK_Y, z: 4.0 },
      radius: 6.0,
      priority: -3,
      fromInside: true,
      available: (vehicle) => vehicle.canDisembark(),
      action: (vehicle, player, game) => vehicle.exit(player, game.world),
    });
  }

  /** Only allow stepping ashore when there is actually shore alongside. */
  canDisembark() {
    if (Math.abs(this.forward) > 1.5) return false;
    for (const offset of this.exitOffsets()) {
      const world = this.frame.localToWorld(offset, this._tmp);
      if (this.world.field.height(world.x, world.z) > WORLD.SEA_LEVEL + 0.4) return true;
    }
    return false;
  }

  boardPlayer(player) {
    this.frame.sync();
    const spot = this.interior.findStandingSpot(
      { x: 0, z: 2.0 },
      { y: DECK_Y + 0.05, radius: player.radius, height: player.height, stepHeight: 0.55 }
    ) || { x: 0, y: DECK_Y + 0.05, z: 2.0 };
    player.enterFrameAt(
      this.frame,
      new Vector3(spot.x, spot.y + 0.05, spot.z),
      player.getWorldYaw() - this.frame.yaw
    );
  }

  // ---------------------------------------------------------------- control

  handleInput(input) {
    this.throttleInput = input.isDown('forward') ? 1 : 0;
    this.reverseInput = input.isDown('back') ? 1 : 0;
    this.rudderTarget = -input.axis('left', 'right');
    this.boosting = input.isDown('sprint');
    if (input.consumePress('lights')) {
      this.lightsOn = !this.lightsOn;
      bus.emit('toast', { message: this.lightsOn ? 'Navigation lights on' : 'Navigation lights off' });
    }
  }

  controlHints() {
    return [
      ['W', 'Ahead'],
      ['S', 'Astern'],
      ['A D', 'Helm'],
      ['Shift', 'Full ahead'],
      ['E', 'Leave the helm'],
      ['F', 'Camera'],
    ];
  }

  readouts() {
    const knots = this.forward * 1.94384;
    return [
      { key: 'speed', label: 'Speed', value: `${knots.toFixed(1)} kn` },
      { key: 'heading', label: 'Heading', value: `${((((this.heading * 180) / Math.PI) % 360) + 360) % 360 | 0}°` },
      { key: 'rudder', label: 'Helm', value: Math.abs(this.rudder) < 0.04 ? 'Midships' : this.rudder > 0 ? 'Port' : 'Stbd' },
      { key: 'depth', label: 'Under keel', value: `${this.underKeel().toFixed(1)} m`, tone: this.underKeel() < 2 ? 'warn' : '' },
    ];
  }

  chips() {
    const chips = [];
    if (this.underKeel() < 1.5) chips.push({ id: 'shallow', label: 'Shallow water', tone: 'bad', pulse: true });
    return chips;
  }

  underKeel() {
    const seabed = this.world.field.height(this.root.position.x, this.root.position.z);
    return WORLD.SEA_LEVEL - SPEC.draft - seabed;
  }

  // ----------------------------------------------------------------- update

  update(dt, game) {
    const driving = this.operator !== null;
    const throttle = driving ? this.throttleInput : 0;
    const astern = driving ? this.reverseInput : 0;
    const maxSpeed = this.boosting && driving ? SPEC.boostSpeed : SPEC.maxSpeed;

    let accel = 0;
    if (throttle) accel += SPEC.thrust * clamp(1 - this.forward / maxSpeed, 0, 1) * (this.boosting ? 1.4 : 1);
    if (astern) accel -= SPEC.reverseThrust;
    accel -= this.forward * Math.abs(this.forward) * SPEC.drag * 0.1 + Math.sign(this.forward) * 0.22;

    this.forward = clamp(this.forward + accel * dt, -5.5, maxSpeed);
    if (Math.abs(this.forward) < 0.06 && !throttle && !astern) this.forward = 0;

    this.rudder = damp(this.rudder, driving ? this.rudderTarget * SPEC.maxRudder : 0, SPEC.rudderRate, dt);

    // Rudder authority scales with water flowing past it, so the yacht will
    // not pirouette on the spot the way an arcade boat does.
    const flow = clamp(Math.abs(this.forward) / 6, 0, 1.4);
    this.heading += this.rudder * SPEC.turnAuthority * flow * Math.sign(this.forward || 1) * dt;

    const dirX = -Math.sin(this.heading);
    const dirZ = -Math.cos(this.heading);
    this.root.position.x += dirX * this.forward * dt;
    this.root.position.z += dirZ * this.forward * dt;
    this.velocity.set(dirX * this.forward, 0, dirZ * this.forward);

    this._keepOffTheBeach(dt);
    this._rideTheSwell(dt);
    this.clampToWorld(7900);

    super.update(dt, game);
  }

  /**
   * Refuses to run aground.
   *
   * Rather than allowing the hull to plough up the beach, shallow water bleeds
   * off speed and pushes the bow back toward deeper water. The player is
   * stopped by the sea getting shallow, which is what would actually happen.
   */
  _keepOffTheBeach(dt) {
    const clearance = this.underKeel();
    if (clearance > 2.5) return;

    this.forward *= clamp(1 - (2.5 - clearance) * 0.9 * dt, 0.2, 1);

    if (clearance < 0.8) {
      // Find deeper water nearby and nudge toward it.
      const field = this.world.field;
      let bestX = 0;
      let bestZ = 0;
      let deepest = -Infinity;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const px = this.root.position.x + Math.cos(ang) * 24;
        const pz = this.root.position.z + Math.sin(ang) * 24;
        const depth = -field.height(px, pz);
        if (depth > deepest) {
          deepest = depth;
          bestX = Math.cos(ang);
          bestZ = Math.sin(ang);
        }
      }
      this.root.position.x += bestX * 6 * dt;
      this.root.position.z += bestZ * 6 * dt;
      if (this.forward > 1) bus.emit('toast', { message: 'Shallow water — backing off', tone: 'warn' });
      this.forward *= 0.6;
    }
  }

  /**
   * Binds the hull to the sea surface.
   *
   * Height and attitude both come from the wave field, so the yacht rises and
   * falls with exactly the swell the player can see, and cannot be flown, sunk
   * or driven up a hill.
   */
  _rideTheSwell(dt) {
    const water = this.world.water;
    const x = this.root.position.x;
    const z = this.root.position.z;

    const surface = water ? water.waveHeight(x, z) : WORLD.SEA_LEVEL;
    this.root.position.y = damp(this.root.position.y, surface, 6, dt);

    if (water) water.waveNormal(x, z, this._waveNormal);
    const n = this._waveNormal;

    // Heel into the turn, and trim bow-up with speed.
    const targetHeel = -this.rudder * clamp(this.forward / SPEC.maxSpeed, 0, 1) * 0.28;
    const targetTrim = -clamp(this.forward / SPEC.maxSpeed, 0, 1) * 0.05;

    this.heel = damp(this.heel, targetHeel + Math.atan2(n.x, n.y) * 0.35, 3.2, dt);
    this.trim = damp(this.trim, targetTrim + Math.atan2(n.z, n.y) * 0.35, 3.2, dt);

    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(this.trim, this.heading, this.heel);
  }

  exitOffsets() {
    return [
      new Vector3(-(HALF_B + 2.2), -DECK_Y, 1.5),
      new Vector3(HALF_B + 2.2, -DECK_Y, 1.5),
      new Vector3(0, -DECK_Y, HALF_L + 3.0),
      new Vector3(0, -DECK_Y, -HALF_L - 3.0),
    ];
  }

  roofPoint() {
    return new Vector3(0, DECK_Y + 0.2, 4.0);
  }

  onReset() {
    this.forward = 0;
    this.rudder = 0;
    this.heading = this.homeHeading;
    this.heel = 0;
    this.trim = 0;
    this.root.position.set(this.homePosition.x, WORLD.SEA_LEVEL, this.homePosition.z);
    this.root.rotation.set(0, this.homeHeading, 0);
  }
}
