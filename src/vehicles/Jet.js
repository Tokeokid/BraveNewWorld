import {
  BoxGeometry,
  CircleGeometry,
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
import { WORLD } from '../core/Config.js';
import { bus } from '../core/EventBus.js';

/**
 * The Aurora — a long-range private jet, and the project's signature vehicle.
 *
 * The cabin is genuinely walkable in flight. Once autopilot is engaged the
 * player can leave the left-hand seat, walk aft through the lounge to the
 * galley and the service door, and return to the flight deck, all while the
 * aircraft continues to fly itself. That works because the whole interior is
 * defined in the aircraft's local space and the player is attached to its
 * `MovingFrame` — walking at 220 m/s runs exactly the same code as walking on
 * the apron, so there is no speed at which it can start to misbehave.
 *
 * The flight model is a simplified point-mass: thrust along the nose, lift
 * proportional to the square of airspeed and to angle of attack, induced and
 * parasitic drag, and a stall when the wing is asked for more than it has.
 * It is not a simulator, but it has the right *shape* — you must build speed
 * before rotating, you lose height in a hard turn, and you must manage energy
 * on approach.
 */

const SPEC = {
  length: 27.5,
  wingspan: 26.0,
  mass: 21000,
  maxThrust: 118000,
  wingArea: 92,
  liftSlope: 4.6,
  stallAngle: 0.30,
  parasiticDrag: 0.021,
  inducedDrag: 0.048,
  maxPitchRate: 0.62,
  maxRollRate: 1.45,
  maxYawRate: 0.34,
  gearDragPenalty: 0.011,
  cruiseAltitude: 1500,
  rotateSpeed: 62,
};

/**
 * Cabin geometry, and why these numbers are what they are.
 *
 * The cabin used to sit *on top of* the fuselage rather than inside it. Its
 * floor was at y=1.62 with the ceiling 2.0 m above at y=3.62, while the
 * fuselage crown was y=3.0 — so the cream interior shell punched straight
 * through the metal skin and was plainly visible from outside, interpenetrating
 * it along the whole length of the aircraft. The cabin windows suffered the
 * matching fault: they sat at y=2.05, only 0.43 m above the floor (knee height)
 * and 0.36 m *inside* the skin, so they neither let light in nor read as
 * windows from outside.
 *
 * The constraint is geometric and not negotiable: a cabin 2.44 m wide and
 * 2.05 m tall has a corner-to-centre distance of
 * `hypot(1.34, 1.025) = 1.69 m`, so the tube around it cannot have a radius of
 * 1.5. Centring the cabin on the fuselage axis and widening the tube to 1.85
 * leaves 0.16 m of margin at the corners, which is what everything below is
 * derived from. Dropping the floor also puts the windows 1.45 m above it,
 * which is simply where a window belongs.
 */
const FUSELAGE_AXIS_Y = 1.62;
const FUSELAGE_RADIUS = 1.85;
const FLOOR_Y = 0.6;
const CABIN_HALF_W = 1.22;

export class Jet extends Vehicle {
  constructor(opts) {
    super({ ...opts, type: 'jet', name: opts.name || 'Aurora' });

    this.throttle = 0;
    this.pitchInput = 0;
    this.rollInput = 0;
    this.yawInput = 0;
    this.gearDown = true;
    this.gearPosition = 1; // 1 = down, 0 = up
    this.airspeed = 0;
    this.angleOfAttack = 0;
    this.stalled = false;
    this.onGround = true;
    this.doorOpen = false;
    this.enginesOn = false;

    /** Autopilot targets, captured when it is engaged. */
    this.autopilot = false;
    this.apAltitude = SPEC.cruiseAltitude;
    this.apHeading = 0;

    this._buildGeometry();
    this._buildInterior();
    this._defineSeats();
    this._defineInteractions();

    this._forward = new Vector3();
    this._up = new Vector3();
    this._right = new Vector3();
    this._lift = new Vector3();
  }

  // --------------------------------------------------------------- geometry

  _box(sx, sy, sz, x, y, z) {
    const geo = new BoxGeometry(sx, sy, sz);
    geo.translate(x, y, z);
    return geo;
  }

  _buildGeometry() {
    const skin = new MeshStandardMaterial({ color: new Color(0xeceff2), roughness: 0.28, metalness: 0.55 });
    const dark = new MeshStandardMaterial({ color: new Color(0x1c2531), roughness: 0.45, metalness: 0.6 });
    const trim = new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.3, metalness: 0.86 });
    const glass = new MeshStandardMaterial({
      color: new Color(0x7fa8c4),
      roughness: 0.05,
      metalness: 0.25,
      transparent: true,
      opacity: 0.4,
    });
    const cabinMat = new MeshStandardMaterial({ color: new Color(0xd8cdb8), roughness: 0.82 });
    const leather = new MeshStandardMaterial({ color: new Color(0x533a2a), roughness: 0.75 });
    const carpet = new MeshStandardMaterial({ color: new Color(0x3a3f4a), roughness: 0.95 });
    this.materials = { skin, dark, trim, glass, cabinMat, leather, carpet };

    const body = [];
    const darkParts = [];
    const trimParts = [];
    const glassParts = [];

    // Fuselage: a tube of tapering segments.
    const segments = 12;
    let firstSeg = null;
    let lastSeg = null;
    for (let i = 0; i < segments; i++) {
      const t = i / (segments - 1);
      const z = -SPEC.length / 2 + t * SPEC.length;
      // Taper at both ends: pointed nose, upswept tail.
      const nose = clamp((t - 0.0) / 0.16, 0, 1);
      const tail = clamp((1.0 - t) / 0.22, 0, 1);
      const radius = FUSELAGE_RADIUS * Math.min(Math.pow(nose, 0.55), Math.pow(tail, 0.7));
      if (radius < 0.05) continue;
      // Open-ended, and it matters: `CylinderGeometry` caps its ends by
      // default, so twelve capped segments put eleven solid disks across the
      // inside of the fuselage. That went unnoticed for as long as the cabin
      // sat above the crown, because the camera was then outside the tube
      // looking in. The moment the cabin was moved inside where it belongs,
      // standing in it meant looking straight at a disk — a blank wall a metre
      // from your face, with the cabin behind it.
      const seg = new CylinderGeometry(radius, radius, SPEC.length / segments + 0.1, 12, 1, true);
      seg.rotateX(Math.PI / 2);
      const segY = FUSELAGE_AXIS_Y + (1 - tail) * 0.9;
      seg.translate(0, segY, z);
      body.push(seg);
      // Remember the two extreme segments so the tube can be closed at its
      // ends only. Capping there keeps daylight out of the cabin without
      // reintroducing the internal disks.
      if (!firstSeg) firstSeg = { radius, y: segY, z };
      lastSeg = { radius, y: segY, z };
    }

    // Close the nose and tail. A disk at each end, facing outward, so the
    // fuselage reads as solid from outside while staying hollow inside.
    const halfSeg = SPEC.length / segments / 2 + 0.05;
    if (firstSeg) {
      const cap = new CircleGeometry(firstSeg.radius, 12);
      cap.rotateY(Math.PI);
      cap.translate(0, firstSeg.y, firstSeg.z - halfSeg);
      body.push(cap);
    }
    if (lastSeg) {
      const cap = new CircleGeometry(lastSeg.radius, 12);
      cap.translate(0, lastSeg.y, lastSeg.z + halfSeg);
      body.push(cap);
    }

    // Wings: swept, with a slight dihedral.
    for (const side of [-1, 1]) {
      const wing = this._box(SPEC.wingspan / 2, 0.28, 4.2, side * SPEC.wingspan / 4, 1.05, 2.2);
      wing.rotateZ(side * -0.045);
      body.push(wing);
      // Winglet.
      const winglet = this._box(0.16, 1.5, 1.6, side * (SPEC.wingspan / 2 - 0.1), 1.7, 3.2);
      body.push(winglet);
      // Engine nacelle on the rear fuselage.
      const nacelle = new CylinderGeometry(0.82, 0.72, 3.9, 12);
      nacelle.rotateX(Math.PI / 2);
      nacelle.translate(side * 2.2, 2.35, 7.4);
      body.push(nacelle);
      const intake = new CylinderGeometry(0.84, 0.84, 0.28, 12);
      intake.rotateX(Math.PI / 2);
      intake.translate(side * 2.2, 2.35, 5.5);
      darkParts.push(intake);
    }

    // Tail: a T-tail with a swept fin.
    body.push(this._box(0.34, 4.4, 3.0, 0, 4.2, 11.5));
    body.push(this._box(9.6, 0.24, 2.2, 0, 6.3, 12.2));

    // Cockpit glazing and cabin windows.
    glassParts.push(this._box(1.8, 0.62, 0.16, 0, 2.05, -12.1));
    for (const side of [-1, 1]) {
      glassParts.push(this._box(0.14, 0.6, 1.9, side * 1.25, 2.05, -11.2));
      for (let i = 0; i < 7; i++) {
        glassParts.push(this._box(0.12, 0.44, 0.52, side * 1.79, 2.05, -7.4 + i * 1.9));
      }
    }

    // Cheatline.
    for (const side of [-1, 1]) {
      trimParts.push(this._box(0.1, 0.12, SPEC.length - 8, side * 1.84, 1.55, 0.5));
    }

    this._addMerged(body, skin, true);
    this._addMerged(darkParts, dark, true);
    this._addMerged(trimParts, trim, false);
    this._addMerged(glassParts, glass, false);

    this._buildGear();
    this._buildLights();
  }

  _buildGear() {
    // Landing gear, kept as separate groups so they can retract.
    this.gearGroups = [];
    const dark = this.materials.dark;

    const makeLeg = (x, z, length) => {
      const group = new Group();
      const strut = new CylinderGeometry(0.11, 0.13, length, 8);
      strut.translate(0, -length / 2, 0);
      const strutMesh = new Mesh(strut, dark);
      group.add(strutMesh);
      for (const side of [-0.28, 0.28]) {
        const wheel = new CylinderGeometry(0.42, 0.42, 0.24, 12);
        wheel.rotateZ(Math.PI / 2);
        wheel.translate(side, -length, 0);
        group.add(new Mesh(wheel, dark));
      }
      group.position.set(x, 1.05, z);
      this.root.add(group);
      this.gearGroups.push({ group, restY: 1.05 });
      return group;
    };

    makeLeg(0, -10.2, 1.55);
    makeLeg(-2.6, 2.6, 1.55);
    makeLeg(2.6, 2.6, 1.55);
  }

  _buildLights() {
    this.beaconMaterial = new MeshStandardMaterial({
      color: new Color(0x300000),
      emissive: new Color(0x000000),
      roughness: 0.4,
    });
    this.navMaterial = new MeshStandardMaterial({
      color: new Color(0x102030),
      emissive: new Color(0x000000),
      roughness: 0.4,
    });
    for (const side of [-1, 1]) {
      const lamp = new Mesh(new SphereGeometry(0.13, 8, 6), this.navMaterial);
      lamp.position.set(side * (SPEC.wingspan / 2 - 0.1), 1.75, 3.6);
      this.root.add(lamp);
    }
    // Anti-collision beacon, on the belly.
    //
    // The obvious place is the crown, and that is where this used to be — but
    // the fuselage crown sits at y=3.0 and the cabin ceiling at y=3.62, so a
    // beacon on top of the aircraft is actually *inside* the cabin, at head
    // height in the middle of the aisle. It rendered as a black ball hanging
    // in front of anyone walking the cabin. The underside carries a real
    // beacon too, and down there it is clear of the interior entirely.
    const beacon = new Mesh(new SphereGeometry(0.14, 8, 6), this.beaconMaterial);
    beacon.position.set(0, FUSELAGE_AXIS_Y - FUSELAGE_RADIUS + 0.06, 2.0);
    this.root.add(beacon);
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

  // ---------------------------------------------------------------- interior

  /**
   * The walkable cabin: flight deck, lounge, and a rear galley with the
   * service door the skydiving sequence uses.
   *
   * Furniture is kept clear of a central aisle, so the player can walk the
   * full length of the aircraft in a straight line — the same rule the train
   * carriages follow, and for the same reason.
   */
  _buildInterior() {
    const c = this.interior;
    const cabin = [];
    const leather = [];
    const carpet = [];
    const trim = [];

    const noseZ = -12.6;
    const tailZ = 9.6;

    // Floor, ceiling and side walls of the cabin tube.
    c.addFloor(0, -1.5, CABIN_HALF_W * 2, 22.6, FLOOR_Y, 0.4, 'cabin');
    carpet.push(this._box(CABIN_HALF_W * 2 - 0.1, 0.03, 22.4, 0, FLOOR_Y + 0.02, -1.5));
    for (const side of [-1, 1]) {
      c.addWall(side * (CABIN_HALF_W + 0.12), -1.5, 0.24, 22.6, FLOOR_Y, 2.0, 'panel');
      cabin.push(this._box(0.12, 1.95, 22.4, side * (CABIN_HALF_W + 0.06), FLOOR_Y + 0.98, -1.5));
    }
    c.addBox({ x: 0, y: FLOOR_Y + 2.15, z: -1.5, sx: CABIN_HALF_W * 2.4, sy: 0.3, sz: 22.6, kind: 'ceiling' });
    cabin.push(this._box(CABIN_HALF_W * 2, 0.1, 22.4, 0, FLOOR_Y + 2.0, -1.5));

    // Bulkheads sealing the ends, so the player cannot walk out of the nose.
    c.addBox({ x: 0, y: FLOOR_Y + 1.0, z: noseZ - 0.4, sx: 3.0, sy: 2.0, sz: 0.3, kind: 'panel' });
    c.addBox({ x: 0, y: FLOOR_Y + 1.0, z: tailZ + 0.4, sx: 3.0, sy: 2.0, sz: 0.3, kind: 'panel' });

    // --- flight deck: two seats and a glareshield, both outboard ----------
    for (const side of [-1, 1]) {
      const x = side * 0.62;
      leather.push(this._box(0.6, 0.12, 0.6, x, FLOOR_Y + 0.42, -11.2));
      leather.push(this._box(0.6, 0.75, 0.14, x, FLOOR_Y + 0.85, -10.85));
      c.addBox({ x, y: FLOOR_Y + 0.35, z: -11.05, sx: 0.6, sy: 0.7, sz: 0.9, kind: 'seat' });
    }
    // Glareshield and centre pedestal, kept low enough to step over.
    cabin.push(this._box(2.3, 0.42, 0.5, 0, FLOOR_Y + 0.95, -12.15));
    c.addBox({ x: 0, y: FLOOR_Y + 0.95, z: -12.15, sx: 2.3, sy: 0.5, sz: 0.5, kind: 'panel' });
    this.panelMaterial = new MeshStandardMaterial({
      color: new Color(0x0d1116),
      emissive: new Color(0x000000),
      roughness: 0.45,
    });
    this.panelMesh = new Mesh(this._box(2.0, 0.3, 0.06, 0, FLOOR_Y + 0.98, -12.4), this.panelMaterial);
    this.root.add(this.panelMesh);

    // Cockpit door, a low sill the player steps over.
    for (const side of [-1, 1]) {
      cabin.push(this._box(0.42, 1.95, 0.12, side * 0.94, FLOOR_Y + 0.98, -9.6));
      c.addBox({ x: side * 0.94, y: FLOOR_Y + 0.98, z: -9.6, sx: 0.42, sy: 1.95, sz: 0.14, kind: 'panel' });
    }

    // --- forward lounge: four club chairs, two per side --------------------
    for (let i = 0; i < 2; i++) {
      const z = -7.6 + i * 3.1;
      for (const side of [-1, 1]) {
        const x = side * 0.78;
        for (const facing of [-1, 1]) {
          const sz = z + facing * 0.72;
          leather.push(this._box(0.72, 0.42, 0.72, x, FLOOR_Y + 0.32, sz));
          leather.push(this._box(0.72, 0.68, 0.15, x, FLOOR_Y + 0.82, sz + facing * 0.3));
          c.addBox({ x, y: FLOOR_Y + 0.42, z: sz, sx: 0.74, sy: 0.9, sz: 0.8, kind: 'seat' });
        }
        // Side table between the facing pairs.
        cabin.push(this._box(0.66, 0.07, 0.9, x, FLOOR_Y + 0.56, z));
        c.addBox({ x, y: FLOOR_Y + 0.4, z, sx: 0.66, sy: 0.75, sz: 0.9, kind: 'table' });
      }
    }

    // --- mid cabin: a divan to port, a conference table to starboard ------
    leather.push(this._box(0.8, 0.42, 3.0, -0.8, FLOOR_Y + 0.32, 0.4));
    leather.push(this._box(0.22, 0.62, 3.0, -1.12, FLOOR_Y + 0.82, 0.4));
    c.addBox({ x: -0.84, y: FLOOR_Y + 0.45, z: 0.4, sx: 0.82, sy: 0.9, sz: 3.0, kind: 'divan' });

    cabin.push(this._box(0.8, 0.08, 2.0, 0.82, FLOOR_Y + 0.66, 0.4));
    c.addBox({ x: 0.84, y: FLOOR_Y + 0.45, z: 0.4, sx: 0.82, sy: 0.9, sz: 2.0, kind: 'table' });
    for (const dz of [-0.7, 0.7]) {
      leather.push(this._box(0.66, 0.4, 0.66, 0.82, FLOOR_Y + 0.3, 2.4 + dz * 0.2));
    }

    // --- rear galley and service vestibule --------------------------------
    cabin.push(this._box(0.8, 1.7, 1.9, -0.8, FLOOR_Y + 0.95, 5.4));
    c.addBox({ x: -0.82, y: FLOOR_Y + 0.95, z: 5.4, sx: 0.84, sy: 1.9, sz: 1.9, kind: 'galley' });
    cabin.push(this._box(0.8, 1.7, 1.2, 0.8, FLOOR_Y + 0.95, 5.8));
    c.addBox({ x: 0.82, y: FLOOR_Y + 0.95, z: 5.8, sx: 0.84, sy: 1.9, sz: 1.2, kind: 'galley' });
    trim.push(this._box(0.86, 0.05, 1.9, -0.8, FLOOR_Y + 1.82, 5.4));

    // The service door in the rear vestibule. Its collision is removed while
    // it is open, which is what lets the player step out into the airflow.
    this.doorBox = c.addBox({
      x: -CABIN_HALF_W - 0.05,
      y: FLOOR_Y + 0.95,
      z: 7.8,
      sx: 0.3,
      sy: 1.9,
      sz: 1.5,
      kind: 'door',
    });
    this.doorMesh = new Mesh(this._box(0.14, 1.85, 1.45, -CABIN_HALF_W - 0.05, FLOOR_Y + 0.95, 7.8), this.materials.dark);
    this.root.add(this.doorMesh);

    c.addBounds({ x: 0, y: FLOOR_Y + 1.1, z: -1.5, sx: CABIN_HALF_W * 2 + 0.5, sy: 2.6, sz: 23.4 });

    // Cabin lighting. A fuselage has no windows worth the name from the
    // inside, so without its own lamps the cabin is unreadably dark — which
    // rather defeats the point of being able to walk around in it.
    this.interiorLights = new Group();
    this.root.add(this.interiorLights);
    for (const z of [-10.5, -5.5, 0.5, 6.0]) {
      // Dimmer than the carriage lamps despite doing the same job. A cabin is
      // barely 2.4 m across, so its pale side panels sit about a metre from the
      // bulb rather than the two-plus of a railway car; at the carriage's
      // intensity the inverse-square falloff has not had room to do anything
      // and the whole interior clips to white.
      const light = new PointLight(0xffe6c0, 11, 10, 1.5);
      light.position.set(0, FLOOR_Y + 1.85, z);
      this.interiorLights.add(light);
      // A matching emissive strip so the source is visible.
      trim.push(this._box(0.5, 0.06, 0.5, 0, FLOOR_Y + 1.97, z));
    }

    this._addMerged(cabin, this.materials.cabinMat, false);
    this._addMerged(leather, this.materials.leather, false);
    this._addMerged(carpet, this.materials.carpet, false);
    this._addMerged(trim, this.materials.trim, false);
  }

  _defineSeats() {
    this.addSeat({
      id: 'pilot',
      label: 'Pilot',
      role: 'pilot',
      x: -0.62,
      y: FLOOR_Y + 0.48,
      z: -11.2,
      yaw: 0,
      eyeHeight: 0.78,
      stand: { x: 0, y: FLOOR_Y, z: -9.0 },
    });
    this.addSeat({
      id: 'copilot',
      label: 'Co-pilot',
      role: 'passenger',
      x: 0.62,
      y: FLOOR_Y + 0.48,
      z: -11.2,
      yaw: 0,
      eyeHeight: 0.78,
      stand: { x: 0, y: FLOOR_Y, z: -9.0 },
    });
    this.addSeat({
      id: 'lounge',
      label: 'Club seat',
      role: 'passenger',
      x: -0.78,
      y: FLOOR_Y + 0.42,
      z: -6.88,
      yaw: Math.PI,
      eyeHeight: 0.8,
      stand: { x: 0, y: FLOOR_Y, z: -6.0 },
    });

    this.standPoints.push(new Vector3(0, FLOOR_Y, -8.0));

    this.addCameraView({ id: 'chase', label: 'Chase', offset: { x: 0, y: 4.0, z: 0 }, distance: 42 });
    this.addCameraView({ id: 'wing', label: 'Wing', offset: { x: 9.5, y: 3.2, z: 2.0 }, distance: 6, orbit: true });
    this.addCameraView({ id: 'tower', label: 'Wide', offset: { x: 0, y: 9, z: 0 }, distance: 90 });
  }

  _defineInteractions() {
    // Boarding: an airstair at the forward left door.
    this.addBoardingPoint({
      id: 'airstair',
      label: 'Board the Aurora',
      local: { x: -2.4, y: 0, z: -8.6 },
      radius: 5.0,
      priority: 2,
      available: (vehicle) => vehicle.onGround,
      action: (vehicle, player) => vehicle.boardPlayer(player),
    });

    this.addInteraction({
      id: 'take-controls',
      label: 'Sit in the pilot seat',
      local: { x: -0.62, y: FLOOR_Y, z: -10.4 },
      radius: 1.8,
      priority: 4,
      fromInside: true,
      available: (vehicle) => vehicle.operator === null,
      action: (vehicle, player) => vehicle.enter(player, 'pilot'),
    });

    this.addInteraction({
      id: 'leave-controls',
      label: (vehicle) => (vehicle.autopilot || vehicle.onGround ? 'Leave the flight deck' : 'Leave the controls'),
      local: { x: -0.62, y: FLOOR_Y, z: -11.2 },
      radius: 2.2,
      priority: 4,
      fromInside: true,
      available: (vehicle, player) => vehicle.operator === player,
      action: (vehicle, player) => {
        // Leaving the seat in flight without autopilot is allowed, but the
        // aircraft will simply keep doing whatever it was last told to.
        if (!vehicle.onGround && !vehicle.autopilot) {
          bus.emit('toast', { message: 'Engage autopilot before leaving the controls', tone: 'warn' });
          return;
        }
        vehicle.standUp(player);
      },
    });

    this.addInteraction({
      id: 'autopilot',
      label: (vehicle) => (vehicle.autopilot ? 'Disengage autopilot' : 'Engage autopilot'),
      key: 'P',
      inputAction: 'autopilot',
      local: { x: 0, y: FLOOR_Y, z: -11.6 },
      radius: 2.6,
      priority: 1,
      fromInside: true,
      available: (vehicle, player) => vehicle.operator === player && !vehicle.onGround,
      action: (vehicle) => vehicle.toggleAutopilot(),
    });

    this.addInteraction({
      id: 'service-door',
      label: (vehicle) => (vehicle.doorOpen ? 'Close the service door' : 'Open the service door'),
      local: { x: -0.6, y: FLOOR_Y, z: 7.8 },
      radius: 2.2,
      priority: 3,
      fromInside: true,
      action: (vehicle) => vehicle.toggleDoor(),
    });

    this.addInteraction({
      id: 'jump',
      label: 'Jump',
      local: { x: -1.0, y: FLOOR_Y, z: 7.8 },
      radius: 1.6,
      priority: 6,
      fromInside: true,
      available: (vehicle) => vehicle.doorOpen && !vehicle.onGround && vehicle.altitudeAGL() > 60,
      action: (vehicle, player, game) => vehicle.jumpOut(player, game),
    });

    this.addInteraction({
      id: 'disembark',
      label: 'Disembark',
      local: { x: -0.9, y: FLOOR_Y, z: -8.6 },
      radius: 2.6,
      priority: 2,
      fromInside: true,
      available: (vehicle) => vehicle.onGround,
      action: (vehicle, player, game) => vehicle.exit(player, game.world),
    });
  }

  // ------------------------------------------------------------------ state

  boardPlayer(player) {
    this.frame.sync();
    const spot = this.interior.findStandingSpot(
      { x: 0, z: -8.6 },
      { y: FLOOR_Y, radius: player.radius, height: player.height, stepHeight: 0.55 }
    ) || { x: 0, y: FLOOR_Y, z: -8.6 };
    player.enterFrameAt(
      this.frame,
      new Vector3(spot.x, spot.y + 0.05, spot.z),
      player.getWorldYaw() - this.frame.yaw
    );
  }

  toggleAutopilot() {
    this.autopilot = !this.autopilot;
    if (this.autopilot) {
      // Capture the current state as the target, so engaging it does not
      // cause a lurch — it holds what you had, then smooths onto it.
      this.apAltitude = clamp(this.root.position.y, 220, 4200);
      this.apHeading = this.root.rotation.y;
      this.state = VehicleState.AUTOPILOT;
      bus.emit('toast', { message: 'Autopilot engaged — you may leave the flight deck', tone: 'good' });
    } else {
      this.state = VehicleState.ACTIVE;
      bus.emit('toast', { message: 'Autopilot disengaged' });
    }
    bus.emit('jet:autopilot', { on: this.autopilot });
  }

  toggleDoor() {
    this.doorOpen = !this.doorOpen;
    // The door's collision box is what stops the player walking out; removing
    // it is exactly what "the door is open" means to the movement code.
    if (this.doorOpen) {
      const index = this.interior.boxes.indexOf(this.doorBox);
      if (index >= 0) this.interior.boxes.splice(index, 1);
      this.doorMesh.visible = false;
      bus.emit('toast', { message: 'Service door open', tone: 'warn' });
    } else {
      if (!this.interior.boxes.includes(this.doorBox)) this.interior.boxes.push(this.doorBox);
      this.doorMesh.visible = true;
      bus.emit('toast', { message: 'Service door closed' });
    }
  }

  /** Steps the player out of the open door and into freefall. */
  jumpOut(player, game) {
    if (!this.doorOpen) return;
    const worldPos = this.frame.localToWorld(new Vector3(-2.6, FLOOR_Y - 0.4, 7.8), new Vector3());
    const worldVel = this.velocity.clone().multiplyScalar(0.55);
    worldVel.y -= 2;

    player.detach();
    player.position.copy(worldPos);
    player.beginFreefall(worldVel);
    if (game && game.cameraRig) game.cameraRig.addShake(0.6);
    bus.emit('toast', { message: 'Clear of the aircraft — Q to deploy', tone: 'warn', });
  }

  // ---------------------------------------------------------------- control

  handleInput(input, dt) {
    // Throttle is held on a lever rather than being a momentary input.
    const up = input.isDown('throttleUp') ? 1 : 0;
    const down = input.isDown('throttleDown') ? 1 : 0;
    this.throttle = clamp(this.throttle + (up - down) * 0.55 * dt, 0, 1);

    this.pitchInput = input.axis('forward', 'back');
    this.rollInput = input.axis('rollRight', 'rollLeft');
    this.yawInput = input.axis('right', 'left');

    if (input.consumePress('gear')) this.toggleGear();
    if (input.consumePress('autopilot') && !this.onGround) this.toggleAutopilot();
    if (input.consumePress('lights')) this.lightsOn = !this.lightsOn;

    // Wheel braking on the ground.
    this.braking = this.onGround && input.isDown('jump');
  }

  toggleGear() {
    if (this.onGround && this.gearDown) {
      bus.emit('toast', { message: 'Gear locked down — weight on wheels', tone: 'warn' });
      return;
    }
    this.gearDown = !this.gearDown;
    bus.emit('toast', { message: this.gearDown ? 'Gear down' : 'Gear up' });
  }

  controlHints() {
    return [
      ['R / Shift', 'Throttle up'],
      ['F', 'Throttle down'],
      ['W S', 'Pitch'],
      ['Q E', 'Roll'],
      ['A D', 'Rudder'],
      ['G', 'Landing gear'],
      ['P', 'Autopilot'],
      ['Space', 'Wheel brakes'],
      ['R', 'Recover aircraft'],
    ];
  }

  readouts() {
    const agl = this.altitudeAGL();
    return [
      { key: 'ias', label: 'Airspeed', value: `${(this.airspeed * 1.94384).toFixed(0)} kt`, tone: this.stalled ? 'bad' : '' },
      { key: 'alt', label: 'Altitude', value: `${this.root.position.y.toFixed(0)} m` },
      { key: 'agl', label: 'Radar alt', value: `${agl.toFixed(0)} m`, tone: agl < 60 && !this.onGround ? 'warn' : '' },
      { key: 'thr', label: 'Throttle', value: `${Math.round(this.throttle * 100)}%` },
      {
        key: 'vs',
        label: 'Vertical',
        value: `${this.velocity.y >= 0 ? '+' : ''}${this.velocity.y.toFixed(1)} m/s`,
      },
      {
        key: 'gear',
        label: 'Gear',
        value: this.gearPosition > 0.95 ? 'DOWN' : this.gearPosition < 0.05 ? 'UP' : 'MOVING',
        tone: this.gearPosition > 0.95 ? 'good' : '',
      },
    ];
  }

  chips() {
    const chips = [];
    if (this.autopilot) chips.push({ id: 'ap', label: 'Autopilot', tone: 'good' });
    if (this.stalled) chips.push({ id: 'stall', label: 'STALL', tone: 'bad', pulse: true });
    if (this.doorOpen) chips.push({ id: 'door', label: 'Service door open', tone: 'warn', pulse: true });
    if (this.onGround) chips.push({ id: 'ground', label: 'On the ground' });
    return chips;
  }

  // ----------------------------------------------------------------- update

  update(dt, game) {
    const controlled = this.operator !== null;

    // Gear animates between up and down.
    this.gearPosition = damp(this.gearPosition, this.gearDown ? 1 : 0, 2.2, dt);
    for (const leg of this.gearGroups) {
      leg.group.visible = this.gearPosition > 0.02;
      leg.group.position.y = leg.restY + (1 - this.gearPosition) * 0.9;
      leg.group.scale.y = clamp(this.gearPosition, 0.05, 1);
    }

    this.root.rotation.order = 'YXZ';
    this._forward.set(0, 0, -1).applyEuler(this.root.rotation);
    this._up.set(0, 1, 0).applyEuler(this.root.rotation);
    this._right.set(1, 0, 0).applyEuler(this.root.rotation);

    this.airspeed = this.velocity.length();

    if (this.autopilot) this._flyAutopilot(dt);
    else if (controlled) this._applyControls(dt);
    else this._applyControls(dt, true);

    this._applyAerodynamics(dt);

    this.root.position.addScaledVector(this.velocity, dt);
    this._handleGround(dt, game);
    this.clampToWorld(7800);

    // Beacon and navigation lights.
    this._beaconPhase = (this._beaconPhase || 0) + dt * 2.4;
    const flash = this.enginesOn && Math.sin(this._beaconPhase) > 0.7;
    this.beaconMaterial.emissive.setHex(flash ? 0xff2020 : 0x000000);
    this.beaconMaterial.emissiveIntensity = flash ? 2.4 : 0;
    this.navMaterial.emissive.setHex(this.throttle > 0.02 ? 0x40a0ff : 0x000000);
    this.navMaterial.emissiveIntensity = this.throttle > 0.02 ? 1.4 : 0;
    this.panelMaterial.emissive.setHex(this.throttle > 0.02 || !this.onGround ? 0x1d3a2a : 0x000000);
    this.panelMaterial.emissiveIntensity = this.throttle > 0.02 || !this.onGround ? 1.3 : 0;

    this.enginesOn = this.throttle > 0.02;

    super.update(dt, game);
  }

  _applyControls(dt, idle = false) {
    const q = clamp(this.airspeed / 90, 0, 1.3); // control authority with speed
    const pitchIn = idle ? 0 : this.pitchInput;
    const rollIn = idle ? 0 : this.rollInput;
    const yawIn = idle ? 0 : this.yawInput;

    this.root.rotation.x += pitchIn * SPEC.maxPitchRate * q * dt;
    this.root.rotation.z += rollIn * SPEC.maxRollRate * q * dt;
    this.root.rotation.y += yawIn * SPEC.maxYawRate * q * dt;

    // Bank angle turns the aircraft: the horizontal component of lift.
    const bank = this.root.rotation.z;
    if (!this.onGround) {
      this.root.rotation.y -= Math.sin(bank) * 0.42 * clamp(this.airspeed / 120, 0, 1.4) * dt;
    }

    // Gentle self-levelling in roll so the aircraft is flyable on a keyboard.
    if (Math.abs(rollIn) < 0.01 && !this.onGround) {
      this.root.rotation.z = damp(this.root.rotation.z, 0, 0.55, dt);
    }
    this.root.rotation.x = clamp(this.root.rotation.x, -0.85, 0.85);
  }

  /**
   * Autopilot: holds altitude and heading, and manages the throttle.
   *
   * This is the feature that makes the cabin worth walking through, so it has
   * to be genuinely stable — it flies a smooth, level cruise for as long as
   * the player cares to wander about, and recaptures its target if disturbed.
   */
  _flyAutopilot(dt) {
    const altitudeError = this.apAltitude - this.root.position.y;
    // Command a vertical speed proportional to the error, then a pitch
    // attitude that achieves it. Cascading the two is what keeps it damped
    // rather than oscillating around the target height.
    const targetVs = clamp(altitudeError * 0.12, -9, 9);
    const vsError = targetVs - this.velocity.y;
    const targetPitch = clamp(vsError * 0.035, -0.16, 0.2);
    this.root.rotation.x = damp(this.root.rotation.x, targetPitch, 1.4, dt);

    let headingError = this.apHeading - this.root.rotation.y;
    while (headingError > Math.PI) headingError -= Math.PI * 2;
    while (headingError < -Math.PI) headingError += Math.PI * 2;
    const targetBank = clamp(headingError * 0.9, -0.42, 0.42);
    this.root.rotation.z = damp(this.root.rotation.z, targetBank, 1.2, dt);
    this.root.rotation.y -= Math.sin(this.root.rotation.z) * 0.42 * clamp(this.airspeed / 120, 0, 1.4) * dt;

    // Hold a cruise speed.
    const targetSpeed = 185;
    this.throttle = clamp(this.throttle + (targetSpeed - this.airspeed) * 0.004 * dt * 12, 0.15, 1);

    if (this.gearDown && this.root.position.y > 260) {
      this.gearDown = false;
    }
  }

  /** Thrust, lift, drag and gravity. */
  _applyAerodynamics(dt) {
    const thrust = SPEC.maxThrust * this.throttle;
    this.velocity.addScaledVector(this._forward, (thrust / SPEC.mass) * dt);

    // Angle of attack: the angle between where the nose points and where the
    // aircraft is actually going. This is what makes pulling back build lift
    // and, past the stall angle, lose it.
    if (this.airspeed > 1) {
      const flightPath = this.velocity.clone().normalize();
      const alpha = Math.asin(clamp(-flightPath.dot(this._up), -1, 1));
      this.angleOfAttack = alpha;
    } else {
      this.angleOfAttack = 0;
    }

    const alpha = this.angleOfAttack;
    this.stalled = Math.abs(alpha) > SPEC.stallAngle && this.airspeed > 20;

    // Lift falls away past the stall rather than continuing to grow.
    const effectiveAlpha = this.stalled
      ? Math.sign(alpha) * Math.max(0, SPEC.stallAngle * 2 - Math.abs(alpha))
      : alpha;
    const dynamicPressure = 0.5 * 1.225 * this.airspeed * this.airspeed;
    const cl = SPEC.liftSlope * effectiveAlpha + 0.18;
    const liftForce = (dynamicPressure * SPEC.wingArea * cl) / SPEC.mass;

    this._lift.copy(this._up).multiplyScalar(liftForce * dt);
    this.velocity.add(this._lift);

    // Drag: parasitic plus induced, and a penalty for the gear hanging out.
    const cd =
      SPEC.parasiticDrag + SPEC.inducedDrag * cl * cl + SPEC.gearDragPenalty * this.gearPosition;
    const dragForce = (dynamicPressure * SPEC.wingArea * cd) / SPEC.mass;
    if (this.airspeed > 0.01) {
      this.velocity.addScaledVector(this.velocity.clone().normalize(), -dragForce * dt);
    }

    this.velocity.y -= 9.81 * dt;
  }

  /**
   * Ground handling: rolling on the wheels, rotation at speed, and touchdown.
   *
   * The wheels stay glued to the runway until the wing is producing enough
   * lift, so the player has to build speed down the runway and rotate — which
   * is the whole ritual of a take-off, and it falls out of the lift equation
   * rather than being scripted.
   */
  _handleGround(dt, game) {
    const ground = Math.max(this.groundHeight(), WORLD.SEA_LEVEL);
    const wheelHeight = 1.55 * this.gearPosition + 0.35;
    const restY = ground + wheelHeight;

    if (this.root.position.y > restY + 0.15) {
      // Clear the flag on climb rate *or* on plain height. Requiring a
      // positive vertical speed alone left the aircraft flagged as on the
      // ground after any instantaneous reposition, which in turn refused to
      // let the autopilot engage at 1400 m.
      if (this.onGround && (this.velocity.y > 0.4 || this.root.position.y > restY + 1.5)) {
        this.onGround = false;
        bus.emit('jet:airborne', {});
        bus.emit('toast', { message: 'Airborne — G to raise the gear', tone: 'good' });
      }
      return;
    }

    const impact = -this.velocity.y;
    this.root.position.y = restY;

    if (!this.onGround) {
      this.onGround = true;
      this.autopilot = false;
      bus.emit('jet:touchdown', { impact });
      if (game && game.cameraRig) game.cameraRig.addShake(clamp(impact / 10, 0.15, 1.1));
      bus.emit('toast', {
        message: impact > 6 ? 'Heavy landing' : 'Touchdown',
        tone: impact > 6 ? 'warn' : 'good',
      });
    }

    if (this.velocity.y < 0) this.velocity.y = 0;

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    // Attitude on the wheels.
    //
    // Below rotation speed the aircraft sits level on its gear. Above it the
    // pilot's pitch input is left alone so the nose can actually be raised —
    // damping it to level regardless was why the aircraft would accelerate
    // past flying speed and simply keep rolling, with no way to unstick it.
    if (horizontalSpeed < SPEC.rotateSpeed * 0.55) {
      this.root.rotation.x = damp(this.root.rotation.x, 0.02, 4, dt);
    } else {
      this.root.rotation.x = clamp(this.root.rotation.x, -0.03, 0.3);
    }
    this.root.rotation.z = damp(this.root.rotation.z, 0, 6, dt);

    // Rolling resistance and wheel braking.
    //
    // These are absolute decelerations, not a fraction of speed per second.
    // Expressed proportionally, even a modest-looking coefficient capped the
    // ground roll at the speed where it balanced thrust — the aircraft would
    // accelerate to 22 knots and sit there, never reaching rotation speed.
    const decelRate = this.braking ? 4.5 : 0.28;
    if (horizontalSpeed > 0.01) {
      const drop = Math.min(horizontalSpeed, decelRate * dt);
      const scale = (horizontalSpeed - drop) / horizontalSpeed;
      this.velocity.x *= scale;
      this.velocity.z *= scale;
    }
    if (horizontalSpeed < 60 && this.operator) {
      this.root.rotation.y += this.yawInput * 0.5 * clamp(horizontalSpeed / 25, 0, 1) * dt;
    }

    // Keep the ground track aligned with the nose. The forward vector tilts up
    // as the nose is raised, so only its horizontal part is used — otherwise
    // rotating would quietly scrub off the speed needed to fly.
    const noseX = this._forward.x;
    const noseZ = this._forward.z;
    const noseLength = Math.hypot(noseX, noseZ);
    if (noseLength > 1e-4) {
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      this.velocity.x = (noseX / noseLength) * speed;
      this.velocity.z = (noseZ / noseLength) * speed;
    }
  }

  exitOffsets() {
    return [new Vector3(-3.6, -FLOOR_Y, -8.6), new Vector3(3.6, -FLOOR_Y, -8.6), new Vector3(0, -FLOOR_Y, -16)];
  }

  roofPoint() {
    return new Vector3(0, FLOOR_Y + 0.2, -8.0);
  }

  onReset() {
    this.velocity.set(0, 0, 0);
    this.throttle = 0;
    this.autopilot = false;
    this.gearDown = true;
    this.gearPosition = 1;
    this.onGround = true;
    this.stalled = false;
    if (this.doorOpen) this.toggleDoor();
    const ground = Math.max(this.groundHeight(this.homePosition.x, this.homePosition.z), 0);
    this.root.position.set(this.homePosition.x, ground + 1.9, this.homePosition.z);
    this.root.rotation.set(0, this.homeHeading, 0);
    this.state = VehicleState.PARKED;
  }
}
