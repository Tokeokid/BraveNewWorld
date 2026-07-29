/**
 * localStorage-backed persistence for settings and a light session snapshot.
 * Every access is guarded: private-browsing modes and disabled storage must
 * degrade to an in-memory store rather than breaking the game.
 */

const KEY = 'bnw.save.v1';

const DEFAULTS = {
  settings: {
    quality: 'high',
    masterVolume: 0.7,
    muted: false,
    mouseSensitivity: 1.0,
    invertY: false,
    fov: 62,
    showFps: true,
    debug: false,
    motionBlurIntensity: 0.5,
  },
  session: {
    playerPosition: null,
    lastVehicle: null,
    visited: [],
  },
};

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && typeof out[k] === 'object' && out[k]) {
      out[k] = deepMerge(out[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

class MemoryStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, v);
  }
  removeItem(k) {
    this.map.delete(k);
  }
}

function resolveStorage() {
  try {
    const probe = '__bnw_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    console.warn('[SaveState] localStorage unavailable — settings will not persist.');
    return new MemoryStorage();
  }
}

export class SaveState {
  constructor() {
    this.storage = resolveStorage();
    this.data = this.load();
    this._pending = null;
  }

  load() {
    try {
      const raw = this.storage.getItem(KEY);
      if (!raw) return structuredClone(DEFAULTS);
      return deepMerge(DEFAULTS, JSON.parse(raw));
    } catch (err) {
      console.warn('[SaveState] corrupt save discarded:', err);
      return structuredClone(DEFAULTS);
    }
  }

  /** Writes are debounced — settings sliders fire continuously. */
  save() {
    if (this._pending) return;
    this._pending = setTimeout(() => {
      this._pending = null;
      try {
        this.storage.setItem(KEY, JSON.stringify(this.data));
      } catch (err) {
        console.warn('[SaveState] write failed:', err);
      }
    }, 250);
  }

  get settings() {
    return this.data.settings;
  }

  get session() {
    return this.data.session;
  }

  patchSettings(patch) {
    Object.assign(this.data.settings, patch);
    this.save();
  }

  patchSession(patch) {
    Object.assign(this.data.session, patch);
    this.save();
  }

  /** Full wipe used by the "Reset World State" action. */
  reset() {
    this.data = structuredClone(DEFAULTS);
    try {
      this.storage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  }
}
