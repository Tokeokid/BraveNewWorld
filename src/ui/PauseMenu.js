import { GRAPHICS_PRESETS } from '../core/Config.js';

/**
 * Pause / settings / help overlay.
 *
 * Settings write straight through to `SaveState` and fire a change hook, so
 * quality changes take effect immediately rather than on resume — the player
 * can see the difference while the menu is still open.
 */

const el = (tag, className, parent) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
};

const CONTROL_ROWS = [
  ['W A S D', 'Move / steer'],
  ['Mouse', 'Look'],
  ['Shift', 'Sprint / boost / throttle up'],
  ['Space', 'Jump / brake / climb'],
  ['E', 'Interact · enter · exit'],
  ['F', 'Cycle camera'],
  ['M', 'World map'],
  ['T', 'Teleport to the train'],
  ['R', 'Reset vehicle / recover'],
  ['P', 'Autopilot (aircraft)'],
  ['G', 'Landing gear'],
  ['L', 'Lights'],
  ['H', 'Doors'],
  ['Q / E', 'Roll (aircraft)'],
  ['Q', 'Deploy parachute (in freefall)'],
  ['C / Ctrl', 'Descend / crouch'],
  ['`', 'Debug overlay'],
  ['Esc', 'Pause'],
];

export class PauseMenu {
  /**
   * @param {HTMLElement} root
   * @param {import('../core/SaveState.js').SaveState} save
   * @param {object} hooks `{ onResume, onQualityChange, onSettingChange, onResetWorld, onRecover }`
   */
  constructor(root, save, hooks = {}) {
    this.save = save;
    this.hooks = hooks;
    this.isOpen = false;
    this.tab = 'settings';

    this.overlay = el('div', 'overlay', root);
    const panel = el('div', 'panel', this.overlay);

    const head = el('div', 'panel__head', panel);
    el('h2', 'panel__title', head).textContent = 'Paused';
    el('div', 'panel__hint', head).textContent = 'Esc to resume';

    // --- graphics ---------------------------------------------------------
    const gfx = el('div', 'panel__section', panel);
    el('div', 'panel__section-title', gfx).textContent = 'Graphics';

    this._segment(gfx, 'Quality preset', Object.keys(GRAPHICS_PRESETS).map((k) => ({
      value: k,
      label: GRAPHICS_PRESETS[k].label,
    })), save.settings.quality, (v) => {
      save.patchSettings({ quality: v });
      if (hooks.onQualityChange) hooks.onQualityChange(v);
    });

    this._slider(gfx, 'Field of view', save.settings.fov, 55, 100, 1, (v) => {
      save.patchSettings({ fov: v });
      if (hooks.onSettingChange) hooks.onSettingChange('fov', v);
    }, (v) => `${v}°`);

    this._toggle(gfx, 'Performance display', save.settings.showFps, (v) => {
      save.patchSettings({ showFps: v });
      if (hooks.onSettingChange) hooks.onSettingChange('showFps', v);
    });

    this._toggle(gfx, 'Debug overlay', save.settings.debug, (v) => {
      save.patchSettings({ debug: v });
      if (hooks.onSettingChange) hooks.onSettingChange('debug', v);
    });

    // --- audio ------------------------------------------------------------
    const audio = el('div', 'panel__section', panel);
    el('div', 'panel__section-title', audio).textContent = 'Audio';

    this._slider(audio, 'Master volume', Math.round(save.settings.masterVolume * 100), 0, 100, 1, (v) => {
      save.patchSettings({ masterVolume: v / 100 });
      if (hooks.onSettingChange) hooks.onSettingChange('masterVolume', v / 100);
    }, (v) => `${v}%`);

    this._toggle(audio, 'Mute', save.settings.muted, (v) => {
      save.patchSettings({ muted: v });
      if (hooks.onSettingChange) hooks.onSettingChange('muted', v);
    });

    // --- controls ---------------------------------------------------------
    const controls = el('div', 'panel__section', panel);
    el('div', 'panel__section-title', controls).textContent = 'Controls';

    this._slider(controls, 'Mouse sensitivity', Math.round(save.settings.mouseSensitivity * 100), 20, 300, 5, (v) => {
      save.patchSettings({ mouseSensitivity: v / 100 });
      if (hooks.onSettingChange) hooks.onSettingChange('mouseSensitivity', v / 100);
    }, (v) => `${(v / 100).toFixed(2)}×`);

    this._toggle(controls, 'Invert vertical look', save.settings.invertY, (v) => {
      save.patchSettings({ invertY: v });
      if (hooks.onSettingChange) hooks.onSettingChange('invertY', v);
    });

    const keys = el('div', 'keys', controls);
    for (const [k, action] of CONTROL_ROWS) {
      const row = el('div', 'keys__row', keys);
      const kbd = el('kbd', null, row);
      kbd.textContent = k;
      const label = el('span', null, row);
      label.textContent = action;
    }

    // --- actions ----------------------------------------------------------
    const actions = el('div', 'panel__section', panel);
    el('div', 'panel__section-title', actions).textContent = 'Session';
    const row = el('div', 'btn-row', actions);

    const resume = el('button', 'btn btn--primary', row);
    resume.textContent = 'Resume';
    resume.addEventListener('click', () => this.close());

    const recover = el('button', 'btn', row);
    recover.textContent = 'Unstuck / Recover';
    recover.addEventListener('click', () => {
      if (hooks.onRecover) hooks.onRecover();
      this.close();
    });

    const reset = el('button', 'btn btn--danger', row);
    reset.textContent = 'Reset World State';
    reset.addEventListener('click', () => {
      if (hooks.onResetWorld) hooks.onResetWorld();
    });

    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
  }

  _segment(parent, label, options, current, onChange) {
    const field = el('div', 'field', parent);
    el('div', 'field__label', field).textContent = label;
    const control = el('div', 'field__control', field);
    const seg = el('div', 'seg', control);
    const buttons = [];
    for (const opt of options) {
      const b = el('button', opt.value === current ? 'is-active' : '', seg);
      b.textContent = opt.label;
      b.addEventListener('click', () => {
        for (const other of buttons) other.classList.remove('is-active');
        b.classList.add('is-active');
        onChange(opt.value);
      });
      buttons.push(b);
    }
    return seg;
  }

  _slider(parent, label, value, min, max, step, onChange, format = (v) => String(v)) {
    const field = el('div', 'field', parent);
    el('div', 'field__label', field).textContent = label;
    const control = el('div', 'field__control', field);
    const input = el('input', null, control);
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    const readout = el('div', 'field__value', control);
    readout.textContent = format(value);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      readout.textContent = format(v);
      onChange(v);
    });
    return input;
  }

  _toggle(parent, label, value, onChange) {
    const field = el('div', 'field', parent);
    el('div', 'field__label', field).textContent = label;
    const control = el('div', 'field__control', field);
    const toggle = el('div', `toggle${value ? ' is-on' : ''}`, control);
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(!!value));
    toggle.addEventListener('click', () => {
      const next = !toggle.classList.contains('is-on');
      toggle.classList.toggle('is-on', next);
      toggle.setAttribute('aria-checked', String(next));
      onChange(next);
    });
    return toggle;
  }

  open() {
    this.isOpen = true;
    this.overlay.classList.add('is-open');
  }

  close() {
    this.isOpen = false;
    this.overlay.classList.remove('is-open');
    if (this.hooks.onResume) this.hooks.onResume();
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }
}
