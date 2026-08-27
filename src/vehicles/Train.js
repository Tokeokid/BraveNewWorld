import { Vector3 } from 'three';
import { CAR_LENGTH, TrainCar, createTrainMaterials } from './TrainCar.js';
import { clamp, damp, formatDistance, moveToward } from '../core/MathUtils.js';
import { PlayerState } from '../player/Player.js';
import { bus } from '../core/EventBus.js';

/**
 * The Continental Express: a consist of carriages that runs the main line
 * continuously, whether or not the player is anywhere near it.
 *
 * The train's authoritative state is a single number — how far along the loop
 * the leading car is. Every carriage is then placed at `distance - n * pitch`
 * on the same curve. That means the whole consist is defined by one scalar, so
 * it keeps running for the cost of a handful of samples per frame while the
 * player is on the other side of the island, and the map marker is simply the
 * lead car's position.
 *
 * Walking between carriages is a frame handoff. Each car is its own
 * `MovingFrame`; when the player crosses a car's end, they are re-attached to
 * the neighbour. `Player.attachTo` preserves world position, velocity and view
 * direction across the swap, so the transition is invisible — and because the
 * carriages' collision floors overlap in the gangway, there is solid ground
 * under the player at every instant of it.
 */

const CAR_PITCH = CAR_LENGTH + 1.2;

/** The rake, front to back. */
const CONSIST = [
  { layout: 'locomotive', name: 'Locomotive' },
  { layout: 'seating', name: 'Passenger Car' },
  { layout: 'dining', name: 'Dining Car' },
  { layout: 'bar', name: 'Bar Lounge' },
  { layout: 'sleeper', name: 'Sleeping Car' },
  { layout: 'suite', name: 'Imperial Suite' },
  { layout: 'observation', name: 'Observation Car' },
];

const CRUISE_SPEED = 27; // m/s, about 97 km/h
const ACCELERATION = 0.42;
const BRAKING = 0.75;
const DWELL_TIME = 16;

export class Train {
  /**
   * @param {object} opts `{ world, path, stations, scene }`
   */
  constructor(opts) {
    this.world = opts.world;
    this.path = opts.path;
    this.stations = opts.stations || [];
    this.name = 'Continental Express';

    this.materials = createTrainMaterials();
    /** @type {TrainCar[]} */
    this.cars = [];

    for (let i = 0; i < CONSIST.length; i++) {
      const spec = CONSIST[i];
      const car = new TrainCar({
        id: `train-car-${i}`,
        name: spec.name,
        world: opts.world,
        materials: this.materials,
        layout: spec.layout,
        index: i,
      });
      car.train = this;
      this.cars.push(car);
    }

    /** Distance of the lead car along the loop, in metres. */
    this.distance = 0;
    this.speed = CRUISE_SPEED * 0.5;
    this.targetSpeed = CRUISE_SPEED;
    this.dwellTimer = 0;
    this.stoppedAt = null;
    this.nextStation = null;

    this._tmp = new Vector3();
    this._interiorNear = false;

    /**
     * Whether a player is driving.
     *
     * The train runs itself by default and must keep running whether or not
     * anyone is aboard, so manual control is a mode layered on top rather than
     * a replacement: taking the controls only changes where `targetSpeed`
     * comes from. Nothing about the consist, the schedule or the frame handoff
     * behaves differently, and releasing the controls hands straight back to
     * the timetable from whatever speed the driver left it at.
     */
    this.manual = false;
    this.driverThrottle = 0;

    this._resolveStationDistances();
    // Start the train somewhere interesting rather than at the seam.
    this.distance = this.stations.length ? (this.stations[0].distanceAlong + 900) % this.path.length : 0;
    this.updateCarPoses();
    for (const car of this.cars) {
      car.frame.resetHistory();
      car.markHome();
    }
  }

  /** Finds where each station platform sits along the line. */
  _resolveStationDistances() {
    for (const station of this.stations) {
      if (station.distanceAlong === undefined) {
        let best = 0;
        let bestD = Infinity;
        for (const node of this.path.nodes) {
          const d = (node.x - station.x) ** 2 + (node.z - station.z) ** 2;
          if (d < bestD) {
            bestD = d;
            best = node.dist;
          }
        }
        station.distanceAlong = best;
      }
    }
    this.stations.sort((a, b) => a.distanceAlong - b.distanceAlong);
  }

  addToScene(scene) {
    for (const car of this.cars) scene.add(car.root);
  }

  // ----------------------------------------------------------------- motion

  /** Distance to the next station ahead, wrapping around the loop. */
  distanceToNextStation() {
    if (!this.stations.length) return Infinity;
    let best = Infinity;
    let bestStation = null;
    for (const station of this.stations) {
      let d = station.distanceAlong - this.distance;
      if (d < -5) d += this.path.length;
      if (d < best) {
        best = d;
        bestStation = station;
      }
    }
    this.nextStation = bestStation;
    return best;
  }

  /** A player has taken the cab. */
  takeManualControl() {
    this.manual = true;
    this.dwellTimer = 0;
    this.stoppedAt = null;
    this.driverThrottle = this.speed / CRUISE_SPEED;
    bus.emit('toast', { message: 'You have the controls — W to open up, S to brake', tone: 'good' });
  }

  /**
   * Back to the timetable, from whatever speed the driver left it at.
   *
   * @param {boolean} announce false when the driver did not choose to leave
   */
  releaseManualControl(announce = true) {
    if (!this.manual) return;
    this.manual = false;
    if (announce) bus.emit('toast', { message: 'Controls handed back', tone: '' });
  }

  /** Driver input, routed here by the locomotive while it has an operator. */
  handleInput(input, dt) {
    if (!this.manual) return;
    const notch = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    // A regulator takes a few seconds to wind from shut to full, which is what
    // stops the throttle being a on/off switch at high frame rates.
    if (notch !== 0) this.driverThrottle = clamp(this.driverThrottle + notch * 0.45 * dt, 0, 1);
  }

  update(dt, game) {
    const ahead = this.distanceToNextStation();

    // Manual control lasts exactly as long as someone is in the seat.
    //
    // Deriving it from the locomotive's operator rather than trusting the flag
    // to be cleared closes a hole with real consequences: `Player.teleport`
    // and `recover` both release vehicle control without knowing this class
    // exists, so opening the map and teleporting away mid-drive used to leave
    // the train latched in manual at a frozen throttle — running the loop for
    // ever, ignoring every station, with nobody aboard.
    if (this.manual && this.cars[0].operator === null) this.releaseManualControl(false);

    if (this.manual) {
      // The driver's notch sets the target; the same acceleration and braking
      // rates apply, so a manually driven train handles like the automatic one
      // and cannot be made to stop dead or leap forward.
      this.targetSpeed = this.driverThrottle * CRUISE_SPEED;
      this.stoppedAt = null;
    } else if (this.dwellTimer > 0) {
      // Standing at a platform.
      this.dwellTimer -= dt;
      this.targetSpeed = 0;
      if (this.dwellTimer <= 0) {
        this.stoppedAt = null;
        bus.emit('train:departed', { station: this.nextStation });
      }
    } else {
      // Brake in time to stop at the platform. The distance needed scales
      // with the square of speed, which is what makes the approach read as a
      // driver easing off rather than slamming on the brakes at a fixed range.
      const stoppingDistance = (this.speed * this.speed) / (2 * BRAKING) + 40;
      if (ahead < stoppingDistance) {
        this.targetSpeed = clamp((ahead / Math.max(stoppingDistance, 1)) * CRUISE_SPEED, 0, CRUISE_SPEED);
      } else {
        this.targetSpeed = CRUISE_SPEED;
      }

      if (ahead < 6 && this.speed < 3) {
        this.speed = 0;
        this.dwellTimer = DWELL_TIME;
        this.stoppedAt = this.nextStation;
        // Line the train up so the platform serves the middle of the rake.
        this.distance = this.nextStation.distanceAlong;
        bus.emit('train:arrived', { station: this.nextStation });
      }
    }

    const rate = this.targetSpeed > this.speed ? ACCELERATION : BRAKING;
    this.speed = moveToward(this.speed, this.targetSpeed, rate * dt * 10);
    this.distance = (this.distance + this.speed * dt) % this.path.length;

    this.updateCarPoses();

    for (const car of this.cars) {
      car.root.updateMatrixWorld(true);
      car.frame.sync(dt);
      car.speed = this.speed;
    }

    this._updateInteriorVisibility(game);
    this._updateCarHandoff(game);
  }

  /**
   * Places every carriage on the curve.
   *
   * Each car is positioned from a single sample at its own centre, with its
   * heading taken from the chord between its two bogie positions. Sampling
   * the bogies rather than using the tangent at the centre is what stops the
   * carriage bodies from visibly cutting across the inside of tight curves.
   */
  updateCarPoses() {
    const length = this.path.length;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      const centre = this.distance - i * CAR_PITCH;
      const bogieSpan = CAR_LENGTH - 7.2;

      const front = this.path.pointAt(((centre + bogieSpan / 2) % length + length) % length);
      const rear = this.path.pointAt(((centre - bogieSpan / 2) % length + length) % length);

      car.root.position.set((front.x + rear.x) / 2, (front.y + rear.y) / 2, (front.z + rear.z) / 2);

      const dx = front.x - rear.x;
      const dz = front.z - rear.z;
      const dy = front.y - rear.y;
      const flat = Math.hypot(dx, dz) || 1;
      car.root.rotation.order = 'YXZ';
      car.root.rotation.y = Math.atan2(dx, dz);
      // Pitch with the gradient so the train climbs and descends visibly.
      car.root.rotation.x = -Math.atan2(dy, flat);
      car.root.rotation.z = 0;
      car.distanceAlong = ((centre % length) + length) % length;
    }
  }

  /**
   * The frame handoff between carriages.
   *
   * When the player walks past a car's end, they are re-attached to the
   * neighbouring car. Because attachment preserves world state, the only thing
   * that changes is which local space their movement is integrated in — there
   * is no teleport, no velocity correction and nothing to smooth over.
   */
  _updateCarHandoff(game) {
    const player = game.player;
    if (!player.frame || player.state === PlayerState.SEATED) return;

    const index = this.cars.findIndex((c) => c.frame === player.frame);
    if (index === -1) return;

    const car = this.cars[index];
    const limit = car.halfLength - 0.15;

    if (player.position.z > limit && index < this.cars.length - 1) {
      player.attachTo(this.cars[index + 1].frame);
      bus.emit('train:car-changed', { car: this.cars[index + 1] });
    } else if (player.position.z < -limit && index > 0) {
      player.attachTo(this.cars[index - 1].frame);
      bus.emit('train:car-changed', { car: this.cars[index - 1] });
    }
  }

  /** Furnished interiors are only drawn for carriages the player can see into. */
  _updateInteriorVisibility(game) {
    const viewer = game.engine.camera.position;
    const aboard = this.carContaining(game.player);
    for (const car of this.cars) {
      const near = car.root.position.distanceToSquared(viewer) < 55 * 55;
      car.setInteriorVisible(near || car === aboard);
    }
  }

  carContaining(player) {
    if (!player.frame) return null;
    return this.cars.find((c) => c.frame === player.frame) || null;
  }

  // --------------------------------------------------------------- boarding

  /**
   * Teleports the player aboard, into the observation car's lounge.
   *
   * The target is a fixed point in the carriage's *local* space, so it is
   * always a spot on the carpet between the chairs regardless of where the
   * train happens to be on the loop, how fast it is going, or whether it is
   * on a curve or a gradient. There is no way for this to drop the player
   * under the floor or beside the track.
   */
  teleportAboard(player) {
    const car = this.cars[Math.min(3, this.cars.length - 1)];
    car.frame.sync();
    car.setInteriorVisible(true);
    car.boardPlayer(player, 0);
    bus.emit('toast', { message: `Aboard the ${this.name}`, tone: 'good' });
    return car;
  }

  /** Nearest carriage to a world position, for boarding on foot. */
  nearestCar(worldPosition) {
    let best = null;
    let bestD = Infinity;
    for (const car of this.cars) {
      const d = car.root.position.distanceToSquared(worldPosition);
      if (d < bestD) {
        bestD = d;
        best = car;
      }
    }
    return { car: best, distance: Math.sqrt(bestD) };
  }

  reset() {
    this.speed = 0;
    this.targetSpeed = CRUISE_SPEED;
    this.dwellTimer = 0;
    this.updateCarPoses();
    for (const car of this.cars) car.frame.resetHistory();
  }

  // --------------------------------------------------------------------- UI

  readouts() {
    const ahead = this.distanceToNextStation();
    return [
      { key: 'speed', label: 'Speed', value: `${(this.speed * 3.6).toFixed(0)} km/h` },
      {
        key: 'status',
        label: 'Status',
        value: this.manual
          ? `Manual · ${(this.driverThrottle * 100).toFixed(0)}%`
          : this.dwellTimer > 0
            ? 'At platform'
            : this.speed < 1
              ? 'Stopped'
              : 'En route',
        tone: this.manual ? 'warn' : this.dwellTimer > 0 ? 'good' : '',
      },
      { key: 'next', label: 'Next stop', value: this.nextStation ? this.nextStation.name : '—' },
      { key: 'dist', label: 'Distance', value: Number.isFinite(ahead) ? formatDistance(ahead) : '—' },
    ];
  }

  chips() {
    const chips = [{ id: 'train', label: this.name, tone: 'good' }];
    if (this.dwellTimer > 0) {
      chips.push({ id: 'train-stop', label: `Departing in ${Math.ceil(this.dwellTimer)}s`, tone: 'warn' });
    }
    return chips;
  }

  controlHints() {
    if (this.manual) {
      return [
        ['W', 'Open the regulator'],
        ['S', 'Close / brake'],
        ['E', 'Leave the controls'],
      ];
    }
    return [
      ['W A S D', 'Walk through the train'],
      ['E', 'Step down (when stopped)'],
    ];
  }

  mapMarker() {
    const lead = this.cars[0];
    return {
      id: 'train',
      x: lead.root.position.x,
      z: lead.root.position.z,
      kind: 'train',
      label: this.name,
    };
  }

  /** Status line shown on the HUD even when the player is far away. */
  statusText() {
    const ahead = this.distanceToNextStation();
    if (this.dwellTimer > 0 && this.stoppedAt) return `At ${this.stoppedAt.name}`;
    if (this.nextStation) return `${this.nextStation.name} · ${formatDistance(ahead)}`;
    return 'En route';
  }
}
