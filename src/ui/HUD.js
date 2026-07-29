import { formatDistance } from '../core/MathUtils.js';

/**
 * The heads-up display.
 *
 * Deliberately restrained: three small corner panels, a single contextual
 * prompt and nothing else by default. Vehicle instrumentation appears only
 * when the player is actually operating something, so on foot the screen is
 * almost entirely world.
 *
 * All DOM is built once here and updated by mutating text nodes — no
 * per-frame innerHTML, which would otherwise show up as GC churn.
 */

const el = (tag, className, parent) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
};

export class HUD {
  constructor(root) {
    this.root = el('div', 'hud', root);

    // --- location ---------------------------------------------------------
    this.locationPanel = el('div', 'hud__panel hud__location', this.root);
    el('div', 'hud__eyebrow', this.locationPanel).textContent = 'Location';
    this.placeEl = el('div', 'hud__place', this.locationPanel);
    this.placeEl.textContent = 'Open Grasslands';
    this.coordsEl = el('div', 'hud__coords', this.locationPanel);

    // --- instruments ------------------------------------------------------
    this.instruments = el('div', 'hud__panel hud__instruments', this.root);
    const vehHead = el('div', 'hud__vehicle-name', this.instruments);
    this.vehicleNameEl = el('span', null, vehHead);
    this.vehicleModeEl = el('span', null, vehHead);
    this.readouts = el('div', 'hud__readouts', this.instruments);
    /** @type {Map<string,{root:HTMLElement,label:HTMLElement,value:HTMLElement}>} */
    this.readoutMap = new Map();

    // --- status chips -----------------------------------------------------
    this.statusPanel = el('div', 'hud__panel hud__status', this.root);
    /** @type {Map<string,HTMLElement>} */
    this.chips = new Map();

    // --- prompt -----------------------------------------------------------
    this.prompt = el('div', 'prompt', this.root);
    this.promptKey = el('span', 'prompt__key', this.prompt);
    this.promptLabel = el('span', 'prompt__label', this.prompt);
    this.promptSub = el('span', 'prompt__sub', this.prompt);

    // --- contextual controls ---------------------------------------------
    this.controlsHint = el('div', 'controls-hint', this.root);
    el('div', 'controls-hint__title', this.controlsHint).textContent = 'Controls';
    this.controlsBody = el('div', null, this.controlsHint);
    this._controlsSignature = '';

    // --- crosshair, perf, debug ------------------------------------------
    this.crosshair = el('div', 'crosshair', this.root);
    this.perf = el('div', 'perf', this.root);
    this.debugPanel = el('div', 'debug-panel', this.root);
    el('h4', null, this.debugPanel).textContent = 'Debug';
    this.debugBody = el('div', null, this.debugPanel);

    this.toasts = el('div', 'toasts', this.root);
    el('div', 'vignette', this.root);
    this.altitudeWarn = el('div', 'altitude-warn', this.root);

    this._toastQueue = [];
  }

  // ------------------------------------------------------------- location

  setLocation(place, position) {
    if (this.placeEl.textContent !== place) this.placeEl.textContent = place;
    const text = `${Math.round(position.x)}, ${Math.round(position.y)}, ${Math.round(position.z)}`;
    if (this.coordsEl.textContent !== text) this.coordsEl.textContent = text;
  }

  // ---------------------------------------------------------- instruments

  /**
   * @param {null|{name:string, mode?:string, readouts:{key:string,label:string,value:string,tone?:string}[]}} data
   */
  setInstruments(data) {
    if (!data) {
      this.instruments.classList.remove('is-visible');
      return;
    }
    this.instruments.classList.add('is-visible');
    if (this.vehicleNameEl.textContent !== data.name) this.vehicleNameEl.textContent = data.name;
    const mode = data.mode || '';
    if (this.vehicleModeEl.textContent !== mode) this.vehicleModeEl.textContent = mode;

    const seen = new Set();
    for (const r of data.readouts) {
      seen.add(r.key);
      let entry = this.readoutMap.get(r.key);
      if (!entry) {
        const rootEl = el('div', 'readout', this.readouts);
        entry = {
          root: rootEl,
          label: el('div', 'readout__label', rootEl),
          value: el('div', 'readout__value', rootEl),
        };
        this.readoutMap.set(r.key, entry);
      }
      if (entry.label.textContent !== r.label) entry.label.textContent = r.label;
      if (entry.value.textContent !== r.value) entry.value.textContent = r.value;
      const cls = `readout__value${r.tone ? ` is-${r.tone}` : ''}`;
      if (entry.value.className !== cls) entry.value.className = cls;
    }
    for (const [key, entry] of this.readoutMap) {
      if (!seen.has(key)) {
        entry.root.remove();
        this.readoutMap.delete(key);
      }
    }
  }

  // ---------------------------------------------------------------- chips

  /** @param {{id:string,label:string,tone?:string,pulse?:boolean}[]} chips */
  setChips(chips) {
    const seen = new Set();
    for (const c of chips) {
      seen.add(c.id);
      let node = this.chips.get(c.id);
      if (!node) {
        node = el('div', 'chip', this.statusPanel);
        el('span', 'chip__dot', node);
        const label = el('span', null, node);
        label.dataset.role = 'label';
        this.chips.set(c.id, node);
      }
      const cls = `chip${c.tone ? ` chip--${c.tone}` : ''}${c.pulse ? ' chip--pulse' : ''}`;
      if (node.className !== cls) node.className = cls;
      const label = node.querySelector('[data-role="label"]');
      if (label.textContent !== c.label) label.textContent = c.label;
    }
    for (const [id, node] of this.chips) {
      if (!seen.has(id)) {
        node.remove();
        this.chips.delete(id);
      }
    }
  }

  // --------------------------------------------------------------- prompt

  /** @param {null|{key:string,label:string,sub?:string}} p */
  setPrompt(p) {
    if (!p) {
      this.prompt.classList.remove('is-visible');
      this.crosshair.classList.remove('crosshair--active');
      return;
    }
    this.prompt.classList.add('is-visible');
    this.crosshair.classList.add('crosshair--active');
    if (this.promptKey.textContent !== p.key) this.promptKey.textContent = p.key;
    if (this.promptLabel.textContent !== p.label) this.promptLabel.textContent = p.label;
    const sub = p.sub || '';
    if (this.promptSub.textContent !== sub) this.promptSub.textContent = sub;
  }

  // ------------------------------------------------------------- controls

  /** @param {null|{title?:string, rows:[string,string][]}} data */
  setContextControls(data) {
    if (!data || !data.rows.length) {
      this.controlsHint.classList.remove('is-visible');
      return;
    }
    const signature = data.rows.map((r) => r.join('')).join('');
    if (signature !== this._controlsSignature) {
      this._controlsSignature = signature;
      this.controlsBody.replaceChildren();
      for (const [keys, action] of data.rows) {
        const row = el('div', 'controls-hint__row', this.controlsBody);
        const kb = el('kbd', null, row);
        kb.textContent = keys;
        const label = el('span', null, row);
        label.textContent = action;
      }
    }
    this.controlsHint.classList.add('is-visible');
  }

  setCrosshairVisible(visible) {
    this.crosshair.classList.toggle('crosshair--hidden', !visible);
  }

  // ----------------------------------------------------------------- perf

  setPerf(visible, stats) {
    this.perf.classList.toggle('is-visible', visible);
    if (!visible) return;
    const text = `FPS <b>${stats.fps}</b> · draws <b>${stats.drawCalls}</b> · tris <b>${stats.triangles}</b> · chunks <b>${stats.chunks}</b> · objs <b>${stats.objects}</b>`;
    if (this.perf.innerHTML !== text) this.perf.innerHTML = text;
  }

  setDebug(visible, rows) {
    this.debugPanel.classList.toggle('is-visible', visible);
    if (!visible) return;
    let html = '';
    for (const [k, v] of rows) html += `<div class="row"><span>${k}</span><span>${v}</span></div>`;
    if (this.debugBody.innerHTML !== html) this.debugBody.innerHTML = html;
  }

  setAltitudeWarning(active) {
    this.altitudeWarn.classList.toggle('is-active', active);
  }

  // --------------------------------------------------------------- toasts

  toast(message, tone = '', duration = 2600) {
    const node = el('div', `toast${tone ? ` toast--${tone}` : ''}`, this.toasts);
    node.textContent = message;
    // Cap the stack so a burst of events cannot fill the screen.
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    setTimeout(() => {
      node.classList.add('toast--out');
      setTimeout(() => node.remove(), 380);
    }, duration);
  }

  /** Distance readout helper shared by the map and prompts. */
  static distance(m) {
    return formatDistance(m);
  }

  setVisible(visible) {
    this.root.style.display = visible ? '' : 'none';
  }
}
