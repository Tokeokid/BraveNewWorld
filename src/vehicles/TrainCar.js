import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Vehicle } from './Vehicle.js';

/**
 * A single carriage of the Continental Express.
 *
 * Each car is a `Vehicle` in its own right, which means each is its own
 * `MovingFrame`. That is what lets the consist articulate around curves — a
 * rigid 120 m train would visibly cut the corners of a 300 m radius bend —
 * while still giving the player a stable local space to walk in.
 *
 * Walking from one car to the next is a frame handoff, performed by `Train`
 * when the player crosses a car's end. It is seamless by construction:
 * `Player.attachTo` preserves world position, velocity and view direction, so
 * the only thing that changes is which local space the maths happens in.
 *
 * Cars are laid out along local Z: -Z is the direction of travel, so the rear
 * gangway is at +Z and the forward one at -Z.
 */

export const CAR_LENGTH = 21.4;
export const CAR_WIDTH = 3.05;
/**
 * Width of the gangway aperture between carriages.
 *
 * Wide enough that a car with a *side* corridor still lines up with it: at
 * 1.5 m the overlap between an off-centre aisle and the doorway left barely
 * 40 cm, which the player cannot pass through.
 */
export const GANGWAY_GAP = 2.0;

const FLOOR_Y = 1.15;
const CEILING_Y = FLOOR_Y + 2.32;
const HALF_L = CAR_LENGTH / 2;
const HALF_W = CAR_WIDTH / 2;

/** Shared materials — one set for the whole train, so it batches well. */
export function createTrainMaterials() {
  return {
    shell: new MeshStandardMaterial({ color: new Color(0x1b2a38), roughness: 0.42, metalness: 0.55 }),
    trim: new MeshStandardMaterial({ color: new Color(0xd4b483), roughness: 0.34, metalness: 0.8 }),
    roof: new MeshStandardMaterial({ color: new Color(0x2f3740), roughness: 0.8, metalness: 0.3 }),
    glass: new MeshStandardMaterial({
      color: new Color(0x9fc9dd),
      roughness: 0.06,
      metalness: 0.15,
      transparent: true,
      opacity: 0.34,
    }),
    bogie: new MeshStandardMaterial({ color: new Color(0x1a1d21), roughness: 0.85, metalness: 0.4 }),
    carpet: new MeshStandardMaterial({ color: new Color(0x5b262c), roughness: 0.95 }),
    panel: new MeshStandardMaterial({ color: new Color(0x5a4634), roughness: 0.68 }),
    upholstery: new MeshStandardMaterial({ color: new Color(0x2f4a53), roughness: 0.9 }),
    linen: new MeshStandardMaterial({ color: new Color(0xe8e2d4), roughness: 0.86 }),
    brass: new MeshStandardMaterial({ color: new Color(0xc9a24a), roughness: 0.28, metalness: 0.9 }),
    lamp: new MeshStandardMaterial({
      color: new Color(0xfff0cf),
      emissive: new Color(0xffe6b0),
      emissiveIntensity: 1.4,
      roughness: 0.4,
    }),
  };
}

export class TrainCar extends Vehicle {
  /**
   * @param {object} opts `{ id, world, materials, layout, index }`
   *   `layout` selects the interior: locomotive, lounge, dining, sleeper,
   *   suite, bar, service or observation.
   */
  constructor(opts) {
    super({ ...opts, type: 'traincar', name: opts.name || 'Carriage' });
    this.layout = opts.layout || 'lounge';
    this.index = opts.index ?? 0;
    this.materials = opts.materials;
    this.halfLength = HALF_L;

    /** Interior geometry is hidden when nobody is aboard and far away. */
    this.interiorGroup = new Group();
    this.exteriorGroup = new Group();
    this.root.add(this.exteriorGroup, this.interiorGroup);

    this._buildExterior();
    this._buildInteriorShell();
    this._buildLayout();
    this._defineBoarding();

    this.interiorVisible = true;
    this.setInteriorVisible(false);
  }

  // -------------------------------------------------------------- exterior

  _buildExterior() {
    const m = this.materials;
    const shell = [];
    const trim = [];
    const glass = [];
    const roof = [];

    // Body sides, floor pan and ends. The ends stop short of the full width
    // so the gangway reads as an opening rather than a sealed bulkhead.
    shell.push(this._box(CAR_WIDTH, 0.34, CAR_LENGTH, 0, FLOOR_Y - 0.17, 0));

    // Side walls are built as a waist band, a cantrail band and pillars
    // between the window openings, rather than one solid slab.
    //
    // A continuous wall buries the glazing inside itself, so from a seat the
    // carriage has no windows at all — which rather undermines a train whose
    // whole appeal is watching the world go past.
    const paneLength = 1.95;
    const paneSpacing = (CAR_LENGTH - 4.8) / 6;
    const windowBottom = FLOOR_Y + 0.9;
    const windowTop = FLOOR_Y + 2.08;
    for (const side of [-1, 1]) {
      const x = side * (HALF_W - 0.065);
      // Below and above the glazing.
      shell.push(this._box(0.13, windowBottom - FLOOR_Y, CAR_LENGTH, x, (FLOOR_Y + windowBottom) / 2, 0));
      shell.push(this._box(0.13, FLOOR_Y + 2.5 - windowTop, CAR_LENGTH, x, (windowTop + FLOOR_Y + 2.5) / 2, 0));
      // Pillars between the panes, and at each end of the run.
      const paneHeight = windowTop - windowBottom;
      for (let i = 0; i <= 7; i++) {
        const z = -HALF_L + 2.4 + (i - 0.5) * paneSpacing;
        const width = i === 0 || i === 7 ? paneSpacing - paneLength + 2.0 : paneSpacing - paneLength;
        const centre = i === 0 ? z - 0.9 : i === 7 ? z + 0.9 : z;
        shell.push(this._box(0.13, paneHeight, Math.max(width, 0.3), x, (windowBottom + windowTop) / 2, centre));
      }
    }
    for (const end of [-1, 1]) {
      // Two panels leaving a gangway aperture in the middle.
      const panelWidth = (CAR_WIDTH - GANGWAY_GAP) / 2;
      for (const side of [-1, 1]) {
        shell.push(
          this._box(
            panelWidth,
            2.5,
            0.16,
            side * (GANGWAY_GAP / 2 + panelWidth / 2),
            FLOOR_Y + 1.25,
            end * (HALF_L - 0.08)
          )
        );
      }
      // Lintel above the gangway.
      shell.push(this._box(GANGWAY_GAP, 0.5, 0.16, 0, FLOOR_Y + 2.25, end * (HALF_L - 0.08)));
    }

    // Roof: a shallow arch approximated by three offset slabs.
    roof.push(this._box(CAR_WIDTH - 0.1, 0.14, CAR_LENGTH, 0, CEILING_Y + 0.12, 0));
    roof.push(this._box(CAR_WIDTH - 0.75, 0.16, CAR_LENGTH - 0.2, 0, CEILING_Y + 0.24, 0));
    roof.push(this._box(CAR_WIDTH - 1.5, 0.14, CAR_LENGTH - 0.5, 0, CEILING_Y + 0.35, 0));

    // Window band: a run of panes down each side.
    const paneCount = 7;
    for (let i = 0; i < paneCount; i++) {
      const z = -HALF_L + 2.4 + i * ((CAR_LENGTH - 4.8) / (paneCount - 1));
      for (const side of [-1, 1]) {
        glass.push(this._box(0.1, 1.15, 1.95, side * (HALF_W - 0.06), FLOOR_Y + 1.5, z));
        trim.push(this._box(0.13, 0.07, 2.12, side * (HALF_W - 0.05), FLOOR_Y + 2.11, z));
        trim.push(this._box(0.13, 0.07, 2.12, side * (HALF_W - 0.05), FLOOR_Y + 0.9, z));
      }
    }

    // Waist and roof-edge mouldings.
    for (const side of [-1, 1]) {
      trim.push(this._box(0.09, 0.1, CAR_LENGTH, side * (HALF_W + 0.02), FLOOR_Y + 0.62, 0));
      trim.push(this._box(0.09, 0.09, CAR_LENGTH, side * (HALF_W + 0.02), CEILING_Y + 0.05, 0));
    }

    // Bogies and wheels.
    const bogieParts = [];
    for (const end of [-1, 1]) {
      const bz = end * (HALF_L - 3.6);
      bogieParts.push(this._box(2.1, 0.5, 3.3, 0, 0.72, bz));
      for (const side of [-1, 1]) {
        for (const off of [-1.05, 1.05]) {
          const wheel = new CylinderGeometry(0.46, 0.46, 0.11, 14);
          wheel.rotateZ(Math.PI / 2);
          wheel.translate(side * 0.78, 0.46, bz + off);
          bogieParts.push(wheel);
        }
      }
      // Coupler and gangway bellows.
      bogieParts.push(this._box(0.5, 0.34, 0.7, 0, 0.95, end * (HALF_L + 0.3)));
    }

    this._addMerged(this.exteriorGroup, shell, m.shell, true);
    this._addMerged(this.exteriorGroup, trim, m.trim, true);
    this._addMerged(this.exteriorGroup, glass, m.glass, false);
    this._addMerged(this.exteriorGroup, roof, m.roof, true);
    this._addMerged(this.exteriorGroup, bogieParts, m.bogie, true);
  }

  _box(sx, sy, sz, x, y, z) {
    const geo = new BoxGeometry(sx, sy, sz);
    geo.translate(x, y, z);
    return geo;
  }

  _addMerged(parent, parts, material, castShadow) {
    if (!parts.length) return null;
    const merged = mergeGeometries(parts, false);
    if (!merged) return null;
    const mesh = new Mesh(merged, material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    for (const p of parts) p.dispose();
    return mesh;
  }

  // --------------------------------------------------------- interior shell

  /**
   * The collision shell every layout shares: floor, side walls, ceiling and
   * end bulkheads with a gangway aperture.
   *
   * The floor deliberately overruns the car's ends. Between two carriages
   * there has to be ground under the player at every instant of the handoff,
   * and overlapping floors are far more robust than trying to time the frame
   * switch to the exact moment their edges align.
   */
  _buildInteriorShell() {
    const c = this.interior;

    c.addFloor(0, 0, CAR_WIDTH - 0.2, CAR_LENGTH + 2.6, FLOOR_Y, 0.4, 'carpet');
    for (const side of [-1, 1]) {
      c.addWall(side * (HALF_W - 0.1), 0, 0.2, CAR_LENGTH, FLOOR_Y, 2.5, 'panel');
    }
    // Ceiling.
    c.addBox({ x: 0, y: CEILING_Y + 0.2, z: 0, sx: CAR_WIDTH, sy: 0.4, sz: CAR_LENGTH, kind: 'ceiling' });

    // End bulkheads with a doorway in the middle.
    for (const end of [-1, 1]) {
      const panelWidth = (CAR_WIDTH - GANGWAY_GAP) / 2;
      for (const side of [-1, 1]) {
        c.addBox({
          x: side * (GANGWAY_GAP / 2 + panelWidth / 2),
          y: FLOOR_Y + 1.25,
          z: end * (HALF_L - 0.08),
          sx: panelWidth,
          sy: 2.5,
          sz: 0.24,
          kind: 'panel',
        });
      }
    }

    // Confinement volume: generous enough to include the gangways.
    c.addBounds({ x: 0, y: FLOOR_Y + 1.4, z: 0, sx: CAR_WIDTH + 0.2, sy: 3.4, sz: CAR_LENGTH + 3.2 });

    // Interior lighting.
    //
    // Three.js uses physical units for light intensity, where a point light
    // bright enough to fill a room is in the tens, not single digits. At the
    // handful of candela that looks reasonable in older examples a carriage
    // renders essentially black, which is exactly what it did. Four lamps down
    // the car at a realistic intensity give an even, warm interior.
    this.lights = [];
    for (const z of [-HALF_L * 0.6, 0, HALF_L * 0.6]) {
      const light = new PointLight(0xffdfae, 0, 16, 1.5);
      light.position.set(0, CEILING_Y - 0.3, z);
      this.interiorGroup.add(light);
      this.lights.push(light);
    }
  }

  /** Adds a solid piece of furniture: geometry plus matching collision. */
  _furniture(parts, material, x, y, z, sx, sy, sz, { solid = true, kind = 'furniture' } = {}) {
    parts.push(this._box(sx, sy, sz, x, y, z));
    if (solid) {
      this.interior.addBox({ x, y, z, sx, sy, sz, kind });
    }
  }

  // ---------------------------------------------------------------- layouts

  _buildLayout() {
    const m = this.materials;
    const carpet = [];
    const panel = [];
    const uph = [];
    const linen = [];
    const brass = [];
    const lamps = [];

    // Carpet runner and dado panelling, common to every car.
    carpet.push(this._box(CAR_WIDTH - 0.3, 0.03, CAR_LENGTH - 0.4, 0, FLOOR_Y + 0.02, 0));
    for (const side of [-1, 1]) {
      panel.push(this._box(0.07, 0.85, CAR_LENGTH - 0.4, side * (HALF_W - 0.16), FLOOR_Y + 0.42, 0));
    }
    // Ceiling lamps.
    for (const z of [-HALF_L * 0.45, HALF_L * 0.45]) {
      lamps.push(this._box(0.5, 0.09, 0.5, 0, CEILING_Y - 0.14, z));
    }

    switch (this.layout) {
      case 'locomotive':
        this._layoutLocomotive(panel, uph, brass);
        break;
      case 'dining':
        this._layoutDining(panel, uph, linen, brass);
        break;
      case 'sleeper':
        this._layoutSleeper(panel, uph, linen);
        break;
      case 'suite':
        this._layoutSuite(panel, uph, linen, brass);
        break;
      case 'bar':
        this._layoutBar(panel, uph, brass);
        break;
      case 'seating':
        this._layoutSeating(panel, uph);
        break;
      case 'observation':
        this._layoutObservation(panel, uph, brass);
        break;
      default:
        this._layoutLounge(panel, uph, brass);
        break;
    }

    this._addMerged(this.interiorGroup, carpet, m.carpet, false);
    this._addMerged(this.interiorGroup, panel, m.panel, false);
    this._addMerged(this.interiorGroup, uph, m.upholstery, false);
    this._addMerged(this.interiorGroup, linen, m.linen, false);
    this._addMerged(this.interiorGroup, brass, m.brass, false);
    this._addMerged(this.interiorGroup, lamps, m.lamp, false);
  }

  /**
   * Every layout obeys one rule: no solid furniture within `AISLE_HALF` of
   * the centreline, so a continuous straight aisle runs the length of every
   * carriage and lines up with the gangway between them.
   *
   * This is stricter than "the car is walkable". A flood fill will find a
   * route that jinks around an obstacle, but the player holds W and walks in
   * a straight line; anything in the way simply stops them, which reads as
   * broken controls. The rule costs a little realism — the berths are single
   * rather than double — and buys an interior that can actually be walked.
   */

  /** Driver's compartment: console and chair to port, aisle to starboard. */
  _layoutLocomotive(panel, uph, brass) {
    const portX = -0.89;
    this._furniture(panel, null, portX, FLOOR_Y + 0.55, -HALF_L + 1.5, 0.86, 1.1, 0.7);
    brass.push(this._box(0.8, 0.06, 0.4, portX, FLOOR_Y + 1.12, -HALF_L + 1.4));
    for (const dx of [-0.24, 0.24]) {
      brass.push(this._box(0.07, 0.42, 0.07, portX + dx, FLOOR_Y + 1.32, -HALF_L + 1.35));
    }
    this._furniture(uph, null, portX, FLOOR_Y + 0.28, -HALF_L + 2.9, 0.6, 0.56, 0.6);
    uph.push(this._box(0.6, 0.7, 0.14, portX, FLOOR_Y + 0.85, -HALF_L + 3.2));

    this.addSeat({
      id: 'driver',
      label: "Driver's seat",
      role: 'pilot',
      x: portX,
      y: FLOOR_Y + 0.56,
      z: -HALF_L + 2.9,
      yaw: 0,
      eyeHeight: 0.72,
      stand: { x: 0, y: FLOOR_Y, z: -HALF_L + 4.8 },
    });

    // Cab partition, port side only.
    this._furniture(panel, null, portX, FLOOR_Y + 1.25, -HALF_L + 4.2, 0.86, 2.5, 0.14);

    // Machinery bay: cabinets down both sides, aisle between them.
    for (let i = 0; i < 3; i++) {
      const z = -HALF_L + 7.4 + i * 4.2;
      this._furniture(panel, null, portX, FLOOR_Y + 0.7, z, 0.86, 1.4, 2.6);
      this._furniture(panel, null, -portX, FLOOR_Y + 0.7, z, 0.86, 1.4, 2.6);
    }
  }

  /** Observation lounge: armchairs facing outward, low tables between them. */
  _layoutLounge(panel, uph, brass) {
    for (let i = 0; i < 4; i++) {
      const z = -HALF_L + 3.4 + i * 4.4;
      for (const side of [-1, 1]) {
        const x = side * 0.89;
        this._furniture(uph, null, x, FLOOR_Y + 0.24, z, 0.78, 0.48, 0.78);
        uph.push(this._box(0.78, 0.68, 0.16, x, FLOOR_Y + 0.8, z - 0.34));
        this._furniture(panel, null, x, FLOOR_Y + 0.36, z + 1.5, 0.7, 0.08, 0.7);
        brass.push(this._box(0.09, 0.36, 0.09, x, FLOOR_Y + 0.18, z + 1.5));
        brass.push(this._box(0.11, 0.24, 0.11, x, FLOOR_Y + 0.52, z + 1.5));
      }
    }
  }

  /** Dining car: tables for two down each side, aisle up the middle. */
  _layoutDining(panel, uph, linen, brass) {
    for (let i = 0; i < 4; i++) {
      const z = -HALF_L + 3.6 + i * 4.5;
      for (const side of [-1, 1]) {
        const x = side * 0.89;
        this._furniture(panel, null, x, FLOOR_Y + 0.36, z, 0.85, 0.07, 1.4);
        linen.push(this._box(0.9, 0.02, 1.48, x, FLOOR_Y + 0.41, z));
        brass.push(this._box(0.08, 0.34, 0.08, x, FLOOR_Y + 0.19, z));
        brass.push(this._box(0.1, 0.2, 0.1, x, FLOOR_Y + 0.52, z));
        for (const dz of [-1.15, 1.15]) {
          this._furniture(uph, null, x, FLOOR_Y + 0.22, z + dz, 0.7, 0.44, 0.5);
          uph.push(this._box(0.7, 0.66, 0.13, x, FLOOR_Y + 0.75, z + dz + Math.sign(dz) * 0.2));
        }
      }
    }
    // Service counter at one end, to port.
    this._furniture(panel, null, -0.89, FLOOR_Y + 0.5, HALF_L - 2.2, 0.86, 1.0, 0.7);
    brass.push(this._box(0.94, 0.06, 0.78, -0.89, FLOOR_Y + 1.03, HALF_L - 2.2));
  }

  /** Sleeping car: single berths in compartments off a central aisle. */
  _layoutSleeper(panel, uph, linen) {
    for (let i = 0; i < 4; i++) {
      const z = -HALF_L + 3.4 + i * 4.4;
      for (const side of [-1, 1]) {
        const x = side * 0.89;
        // Lower berth, upper berth and a compartment partition.
        this._furniture(linen, null, x, FLOOR_Y + 0.3, z, 0.85, 0.42, 1.95);
        linen.push(this._box(0.5, 0.16, 0.6, x, FLOOR_Y + 0.58, z - 0.6));
        this._furniture(panel, null, x, FLOOR_Y + 1.55, z, 0.85, 0.12, 1.95);
        linen.push(this._box(0.8, 0.26, 1.88, x, FLOOR_Y + 1.76, z));
        this._furniture(panel, null, x, FLOOR_Y + 1.25, z + 2.15, 0.85, 2.5, 0.12);
        uph.push(this._box(0.06, 1.2, 0.06, x + side * -0.38, FLOOR_Y + 0.9, z + 1.0));
      }
    }
  }

  /** The luxury suite: sitting room, berth and writing desk, all to port. */
  _layoutSuite(panel, uph, linen, brass) {
    const portX = -0.89;
    const starboardX = 0.89;

    // Berth at the forward end.
    this._furniture(linen, null, portX, FLOOR_Y + 0.32, -HALF_L + 3.8, 0.85, 0.55, 2.15);
    linen.push(this._box(0.9, 0.22, 0.6, portX, FLOOR_Y + 0.68, -HALF_L + 2.9));
    this._furniture(panel, null, portX, FLOOR_Y + 1.15, -HALF_L + 2.5, 0.86, 1.5, 0.14);
    brass.push(this._box(0.09, 0.4, 0.09, portX + 0.3, FLOOR_Y + 0.85, -HALF_L + 3.0));
    // Wardrobe opposite the berth.
    this._furniture(panel, null, starboardX, FLOOR_Y + 1.0, -HALF_L + 3.4, 0.86, 2.0, 0.8);

    // Screens either side of the aisle, leaving the middle open.
    for (const x of [portX, starboardX]) {
      this._furniture(panel, null, x, FLOOR_Y + 1.25, -HALF_L + 6.6, 0.86, 2.5, 0.12);
    }

    // Sitting room.
    this._furniture(uph, null, portX, FLOOR_Y + 0.26, HALF_L - 6.0, 0.86, 0.52, 2.0);
    uph.push(this._box(0.86, 0.72, 0.18, portX - 0.32, FLOOR_Y + 0.85, HALF_L - 6.0));
    this._furniture(panel, null, starboardX, FLOOR_Y + 0.38, HALF_L - 6.0, 0.8, 0.08, 1.2);
    brass.push(this._box(0.1, 0.38, 0.1, starboardX, FLOOR_Y + 0.19, HALF_L - 6.0));

    // Writing desk and chair.
    this._furniture(panel, null, portX, FLOOR_Y + 0.38, HALF_L - 2.7, 0.86, 0.08, 1.2);
    this._furniture(uph, null, starboardX, FLOOR_Y + 0.24, HALF_L - 2.7, 0.6, 0.48, 0.6);
  }

  /** Bar and social lounge: counter to port, banquettes to starboard. */
  _layoutBar(panel, uph, brass) {
    const portX = -0.95;
    // Counter and back-bar shelving.
    this._furniture(panel, null, portX, FLOOR_Y + 0.55, -1.0, 0.74, 1.1, 8.0);
    brass.push(this._box(0.86, 0.07, 8.1, portX, FLOOR_Y + 1.14, -1.0));
    this._furniture(panel, null, -1.28, FLOOR_Y + 1.6, -1.0, 0.24, 1.2, 8.0);
    for (let i = 0; i < 4; i++) {
      brass.push(this._box(0.2, 0.04, 7.6, -1.26, FLOOR_Y + 1.35 + i * 0.3, -1.0));
    }
    // Stools tucked against the counter, clear of the aisle.
    for (let i = 0; i < 5; i++) {
      this._furniture(uph, null, -0.62, FLOOR_Y + 0.34, -4.2 + i * 1.6, 0.3, 0.68, 0.3);
    }
    // Banquettes and tables to starboard.
    for (let i = 0; i < 3; i++) {
      const z = -3.0 + i * 3.4;
      this._furniture(uph, null, 0.92, FLOOR_Y + 0.24, z, 0.8, 0.48, 1.5);
      uph.push(this._box(0.8, 0.72, 0.16, 1.25, FLOOR_Y + 0.82, z));
      this._furniture(panel, null, 0.92, FLOOR_Y + 0.36, z + 1.9, 0.75, 0.08, 0.9);
    }
  }

  /** Ordinary passenger seating, in facing pairs either side of the aisle. */
  _layoutSeating(panel, uph) {
    for (let i = 0; i < 5; i++) {
      const z = -HALF_L + 3.0 + i * 3.7;
      for (const side of [-1, 1]) {
        const x = side * 0.9;
        for (const facing of [-1, 1]) {
          const sz = z + facing * 0.62;
          this._furniture(uph, null, x, FLOOR_Y + 0.22, sz, 0.84, 0.44, 0.6);
          uph.push(this._box(0.84, 0.66, 0.14, x, FLOOR_Y + 0.75, sz + facing * 0.24));
        }
        this._furniture(panel, null, x, FLOOR_Y + 0.42, z, 0.78, 0.06, 0.42);
      }
    }
  }

  /** Rear observation car: swivel chairs and an open viewing platform. */
  _layoutObservation(panel, uph, brass) {
    for (let i = 0; i < 3; i++) {
      const z = HALF_L - 4.0 - i * 2.6;
      for (const side of [-1, 1]) {
        this._furniture(uph, null, side * 0.89, FLOOR_Y + 0.26, z, 0.72, 0.52, 0.72);
        uph.push(this._box(0.72, 0.66, 0.15, side * 0.89, FLOOR_Y + 0.85, z + 0.32));
      }
    }
    // Reading tables down each side.
    for (const side of [-1, 1]) {
      this._furniture(panel, null, side * 0.89, FLOOR_Y + 0.4, HALF_L - 8.5, 0.8, 0.08, 1.5);
      brass.push(this._box(0.1, 0.4, 0.1, side * 0.89, FLOOR_Y + 0.2, HALF_L - 8.5));
    }

    // The open platform at the rear, with railings.
    for (const side of [-1, 1]) {
      brass.push(this._box(0.06, 1.0, 2.0, side * (HALF_W - 0.2), FLOOR_Y + 0.5, HALF_L + 1.0));
      this.interior.addBox({
        x: side * (HALF_W - 0.2),
        y: FLOOR_Y + 0.5,
        z: HALF_L + 1.0,
        sx: 0.12,
        sy: 1.0,
        sz: 2.0,
        kind: 'rail',
      });
    }
    brass.push(this._box(CAR_WIDTH - 0.3, 0.06, 0.06, 0, FLOOR_Y + 1.0, HALF_L + 1.95));
    this.interior.addBox({
      x: 0,
      y: FLOOR_Y + 0.5,
      z: HALF_L + 2.0,
      sx: CAR_WIDTH,
      sy: 1.0,
      sz: 0.12,
      kind: 'rail',
    });
    this.interior.addFloor(0, HALF_L + 1.1, CAR_WIDTH - 0.4, 2.4, FLOOR_Y, 0.4, 'deck');
    panel.push(this._box(CAR_WIDTH - 0.4, 0.08, 2.4, 0, FLOOR_Y - 0.04, HALF_L + 1.1));
  }

  /** Service car: galley counters and luggage racks down both sides. */
  _layoutService(panel, uph, brass) {
    for (let i = 0; i < 4; i++) {
      const z = -HALF_L + 3 + i * 4;
      this._furniture(panel, null, -0.89, FLOOR_Y + 0.9, z, 0.86, 1.8, 1.6);
      this._furniture(panel, null, 0.89, FLOOR_Y + 0.9, z, 0.86, 1.8, 1.6);
    }
    this._furniture(panel, null, 0.89, FLOOR_Y + 0.55, HALF_L - 3.5, 0.86, 1.1, 4.0);
    brass.push(this._box(0.94, 0.06, 4.1, 0.89, FLOOR_Y + 1.13, HALF_L - 3.5));
  }

  // --------------------------------------------------------------- boarding

  _defineBoarding() {
    // Exterior doors on both sides, usable only when the train is slow.
    for (const side of [-1, 1]) {
      this.addBoardingPoint({
        id: `board-${side}`,
        label: 'Board the Continental Express',
        local: { x: side * (HALF_W + 0.4), y: 0.5, z: 0 },
        radius: 3.6,
        priority: 1,
        available: (vehicle) => vehicle.train && vehicle.train.speed < 2.5,
        action: (vehicle, player) => {
          vehicle.boardPlayer(player);
        },
      });
    }

    if (this.layout === 'locomotive') {
      // The cab was modelled, and the driver's seat was defined, but nothing
      // ever offered it — so the controls could be looked at and never used.
      this.addInteraction({
        id: 'drive',
        label: 'Take the controls',
        local: { x: -0.89, y: FLOOR_Y, z: -HALF_L + 3.4 },
        radius: 3.0,
        priority: 6,
        fromInside: true,
        available: (vehicle) => vehicle.operator === null,
        action: (vehicle, player) => {
          vehicle.enter(player, 'driver');
          if (vehicle.train) vehicle.train.takeManualControl();
        },
      });

      this.addInteraction({
        id: 'release-controls',
        label: 'Leave the controls',
        local: { x: -0.89, y: FLOOR_Y, z: -HALF_L + 3.4 },
        radius: 3.0,
        priority: 7,
        fromInside: true,
        available: (vehicle, player) => vehicle.operator === player,
        action: (vehicle, player) => {
          // `standUp` releases control and puts the driver back on the cab
          // floor in the carriage's own space, so they can walk away down the
          // train rather than being dumped beside a moving line.
          vehicle.standUp(player);
          if (vehicle.train) vehicle.train.releaseManualControl();
        },
      });
    }

    this.addInteraction({
      id: 'alight',
      label: 'Step down from the train',
      local: { x: 0, y: FLOOR_Y, z: 0 },
      radius: 30,
      priority: -5,
      fromInside: true,
      available: (vehicle) => vehicle.train && vehicle.train.speed < 2.5,
      action: (vehicle, player, game) => {
        vehicle.exit(player, game.world);
      },
    });
  }

  /**
   * Places the player inside this car, on a spot they can actually stand.
   *
   * The nominal centre of a carriage is not necessarily free — in the bar
   * lounge it is a row of stools — so the exact position is searched for
   * rather than assumed.
   */
  boardPlayer(player, localZ = 0) {
    this.frame.sync();
    const spot = this.interior.findStandingSpot(
      { x: 0, z: localZ },
      { y: FLOOR_Y, radius: player.radius, height: player.height, stepHeight: 0.55 }
    ) || { x: 0, y: FLOOR_Y, z: localZ };
    player.enterFrameAt(
      this.frame,
      new Vector3(spot.x, spot.y + 0.05, spot.z),
      player.getWorldYaw() - this.frame.yaw
    );
  }

  exitOffsets() {
    return [
      new Vector3(-(HALF_W + 1.9), 0, 0),
      new Vector3(HALF_W + 1.9, 0, 0),
      new Vector3(-(HALF_W + 1.9), 0, -6),
      new Vector3(HALF_W + 1.9, 0, 6),
    ];
  }

  roofPoint() {
    return new Vector3(0, CEILING_Y + 0.8, 0);
  }

  /**
   * Interior geometry and lighting are only rendered when they can be seen.
   * Six fully furnished carriages is a lot of geometry to carry around a
   * 23 km loop for nobody's benefit.
   */
  setInteriorVisible(visible) {
    if (this.interiorVisible === visible) return;
    this.interiorVisible = visible;
    this.interiorGroup.visible = visible;
    for (const light of this.lights) light.intensity = visible ? 30 : 0;
  }

  /** Cars are positioned by `Train`; they have no independent motion. */
  update() {
    this.speed = this.train ? this.train.speed : 0;
  }

  /**
   * Driving controls belong to the consist, not the carriage.
   *
   * The vehicle framework routes input to whichever vehicle has an operator,
   * and that is the locomotive — but a train's throttle moves seven cars, so
   * the input is forwarded to `Train`, which owns the single scalar that
   * drives them all.
   */
  handleInput(input, dt) {
    if (this.train) this.train.handleInput(input, dt);
  }

  reset() {
    // A carriage cannot be recovered on its own — the consist owns its pose.
    if (this.train) this.train.reset();
  }

  mapMarker() {
    return null; // the train contributes a single marker for the whole consist
  }

  readouts() {
    return this.train ? this.train.readouts() : [];
  }

  chips() {
    return this.train ? this.train.chips() : [];
  }

  controlHints() {
    return this.train ? this.train.controlHints() : [];
  }
}
