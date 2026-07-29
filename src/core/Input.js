import { bus } from './EventBus.js';

/**
 * Keyboard + pointer-lock mouse input.
 *
 * Actions are looked up by *physical* key code (KeyW, not "w") so the layout
 * works on AZERTY/QWERTZ hardware. Consumers read edge-triggered presses via
 * `consumePress`, which prevents a single keystroke being handled twice by
 * two different systems in the same frame.
 */

export const ACTIONS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  crouch: ['ControlLeft', 'KeyC'],
  interact: ['KeyE'],
  camera: ['KeyF'],
  map: ['KeyM'],
  teleportTrain: ['KeyT'],
  pause: ['Escape'],
  debug: ['Backquote'],
  gear: ['KeyG'],
  lights: ['KeyL'],
  autopilot: ['KeyP'],
  reset: ['KeyR'],
  parachute: ['KeyQ'],
  brake: ['Space'],
  rollLeft: ['KeyQ'],
  rollRight: ['KeyE'],
  throttleUp: ['KeyR', 'ShiftLeft'],
  throttleDown: ['KeyF'],
  doors: ['KeyH'],
  horn: ['KeyV'],
};

export class Input {
  constructor(domElement) {
    this.dom = domElement;
    this.down = new Set();
    this.pressed = new Set();
    this.released = new Set();
    this.mouse = { dx: 0, dy: 0, wheel: 0, leftDown: false, rightDown: false };
    this.pointerLocked = false;
    this.enabled = true;
    /** Set while a text field / menu has focus so gameplay ignores typing. */
    this.uiCapture = false;

    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onMouseMove = this._onMouseMove.bind(this);
    this._onMouseDown = this._onMouseDown.bind(this);
    this._onMouseUp = this._onMouseUp.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onPointerLockChange = this._onPointerLockChange.bind(this);
    this._onBlur = this._onBlur.bind(this);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('wheel', this._onWheel);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
  }

  _onKeyDown(e) {
    // Escape and the debug key must work even while a menu has focus.
    const always = e.code === 'Escape' || e.code === 'Backquote';
    if (this.uiCapture && !always) return;
    if (e.code === 'Tab' || (e.code === 'Space' && !this.uiCapture)) e.preventDefault();
    if (e.repeat) return;
    this.down.add(e.code);
    this.pressed.add(e.code);
  }

  _onKeyUp(e) {
    this.down.delete(e.code);
    this.released.add(e.code);
  }

  _onMouseMove(e) {
    if (!this.pointerLocked) return;
    this.mouse.dx += e.movementX || 0;
    this.mouse.dy += e.movementY || 0;
  }

  _onMouseDown(e) {
    if (e.button === 0) this.mouse.leftDown = true;
    if (e.button === 2) this.mouse.rightDown = true;
  }

  _onMouseUp(e) {
    if (e.button === 0) this.mouse.leftDown = false;
    if (e.button === 2) this.mouse.rightDown = false;
  }

  _onWheel(e) {
    this.mouse.wheel += Math.sign(e.deltaY);
  }

  _onBlur() {
    // Losing focus mid-keypress would otherwise leave the player sprinting.
    this.down.clear();
    this.mouse.leftDown = false;
    this.mouse.rightDown = false;
  }

  _onPointerLockChange() {
    this.pointerLocked = document.pointerLockElement === this.dom;
    bus.emit('pointerlock', this.pointerLocked);
  }

  requestPointerLock() {
    if (!this.pointerLocked && this.dom.requestPointerLock) {
      const result = this.dom.requestPointerLock();
      // Chrome returns a promise that rejects if the document isn't focused.
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  }

  exitPointerLock() {
    if (this.pointerLocked && document.exitPointerLock) document.exitPointerLock();
  }

  /** True while any key bound to `action` is held. */
  isDown(action) {
    if (!this.enabled) return false;
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (const c of codes) if (this.down.has(c)) return true;
    return false;
  }

  /** True on the frame `action` went down, without consuming it. */
  wasPressed(action) {
    if (!this.enabled) return false;
    const codes = ACTIONS[action];
    if (!codes) return false;
    for (const c of codes) if (this.pressed.has(c)) return true;
    return false;
  }

  /**
   * Edge-triggered read that removes the press so no other system sees it.
   * This is the safe default for state-changing actions like enter/exit.
   */
  consumePress(action) {
    if (!this.enabled) return false;
    const codes = ACTIONS[action];
    if (!codes) return false;
    let hit = false;
    for (const c of codes) {
      if (this.pressed.has(c)) {
        this.pressed.delete(c);
        hit = true;
      }
    }
    return hit;
  }

  /** Signed axis helper: returns -1, 0 or 1. */
  axis(negAction, posAction) {
    return (this.isDown(posAction) ? 1 : 0) - (this.isDown(negAction) ? 1 : 0);
  }

  /** Consumes accumulated mouse delta for this frame. */
  takeMouseDelta() {
    const d = { dx: this.mouse.dx, dy: this.mouse.dy };
    this.mouse.dx = 0;
    this.mouse.dy = 0;
    return d;
  }

  takeWheel() {
    const w = this.mouse.wheel;
    this.mouse.wheel = 0;
    return w;
  }

  /** Called at the very end of each frame. */
  endFrame() {
    this.pressed.clear();
    this.released.clear();
  }
}
