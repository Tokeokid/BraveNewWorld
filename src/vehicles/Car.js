import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Vehicle, VehicleState } from './Vehicle.js';
import { clamp, damp, lerp, moveToward } from '../core/MathUtils.js';
import { bus } from '../core/EventBus.js';

/**
 * The Meridian Continental — a luxury grand tourer.
 *
 * Movement is a kinematic bicycle model rather than a rigid body with wheel
 * constraints. That is a deliberate trade: a proper tyre model needs a solver
 * and a great deal of tuning to feel good, while a bicycle model with weight
 * transfer, speed-sensitive steering and per-wheel ground sampling gives
 * believable weight and traction for a fraction of the complexity — and,
 * crucially, cannot explode or sink through the terrain.
 *
 * The body's pitch and roll come from sampling the terrain under all four
 * wheels, which is what makes the car lean into a crest or a camber.
 */

const SPECS = {
  mass: 1980,
  wheelbase: 3.05,
  trackWidth: 1.68,
  maxSteer: 0.52,
  enginePower: 20.5,
  reversePower: 7.5,
  brakePower: 26,
  drag: 0.42,
  rollingResistance: 3.4,
  maxSpeed: 82,
  boostMaxSpeed: 104,
  wheelRadius: 0.37,
};

export class Car extends Vehicle {
  constructor(opts) {
    super({ ...opts, type: 'car', name: opts.name || 'Meridian Continental' });

    this.steer = 0;
    this.steerTarget = 0;
    this.forward = 0; // signed speed along the car's own axis
    this.wheelSpin = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.suspension = 0;
    this._skid = 0;
    /**
     * Longitudinal acceleration, used for dive and squat. Initialised here
     * because `_settleOnGround` reads it before `_updateVisuals` first writes
     * it, and an undefined value poisons the body rotation with NaN — which
     * then propagates through the frame matrix into the wheel samples and
     * loses the car entirely.
     */
    this.forwardAccel = 0;
    this._lastForward = 0;
    this.throttleInput = 0;
    this.brakeInput = 0;
    this.boosting = false;
    this.handbrake = false;

    this._buildGeometry();
    this._defineSeats();
    this._defineInteractions();

    this._wheelWorld = new Vector3();
    this._forwardDir = new Vector3();
    this._rightDir = new Vector3();
  }

  // --------------------------------------------------------------- geometry

  _buildGeometry() {
    const paint = new MeshStandardMaterial({ color: new Color(0x1d2b3a), roughness: 0.28, metalness: 0.72 });
    const trim = new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.35, metalness: 0.85 });
    const glass = new MeshStandardMaterial({
      color: new Color(0x9fc4d8),
      roughness: 0.08,
      metalness: 0.2,
      transparent: true,
      opacity: 0.45,
    });
    const rubber = new MeshStandardMaterial({ color: new Color(0x15171a), roughness: 0.95 });
    const cabin = new MeshStandardMaterial({ color: new Color(0x3a2f28), roughness: 0.8 });

    this.materials = { paint, trim, glass, rubber, cabin };

    const bodyParts = [];
    const push = (geo, tx, ty, tz, rot) => {
      if (rot) geo.rotateX(rot);
      geo.translate(tx, ty, tz);
      bodyParts.push(geo);
    };

    // Lower body, sills and a tapered nose and tail.
    push(new BoxGeometry(1.94, 0.52, 4.85), 0, 0.62, 0);
    push(new BoxGeometry(1.86, 0.34, 1.5), 0, 0.94, -1.9);
    push(new BoxGeometry(1.88, 0.4, 1.35), 0, 0.95, 2.05);
    // Bonnet and boot decks.
    push(new BoxGeometry(1.8, 0.16, 1.75), 0, 1.12, -1.55);
    push(new BoxGeometry(1.78, 0.18, 1.2), 0, 1.16, 1.85);
    // Roof and pillars.
    push(new BoxGeometry(1.62, 0.14, 2.15), 0, 1.62, 0.15);
    for (const side of [-1, 1]) {
      push(new BoxGeometry(0.1, 0.56, 0.14), side * 0.78, 1.35, -0.95);
      push(new BoxGeometry(0.1, 0.56, 0.14), side * 0.78, 1.35, 1.2);
      // Sill.
      push(new BoxGeometry(0.12, 0.2, 3.1), side * 0.95, 0.45, 0.05);
      // Mirror.
      push(new BoxGeometry(0.3, 0.12, 0.14), side * 1.06, 1.25, -0.75);
    }
    const body = mergeGeometries(bodyParts, false);
    this.bodyMesh = new Mesh(body, paint);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;

    // Glasshouse.
    const glassParts = [];
    glassParts.push(this._slanted(1.6, 0.62, 0.1, 0, 1.36, -1.0, 0.42));
    glassParts.push(this._slanted(1.6, 0.6, 0.1, 0, 1.37, 1.25, -0.5));
    for (const side of [-1, 1]) {
      const s = new BoxGeometry(0.06, 0.5, 2.0);
      s.translate(side * 0.8, 1.36, 0.12);
      glassParts.push(s);
    }
    this.glassMesh = new Mesh(mergeGeometries(glassParts, false), glass);

    // Brightwork: grille, window surround, exhausts.
    const trimParts = [];
    const grille = new BoxGeometry(1.34, 0.28, 0.1);
    grille.translate(0, 0.86, -2.42);
    trimParts.push(grille);
    for (const side of [-1, 1]) {
      const tip = new CylinderGeometry(0.075, 0.075, 0.3, 8);
      tip.rotateX(Math.PI / 2);
      tip.translate(side * 0.62, 0.5, 2.5);
      trimParts.push(tip);
      const strip = new BoxGeometry(0.05, 0.05, 2.1);
      strip.translate(side * 0.83, 1.62, 0.12);
      trimParts.push(strip);
    }
    this.trimMesh = new Mesh(mergeGeometries(trimParts, false), trim);

    this.root.add(this.bodyMesh, this.glassMesh, this.trimMesh);

    // Wheels, kept separate so they can steer and spin.
    const wheelGeo = new CylinderGeometry(SPECS.wheelRadius, SPECS.wheelRadius, 0.28, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new CylinderGeometry(0.19, 0.19, 0.3, 8);
    hubGeo.rotateZ(Math.PI / 2);

    this.wheels = [];
    const positions = [
      { x: -0.86, z: -1.52, steered: true },
      { x: 0.86, z: -1.52, steered: true },
      { x: -0.86, z: 1.55, steered: false },
      { x: 0.86, z: 1.55, steered: false },
    ];
    for (const p of positions) {
      const pivot = new Group();
      pivot.position.set(p.x, SPECS.wheelRadius, p.z);
      const tyre = new Mesh(wheelGeo, rubber);
      tyre.castShadow = true;
      const hub = new Mesh(hubGeo, trim);
      pivot.add(tyre, hub);
      this.root.add(pivot);
      this.wheels.push({ pivot, tyre, steered: p.steered, local: new Vector3(p.x, 0, p.z) });
    }

    // Interior: seats and a dashboard, visible from the cockpit view.
    const cabinParts = [];
    for (const side of [-1, 1]) {
      const base = new BoxGeometry(0.52, 0.12, 0.52);
      base.translate(side * 0.42, 0.86, 0.1);
      cabinParts.push(base);
      const back = new BoxGeometry(0.5, 0.62, 0.12);
      back.translate(side * 0.42, 1.16, 0.38);
      cabinParts.push(back);
    }
    const dash = new BoxGeometry(1.6, 0.26, 0.34);
    dash.translate(0, 1.06, -0.72);
    cabinParts.push(dash);
    this.cabinMesh = new Mesh(mergeGeometries(cabinParts, false), cabin);
    this.root.add(this.cabinMesh);

    // Steering wheel, so the cockpit view has something to look at.
    const wheelRim = new CylinderGeometry(0.17, 0.17, 0.035, 14);
    wheelRim.rotateX(1.15);
    wheelRim.translate(-0.42, 1.14, -0.5);
    this.steeringWheel = new Mesh(wheelRim, this.materials.cabin);
    this.root.add(this.steeringWheel);

    // Lights.
    this.headlightMeshes = [];
    const lampGeo = new SphereGeometry(0.11, 8, 6);
    this.lampMaterial = new MeshStandardMaterial({
      color: new Color(0xfff2d0),
      emissive: new Color(0x000000),
      roughness: 0.3,
    });
    this.tailMaterial = new MeshStandardMaterial({
      color: new Color(0x5a1418),
      emissive: new Color(0x000000),
      roughness: 0.4,
    });
    for (const side of [-1, 1]) {
      const lamp = new Mesh(lampGeo, this.lampMaterial);
      lamp.position.set(side * 0.66, 0.92, -2.42);
      lamp.scale.set(1.5, 0.7, 1);
      this.root.add(lamp);
      this.headlightMeshes.push(lamp);

      const tail = new Mesh(lampGeo, this.tailMaterial);
      tail.position.set(side * 0.72, 0.98, 2.45);
      tail.scale.set(1.2, 0.5, 0.7);
      this.root.add(tail);
    }

    // A single soft light rather than two spotlights: shadow-casting spots are
    // expensive and this reads well enough at night with the emissive lamps.
    this.headlight = new PointLight(0xfff0d4, 0, 62, 1.6);
    this.headlight.position.set(0, 1.0, -3.2);
    this.root.add(this.headlight);

    // Interior collision: a simple cabin box so the cockpit view cannot leave.
    this.interior.addBounds({ x: 0, y: 0.6, z: 0.1, sx: 1.7, sy: 1.6, sz: 2.6 });
    this.interior.addFloor(0, 0.1, 1.6, 2.4, 0.72);
  }

  /** A thin slab tilted about X, used for the windscreen and backlight. */
  _slanted(w, h, d, x, y, z, tilt) {
    const geo = new BoxGeometry(w, h, d);
    geo.rotateX(tilt);
    geo.translate(x, y, z);
    return geo;
  }

  _defineSeats() {
    this.addSeat({
      id: 'driver',
      label: 'Driver',
      role: 'pilot',
      x: -0.42,
      y: 0.66,
      z: 0.1,
      yaw: 0,
      eyeHeight: 0.62,
      stand: null,
    });
    this.addSeat({
      id: 'passenger',
      label: 'Passenger',
      role: 'passenger',
      x: 0.42,
      y: 0.66,
      z: 0.1,
      yaw: 0,
      eyeHeight: 0.62,
    });

    this.addCameraView({ id: 'chase', label: 'Chase', offset: { x: 0, y: 1.5, z: 0 }, distance: 8.5 });
    this.addCameraView({ id: 'wide', label: 'Wide', offset: { x: 0, y: 2.4, z: 0 }, distance: 16 });
  }

  _defineInteractions() {
    for (const side of [-1, 1]) {
      this.addBoardingPoint({
        id: side < 0 ? 'door-driver' : 'door-passenger',
        label: side < 0 ? 'Drive the Continental' : 'Ride as passenger',
        local: { x: side * 1.25, y: 0.4, z: 0.1 },
        radius: 3.0,
        priority: side < 0 ? 2 : 1,
        action: (vehicle, player) => {
          vehicle.openDoors(true);
          vehicle.enter(player, side < 0 ? 'driver' : 'passenger');
        },
      });
    }

    this.addInteraction({
      id: 'leave',
      label: 'Get out',
      local: { x: 0, y: 0.6, z: 0.1 },
      radius: 4.0,
      fromInside: true,
      action: (vehicle, player, game) => {
        vehicle.exit(player, game.world);
        vehicle.openDoors(false);
      },
    });
  }

  openDoors(open) {
    if (this.doorsOpen === open) return;
    this.doorsOpen = open;
    bus.emit('car:doors', { open, vehicle: this });
  }

  // ---------------------------------------------------------------- control

  handleInput(input, dt) {
    const throttle = input.isDown('forward') ? 1 : 0;
    const braking = input.isDown('back') ? 1 : 0;
    const boost = input.isDown('sprint');
    const handbrake = input.isDown('jump');

    this.steerTarget = -input.axis('left', 'right');
    this.throttleInput = throttle;
    this.brakeInput = braking;
    this.boosting = boost;
    this.handbrake = handbrake;

    if (input.consumePress('lights')) {
      this.lightsOn = !this.lightsOn;
      bus.emit('toast', { message: this.lightsOn ? 'Headlights on' : 'Headlights off' });
    }
  }

  controlHints() {
    return [
      ['W', 'Accelerate'],
      ['S', 'Brake / reverse'],
      ['A D', 'Steer'],
      ['Shift', 'Sport mode'],
      ['Space', 'Handbrake'],
      ['L', 'Headlights'],
      ['R', 'Recover the car'],
    ];
  }

  readouts() {
    const kph = Math.abs(this.forward) * 3.6;
    return [
      { key: 'speed', label: 'Speed', value: `${kph.toFixed(0)} km/h` },
      { key: 'gear', label: 'Gear', value: this.forward < -0.4 ? 'R' : this.boosting ? 'S' : 'D' },
      {
        key: 'grip',
        label: 'Grip',
        value: this._skid > 0.35 ? 'SLIP' : 'OK',
        tone: this._skid > 0.35 ? 'warn' : 'good',
      },
      { key: 'lights', label: 'Lights', value: this.lightsOn ? 'ON' : 'OFF' },
    ];
  }

  chips() {
    const chips = [];
    if (this._skid > 0.4) chips.push({ id: 'skid', label: 'Traction loss', tone: 'warn' });
    return chips;
  }

  // ----------------------------------------------------------------- update

  update(dt, game) {
    const driving = this.operator !== null;
    const throttle = driving ? this.throttleInput || 0 : 0;
    const brake = driving ? this.brakeInput || 0 : 0;
    const boost = driving && this.boosting;
    const handbrake = driving && this.handbrake;

    // Steering: the faster you go, the less lock you get, which is what stops
    // a keyboard input from flipping the car at speed.
    const speedFactor = clamp(1 - Math.abs(this.forward) / 60, 0.28, 1);
    const target = this.steerTarget * SPECS.maxSteer * speedFactor;
    this.steer = damp(this.steer, driving ? target : 0, 8.5, dt);

    // Longitudinal forces.
    const maxSpeed = boost ? SPECS.boostMaxSpeed : SPECS.maxSpeed;
    let accel = 0;
    if (throttle > 0) {
      // Power tapers off as speed rises, giving a natural top end.
      const headroom = clamp(1 - Math.abs(this.forward) / maxSpeed, 0, 1);
      accel += SPECS.enginePower * throttle * headroom * (boost ? 1.45 : 1);
    }
    if (brake > 0) {
      if (this.forward > 0.6) accel -= SPECS.brakePower * brake;
      else accel -= SPECS.reversePower * brake;
    }
    if (handbrake) accel -= Math.sign(this.forward) * 18;

    // Resistance always opposes motion.
    const v = this.forward;
    accel -= Math.sign(v) * (SPECS.rollingResistance + (SPECS.drag * v * v) / 100);

    this.forward += accel * dt;
    if (Math.abs(this.forward) < 0.12 && throttle === 0) this.forward = 0;
    this.forward = clamp(this.forward, -22, maxSpeed);

    // Heading from the bicycle model.
    const turnRate = (this.forward / SPECS.wheelbase) * Math.tan(this.steer);
    // Understeer under power, and a little slide when the handbrake is on.
    const gripLoss = handbrake ? 0.45 : clamp(Math.abs(this.forward) / 120, 0, 0.35);
    this._skid = damp(this._skid, gripLoss * Math.abs(this.steerTarget), 5, dt);
    this.root.rotation.y += turnRate * (1 - gripLoss * 0.5) * dt;

    // Integrate position along the heading.
    this._forwardDir.set(Math.sin(this.root.rotation.y), 0, Math.cos(this.root.rotation.y)).multiplyScalar(-1);
    const step = this._tmp.copy(this._forwardDir).multiplyScalar(this.forward * dt);
    this.root.position.add(step);
    this.velocity.copy(this._forwardDir).multiplyScalar(this.forward);

    // Acceleration must be measured before the body uses it to lean.
    this.forwardAccel = (this.forward - this._lastForward) / Math.max(dt, 1e-4);
    this._lastForward = this.forward;

    this._collide(dt, game);
    this._settleOnGround(dt);
    this._updateVisuals(dt);

    super.update(dt, game);
  }

  /**
   * Places the body on the terrain by sampling under each wheel.
   *
   * Averaging the four contact heights gives the ride height; differencing
   * them front-to-back and side-to-side gives pitch and roll. It is far
   * cheaper than per-wheel springs and produces the same read on the eye: the
   * car noses up over a crest and leans on a cambered bend.
   */
  _settleOnGround(dt) {
    const field = this.world.field;
    let sum = 0;
    let front = 0;
    let rear = 0;
    let left = 0;
    let right = 0;

    for (const wheel of this.wheels) {
      this.frame.localToWorld(wheel.local, this._wheelWorld);
      const h = field.height(this._wheelWorld.x, this._wheelWorld.z);
      sum += h;
      if (wheel.local.z < 0) front += h / 2;
      else rear += h / 2;
      if (wheel.local.x < 0) left += h / 2;
      else right += h / 2;
    }

    const average = sum / this.wheels.length;
    // Suspension travel: ease toward the ground rather than snapping to it.
    this.root.position.y = damp(this.root.position.y, average, 14, dt);

    const targetPitch = Math.atan2(rear - front, SPECS.wheelbase);
    const targetRoll = Math.atan2(left - right, SPECS.trackWidth);
    // Weight transfer adds a little dive under braking and squat under power.
    const transfer = clamp(-this.forwardAccel * 0.006, -0.05, 0.05);
    this.bodyPitch = damp(this.bodyPitch, targetPitch + transfer, 9, dt);
    this.bodyRoll = damp(this.bodyRoll, targetRoll - this.steer * clamp(this.forward / 40, -1, 1) * 0.14, 8, dt);

    this.root.rotation.x = this.bodyPitch;
    this.root.rotation.z = this.bodyRoll;
    this.root.rotation.order = 'YXZ';
  }

  /** Blocks the car against world geometry and bleeds speed on impact. */
  _collide(dt, game) {
    const colliders = this.world.colliders;
    if (!colliders) return;
    const p = this.root.position;
    const probe = this._tmp2.set(p.x, p.y + 0.8, p.z);
    if (!colliders.contains(probe.x, probe.y, probe.z)) return;

    // Back the car out along its own axis and scrub off most of the speed.
    this.root.position.addScaledVector(this._forwardDir, -Math.sign(this.forward) * 1.2);
    const impact = Math.abs(this.forward);
    this.forward *= -0.18;
    this.velocity.multiplyScalar(0.18);
    if (impact > 6) {
      bus.emit('vehicle:impact', { vehicle: this, impact });
      if (game && game.cameraRig) game.cameraRig.addShake(clamp(impact / 40, 0.1, 0.9));
    }
  }

  _updateVisuals(dt) {
    this.wheelSpin += (this.forward / SPECS.wheelRadius) * dt;
    for (const wheel of this.wheels) {
      wheel.pivot.rotation.y = wheel.steered ? this.steer : 0;
      wheel.tyre.rotation.x = this.wheelSpin;
    }
    this.steeringWheel.rotation.y = this.steer * 2.6;

    const on = this.lightsOn;
    this.lampMaterial.emissive.setHex(on ? 0xfff0c8 : 0x000000);
    this.lampMaterial.emissiveIntensity = on ? 1.6 : 0;
    this.headlight.intensity = on ? 3.2 : 0;

    const braking = this.brakeInput > 0 && this.forward > 0.5;
    this.tailMaterial.emissive.setHex(braking ? 0xff3020 : on ? 0x8a1a1a : 0x000000);
    this.tailMaterial.emissiveIntensity = braking ? 2.4 : on ? 0.8 : 0;
  }

  exitOffsets() {
    return [
      new Vector3(-1.9, 0, 0.1),
      new Vector3(1.9, 0, 0.1),
      new Vector3(-1.9, 0, -1.6),
      new Vector3(1.9, 0, 1.6),
    ];
  }

  roofPoint() {
    return new Vector3(0, 1.9, 0);
  }

  onReset() {
    this.forward = 0;
    this.steer = 0;
    this.steerTarget = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;
    this.root.rotation.set(0, this.homeHeading, 0);
    bus.emit('toast', { message: 'Continental recovered' });
  }

  mapMarker() {
    return {
      id: `vehicle-${this.id}`,
      x: this.root.position.x,
      z: this.root.position.z,
      kind: 'vehicle',
      label: this.name,
    };
  }
}
