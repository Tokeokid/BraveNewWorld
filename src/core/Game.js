import { Vector3 } from 'three';
import { Engine } from './Engine.js';
import { Input } from './Input.js';
import { SaveState } from './SaveState.js';
import { bus } from './EventBus.js';
import { GRAPHICS_PRESETS, PLACES, WORLD } from './Config.js';
import { clamp } from './MathUtils.js';

import { TerrainField } from '../world/TerrainField.js';
import { TerrainManager } from '../world/TerrainManager.js';
import { WorldAtlas } from '../world/WorldAtlas.js';
import { Water } from '../world/Water.js';
import { Environment } from '../world/Environment.js';
import { registerRoutes } from '../world/Routes.js';
import { dominantBiomeName } from '../world/Biomes.js';

import { WorldColliders } from '../platform/WorldColliders.js';
import { Player, PlayerState } from '../player/Player.js';
import { CameraRig, CameraMode } from '../player/CameraRig.js';
import { PlayerAvatar } from '../player/PlayerAvatar.js';
import { DebugView } from './DebugView.js';

import { VehicleManager } from '../vehicles/VehicleManager.js';
import { AudioSystem } from '../systems/Audio.js';
import { HUD } from '../ui/HUD.js';
import { WorldMap } from '../ui/WorldMap.js';
import { PauseMenu } from '../ui/PauseMenu.js';

/**
 * Top-level orchestrator: owns the systems, the fixed update order and the
 * pause/map/play state machine.
 *
 * Update order matters and is deliberate:
 *   vehicles -> player -> camera -> environment -> streaming -> UI
 * Vehicles move first so that a player standing inside one is resolved against
 * the interior's *current* position in the same frame, never the previous
 * one. Getting this backwards is the classic source of moving-platform jitter.
 */

export const GameState = {
  LOADING: 'loading',
  PLAYING: 'playing',
  PAUSED: 'paused',
  MAP: 'map',
};

export class Game {
  constructor(container) {
    this.container = container;
    this.save = new SaveState();
    this.state = GameState.LOADING;

    this.engine = new Engine(container, this.save.settings.quality);
    this.input = new Input(this.engine.renderer.domElement);

    this.field = new TerrainField(WORLD.SEED);
    this.colliders = new WorldColliders();

    this.clock = { last: 0, elapsed: 0 };
    this.fps = 60;
    this._fpsAccum = 0;
    this._fpsFrames = 0;
    this._frameId = 0;
    this._runningSlow = 0;

    this.markers = [];
    this.destinations = [];
    /** Extra per-frame systems registered by later milestones. */
    this.systems = [];

    this._tmp = new Vector3();
    this._boundLoop = this._loop.bind(this);
  }

  // ------------------------------------------------------------------ load

  /**
   * Stepped load so the browser keeps painting. Each phase yields to a frame
   * between slices, and progress is reported for the loading bar.
   */
  async load(report = () => {}) {
    const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

    report(0.02, 'Shaping the landmass…');
    await yieldFrame();

    // Roads, rail and levelled ground must exist before the terrain bakes.
    this.routes = registerRoutes(this.field);
    this.field.bake();
    report(0.14, 'Cutting roads and railways…');
    await yieldFrame();

    // World atlas: heightmap for the ocean shader + the map image.
    this.atlas = new WorldAtlas(this.field);
    while (!this.atlas.complete) {
      this.atlas.step(16);
      report(0.14 + this.atlas.progress * 0.5, 'Surveying the world…');
      await yieldFrame();
    }

    report(0.66, 'Raising the sky…');
    this.environment = new Environment(this.engine.scene, { timeOfDay: 15.4 });
    // Image-based lighting from the sky. Every metal surface in the game
    // depends on this: without a probe to reflect, metals render black.
    this.environment.buildEnvironment(this.engine.renderer);
    this.water = new Water(this.engine.scene, this.atlas, {
      detail: GRAPHICS_PRESETS[this.save.settings.quality].waterDetail,
    });
    this.terrain = new TerrainManager(this.field, this.engine.scene);
    await yieldFrame();

    this.world = {
      field: this.field,
      colliders: this.colliders,
      water: this.water,
      atlas: this.atlas,
      scene: this.engine.scene,
    };

    this.player = new Player(this.world);
    this.cameraRig = new CameraRig(this.engine.camera, this.world);
    this.cameraRig.setBaseFov(this.save.settings.fov);

    this.avatar = new PlayerAvatar(this.engine.scene);
    this.debugView = new DebugView(this.engine.scene);
    this.vehicles = new VehicleManager(this);
    /**
     * Which vehicle camera is selected: -1 is the cockpit, 0+ index into the
     * vehicle's exterior views. Kept on the game rather than the vehicle so
     * the player's preference survives changing vehicles.
     */
    this.vehicleCameraIndex = -1;
    this.systems.push({
      name: 'vehicles',
      update: (dt, g) => this.vehicles.update(dt, g),
      collectMarkers: () => this.vehicles.collectMarkers(),
    });

    report(0.72, 'Placing the world…');
    await yieldFrame();

    // Content built by later milestones (city, airport, vehicles, train).
    if (this.buildContent) {
      await this.buildContent(report, yieldFrame);
    }

    report(0.86, 'Streaming terrain…');
    const spawn = this.resolveSpawn();
    this.player.teleport(spawn.position, spawn.yaw);
    this.terrain.flushLevel0(spawn.position.x, spawn.position.z);
    await yieldFrame();

    // Fill the remaining LOD rings before handing control over, so the first
    // frame the player sees is not a hole in the horizon.
    let guard = 0;
    while (this.terrain.buildQueue.length && guard++ < 400) {
      this.terrain._drainQueue();
      report(0.86 + clamp(1 - this.terrain.buildQueue.length / 130, 0, 1) * 0.13, 'Streaming terrain…');
      if (guard % 4 === 0) await yieldFrame();
    }

    this.buildUI();
    this.applyQuality(this.save.settings.quality);
    report(1, 'Ready');
  }

  /** Where a new session begins: the coast road above Azure Bay. */
  resolveSpawn() {
    const saved = this.save.session.playerPosition;
    if (saved && Number.isFinite(saved.x)) {
      const y = this.field.height(saved.x, saved.z);
      return {
        position: new Vector3(saved.x, Math.max(saved.y, y + 0.2), saved.z),
        yaw: saved.yaw ?? 0,
      };
    }
    const p = PLACES.city;
    const x = p.x + 60;
    const z = p.z + 40;
    return { position: new Vector3(x, this.field.height(x, z) + 0.5, z), yaw: Math.PI * 0.75 };
  }

  // -------------------------------------------------------------------- UI

  buildUI() {
    this.hud = new HUD(this.container);

    this.map = new WorldMap(this.container, {
      onTeleport: (dest) => this.teleportTo(dest),
      onClose: () => this.setState(GameState.PLAYING),
    });
    this.map.drawRoutes(this.field);
    this.map.setAtlas(this.atlas);
    this.refreshDestinations();

    this.pause = new PauseMenu(this.container, this.save, {
      onResume: () => this.setState(GameState.PLAYING),
      onQualityChange: (q) => this.applyQuality(q),
      onSettingChange: (key, value) => this.applySetting(key, value),
      onRecover: () => this.recoverPlayer(),
      onResetWorld: () => this.resetWorldState(),
    });

    // Audio must be created from a user gesture, so the same click that grabs
    // the pointer also starts the audio graph.
    this.audio = new AudioSystem(this.save.settings);
    const beginSession = () => {
      this.audio.start();
      if (this.state === GameState.PLAYING) this.input.requestPointerLock();
    };
    this.engine.renderer.domElement.addEventListener('click', beginSession);
    window.addEventListener('keydown', () => this.audio.start(), { once: true });

    bus.on('pointerlock', (locked) => {
      // Losing the pointer mid-play is the browser's way of saying "menu".
      if (!locked && this.state === GameState.PLAYING) this.setState(GameState.PAUSED);
    });

    bus.on('pointerlock:unavailable', () => {
      // Embedded in a frame that withholds pointer lock. Free look still works,
      // it just needs the button held — say so rather than leaving the player
      // wiggling a mouse that does nothing.
      this.hud.toast('Hold the left mouse button to look around', 'warn');
    });

    bus.on('player:recovered', () => this.hud.toast('Position recovered', 'good'));
    bus.on('player:teleported', () => this.hud.toast('Arrived', 'good'));
    bus.on('toast', (payload) => this.hud.toast(payload.message, payload.tone || ''));
  }

  refreshDestinations() {
    const list = Object.entries(PLACES).map(([id, p]) => ({
      id,
      name: p.name,
      x: p.x,
      z: p.z,
      kind: p.kind,
    }));
    this.destinations = list;
    if (this.map) this.map.setDestinations(list);
  }

  // ---------------------------------------------------------------- state

  setState(next) {
    if (this.state === next) return;
    const prev = this.state;
    this.state = next;

    if (next === GameState.PLAYING) {
      if (prev === GameState.PAUSED && this.pause.isOpen) this.pause.close();
      if (prev === GameState.MAP && this.map.isOpen) this.map.close();
      this.input.uiCapture = false;
      this.input.requestPointerLock();
      this.hud.setVisible(true);
    } else {
      this.input.uiCapture = true;
      this.input.exitPointerLock();
      if (next === GameState.PAUSED) this.pause.open();
      if (next === GameState.MAP) this.map.open();
    }
  }

  applyQuality(quality) {
    this.engine.applyQuality(quality);
    const preset = GRAPHICS_PRESETS[quality];
    this.environment.setQuality(preset);
    this.terrain.setQuality(preset);
    this.water.setQuality(preset);
    for (const s of this.systems) if (s.setQuality) s.setQuality(preset);
  }

  applySetting(key, value) {
    if (key === 'fov') {
      this.cameraRig.setBaseFov(value);
    } else if (key === 'masterVolume' || key === 'muted') {
      if (this.audio) this.audio.applySettings(this.save.settings);
    }
  }

  resetWorldState() {
    this.save.reset();
    this.hud.toast('World state cleared — reloading', 'warn', 1400);
    setTimeout(() => window.location.reload(), 900);
  }

  recoverPlayer() {
    this.player.recover();
  }

  /**
   * Puts the player aboard the moving train, wherever it currently is.
   *
   * The destination is a point in the carriage's own local space, so this
   * cannot deposit the player under the floor, beside the track or inside the
   * bogies no matter where the train is on the loop or how fast it is going.
   */
  teleportToTrain() {
    if (!this.train) return;
    this.train.teleportAboard(this.player);
    // Stream terrain around the train so the windows are not looking at a void.
    const lead = this.train.cars[0].root.position;
    this.terrain.flushLevel0(lead.x, lead.z);
  }

  /**
   * `R` means "get me out of trouble". If the player is in or beside a
   * vehicle that is the thing most likely to be stuck, so it takes priority;
   * otherwise the player themselves is recovered.
   */
  handleReset() {
    const vehicle = this.vehicles.resetNearest(this.player);
    if (vehicle) {
      // Recovering a vehicle the player is inside must not leave them behind.
      if (this.vehicles.currentVehicle(this.player) === vehicle && this.player.state !== PlayerState.SEATED) {
        this.player.recover();
      }
      this.hud.toast(`${vehicle.name} recovered`, 'good');
      return;
    }
    this.player.recover();
  }

  /** Teleports the player to a named destination, on solid ground. */
  teleportTo(dest) {
    const target = this.findSafeGround(dest.x, dest.z);
    this.player.teleport(target, this.player.getWorldYaw());
    if (this.map.isOpen) this.map.close();
    this.setState(GameState.PLAYING);
    this.terrain.flushLevel0(target.x, target.z);
  }

  /**
   * Brings a ground vehicle to the player.
   *
   * The world is 16 km across and the car starts in the city, so anyone who
   * teleports to the desert or walks off into the forest is stranded on foot.
   * Rather than adding a spawn system that manufactures vehicles, this moves
   * the one car that already exists — so there is still exactly one of it, it
   * keeps its damage, fuel and door state, and nothing about the vehicle
   * framework has to special-case a duplicate.
   *
   * @param {string} id vehicle to summon
   * @returns {boolean} whether it arrived
   */
  summonVehicle(id = 'continental') {
    const vehicle = this.vehicles.get(id);
    if (!vehicle) return false;

    if (this.vehicles.currentVehicle(this.player) === vehicle) {
      this.hud.toast(`You are already in the ${vehicle.name}`, 'warn');
      return false;
    }

    const from = this.player.worldPosition;
    const spot = this.findDrivableGround(from.x, from.z);
    if (!spot) {
      this.hud.toast('No room to bring a car in here', 'warn');
      return false;
    }

    // Face the car across the player's view rather than at them, so it arrives
    // parked alongside instead of nose-on.
    vehicle.setPose(spot, this.player.getWorldYaw() + Math.PI / 2);
    if (vehicle.velocity) vehicle.velocity.set(0, 0, 0);
    vehicle.markHome();
    this.hud.toast(`${vehicle.name} brought to you`, 'good');
    return true;
  }

  /**
   * Ground a car can actually be left on: above water, clear of buildings, and
   * shallow enough that it will not simply slide away once physics resumes.
   */
  findDrivableGround(x, z) {
    const MAX_SLOPE = 0.42; // radians, about 24 degrees
    for (let r = 7; r <= 60; r += 6.5) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2 + r * 0.37;
        const px = x + Math.cos(ang) * r;
        const pz = z + Math.sin(ang) * r;
        const h = this.field.height(px, pz);
        if (h < WORLD.SEA_LEVEL + 1.2) continue;
        if (this.field.slope(px, pz) > MAX_SLOPE) continue;
        if (this.colliders.contains(px, h + 1.4, pz)) continue;
        return new Vector3(px, h, pz);
      }
    }
    return null;
  }

  /**
   * Finds a standable point near (x,z): above water, not inside a building,
   * spiralling outward if the exact spot is unusable.
   */
  findSafeGround(x, z, preferredRadius = 0) {
    const test = (px, pz) => {
      const h = this.field.height(px, pz);
      if (h < WORLD.SEA_LEVEL + 1.2) return null;
      const y = h + 0.4;
      if (this.colliders.contains(px, y + 1.0, pz)) return null;
      return new Vector3(px, y, pz);
    };

    if (preferredRadius === 0) {
      const direct = test(x, z);
      if (direct) return direct;
    }
    for (let r = Math.max(8, preferredRadius); r <= 900; r *= 1.45) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2 + r * 0.37;
        const hit = test(x + Math.cos(ang) * r, z + Math.sin(ang) * r);
        if (hit) return hit;
      }
    }
    // Absolute fallback: the centre of the island.
    const p = PLACES.plains;
    return new Vector3(p.x, this.field.height(p.x, p.z) + 0.4, p.z);
  }

  // ----------------------------------------------------------------- loop

  start() {
    this.state = GameState.PLAYING;
    this.clock.last = performance.now();
    requestAnimationFrame(this._boundLoop);
  }

  _loop(now) {
    requestAnimationFrame(this._boundLoop);

    // Clamp dt: a background tab or a long GC pause must never teleport the
    // player through the world when the tab regains focus.
    let dt = (now - this.clock.last) / 1000;
    this.clock.last = now;
    if (!Number.isFinite(dt)) dt = 0;
    dt = Math.min(dt, 0.05);
    this.clock.elapsed += dt;
    this._frameId++;

    this._fpsAccum += dt;
    this._fpsFrames++;
    if (this._fpsAccum >= 0.4) {
      this.fps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsAccum = 0;
      this._fpsFrames = 0;
      this._checkAdaptiveQuality();
    }

    this.handleGlobalInput();

    if (this.state === GameState.PLAYING) {
      this.update(dt);
    } else {
      // Paused: the world holds still, but the camera still needs a valid
      // pose and the terrain keeps filling in behind the menu.
      this.updatePaused(dt);
    }

    this.updateUI(dt);
    this.engine.render();
    this.input.endFrame();
  }

  handleGlobalInput() {
    if (this.input.consumePress('pause')) {
      if (this.state === GameState.MAP) this.setState(GameState.PLAYING);
      else if (this.state === GameState.PAUSED) this.setState(GameState.PLAYING);
      else this.setState(GameState.PAUSED);
    }
    if (this.input.consumePress('map')) {
      if (this.state === GameState.MAP) this.setState(GameState.PLAYING);
      else if (this.state === GameState.PLAYING) this.setState(GameState.MAP);
    }
    if (this.input.consumePress('teleportTrain') && this.state === GameState.PLAYING) {
      this.teleportToTrain();
    }
    if (this.input.consumePress('summonCar') && this.state === GameState.PLAYING) {
      this.summonVehicle('continental');
    }
    if (this.input.consumePress('debug')) {
      const next = !this.save.settings.debug;
      this.save.patchSettings({ debug: next });
    }
  }

  update(dt) {
    const player = this.player;

    // 1. Vehicles and world actors move first.
    for (const s of this.systems) if (s.update) s.update(dt, this);

    // 2. Player look and movement, in whatever space they occupy.
    player.updateLook(this.input, this.save.settings);
    player.update(dt, this.input, { allowMove: true });

    if (this.input.consumePress('camera')) this.cycleCamera();
    if (this.input.consumePress('reset')) this.handleReset();

    // Parachute. Deliberately checked before anything else can consume Q, and
    // only meaningful in freefall — deploying after landing is impossible
    // because the player is no longer in that state.
    if (player.state === PlayerState.FREEFALL && this.input.consumePress('parachute')) {
      if (!player.deployParachute()) {
        this.hud.toast('Canopy failed to deploy', 'bad');
      }
    }

    // 3. Camera.
    this.updateCamera(dt);

    // 4. The visible body. Drawn in third person, and always while skydiving
    //    so the canopy can be seen from the first-person view too.
    //
    //    `boomDistance` rather than `mode` is what decides it: in a cabin the
    //    rig gives up on the boom and falls back to the eye, and drawing the
    //    body then puts the back of the player's head across the whole screen.
    const bodyVisible =
      this.cameraRig.mode === CameraMode.THIRD &&
      this.cameraRig.boomDistance > 0 &&
      player.state !== PlayerState.SEATED;
    this.avatar.update(dt, player, bodyVisible);

    // 5. Environment and streaming follow the camera, not the player, so a
    //    long third-person boom never streams from the wrong place.
    const view = this.engine.camera.position;
    const underwater = this.cameraRig.isUnderwater(this.water);
    this.environment.setAltitudeFog(Math.max(0, view.y));
    this.environment.update(dt, view, underwater);
    this.water.update(dt, view, this.environment);
    this.terrain.update(view.x, view.z);
    this.cameraRig.updateClipping(Math.max(0, view.y), !!player.frame);

    if (this.audio) this.audio.update(dt, this);

    this._autosave(dt);
  }

  updatePaused(dt) {
    // Keep the sky and terrain alive so the pause menu has a live backdrop.
    const view = this.engine.camera.position;
    this.environment.update(Math.min(dt, 0.016), view, this.cameraRig.isUnderwater(this.water));
    this.water.update(Math.min(dt, 0.016), view, this.environment);
    this.terrain.update(view.x, view.z);
  }

  updateCamera(dt) {
    const source = this.buildCameraSource(dt);
    this.cameraRig.applySource(dt, source);
  }

  /**
   * Chooses the camera for whatever the player is doing.
   *
   * Seated in a vehicle the view comes from the vehicle's own frame; walking
   * about inside one it comes from the player, who is *also* in that frame.
   * Both paths therefore compose the same vehicle transform, which is why
   * standing up out of the pilot's seat mid-flight does not jolt the view.
   */
  buildCameraSource(dt) {
    const player = this.player;
    if (player.state === PlayerState.SEATED) {
      const vehicle = this.vehicles.currentVehicle(player);
      if (vehicle) return this.cameraRig.buildVehicleSource(player, vehicle, this.vehicleCameraIndex, dt);
    }
    return this.cameraRig.buildPlayerSource(this.player, dt);
  }

  /** `F` cycles cockpit -> each exterior view -> back to the cockpit. */
  cycleCamera() {
    const player = this.player;
    if (player.state === PlayerState.SEATED) {
      const vehicle = this.vehicles.currentVehicle(player);
      if (vehicle && vehicle.cameraViews.length) {
        this.vehicleCameraIndex += 1;
        if (this.vehicleCameraIndex >= vehicle.cameraViews.length) this.vehicleCameraIndex = -1;
        const label =
          this.vehicleCameraIndex < 0 ? 'Cockpit' : vehicle.cameraViews[this.vehicleCameraIndex].label;
        this.hud.toast(label);
        return;
      }
    }
    const mode = this.cameraRig.toggleMode();
    this.hud.toast(mode === CameraMode.FIRST ? 'First person' : 'Third person');
  }

  _autosave(dt) {
    this._saveTimer = (this._saveTimer || 0) + dt;
    if (this._saveTimer < 4) return;
    this._saveTimer = 0;
    const p = this.player.worldPosition;
    const aboard = this.vehicles.currentVehicle(this.player);
    this.save.patchSession({
      playerPosition: { x: p.x, y: p.y, z: p.z, yaw: this.player.getWorldYaw() },
      lastVehicle: aboard ? aboard.id : this.save.session.lastVehicle,
    });
  }

  /** Drops quality one notch if the frame rate is persistently poor. */
  _checkAdaptiveQuality() {
    if (this.save.settings.quality === 'low') return;
    if (this.fps < 26) this._runningSlow++;
    else this._runningSlow = Math.max(0, this._runningSlow - 1);

    if (this._runningSlow >= 6) {
      this._runningSlow = 0;
      const order = ['ultra', 'high', 'medium', 'low'];
      const idx = order.indexOf(this.save.settings.quality);
      const next = order[Math.min(order.length - 1, idx + 1)];
      if (next !== this.save.settings.quality) {
        this.save.patchSettings({ quality: next });
        this.applyQuality(next);
        this.hud.toast(`Graphics lowered to ${GRAPHICS_PRESETS[next].label} for performance`, 'warn', 3200);
      }
    }
  }

  // -------------------------------------------------------------------- UI

  updateUI(dt) {
    const player = this.player;
    const world = player.worldPosition;

    const surface = this.field.surface(world.x, world.z);
    const place = this.nearestPlaceName(world) || dominantBiomeName(surface.weights);
    this.hud.setLocation(place, world);

    this.hud.setPerf(this.save.settings.showFps, {
      fps: this.fps,
      drawCalls: this.engine.stats.drawCalls,
      triangles: (this.engine.stats.triangles / 1000).toFixed(0) + 'k',
      chunks: this.terrain.stats.cells,
      objects: this.engine.scene.children.length,
    });

    this.debugView.setEnabled(this.save.settings.debug);
    this.debugView.update(this);
    this.hud.setDebug(this.save.settings.debug, this.buildDebugRows(surface));
    this.hud.setCrosshairVisible(this.state === GameState.PLAYING && this.cameraRig.mode === CameraMode.FIRST);

    // Milestone-specific UI (vehicles, prompts) is contributed by systems.
    this.updateContextUI(dt, surface);

    if (this.state === GameState.MAP) {
      this.map.update(this.collectMarkers(), world);
    }
  }

  /** Assembles the contextual half of the HUD from the player and vehicles. */
  updateContextUI() {
    const player = this.player;
    const chips = [];

    if (player.swimming) chips.push({ id: 'swim', label: 'Swimming', tone: 'warn' });
    else if (player.inWater) chips.push({ id: 'wade', label: 'In water' });
    if (player.state === PlayerState.FREEFALL) {
      chips.push({ id: 'ff', label: 'Freefall', tone: 'bad', pulse: true });
    }
    if (player.state === PlayerState.PARACHUTE) {
      chips.push({ id: 'chute', label: 'Canopy open', tone: 'good' });
    }
    chips.push(...this.vehicles.chips(player));
    // The train's status is worth knowing wherever the player is: it is the
    // clearest signal that the world keeps running without them.
    if (this.train && !this.vehicles.currentVehicle(player)) {
      chips.push({ id: 'train-status', label: `Express · ${this.train.statusText()}`, tone: '' });
    }
    this.hud.setChips(chips);

    const skydiving = player.state === PlayerState.FREEFALL || player.state === PlayerState.PARACHUTE;
    if (skydiving) {
      const agl = player.getAltitudeAboveGround();
      this.hud.setInstruments({
        name: player.state === PlayerState.FREEFALL ? 'Freefall' : 'Canopy',
        mode: '',
        readouts: [
          { key: 'agl', label: 'Altitude', value: `${agl.toFixed(0)} m`, tone: agl < 300 ? 'warn' : '' },
          {
            key: 'vs',
            label: 'Descent',
            value: `${Math.abs(player.velocity.y).toFixed(0)} m/s`,
            tone: player.state === PlayerState.FREEFALL && agl < 400 ? 'bad' : '',
          },
          { key: 'gs', label: 'Ground speed', value: `${Math.hypot(player.velocity.x, player.velocity.z).toFixed(0)} m/s` },
          {
            key: 'chute',
            label: 'Canopy',
            value: player.state === PlayerState.PARACHUTE ? 'OPEN' : 'STOWED',
            tone: player.state === PlayerState.PARACHUTE ? 'good' : 'warn',
          },
        ],
      });
      this.hud.setAltitudeWarning(player.state === PlayerState.FREEFALL && agl < 350);
    } else {
      this.hud.setInstruments(this.vehicles.instruments(player));
      this.hud.setAltitudeWarning(false);
    }

    const prompt = this.vehicles.currentPrompt;
    this.hud.setPrompt(prompt ? { key: prompt.key, label: prompt.label } : null);

    if (skydiving) {
      this.hud.setContextControls({
        rows:
          player.state === PlayerState.FREEFALL
            ? [
                ['W A S D', 'Steer your body'],
                ['Q', 'Deploy the parachute'],
                ['R', 'Emergency recovery'],
              ]
            : [
                ['W', 'Dive'],
                ['S', 'Flare / brake'],
                ['A D', 'Turn'],
                ['Space', 'Hold height'],
              ],
      });
      return;
    }

    const vehicleHints = this.vehicles.controlHints(player);
    this.hud.setContextControls(
      vehicleHints || {
        rows: [
          ...(this.input.dragLook ? [['Drag', 'Look around']] : []),
          ['W A S D', 'Move'],
          ['Shift', 'Sprint'],
          ['Space', 'Jump'],
          ['E', 'Interact'],
          ['F', 'Camera'],
          ['M', 'Map'],
          ['T', 'Board the train'],
          ['B', 'Bring the car'],
        ],
      }
    );
  }

  buildDebugRows(surface) {
    const p = this.player;
    const w = p.worldPosition;
    const rows = [
      ['position', `${w.x.toFixed(1)} ${w.y.toFixed(1)} ${w.z.toFixed(1)}`],
      ['state', p.state],
      ['grounded', String(p.grounded)],
      ['speed', `${p.speed.toFixed(2)} m/s`],
      ['ground', p.groundKind],
      ['terrain h', surface.height.toFixed(2)],
      ['slope', `${((surface.slope * 180) / Math.PI).toFixed(1)}°`],
      ['frame', p.frame ? p.frame.id : 'world'],
      ['agl', `${p.getAltitudeAboveGround().toFixed(1)} m`],
      ['chunks', `${this.terrain.stats.cells} (+${this.terrain.stats.queued})`],
      ['colliders', String(this.colliders.count)],
      ['boxes near', String(this.debugView.stats.worldBoxes)],
      ['interior boxes', String(this.debugView.stats.interiorBoxes)],
      ['vehicles', String(this.vehicles.vehicles.length)],
      ['operating', p.operating ? p.operating.id : 'none'],
      ['train', this.train ? `${(this.train.speed * 3.6).toFixed(0)} km/h · ${this.train.statusText()}` : 'n/a'],
      ['fps', String(this.fps)],
    ];
    return rows;
  }

  nearestPlaceName(world) {
    let best = null;
    let bestDist = Infinity;
    for (const key of Object.keys(PLACES)) {
      const p = PLACES[key];
      const d = Math.hypot(p.x - world.x, p.z - world.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    // Only claim a named place when genuinely close to it.
    return best && bestDist < 720 ? best.name : null;
  }

  collectMarkers() {
    const markers = [
      {
        id: 'player',
        x: this.player.worldPosition.x,
        z: this.player.worldPosition.z,
        kind: 'player',
        heading: this.player.getWorldYaw(),
      },
    ];
    for (const key of Object.keys(PLACES)) {
      const p = PLACES[key];
      markers.push({ id: `place-${key}`, x: p.x, z: p.z, kind: 'landmark', label: p.name });
    }
    for (const s of this.systems) {
      if (s.collectMarkers) markers.push(...s.collectMarkers());
    }
    return markers;
  }
}
