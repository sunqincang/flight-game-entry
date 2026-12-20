// 输入层：把键盘（与可选的鼠标杆）翻译成归一化的飞行指令。
// 离散动作（切视角、暂停、静音、确认、空投、数字键油门）走回调，
// 连续量（俯仰、滚转、油门增减、刹车）由 sample() 每步采样。

import { clamp } from './random.js';

const PREVENT_DEFAULT_CODES = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];

export class InputController {
  constructor(domElement) {
    this.domElement = domElement;
    this.keys = new Set();
    this.mouseYokeEnabled = false;
    this.invertPitch = false;
    this.mouseX = 0;
    this.mouseY = 0;
    this.hasInteracted = false;
    this.active = false;
    this.anchor = null;

    this.callbacks = {
      onToggleCamera: null,
      onTogglePause: null,
      onToggleMute: null,
      onConfirm: null,
      onAction: null,
      onQuickThrottle: null,
      onFirstInteract: null,
    };

    this._onKeyDown = (e) => this._handleKeyDown(e);
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onMouseMove = (e) => this._handleMouseMove(e);
    this._onPointerDown = () => this._notifyFirstInteract();
    this._onBlur = () => this.reset(false);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('blur', this._onBlur);
  }

  // 浏览器要求用户手势后才能出声：第一次交互时通知上层初始化音频。
  _notifyFirstInteract() {
    if (this.hasInteracted) return;
    this.hasInteracted = true;
    if (this.callbacks.onFirstInteract) this.callbacks.onFirstInteract();
  }

  reset(active) {
    this.active = active;
    this.keys.clear();
    this.anchor = null;
    this.mouseX = this.mouseY = 0;
  }

  _handleMouseMove(e) {
    if (!this.active || !this.mouseYokeEnabled) return;
    if (!this.anchor) this.anchor = {x:e.clientX,y:e.clientY};
    const nx = (e.clientX - this.anchor.x) / Math.min(260, window.innerWidth*0.29);
    const ny = (e.clientY - this.anchor.y) / Math.min(180, window.innerHeight*0.28);
    // 中央小死区，避免手抖带偏航线。
    this.mouseX = Math.abs(nx) < 0.08 ? 0 : clamp((nx - Math.sign(nx) * 0.08) / 0.82, -1, 1);
    this.mouseY = Math.abs(ny) < 0.08 ? 0 : clamp((ny - Math.sign(ny) * 0.08) / 0.82, -1, 1);
  }

  _handleKeyDown(e) {
    this._notifyFirstInteract();
    const code = e.code;
    if (e.metaKey || e.altKey) return;
    if (e.repeat) {
      if (this.active && (PREVENT_DEFAULT_CODES.includes(code) || e.ctrlKey)) e.preventDefault();
      return;
    }
    if (!this.active && !['Escape','KeyP','KeyM','Enter'].includes(code)) return;
    if (!this.active && code === 'Enter' && e.target?.closest?.('button,input,select')) return;
    if (this.active && (PREVENT_DEFAULT_CODES.includes(code) || e.ctrlKey)) e.preventDefault();

    const isFresh = !this.keys.has(code);
    this.keys.add(code);
    if (!isFresh) return; // 长按重复触发不算新动作

    const cb = this.callbacks;
    if (code === 'KeyV') cb.onObserve?.();
    else if (code === 'KeyC') cb.onToggleCamera?.();
    else if (code === 'KeyP' || code === 'Escape') cb.onTogglePause?.();
    else if (code === 'KeyM') cb.onToggleMute?.();
    else if (code === 'Enter') cb.onConfirm?.();
    else if (code === 'Space') cb.onAction?.();
    else if (code.startsWith('Digit') && cb.onQuickThrottle) {
      const digit = Number(code.slice(5));
      if (!Number.isNaN(digit)) {
        // 0 = 0%，1..8 = 数字/9，9 = 100%。
        cb.onQuickThrottle(digit === 0 ? 0 : digit === 9 ? 1.0 : digit / 9);
      }
    }
  }

  // 当前连续指令。默认真实杆感：W/↑ 推杆低头，S/↓ 拉杆抬头。
  sample() {
    const pushNose = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const pullNose = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const bankLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const bankRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');

    if (!this.active) return {pitch:0,roll:0,throttleDelta:0,brake:false};
    let pitch = 0;
    if (pushNose) pitch -= 1;
    if (pullNose) pitch += 1;
    if (this.invertPitch) pitch = -pitch;

    let roll = 0;
    if (bankRight) roll += 1;
    if (bankLeft) roll -= 1;

    if (this.mouseYokeEnabled) {
      const mousePitch = this.invertPitch ? -this.mouseY : this.mouseY;
      pitch = clamp(pitch + mousePitch * 0.9, -1, 1);
      roll = clamp(roll + this.mouseX * 0.95, -1, 1);
    }

    let throttleDelta = 0;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyR')) {
      throttleDelta += 1;
    }
    if (this.keys.has('ControlLeft') || this.keys.has('ControlRight') || this.keys.has('KeyF')) {
      throttleDelta -= 1;
    }

    return { pitch, roll, throttleDelta, brake: this.keys.has('Space') };
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('blur', this._onBlur);
  }
}
