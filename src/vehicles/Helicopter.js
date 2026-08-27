import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Vehicle, VehicleState } from './Vehicle.js';
import { clamp, damp, lerp, moveToward } from '../core/MathUtils.js';
import { bus } from '../core/EventBus.js';

/**
 * The Zephyr — an executive light twin.
 *
 * Flight model is a stabilised hover rather than a free camera. The player
 * commands an *attitude*; the airframe tilts toward it, and thrust always acts
 * along the rotor disc's own axis. Tilting therefore produces acceleration in
 * the direction you are leaning, exactly as a real helicopter does, and
 * releasing the controls lets the attitude recover to level so the aircraft
 * settles into a hover instead of drifting away.
 *
 * Collective is on Space/Ctrl and is *rate*-based, so the machine holds its
 * height when you let go — the difference between flying something with mass
 * and pushing a camera around.
 */

const SPEC = {
  maxTilt: 0.42,
  tiltRate: 2.2,
  yawRate: 1.25,
  maxThrust: 26,
  hoverThrust: 9.81,
  gravity: 9.81,
  /**
   * Level cruise, in m/s — about 240 km/h, in the right country for an
   * executive twin.
   *
   * Horizontal drag is derived from this rather than picked independently,
   * because the two are not free parameters: thrust only ever acts along the
   * rotor axis, so in level flight the horizontal acceleration available is
   * exactly `g * tan(maxTilt)`, and speed settles where drag cancels it. Set
   * by hand, the drag used to be 0.55, which put the ceiling at 8 m/s — the
   * aircraft could be flown across the island at 29 km/h and no faster.
   */
  cruiseSpeed: 67,
  dragVertical: 0.85,
  maxClimb: 12,
  rotorSpinUp: 0.42,
  groundEffect: 1.6,
};

/**
 * Horizontal drag that makes `cruiseSpeed` the speed the airframe settles at.
 *
 * `g * tan(maxTilt)` is the horizontal acceleration a disc tilted to the limit
 * can produce while still carrying the aircraft's weight; dividing by the
 * target speed gives the linear drag that balances it there.
 */
const DRAG_HORIZONTAL = (SPEC.gravity * Math.tan(SPEC.maxTilt)) / SPEC.cruiseSpeed;

export class Helicopter extends Vehicle {
  constructor(opts) {
    super({ ...opts, type: 'helicopter', name: opts.name || 'Zephyr Executive' });

    this.pitch = 0;
    this.roll = 0;
    this.yaw = 0;
    this.commandPitch = 0;
    this.commandRoll = 0;
    this.collective = 0;
    this.rotorSpeed = 0;
    this.rotorAngle = 0;
    this.tailAngle = 0;
    this.onGround = true;
    this.enginesOn = false;
    this._startupTimer = 0;

    this._buildGeometry();
    this._defineSeats();
    this._defineInteractions();

    this._thrustDir = new Vector3();
  }

  // --------------------------------------------------------------- geometry

  _buildGeometry() {
    const shell = new MeshStandardMaterial({ color: new Color(0x1f2c3b), roughness: 0.32, metalness: 0.62 });
    const trim = new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.32, metalness: 0.85 });
    const glass = new MeshStandardMaterial({
      color: new Color(0x9fc4d8),
      roughness: 0.06,
      metalness: 0.2,
      transparent: true,
      opacity: 0.42,
    });
    const dark = new MeshStandardMaterial({ color: new Color(0x22262b), roughness: 0.6, metalness: 0.5 });
    this.materials = { shell, trim, glass, dark };

    const body = [];
    const push = (geo) => body.push(geo);
    const box = (sx, sy, sz, x, y, z) => {
      const g = new BoxGeometry(sx, sy, sz);
      g.translate(x, y, z);
      return g;
    };

    // Cabin pod: a rounded fuselage approximated by stacked boxes.
    push(box(1.92, 1.5, 3.4, 0, 1.65, -0.2));
    push(box(1.6, 1.05, 1.1, 0, 1.5, -2.05));
    push(box(1.2, 0.75, 0.7, 0, 1.42, -2.6));
    // Tail boom and fin.
    push(box(0.42, 0.42, 4.6, 0, 1.95, 3.2));
    push(box(0.14, 1.5, 0.9, 0, 2.55, 5.25));
    push(box(1.5, 0.12, 0.55, 0, 2.05, 4.9));
    // Engine deck and rotor mast.
    push(box(1.35, 0.55, 1.8, 0, 2.55, 0.3));

    this.bodyMesh = new Mesh(mergeGeometries(body, false), shell);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;

    // Glazed nose.
    const glassParts = [];
    glassParts.push(box(1.5, 0.95, 0.12, 0, 1.68, -1.92));
    for (const side of [-1, 1]) {
      glassParts.push(box(0.1, 0.95, 2.6, side * 0.95, 1.68, -0.9));
    }
    glassParts.push(box(1.35, 0.1, 1.5, 0, 1.15, -1.5));
    this.glassMesh = new Mesh(mergeGeometries(glassParts, false), glass);

    // Skids.
    const skidParts = [];
    for (const side of [-1, 1]) {
      const rail = new CylinderGeometry(0.075, 0.075, 3.9, 8);
      rail.rotateX(Math.PI / 2);
      rail.translate(side * 1.05, 0.12, 0);
      skidParts.push(rail);
      for (const z of [-1.1, 1.2]) {
        const strut = new CylinderGeometry(0.06, 0.06, 1.0, 6);
        strut.rotateZ(side * 0.28);
        strut.translate(side * 0.9, 0.62, z);
        skidParts.push(strut);
      }
    }
    this.skidMesh = new Mesh(mergeGeometries(skidParts, false), dark);

    // Trim stripe.
    const trimParts = [];
    for (const side of [-1, 1]) {
      trimParts.push(box(0.06, 0.14, 3.3, side * 0.97, 1.28, -0.2));
    }
    this.trimMesh = new Mesh(mergeGeometries(trimParts, false), trim);

    this.root.add(this.bodyMesh, this.glassMesh, this.skidMesh, this.trimMesh);

    // Main rotor: hub plus four blades, spun as a group.
    this.rotor = new Group();
    this.rotor.position.set(0, 3.05, 0.3);
    const hub = new Mesh(new CylinderGeometry(0.22, 0.28, 0.34, 10), dark);
    this.rotor.add(hub);
    for (let i = 0; i < 4; i++) {
      const blade = new Mesh(box(0.36, 0.05, 11.0, 0, 0, 5.5), dark);
      blade.rotation.y = (i / 4) * Math.PI * 2;
      blade.castShadow = true;
      this.rotor.add(blade);
    }
    this.root.add(this.rotor);

    // Tail rotor.
    this.tailRotor = new Group();
    this.tailRotor.position.set(0.28, 2.55, 5.25);
    for (let i = 0; i < 2; i++) {
      const blade = new Mesh(box(0.06, 1.9, 0.22, 0, 0, 0), dark);
      blade.rotation.z = (i / 2) * Math.PI;
      this.tailRotor.add(blade);
    }
    this.root.add(this.tailRotor);

    // Cockpit furnishings.
    const cabin = [];
    for (const side of [-1, 1]) {
      cabin.push(box(0.55, 0.1, 0.55, side * 0.45, 1.12, -1.0));
      cabin.push(box(0.55, 0.62, 0.12, side * 0.45, 1.42, -0.72));
    }
    cabin.push(box(1.5, 0.3, 0.28, 0, 1.3, -1.72));
    // Rear bench.
    cabin.push(box(1.6, 0.12, 0.6, 0, 1.12, 0.35));
    cabin.push(box(1.6, 0.6, 0.12, 0, 1.4, 0.68));
    this.cabinMesh = new Mesh(mergeGeometries(cabin, false), dark);
    this.root.add(this.cabinMesh);

    // Instrument glow, so the cockpit reads as alive once started.
    this.panelMaterial = new MeshStandardMaterial({
      color: new Color(0x101418),
      emissive: new Color(0x000000),
      roughness: 0.5,
    });
    this.panelMesh = new Mesh(box(1.3, 0.24, 0.06, 0, 1.32, -1.86), this.panelMaterial);
    this.root.add(this.panelMesh);

    this.navMaterial = new MeshStandardMaterial({
      color: new Color(0x330000),
      emissive: new Color(0x000000),
      roughness: 0.4,
    });
    for (const side of [-1, 1]) {
      const lamp = new Mesh(new SphereGeometry(0.09, 8, 6), this.navMaterial);
      lamp.position.set(side * 1.0, 1.9, 0.4);
      this.root.add(lamp);
    }

    // Interior: a small cabin the player can occupy but not walk far in.
    this.interior.addBounds({ x: 0, y: 1.6, z: -0.4, sx: 1.8, sy: 1.5, sz: 3.2 });
    this.interior.addFloor(0, -0.4, 1.7, 3.0, 1.05);
  }

  _defineSeats() {
    this.addSeat({
      id: 'pilot',
      label: 'Pilot',
      role: 'pilot',
      x: -0.45,
      y: 1.12,
      z: -1.0,
      yaw: 0,
      eyeHeight: 0.68,
    });
    this.addSeat({
      id: 'copilot',
      label: 'Co-pilot',
      role: 'passenger',
      x: 0.45,
      y: 1.12,
      z: -1.0,
      yaw: 0,
      eyeHeight: 0.68,
    });
    this.addSeat({
      id: 'cabin',
      label: 'Cabin seat',
      role: 'passenger',
      x: 0,
      y: 1.12,
      z: 0.35,
      yaw: 0,
      eyeHeight: 0.68,
    });

    this.addCameraView({ id: 'chase', label: 'Chase', offset: { x: 0, y: 2.6, z: 0 }, distance: 15 });
    this.addCameraView({ id: 'tower', label: 'Wide', offset: { x: 0, y: 3.5, z: 0 }, distance: 30 });
  }

  _defineInteractions() {
    for (const side of [-1, 1]) {
      this.addBoardingPoint({
        id: `door-${side}`,
        label: side < 0 ? 'Fly the Zephyr' : 'Ride in the cabin',
        local: { x: side * 1.5, y: 0.6, z: -0.6 },
        radius: 3.4,
        priority: side < 0 ? 2 : 1,
        action: (vehicle, player) => vehicle.enter(player, side < 0 ? 'pilot' : 'cabin'),
      });
    }

    this.addInteraction({
      id: 'start',
      label: (vehicle) => (vehicle.enginesOn ? 'Shut down the engines' : 'Start the engines'),
      key: 'E',
      local: { x: -0.45, y: 1.12, z: -1.0 },
      radius: 1.6,
      priority: 3,
      fromInside: true,
      available: (vehicle, player) => vehicle.operator === player && vehicle.onGround,
      action: (vehicle) => vehicle.toggleEngines(),
    });

    this.addInteraction({
      id: 'leave',
      label: 'Step out',
      local: { x: 0, y: 1.1, z: -0.4 },
      radius: 3.5,
      priority: 0,
      fromInside: true,
      available: (vehicle) => vehicle.altitudeAGL() < 3.5,
      action: (vehicle, player, game) => vehicle.exit(player, game.world),
    });
  }

  toggleEngines() {
    this.enginesOn = !this.enginesOn;
    if (this.enginesOn) {
      this._startupTimer = 4.5;
      bus.emit('toast', { message: 'Starting — rotors spinning up', tone: 'good' });
    } else {
      bus.emit('toast', { message: 'Engines shut down' });
    }
    bus.emit('heli:engines', { on: this.enginesOn, vehicle: this });
  }

  // ---------------------------------------------------------------- control

  handleInput(input, dt) {
    if (!this.enginesOn) {
      this.commandPitch = 0;
      this.commandRoll = 0;
      this.collectiveInput = 0;
      this.yawInput = 0;
      this.lateralInput = 0;
      return;
    }
    // W/S tilt the disc fore and aft, A/D yaw, Q/E slide sideways.
    this.commandPitch = -input.axis('back', 'forward') * SPEC.maxTilt;
    this.yawInput = -input.axis('right', 'left');
    this.lateralInput = input.axis('rollLeft', 'rollRight');
    this.commandRoll = -this.lateralInput * SPEC.maxTilt;

    this.collectiveInput =
      (input.isDown('jump') ? 1 : 0) - (input.isDown('crouch') ? 1 : 0) + (input.isDown('sprint') ? 0.45 : 0);
  }

  controlHints() {
    return [
      ['W S', 'Nose down / up'],
      ['A D', 'Yaw'],
      ['Q E', 'Slide left / right'],
      ['Space', 'Climb'],
      ['C', 'Descend'],
      ['Shift', 'Climb faster'],
      ['E', 'Start / shut down (on ground)'],
      ['R', 'Recover'],
    ];
  }

  readouts() {
    const agl = this.altitudeAGL();
    const groundSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    return [
      { key: 'alt', label: 'Radar alt', value: `${agl.toFixed(0)} m`, tone: agl < 6 ? 'warn' : '' },
      { key: 'speed', label: 'Ground speed', value: `${(groundSpeed * 3.6).toFixed(0)} km/h` },
      {
        key: 'vs',
        label: 'Vertical',
        value: `${this.velocity.y >= 0 ? '+' : ''}${this.velocity.y.toFixed(1)} m/s`,
        tone: this.velocity.y < -6 ? 'warn' : '',
      },
      {
        key: 'rotor',
        label: 'Rotor',
        value: `${Math.round(this.rotorSpeed * 100)}%`,
        tone: this.rotorSpeed > 0.9 ? 'good' : 'warn',
      },
    ];
  }

  chips() {
    const chips = [];
    if (!this.enginesOn) chips.push({ id: 'heli-off', label: 'Engines off', tone: 'warn' });
    else if (this.rotorSpeed < 0.92) chips.push({ id: 'heli-spool', label: 'Spooling up', tone: 'warn', pulse: true });
    if (this.onGround && this.enginesOn) chips.push({ id: 'heli-ground', label: 'On the ground' });
    return chips;
  }

  // ----------------------------------------------------------------- update

  update(dt, game) {
    const flying = this.operator !== null && this.enginesOn;

    // Rotors spool up and down rather than snapping to speed.
    if (this._startupTimer > 0) this._startupTimer -= dt;
    const targetRotor = this.enginesOn ? (this._startupTimer > 0 ? 0.55 : 1) : 0;
    this.rotorSpeed = damp(this.rotorSpeed, targetRotor, SPEC.rotorSpinUp * 2.2, dt);
    this.rotorAngle += this.rotorSpeed * 34 * dt;
    this.tailAngle += this.rotorSpeed * 62 * dt;

    // Attitude eases toward the commanded tilt and recovers to level when the
    // controls are released, which is what makes it settle into a hover.
    const authority = flying ? clamp(this.rotorSpeed * 1.3, 0, 1) : 0;
    const wantPitch = flying ? this.commandPitch : 0;
    const wantRoll = flying ? this.commandRoll : 0;
    this.pitch = damp(this.pitch, wantPitch * authority, SPEC.tiltRate, dt);
    this.roll = damp(this.roll, wantRoll * authority, SPEC.tiltRate, dt);
    if (flying) this.yaw += this.yawInput * SPEC.yawRate * authority * dt;

    // Collective: enough thrust to hover at neutral, more or less on command.
    const commanded = flying ? this.collectiveInput || 0 : 0;
    this.collective = damp(this.collective, commanded, 3.2, dt);

    const ground = Math.max(this.groundHeight(), 0);
    const agl = this.root.position.y - ground;
    // Ground effect: a little extra lift close to the surface.
    const effect = 1 + SPEC.groundEffect * clamp(1 - agl / 6, 0, 1) * 0.12;
    const thrustMagnitude =
      this.rotorSpeed > 0.05
        ? (SPEC.hoverThrust + this.collective * (SPEC.maxThrust - SPEC.hoverThrust)) *
          clamp(this.rotorSpeed, 0, 1) *
          effect
        : 0;

    // Thrust acts along the rotor disc's own axis. Tilting the disc is what
    // converts collective into horizontal acceleration — there is no separate
    // "move forward" force anywhere in this model.
    this._thrustDir.set(0, 1, 0);
    this._thrustDir.applyEuler(this.root.rotation);

    this.velocity.addScaledVector(this._thrustDir, thrustMagnitude * dt);
    this.velocity.y -= SPEC.gravity * dt;

    // Drag.
    this.velocity.x -= this.velocity.x * DRAG_HORIZONTAL * dt;
    this.velocity.z -= this.velocity.z * DRAG_HORIZONTAL * dt;
    this.velocity.y -= this.velocity.y * SPEC.dragVertical * dt;
    this.velocity.y = clamp(this.velocity.y, -28, SPEC.maxClimb);

    this.root.position.addScaledVector(this.velocity, dt);

    this._handleGround(dt, game, ground);
    this.clampToWorld(7800);

    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(this.pitch, this.yaw, this.roll);
    this.rotor.rotation.y = this.rotorAngle;
    this.tailRotor.rotation.x = this.tailAngle;

    // Panel and navigation lights.
    const lit = this.rotorSpeed > 0.2;
    this.panelMaterial.emissive.setHex(lit ? 0x1d3a2a : 0x000000);
    this.panelMaterial.emissiveIntensity = lit ? 1.2 : 0;
    this.navMaterial.emissive.setHex(this.enginesOn ? 0xff2020 : 0x000000);
    this.navMaterial.emissiveIntensity = this.enginesOn ? 1.6 : 0;

    super.update(dt, game);
  }

  /** Landing, resting on the skids, and refusing to sink into the ground. */
  _handleGround(dt, game, ground) {
    const skidHeight = 0.24;
    const floor = ground + skidHeight;

    if (this.root.position.y <= floor) {
      const impact = -this.velocity.y;
      this.root.position.y = floor;
      if (this.velocity.y < 0) this.velocity.y = 0;

      // Friction while on the skids.
      this.velocity.x -= this.velocity.x * clamp(6 * dt, 0, 1);
      this.velocity.z -= this.velocity.z * clamp(6 * dt, 0, 1);

      if (!this.onGround) {
        this.onGround = true;
        bus.emit('heli:landed', { impact });
        if (impact > 4 && game && game.cameraRig) game.cameraRig.addShake(clamp(impact / 14, 0.1, 1));
        if (impact > 3) bus.emit('toast', { message: 'Firm landing', tone: impact > 8 ? 'warn' : '' });
      }
      // Settle level on the ground.
      this.pitch = damp(this.pitch, 0, 6, dt);
      this.roll = damp(this.roll, 0, 6, dt);
    } else {
      this.onGround = false;
    }
  }

  exitOffsets() {
    return [new Vector3(-2.3, -1.1, -0.6), new Vector3(2.3, -1.1, -0.6), new Vector3(0, -1.1, -3.4)];
  }

  roofPoint() {
    return new Vector3(0, 0.3, -0.6);
  }

  onReset() {
    this.velocity.set(0, 0, 0);
    this.pitch = 0;
    this.roll = 0;
    this.yaw = this.homeHeading;
    this.collective = 0;
    this.enginesOn = false;
    this.rotorSpeed = 0;
    this.onGround = true;
    const ground = this.groundHeight(this.homePosition.x, this.homePosition.z);
    this.root.position.set(this.homePosition.x, ground + 0.24, this.homePosition.z);
    this.root.rotation.set(0, this.homeHeading, 0);
  }
}
