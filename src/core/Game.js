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

    this.engine.renderer.domElement.addEventListener('click', () => {
      if (this.state === GameState.PLAYING) this.input.requestPointerLock();
    });

    bus.on('pointerlock', (locked) => {
      // Losing the pointer mid-play is the browser's way of saying "menu".
      if (!locked && this.state === GameState.PLAYING) this.setState(GameState.PAUSED);
    });

    bus.on('player:recovered', () => this.hud.toast('Position recovered', 'good'));
    bus.on('player:teleported', () => this.hud.toast('Arrived', 'good'));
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

  /** Teleports the player to a named destination, on solid ground. */
  teleportTo(dest) {
    const target = this.findSafeGround(dest.x, dest.z);
    this.player.teleport(target, this.player.getWorldYaw());
    if (this.map.isOpen) this.map.close();
    this.setState(GameState.PLAYING);
    this.terrain.flushLevel0(target.x, target.z);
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

    if (this.input.consumePress('camera')) {
      const mode = this.cameraRig.toggleMode();
      this.hud.toast(mode === CameraMode.FIRST ? 'First person' : 'Third person');
    }
    if (this.input.consumePress('reset')) this.recoverPlayer();

    // 3. Camera.
    this.updateCamera(dt);

    // 4. Environment and streaming follow the camera, not the player, so a
    //    long third-person boom never streams from the wrong place.
    const view = this.engine.camera.position;
    const underwater = this.cameraRig.isUnderwater(this.water);
    this.environment.setAltitudeFog(Math.max(0, view.y));
    this.environment.update(dt, view, underwater);
    this.water.update(dt, view, this.environment);
    this.terrain.update(view.x, view.z);
    this.cameraRig.updateClipping(Math.max(0, view.y), !!player.frame);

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

  /** Overridden/extended once vehicles exist; on foot this is the player. */
  buildCameraSource(dt) {
    return this.cameraRig.buildPlayerSource(this.player, dt);
  }

  _autosave(dt) {
    this._saveTimer = (this._saveTimer || 0) + dt;
    if (this._saveTimer < 4) return;
    this._saveTimer = 0;
    const p = this.player.worldPosition;
    this.save.patchSession({
      playerPosition: { x: p.x, y: p.y, z: p.z, yaw: this.player.getWorldYaw() },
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

    this.hud.setDebug(this.save.settings.debug, this.buildDebugRows(surface));
    this.hud.setCrosshairVisible(this.state === GameState.PLAYING && this.cameraRig.mode === CameraMode.FIRST);

    // Milestone-specific UI (vehicles, prompts) is contributed by systems.
    this.updateContextUI(dt, surface);

    if (this.state === GameState.MAP) {
      this.map.update(this.collectMarkers(), world);
    }
  }

  /** Extended by later milestones; base build shows movement state only. */
  updateContextUI() {
    const chips = [];
    if (this.player.swimming) chips.push({ id: 'swim', label: 'Swimming', tone: 'warn' });
    else if (this.player.inWater) chips.push({ id: 'wade', label: 'In water' });
    if (this.player.state === PlayerState.FREEFALL) {
      chips.push({ id: 'ff', label: 'Freefall', tone: 'bad', pulse: true });
    }
    if (this.player.state === PlayerState.PARACHUTE) {
      chips.push({ id: 'chute', label: 'Canopy open', tone: 'good' });
    }
    this.hud.setChips(chips);
    this.hud.setInstruments(null);
    this.hud.setPrompt(null);
    this.hud.setContextControls({
      rows: [
        ['W A S D', 'Move'],
        ['Shift', 'Sprint'],
        ['Space', 'Jump'],
        ['F', 'Camera'],
        ['M', 'Map'],
      ],
    });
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
