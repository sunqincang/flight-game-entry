// 邮机 GR-036：奶油橙低多边形螺旋桨飞机。
// 机体用精确锚定的支柱连接（支柱端点正好落在机身与机翼表面，不穿帮）；
// 螺旋桨带转速模糊盘，副翼/升降舵/方向舵随杆量动，翼尖有蒸汽尾迹带，
// 损伤与触地有烟雾粒子池。座舱视角时隐藏机身外部件，只留机头与仪表罩。

import { PALETTE } from './config.js';
import { clamp } from './random.js';

function srgb(tex) {
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 螺旋桨模糊盘贴图：径向渐变的半透明圆盘。
function createPropBlurTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(245, 224, 185, 0.0)');
  grad.addColorStop(0.45, 'rgba(240, 232, 215, 0.16)');
  grad.addColorStop(0.84, 'rgba(230, 120, 56, 0.34)');
  grad.addColorStop(0.95, 'rgba(255, 215, 130, 0.42)');
  grad.addColorStop(1.0, 'rgba(255, 215, 130, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(64, 64, 60, 0, Math.PI * 2);
  ctx.fill();
  return srgb(new THREE.CanvasTexture(canvas));
}

// 机身编号贴纸（GR-036），可带底色（翼面用）或透明（机身侧面用）。
function createMarkingsTexture(text, bgHex = null) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (bgHex) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 256, 64);
  }
  ctx.fillStyle = '#fff3dd';
  ctx.font = '700 40px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 34);
  return srgb(new THREE.CanvasTexture(canvas));
}

// 在两点之间生成一根圆柱支柱，端点精确锚定。
function strutBetween(startVec, endVec, radius, material) {
  const delta = new THREE.Vector3().subVectors(endVec, startVec);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), 6), material);
  mesh.position.copy(startVec).addScaledVector(delta, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  return mesh;
}

export class AircraftRig {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.exteriorGroup = new THREE.Group(); // 座舱视角时整组隐藏
    this.root.add(this.exteriorGroup);

    this.propAngle = 0;
    this.strobeTime = 0;
    this.wheels = [];
    this.smokeTimer = 0;
    this.smokeParticles = [];
    this.cockpitMode = false;
    this.trailLength = 16;
    this.trails = [];

    this._buildAirframe();
    this._buildSmokePool();
    this._buildWingtipTrails();
    scene.add(this.root);
  }

  _buildAirframe() {
    const creamMat = new THREE.MeshStandardMaterial({ color: PALETTE.AIRCRAFT_CREAM, flatShading: true, roughness: 0.44, metalness: 0.08 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: PALETTE.AIRCRAFT_ORANGE, flatShading: true, roughness: 0.42, metalness: 0.1 });
    const darkMat = new THREE.MeshStandardMaterial({ color: PALETTE.AIRCRAFT_DARK, flatShading: true, roughness: 0.62, metalness: 0.28 });
    const brassMat = new THREE.MeshStandardMaterial({ color: PALETTE.AIRCRAFT_BRASS, flatShading: true, roughness: 0.32, metalness: 0.68 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x26445c, emissive: 0x1b2938, emissiveIntensity: 0.25,
      roughness: 0.14, metalness: 0.55, transparent: true, opacity: 0.82,
    });

    const add = (mesh, parent = this.root) => {
      parent.add(mesh);
      return mesh;
    };
    const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

    // 机头整流罩（追尾与座舱视角都可见）。
    const cowling = add(new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.78, 1.85, 10), darkMat));
    cowling.rotation.x = Math.PI / 2;
    cowling.position.set(0, -0.04, -2.55);
    cowling.castShadow = true;

    const cowlBand = add(new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.84, 0.34, 10), orangeMat));
    cowlBand.rotation.x = Math.PI / 2;
    cowlBand.position.set(0, -0.04, -1.68);

    for (const side of [-1, 1]) {
      const pipe = add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.65, 6), darkMat));
      pipe.rotation.x = Math.PI / 2.2;
      pipe.position.set(side * 0.6, -0.34, -2.25);
    }

    // 螺旋桨：黄铜整流锥 + 双叶 + 转速模糊盘。
    this.propGroup = new THREE.Group();
    this.propGroup.position.set(0, -0.04, -3.55);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.64, 10), brassMat);
    spinner.rotation.x = -Math.PI / 2;
    spinner.position.z = -0.22;
    this.propGroup.add(spinner);
    this.propGroup.add(box(0.16, 2.38, 0.04, darkMat));
    for (const ty of [1.06, -1.06]) {
      const tip = box(0.17, 0.25, 0.045, brassMat);
      tip.position.y = ty;
      this.propGroup.add(tip);
    }
    this.propBlurMat = new THREE.MeshBasicMaterial({
      map: createPropBlurTexture(), transparent: true, opacity: 0.72,
      side: THREE.DoubleSide, depthWrite: false,
    });
    const blurDisc = new THREE.Mesh(new THREE.PlaneGeometry(2.58, 2.58), this.propBlurMat);
    blurDisc.position.z = -0.03;
    this.propGroup.add(blurDisc);
    this.root.add(this.propGroup);

    // 仪表罩（座舱视角的前景）。
    const dash = add(box(1.36, 0.42, 0.66, darkMat));
    dash.position.set(0, 0.22, -1.25);

    // ---- 以下为外部件，座舱视角隐藏 ----
    const ext = this.exteriorGroup;

    // The internal view has a separate instrument hood; the full-size cowl blocks the sight line.
    for (const part of [...this.root.children]) if (part !== ext) ext.add(part);
    const cabin = add(box(1.46, 1.24, 2.48, creamMat), ext);
    cabin.position.set(0, 0.04, -0.35);
    cabin.castShadow = true;

    const belly = add(new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 2.35, 6), creamMat), ext);
    belly.rotation.x = Math.PI / 2;
    belly.scale.set(1.02, 1, 0.36);
    belly.position.set(0, -0.52, -0.28);

    // 两段收细的后机身，追尾视角下不显得方。
    const midFuse = add(new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.48, 2.15, 8), creamMat), ext);
    midFuse.rotation.x = Math.PI / 2;
    midFuse.position.set(0, 0.06, 1.9);
    midFuse.castShadow = true;
    const aftFuse = add(new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.19, 2.15, 8), creamMat), ext);
    aftFuse.rotation.x = Math.PI / 2;
    aftFuse.position.set(0, 0.12, 3.95);
    aftFuse.castShadow = true;

    const spine = add(box(0.32, 0.32, 3.65, orangeMat), ext);
    spine.position.set(0, 0.68, 2.15);
    spine.rotation.x = -0.075;

    for (const side of [-1, 1]) {
      const stripe = add(box(0.05, 0.26, 2.52, orangeMat), ext);
      stripe.position.set(side * 0.73, -0.04, -0.35);
    }

    const canopy = add(box(1.3, 0.64, 1.65, glassMat), ext);
    canopy.position.set(0, 0.72, -0.58);
    const roofCap = add(box(1.44, 0.16, 1.72, creamMat), ext);
    roofCap.position.set(0, 1.04, -0.56);
    const pilotHead = add(new THREE.Mesh(new THREE.SphereGeometry(0.23, 7, 6), darkMat), ext);
    pilotHead.position.set(0, 0.76, -0.56);

    // 高置上反翼（翼展 11.2 米）+ 精确锚定的 V 形支柱。
    const wingY = 0.98;
    const dihedral = 0.045;
    for (const side of [-1, 1]) {
      const wingPanel = new THREE.Group();
      wingPanel.position.set(side * 0.6, wingY, -0.55);
      wingPanel.rotation.z = side * dihedral;

      const mainWing = box(5.1, 0.19, 1.66, creamMat);
      mainWing.position.x = side * 2.55;
      mainWing.castShadow = true;
      mainWing.receiveShadow = true;
      wingPanel.add(mainWing);
      const trim = box(0.105,0.2,1.68,orangeMat);
      trim.position.x = side*3.77;
      wingPanel.add(trim);
      const flap = box(2.05,0.085,0.29,creamMat);
      flap.position.set(side*1.44,-0.015,0.98);
      wingPanel.add(flap);

      const tipStripe = box(1.18, 0.21, 1.69, orangeMat);
      tipStripe.position.x = side * 4.54;
      wingPanel.add(tipStripe);

      const tipCap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.62, 6), orangeMat);
      tipCap.rotation.x = Math.PI / 2;
      tipCap.position.set(side * 5.14, 0, 0);
      wingPanel.add(tipCap);

      const aileron = box(1.75, 0.11, 0.38, orangeMat);
      aileron.position.set(side * 3.48, -0.02, 0.96);
      wingPanel.add(aileron);
      if (side < 0) this.leftAileron = aileron;
      else this.rightAileron = aileron;

      // 翼尖航行灯：左红右绿。
      const navMat = new THREE.MeshBasicMaterial({ color: side < 0 ? 0xff4038 : 0x3dff8b });
      const navBulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), navMat);
      navBulb.position.set(side * 5.22, 0.02, -0.2);
      wingPanel.add(navBulb);
      if (side < 0) this.portNavMat = navMat;
      else this.starboardNavMat = navMat;

      ext.add(wingPanel);

      const strutLower = new THREE.Vector3(side * 0.72, -0.46, -0.58);
      const strutUpper = new THREE.Vector3(side * 2.85, wingY + Math.sin(dihedral) * 2.25 - 0.06, -0.58);
      ext.add(strutBetween(strutLower, strutUpper, 0.042, darkMat));
    }

    const landingLamp = add(
      new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 6), new THREE.MeshBasicMaterial({ color: 0xfff5d4 })),
      ext
    );
    landingLamp.position.set(-2.3, 1.04, -1.39);

    // GR-036 编号：机身两侧 + 右翼上表面。
    const sideBadgeMat = new THREE.MeshBasicMaterial({ map: createMarkingsTexture('GR-036'), transparent: true, depthWrite: false });
    for (const side of [-1, 1]) {
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.38), sideBadgeMat);
      badge.position.set(side * 0.77, -0.04, -0.35);
      badge.rotation.y = (side * Math.PI) / 2;
      ext.add(badge);
    }
    const wingBadge = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 0.42),
      new THREE.MeshBasicMaterial({ map: createMarkingsTexture('GR-036', '#df4f23') })
    );
    wingBadge.rotation.x = -Math.PI / 2;
    wingBadge.position.set(2.35, 1.17, -0.55);
    ext.add(wingBadge);

    // 尾翼：平尾 + 升降舵、垂尾 + 方向舵 + 尾部频闪灯。
    const hStab = add(box(3.65, 0.13, 0.96, creamMat), ext);
    hStab.position.set(0, 0.36, 4.46);
    hStab.castShadow = true;
    this.elevator = add(box(3.45, 0.1, 0.42, orangeMat), ext);
    this.elevator.position.set(0, 0.36, 5.06);

    const vFin = add(box(0.16, 1.88, 1.24, creamMat), ext);
    vFin.position.set(0, 1.18, 4.35);
    vFin.castShadow = true;
    const finCap = add(box(0.18,0.22,1.26,orangeMat),ext);
    finCap.position.set(0,1.93,4.35);
    for (const side of [-1,1]) {
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(1.07,0.27),sideBadgeMat);
      badge.position.set(side*0.085,1.5,4.35);
      badge.rotation.y=side*Math.PI/2;
      ext.add(badge);
    }
    this.rudder = add(box(0.14, 1.76, 0.54, orangeMat), ext);
    this.rudder.position.set(0, 1.18, 5.1);

    this.tailStrobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tailStrobe = add(new THREE.Mesh(new THREE.SphereGeometry(0.14, 6, 6), this.tailStrobeMat), ext);
    tailStrobe.position.set(0, 2.14, 4.55);

    // 固定式起落架：支腿、机轮与整流罩 + 尾轮。
    for (const side of [-1, 1]) {
      ext.add(strutBetween(new THREE.Vector3(side * 0.66, -0.46, -0.95), new THREE.Vector3(side * 1.42, -1.17, -0.95), 0.055, darkMat));
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 12), darkMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(side * 1.42, -1.17, -0.95);
      ext.add(wheel);
      this.wheels.push(wheel);
      const fairing = add(box(0.34, 0.36, 0.94, orangeMat), ext);
      fairing.position.set(side * 1.42, -1.07, -0.92);
    }
    const tailWheel = add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 8), darkMat), ext);
    tailWheel.rotation.z = Math.PI / 2;
    tailWheel.position.set(0, -0.4, 4.55);
  }

  _buildSmokePool() {
    const geom = new THREE.DodecahedronGeometry(0.72, 0);
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x3b3835, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.smokeParticles.push({ mesh, mat, life: 0, maxLife: 1, grow: 1.8, vel: new THREE.Vector3() });
    }
  }

  // 尾迹带贴图：横向羽化、纵向渐隐的蒸汽带。
  _createVaporRibbonTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(64, 16);
    for (let y = 0; y < 16; y++) {
      const cross = Math.sin(((y + 0.5) / 16) * Math.PI);
      for (let x = 0; x < 64; x++) {
        const u = x / 63; // 0 = 翼尖，1 = 尾端
        const along = Math.pow(1 - u, 2.6) * Math.min(1, u * 10);
        const idx = (y * 64 + x) * 4;
        img.data[idx] = 255;
        img.data[idx + 1] = 244;
        img.data[idx + 2] = 222;
        img.data[idx + 3] = Math.round(clamp(cross * cross * along * 255, 0, 255));
      }
    }
    ctx.putImageData(img, 0, 0);
    return srgb(new THREE.CanvasTexture(canvas));
  }

  _buildWingtipTrails() {
    const ribbonTex = this._createVaporRibbonTexture();
    const N = this.trailLength;
    const indices = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }

    for (const side of [-1, 1]) {
      const positions = new Float32Array(N * 2 * 3);
      const uvs = new Float32Array(N * 2 * 2);
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        uvs.set([u, 0, u, 1], i * 4);
      }
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
      geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geom.setIndex(indices);

      const mat = new THREE.MeshBasicMaterial({
        map: ribbonTex, transparent: true, opacity: 0,
        side: THREE.DoubleSide, depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.frustumCulled = false;
      this.scene.add(mesh);

      const history = [];
      for (let i = 0; i < N; i++) history.push({ pos: new THREE.Vector3(), sideVec: new THREE.Vector3(1, 0, 0) });

      this.trails.push({
        side,
        localTip: new THREE.Vector3(side * 5.72, 1.22, -0.45),
        positions,
        history,
        geom,
        mat,
        line: mesh,
        initialized: false,
      });
    }
  }

  // 把历史点列写成带状网格：越往后带子越宽，模拟蒸汽扩散。
  _writeTrailMesh(tr) {
    const N = this.trailLength;
    for (let i = 0; i < N; i++) {
      const h = tr.history[i];
      const frac = i / (N - 1);
      const halfW = 0.14 + frac * 0.55;
      const base = i * 6;
      tr.positions[base + 0] = h.pos.x - h.sideVec.x * halfW;
      tr.positions[base + 1] = h.pos.y - h.sideVec.y * halfW;
      tr.positions[base + 2] = h.pos.z - h.sideVec.z * halfW;
      tr.positions[base + 3] = h.pos.x + h.sideVec.x * halfW;
      tr.positions[base + 4] = h.pos.y + h.sideVec.y * halfW;
      tr.positions[base + 5] = h.pos.z + h.sideVec.z * halfW;
    }
    tr.geom.attributes.position.needsUpdate = true;
  }

  setCockpitMode(enabled) {
    this.cockpitMode = Boolean(enabled);
    this.exteriorGroup.visible = !this.cockpitMode;
    for (const t of this.trails) t.line.visible = !this.cockpitMode;
  }

  _spawnSmoke(origin, { heavy = false, color = null, life = null, scale = null, grow = 1.9, vel = null } = {}) {
    const slot = this.smokeParticles.find((p) => p.life <= 0);
    if (!slot) return;
    slot.life = life ?? (heavy ? 1.5 : 1.05);
    slot.maxLife = slot.life;
    slot.grow = grow;
    slot.mesh.position.copy(origin);
    slot.mesh.scale.setScalar(scale ?? (heavy ? 1.4 : 0.85));
    slot.mat.color.setHex(color ?? (heavy ? 0x2a2420 : 0x544f4b));
    slot.mat.opacity = heavy ? 0.65 : 0.44;
    slot.mesh.visible = true;
    if (vel) slot.vel.copy(vel);
    else slot.vel.set((Math.random() - 0.5) * 3.5, 2.2 + Math.random() * 2.4, (Math.random() - 0.5) * 3.5);
  }

  spawnTouchdownSmoke(state, sinkRate = 1.5) {
    this.root.updateMatrixWorld(true);
    const puffs = sinkRate > 2.6 ? 6 : 4;
    for (let i = 0; i < puffs; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const wheelWorld = new THREE.Vector3(side * 1.42, -1.52, -0.95).applyMatrix4(this.root.matrixWorld);
      this._spawnSmoke(wheelWorld, {
        color: 0xe8e2d8,
        life: 0.72 + Math.random() * 0.25,
        scale: 0.65 + clamp(sinkRate * 0.14, 0, 0.5),
        grow: 2.6,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.0 + side * 1.4, 1.1 + Math.random() * 1.4, (Math.random() - 0.5) * 3.0),
      });
    }
  }

  // 摆拍时瞬间铺好尾迹：沿航迹反方向按坡度弯曲排点。
  seedWingtipTrails(state) {
    this.root.updateMatrixWorld(true);
    const cp = Math.cos(state.pitch);
    const fwd = new THREE.Vector3(Math.sin(state.heading) * cp, Math.sin(state.pitch), -Math.cos(state.heading) * cp).normalize();
    const right = new THREE.Vector3(Math.cos(state.heading), 0, Math.sin(state.heading));
    const wingAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion).normalize();

    for (const tr of this.trails) {
      const tipWorld = tr.localTip.clone().applyMatrix4(this.root.matrixWorld);
      for (let i = 0; i < this.trailLength; i++) {
        const back = i * 0.85;
        const curve = Math.sin(state.bank) * back * back * 0.011;
        tr.history[i].pos.copy(tipWorld).addScaledVector(fwd, -back).addScaledVector(right, curve);
        tr.history[i].sideVec.copy(wingAxis);
      }
      this._writeTrailMesh(tr);
      tr.mat.opacity = 0.32;
      tr.initialized = true;
      tr.line.visible = !this.cockpitMode;
    }
  }

  clearSmoke() {
    for (const p of this.smokeParticles) {
      p.life = 0;
      p.mesh.visible = false;
    }
    for (const tr of this.trails) {
      tr.initialized = false;
      tr.mat.opacity = 0;
    }
  }

  // 每步把物理状态同步到模型：姿态、桨速、舵面、灯光、尾迹与烟雾。
  sync(state, input, dt) {
    this.root.position.copy(state.position);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.set(state.pitch, -state.heading, -state.bank);

    // 失速/超速时的机体抖振。
    if ((state.isStalling || state.isOverspeed || state.stallBuffet > 0.18) && !state.onGround && !state.crashed) {
      const mag = state.isStalling ? 0.032 : Math.max(state.isOverspeed ? 0.018 : 0, (state.stallBuffet || 0) * 0.022);
      const t = state.time || 0;
      this.root.rotation.z += Math.sin(t * 48) * mag;
      this.root.rotation.x += Math.cos(t * 39) * mag * 0.5;
    }

    const rpm = state.fuel > 0 && !state.crashed ? 0.2 + state.throttle * 0.8 : state.speed / 95;
    this.propAngle += dt * (8 + rpm * 52);
    this.propGroup.rotation.z = this.propAngle;
    this.propBlurMat.opacity = clamp((rpm - 0.15) * 0.88, 0.05, 0.78);

    const rollCmd = input ? input.roll : 0;
    const pitchCmd = input ? input.pitch : 0;
    this.leftAileron.rotation.x = clamp(rollCmd * 0.45, -0.45, 0.45);
    this.rightAileron.rotation.x = clamp(-rollCmd * 0.45, -0.45, 0.45);
    this.elevator.rotation.x = clamp(-pitchCmd * 0.42, -0.42, 0.42);
    this.rudder.rotation.y = clamp(-rollCmd * 0.28, -0.3, 0.3);

    this.strobeTime += dt;
    const flash = this.strobeTime % 1.35 < 0.09;
    this.tailStrobeMat.color.setHex(flash ? 0xffffff : 0x5c5346);
    if (this.portNavMat && this.starboardNavMat) {
      const navPulse = this.strobeTime % 1.35 < 0.22;
      this.portNavMat.color.setHex(navPulse ? 0xff453a : 0x992620);
      this.starboardNavMat.color.setHex(navPulse ? 0x43ff92 : 0x22824b);
    }

    if (state.onGround) {
      for (const wheel of this.wheels) wheel.rotateY((dt * state.speed) / 0.38);
    }

    // 翼尖尾迹：空中且速度足够时按坡度与速度决定浓淡。
    this.root.updateMatrixWorld(true);
    const trailTargetOpacity =
      !state.onGround && !state.crashed && state.speed > 34
        ? clamp((Math.abs(state.bank) * 0.65 + (state.speed - 36) / 65) * 0.42, 0.06, 0.36)
        : 0;
    const wingAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion).normalize();
    for (const tr of this.trails) {
      const tipWorld = tr.localTip.clone().applyMatrix4(this.root.matrixWorld);
      if (!tr.initialized || state.onGround) {
        for (let i = 0; i < this.trailLength; i++) {
          tr.history[i].pos.copy(tipWorld);
          tr.history[i].sideVec.copy(wingAxis);
        }
        tr.initialized = !state.onGround;
      } else {
        for (let i = this.trailLength - 1; i > 0; i--) {
          tr.history[i].pos.copy(tr.history[i - 1].pos);
          tr.history[i].sideVec.copy(tr.history[i - 1].sideVec);
        }
        tr.history[0].pos.copy(tipWorld);
        tr.history[0].sideVec.copy(wingAxis);
      }
      this._writeTrailMesh(tr);
      tr.mat.opacity += (trailTargetOpacity - tr.mat.opacity) * Math.min(1, dt * 6);
    }

    // 损伤冒烟：伤得越重冒得越密，坠毁后最浓。
    if (state.damage > 30 || state.crashed) {
      this.smokeTimer -= dt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = state.crashed ? 0.06 : clamp(0.24 - state.damage * 0.0018, 0.05, 0.22);
        const emitPos = new THREE.Vector3(0, 0.1, -2.2).applyMatrix4(this.root.matrixWorld);
        this._spawnSmoke(emitPos, { heavy: state.crashed || state.damage > 70 });
      }
    }

    for (const p of this.smokeParticles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.addScalar(dt * p.grow);
      p.mat.opacity = (p.life / p.maxLife) * 0.52;
    }
  }
}
