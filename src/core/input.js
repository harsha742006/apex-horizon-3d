// Stage 5B — Unified Desktop + Mobile/Tablet Input Manager
// Desktop: W/S/Up/Down, A/D/Left/Right, Space Drift, Shift Nitrous, Q/E Gears, C Cam, H Beams, R Reset, P/Esc Pause
// Mobile/Tablet: Touch paddles + Auto-Accelerate ON by default + safe-area thumb buttons

export class InputManager {
  constructor(options = {}) {
    this.keys = new Set();
    this.touch = { left: false, right: false, brake: false, nitro: false, gas: false };
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;
    this.locked = false;
    this.autoAccelerate = false;
    this.sensitivity = 1.0;

    this.onAction = options.onAction || (() => {});
    this._bindEvents();
  }

  setLocked(locked) {
    this.locked = Boolean(locked);
    if (this.locked) this.clear();
  }

  clear() {
    this.keys.clear();
    this.touch.left = false;
    this.touch.right = false;
    this.touch.brake = false;
    this.touch.nitro = false;
    this.touch.gas = false;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;
  }

  _bindEvents() {
    if (typeof window === 'undefined') return;

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Spacebar'].includes(e.key)) {
        e.preventDefault();
      }
      if (this.locked) return;
      const k = e.key.toLowerCase();
      if (!this.keys.has(k)) {
        if (k === 'q') this.shiftDownQueued = true;
        if (k === 'e') this.shiftUpQueued = true;
        if (k === 'c') this.onAction('camera');
        if (k === 'h') this.onAction('highbeam');
        if (k === 'r') this.onAction('reset');
        if (k === 'p' || e.key === 'Escape') this.onAction('pause');
        if (k === 'm') this.onAction('realism');
        if (k === '1') this.onAction('weather:summer');
        if (k === '2') this.onAction('weather:rain');
        if (k === '3') this.onAction('weather:snow');
      }
      this.keys.add(k);
    }, { passive: false });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    window.addEventListener('blur', () => {
      this.clear();
      this.onAction('blur');
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.clear();
        this.onAction('blur');
      }
    });
  }

  sample(isTouchMode = false) {
    if (this.locked) {
      return { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, shiftUp: false, shiftDown: false };
    }
    const fwd = this.keys.has('w') || this.keys.has('arrowup') || this.touch.gas || (isTouchMode && this.autoAccelerate);
    const back = this.keys.has('s') || this.keys.has('arrowdown') || this.touch.brake;
    const left = this.keys.has('a') || this.keys.has('arrowleft') || this.touch.left;
    const right = this.keys.has('d') || this.keys.has('arrowright') || this.touch.right;

    const shiftUp = this.shiftUpQueued;
    const shiftDown = this.shiftDownQueued;
    this.shiftUpQueued = false;
    this.shiftDownQueued = false;

    const rawSteer = (right ? 1 : 0) - (left ? 1 : 0);
    return {
      throttle: fwd ? 1 : 0,
      brake: back ? 1 : 0,
      steer: Math.max(-1, Math.min(1, rawSteer * this.sensitivity)),
      handbrake: this.keys.has(' ') || (isTouchMode && this.touch.brake),
      nitro: this.keys.has('shift') || this.touch.nitro,
      shiftUp,
      shiftDown,
    };
  }
}
