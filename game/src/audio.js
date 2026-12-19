// 程序化音效：全部用 WebAudio 合成，不加载任何音频文件。
// 发动机轰鸣（锯齿+三角双振荡器过低通）、风噪（带通噪声）、失速警告蜂鸣、
// 穿环琶音、空投下滑音、触地、擦壁、坠毁与胜利旋律。
// 初始化失败时静默降级，绝不让音频拖垮游戏主循环。

import { clamp, SeededRandom } from './random.js';

export class FlightAudio {
  constructor(seed = 202604) {
    this.random = new SeededRandom(seed + 581);
    this.ctx = null;
    this.muted = false;
    this.running = false;
    this.masterGain = null;
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.windGain = null;
    this.windFilter = null;
    this.stallTimer = 0;
    this.volume = 0.42;
  }

  init() {
    try {
      this._init();
    } catch {
      this.running = false;
      this.ctx = null;
      this.masterGain = null;
    }
  }

  _init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(this.ctx.destination);

    // 发动机层：锯齿波基频 + 三角波倍频，过暖色低通。
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 240;
    this.engineFilter.Q.value = 1.6;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0001;
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 54;
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 108;
    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc1.start();
    this.engineOsc2.start();

    // 风噪层：2 秒循环噪声过带通，频率与增益随空速走。
    const bufferSize = this.ctx.sampleRate * 2;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = this.random.next() * 2 - 1;
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    noiseSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 0.7;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.0001;
    noiseSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    noiseSrc.start();

    this.running = true;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(flag) {
    this.muted = Boolean(flag);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(value) {
    this.volume = clamp(Number(value), 0, 1);
    this.setMuted(this.muted);
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  silenceFlightLoop() {
    if (!this.running || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.0001, t, 0.08);
    this.windGain.gain.setTargetAtTime(0.0001, t, 0.08);
  }

  updateFlight(state, dt) {
    if (!this.running || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;

    const engineAlive = state.fuel > 0 && !state.crashed;
    const effThrottle = engineAlive ? state.throttle : 0;
    const baseFreq = engineAlive ? 46 + effThrottle * 86 + (state.speed / 80) * 18 : 26;

    this.engineOsc1.frequency.setTargetAtTime(baseFreq, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(baseFreq * 1.98, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(160 + effThrottle * 420, t, 0.06);
    this.engineGain.gain.setTargetAtTime(engineAlive ? 0.08 + effThrottle * 0.16 : 0.004, t, 0.06);

    const speedNorm = clamp(state.speed / 72, 0, 1.2);
    this.windFilter.frequency.setTargetAtTime(320 + speedNorm * 980, t, 0.06);
    this.windGain.gain.setTargetAtTime(0.015 + speedNorm * speedNorm * 0.13, t, 0.06);

    // 失速警告：每 0.24 秒一声方波蜂鸣。
    if (state.isStalling && !state.onGround && !state.crashed) {
      this.stallTimer -= dt;
      if (this.stallTimer <= 0) {
        this.stallTimer = 0.24;
        this._beep(860, 0.12, 'square', 0.09);
      }
    } else {
      this.stallTimer = 0;
    }
  }

  _beep(freq, duration, type = 'sine', volume = 0.14, delay = 0) {
    if (!this.running || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  // 穿环琶音：COMBO 越高音高越高，居中度高再加一颗高音。
  playRingPass(precision = 1, combo = 1) {
    const base = 440 * Math.pow(2, (combo - 1) * 0.8);
    this._beep(base, 0.16, 'triangle', 0.16, 0);
    this._beep(base * 1.25, 0.18, 'triangle', 0.15, 0.07);
    if (precision > 0.72) this._beep(base * 1.5, 0.24, 'sine', 0.16, 0.14);
  }

  playCrateDrop() {
    if (!this.running || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(640, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.32);
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.36);
  }

  playTouchdown(sinkRate = 0, crashed = false) {
    const hard = sinkRate > 2.6 || crashed;
    if (crashed) this._beep(65, 0.35, 'square', 0.15);
    if (!this.running || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = hard ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(crashed ? 94 : hard ? 140 : 190, t);
    osc.frequency.exponentialRampToValueAtTime(48, t + (hard ? 0.28 : 0.16));
    g.gain.setValueAtTime(hard ? 0.28 : 0.16, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (hard ? 0.3 : 0.18));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  playScrape() {
    this._beep(185, 0.14, 'sawtooth', 0.18, 0);
    this._beep(115, 0.18, 'square', 0.12, 0.04);
  }

  playCrash() {
    if (!this.running || !this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    // 低频撞击 + 衰减噪声爆裂。
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(28, t + 0.65);
    og.gain.setValueAtTime(0.35, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.72);

    const len = Math.floor(this.ctx.sampleRate * 0.55);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (this.random.next() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.5);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.32, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    src.connect(f);
    f.connect(ng);
    ng.connect(this.masterGain);
    src.start(t);
  }

  playSuccessFanfare() {
    const notes = [392.0, 493.88, 587.33, 783.99]; // G4 B4 D5 G5
    notes.forEach((freq, idx) => {
      this._beep(freq, idx === notes.length - 1 ? 0.55 : 0.22, 'triangle', 0.16, idx * 0.11);
    });
  }
}
