// 相机台：追尾、座舱与结算环绕三种视角。
// 追尾视角带速度感知的拉远与部分坡度回声（24%），让转弯有感觉又不跟飞行员抢方向；
// 触地有弹簧式颠簸，失速/超速/撞击带微震动。封面与结算有专用取景函数。

import { clamp, lerp } from './random.js';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'chase'; // 'chase' | 'cockpit' | 'orbit'
    this.currentPos = new THREE.Vector3(0, 26, 155);
    this.currentLook = new THREE.Vector3(0, 18, 80);
    this.currentRoll = 0;
    this.shake = 0;
    this.orbitAngle = 0.65;
    this.elastic = 0; // 触地颠簸的弹簧位移
    this.bumpVelocity = 0;
    this.clock = 0;
  }

  toggleMode() {
    this.mode = this.mode === 'cockpit' ? 'chase' : 'cockpit';
    return this.mode;
  }

  setMode(mode) {
    this.mode = mode;
  }

  reset(mode = 'chase') {
    this.mode = mode;
    this.clock = this.shake = this.elastic = this.bumpVelocity = this.currentRoll = 0;
    this.orbitAngle = 0.65;
    this.camera.fov = 59;
    this.camera.updateProjectionMatrix();
  }

  addShake(amount) {
    this.shake = Math.min(1.6, this.shake + amount);
  }

  touchdown(sinkRate) {
    this.bumpVelocity -= clamp(0.7 + sinkRate * 0.4, 0.65, 2.7);
  }

  _forwardVector(state) {
    const cp = Math.cos(state.pitch);
    return new THREE.Vector3(
      Math.sin(state.heading) * cp,
      Math.sin(state.pitch),
      -Math.cos(state.heading) * cp
    ).normalize();
  }

  _cockpitPose(state) {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(state.pitch, -state.heading, -state.bank, 'YXZ')
    );
    this.cockpitRotation = q;
    const offset = new THREE.Vector3(0, 0.94, -0.44).applyQuaternion(q);
    this.currentPos.copy(state.position).add(offset);
    this.currentLook.copy(this.currentPos).addScaledVector(this._forwardVector(state), 140);
    this.currentRoll = -state.bank;
  }

  // 立即对齐到飞机（起飞、摆拍时用，避免相机从远处滑过来）。
  snapToAircraft(state) {
    if (this.mode === 'cockpit') {
      this._cockpitPose(state);
    } else {
      const fwd = this._forwardVector(state);
      // 飞机压在画面下中三分之一，前方航环与跑道有呼吸空间。
      this.currentPos.copy(state.position).addScaledVector(fwd, -17.5).add(new THREE.Vector3(0, 5.1, 0));
      this.currentLook.copy(state.position).addScaledVector(fwd, 34).add(new THREE.Vector3(0, 1.8, 0));
      this.currentRoll = -state.bank * 0.24;
    }
    this._applyToCamera(state.speed);
  }

  // 封面取景：右后方 3/4 追尾，飞机与金色航环之间留出空隙。
  frameCover(state, target) {
    const fwd = this._forwardVector(state);
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x).normalize();
    this.mode = 'chase';
    this.currentPos.copy(state.position).addScaledVector(fwd, -15.2).addScaledVector(right, 2.3);
    this.currentPos.y += 3.55;
    this.currentLook.copy(state.position).lerp(target, 0.31);
    this.currentLook.y = state.position.y + 0.65;
    this.currentRoll = -state.bank * 0.17;
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
    this._applyToCamera(state.speed);
  }

  // An elevated quartering view keeps the aeroplane and the release point in frame.
  observe(state, target, crate) {
    const p = state.position;
    const forward = new THREE.Vector3(Math.sin(state.heading), 0, -Math.cos(state.heading));
    const right = new THREE.Vector3(-forward.z,0,forward.x);
    const focus = target.clone();
    if (crate) focus.lerp(crate.pos,0.24);
    const range = p.distanceTo(focus);
    const d = clamp(range * 1.05, 62, 470);
    this.currentLook.copy(p).lerp(focus,0.49);
    this.currentPos.copy(this.currentLook).addScaledVector(forward,-d*0.59).addScaledVector(right,-d*0.94);
    this.currentPos.y = p.y + d*0.24;
    this.currentRoll = 0;
    this._applyToCamera(state.speed);
  }

  update(state, dt) {
    this.clock += dt;
    // 触地弹簧：刚度 122、阻尼 12，一次颠簸约半秒收敛。
    this.bumpVelocity += (-this.elastic * 122 - this.bumpVelocity * 12) * dt;
    this.elastic += this.bumpVelocity * dt;
    this.shake = Math.max(0, this.shake - dt * 2.2);

    if (this.mode === 'orbit') {
      this.orbitAngle += dt * 0.16;
      const dist = 24;
      this.currentPos.set(
        state.position.x + Math.cos(this.orbitAngle) * dist,
        state.position.y + 7.5,
        state.position.z + Math.sin(this.orbitAngle) * dist
      );
      this.currentLook.set(state.position.x, state.position.y + 1.5, state.position.z);
      this.currentRoll = 0;
      this._applyToCamera(38);
      return;
    }

    const smooth = 1 - Math.exp(-dt * 7.2);
    if (this.mode === 'cockpit') {
      this._cockpitPose(state);
    } else {
      const fwd = this._forwardVector(state);
      const pullBack = 16.5 + clamp(state.speed / 28, 0, 2.8); // 越快拉得越远
      const liftUp = 4.9 + clamp(-state.pitch * 3.2, -1.2, 1.8);
      const targetPos = state.position.clone().addScaledVector(fwd, -pullBack).add(new THREE.Vector3(0, liftUp, 0));

      // 视线带一点转弯预判：朝坡度方向提前看。
      const anticipation = state.heading + clamp(state.bank * 0.29, -0.32, 0.32);
      const ahead = new THREE.Vector3(Math.sin(anticipation), fwd.y * 0.75, -Math.cos(anticipation));
      const targetLook = state.position.clone().addScaledVector(ahead, 36).add(new THREE.Vector3(0, 1.7, 0));
      targetPos.x += Math.cos(anticipation) * state.bank * 1.9;
      targetPos.z += Math.sin(anticipation) * state.bank * 1.9;

      this.currentPos.lerp(targetPos, smooth);
      this.currentLook.lerp(targetLook, smooth * 1.15);
      this.currentRoll = lerp(this.currentRoll, -state.bank * 0.24, 1 - Math.exp(-dt * 5.2));
    }

    // 抖动合成：撞击残震 + 失速抖振 + 超速颤振 + 座舱内的发动机微震。
    let totalShake = this.shake;
    if (!state.onGround) totalShake += (state.stallBuffet || 0) * 0.19;
    if (state.isStalling && !state.onGround) totalShake += 0.18;
    if (this.mode === 'cockpit') totalShake += 0.035 * state.throttle;
    if (state.isOverspeed && !state.onGround) totalShake += 0.14;

    this._applyToCamera(state.speed, totalShake);
  }

  _applyToCamera(speed, totalShake = 0) {
    const cam = this.camera;
    const targetFov =
      this.mode === 'cockpit'
        ? 66 + clamp((speed - 35) * 0.18, -3, 8)
        : 57 + clamp((speed - 26) * 0.12, 0, 5);
    if (Math.abs(cam.fov - targetFov) > 0.05) {
      cam.fov = lerp(cam.fov, targetFov, 0.12);
      cam.updateProjectionMatrix();
    }

    cam.position.copy(this.currentPos);
    cam.position.y += this.elastic;
    if (totalShake > 0.001) {
      cam.position.x += Math.sin(this.clock * 127) * totalShake * 0.35;
      cam.position.y += Math.sin(this.clock * 149 + 0.7) * totalShake * 0.35;
    }

    cam.up.set(0,1,0);
    if (this.mode === 'cockpit') {
      cam.quaternion.copy(this.cockpitRotation);
    } else {
      cam.lookAt(this.currentLook);
      cam.rotateZ(this.currentRoll);
    }
  }
}
