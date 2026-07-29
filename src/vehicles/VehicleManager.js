import { Vector3 } from 'three';
import { bus } from '../core/EventBus.js';
import { PlayerState } from '../player/Player.js';

/**
 * Owns every vehicle, drives their updates, and runs the interaction system
 * that turns "the player is standing near a door" into a contextual prompt.
 *
 * Interaction lives here rather than in a separate system because the two are
 * inseparable in practice: what a prompt offers depends entirely on whether
 * the player is outside a vehicle, sitting in one, or walking around inside
 * one that is in motion.
 */

const _world = new Vector3();

export class VehicleManager {
  constructor(game) {
    this.game = game;
    /** @type {import('./Vehicle.js').Vehicle[]} */
    this.vehicles = [];
    /** The interaction currently offered to the player, if any. */
    this.currentPrompt = null;
    this._candidates = [];
  }

  add(vehicle) {
    this.vehicles.push(vehicle);
    this.game.engine.scene.add(vehicle.root);
    vehicle.markHome();
    return vehicle;
  }

  get(id) {
    return this.vehicles.find((v) => v.id === id) || null;
  }

  /** The vehicle the player is aboard (seated or walking inside), or null. */
  currentVehicle(player) {
    if (player.vehicle) return player.vehicle;
    if (player.frame) return this.vehicles.find((v) => v.frame === player.frame) || null;
    return null;
  }

  /** The vehicle the player is actively operating, or null. */
  operatedVehicle(player) {
    return this.vehicles.find((v) => v.operator === player) || null;
  }

  // ----------------------------------------------------------------- update

  update(dt, game) {
    const player = game.player;

    // Vehicles move before the player so that anyone standing inside one is
    // resolved against its current pose, not the previous frame's.
    for (const vehicle of this.vehicles) {
      vehicle.update(dt, game);
    }

    const operated = this.operatedVehicle(player);
    if (operated && player.state === PlayerState.SEATED) {
      operated.handleInput(game.input, dt, game);
    }

    this.updateInteraction(dt, game);
  }

  // ------------------------------------------------------------ interaction

  /**
   * Picks at most one interaction to offer.
   *
   * Only the single best candidate is ever shown. Listing everything in range
   * would fill the screen the moment the player walks into a cabin, and the
   * player only ever needs to know what `E` will do right now.
   */
  updateInteraction(dt, game) {
    const player = game.player;
    this.currentPrompt = null;

    if (player.state === PlayerState.FREEFALL || player.state === PlayerState.PARACHUTE) {
      return;
    }

    const aboard = this.currentVehicle(player);
    const playerWorld = player.worldPosition;
    const candidates = this._candidates;
    candidates.length = 0;

    for (const vehicle of this.vehicles) {
      const inside = vehicle === aboard;
      for (const spec of vehicle.interactions) {
        if (inside ? !spec.fromInside : !spec.fromOutside) continue;
        if (!spec.available(vehicle, player)) continue;

        let distance;
        if (inside) {
          // Compare in local space: cheaper, and correct while moving.
          distance = player.position.distanceTo(spec.local);
        } else {
          vehicle.frame.localToWorld(spec.local, _world);
          distance = playerWorld.distanceTo(_world);
        }
        if (distance > spec.radius) continue;
        candidates.push({ vehicle, spec, distance });
      }
    }

    if (!candidates.length) return;
    candidates.sort((a, b) => b.spec.priority - a.spec.priority || a.distance - b.distance);

    // The prompt shows the best interaction bound to the generic E key, so it
    // always answers "what does E do here?". Interactions on their own keys
    // (P for autopilot, and so on) stay available but do not hijack it.
    const promptable = candidates.find((c) => c.spec.inputAction === 'interact') || candidates[0];
    this.currentPrompt = {
      key: promptable.spec.key,
      label:
        typeof promptable.spec.label === 'function'
          ? promptable.spec.label(promptable.vehicle, player)
          : promptable.spec.label,
      vehicle: promptable.vehicle,
      spec: promptable.spec,
    };

    // Fire at most one interaction per input action, highest priority first.
    const fired = new Set();
    for (const candidate of candidates) {
      const action = candidate.spec.inputAction;
      if (fired.has(action)) continue;
      if (!game.input.consumePress(action)) continue;
      fired.add(action);
      candidate.spec.action(candidate.vehicle, player, game);
      bus.emit('interaction', { id: candidate.spec.id, vehicle: candidate.vehicle.id });
    }
  }

  // ------------------------------------------------------------------- UI

  collectMarkers() {
    const markers = [];
    for (const vehicle of this.vehicles) {
      const marker = vehicle.mapMarker();
      if (marker) markers.push(marker);
    }
    return markers;
  }

  /** Instrument panel content for whatever the player is currently in. */
  instruments(player) {
    const vehicle = this.currentVehicle(player);
    if (!vehicle) return null;
    const operating = vehicle.operator === player;
    return {
      name: vehicle.name,
      mode: operating ? '' : 'Passenger',
      readouts: vehicle.readouts(),
    };
  }

  chips(player) {
    const vehicle = this.currentVehicle(player);
    if (!vehicle) return [];
    return vehicle.chips();
  }

  controlHints(player) {
    const vehicle = this.currentVehicle(player);
    if (!vehicle) return null;
    const operating = vehicle.operator === player;
    const rows = operating ? vehicle.controlHints() : [];
    if (player.state === PlayerState.SEATED) {
      rows.push(['E', operating ? 'Leave the controls' : 'Stand up']);
    } else {
      rows.push(['W A S D', 'Walk about the cabin']);
    }
    rows.push(['F', 'Camera']);
    return { rows };
  }

  /** Resets whichever vehicle the player is in, or the nearest one. */
  resetNearest(player) {
    const aboard = this.currentVehicle(player);
    if (aboard) {
      aboard.reset();
      return aboard;
    }
    let best = null;
    let bestD = Infinity;
    for (const vehicle of this.vehicles) {
      const d = vehicle.root.position.distanceTo(player.worldPosition);
      if (d < bestD) {
        bestD = d;
        best = vehicle;
      }
    }
    if (best && bestD < 90) {
      best.reset();
      return best;
    }
    return null;
  }
}
