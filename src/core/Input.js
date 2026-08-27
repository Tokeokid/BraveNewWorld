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
  summonCar: ['KeyB'],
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
    /**
     * Set when the browser refuses pointer lock — most commonly inside a
     * sandboxed iframe, which has no `allow="pointer-lock"` permission. Free
     * look then falls back to hold-left-button-and-drag, so the game stays
     * playable rather than losing the mouse entirely.
     */
    this.dragLook = false;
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
    this._onPointerLockError = this._onPointerLockError.bind(this);
    this._onBlur = this._onBlur.bind(this);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('wheel', this._onWheel, { passive: true });
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);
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
    document.removeEventListener('pointerlockerror', this._onPointerLockError);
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
    // With the pointer locked the cursor is hidden and every movement is look
    // input. Without it, only drags count — otherwise merely crossing the
    // window would spin the camera.
    if (!this.pointerLocked && !(this.dragLook && this.mouse.leftDown)) return;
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

  _onPointerLockError() {
    this._fallBackToDragLook();
  }

  /**
   * Enables drag look and says so once.
   *
   * This is deliberately *additive*: it never stops us asking for the pointer
   * again. Chrome also rejects the request for transient reasons — an unfocused
   * document, or asking too soon after a previous unlock — and latching those
   * off would break free look for browsers that support it perfectly well.
   */
  _fallBackToDragLook() {
    if (this.dragLook) return;
    this.dragLook = true;
    bus.emit('pointerlock:unavailable');
  }

  requestPointerLock() {
    if (this.pointerLocked) return;
    if (!this.dom.requestPointerLock) {
      this._fallBackToDragLook();
      return;
    }
    try {
      const result = this.dom.requestPointerLock();
      // Chrome returns a promise that rejects if the document isn't focused,
      // or if the embedding frame has no pointer-lock permission at all.
      if (result && typeof result.catch === 'function') {
        result.catch(() => this._fallBackToDragLook());
      }
    } catch {
      this._fallBackToDragLook();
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
