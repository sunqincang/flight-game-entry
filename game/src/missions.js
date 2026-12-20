// 任务系统：三项任务的定义与航线、穿环判定、空投三箱计分、
// COMBO 连环倍率、峡谷低空倍率、结算评分与 S/A/B/C 评级、最佳成绩存档。
// 穿环判定用线段与航环平面的交点算偏心距，高速下也不会漏判。

import { FlightRecorder } from './flight-recorder.js';
import { WORLD, STORAGE_KEY } from './config.js';
import { DROP_RADIUS } from './navigation.js';
import { predictCrate, releaseState, stepCrate } from './supply-physics.js';
import { RingEffects } from './ring-effects.js';
import { clamp } from './random.js';
import { createSkyRingMesh, setSkyRingState, getCanyonCenterX, sampleTerrainHeight } from './terrain.js';

export const MISSION_CATALOG = {
  rings: {
    id: 'rings',
    code: 'MISSION 01 · ARCHIPELAGO MAIL RUN',
    name: '群岛邮环',
    summary: '依次穿过 8 个金色空中信标环，掠过翡翠群岛与日落海面，最后对准 36 号跑道平稳着陆。',
    checklist: [
      '起飞后按顺序穿过 8 个发光金色航环（越靠近环心精准度得分越高）',
      '合理管理油门与坡度转弯，避免低速大坡度失速或耗尽燃油',
      '穿完最后一环后对准主岛跑道平稳接地，按空格刹车停稳即完成任务',
    ],
    parTime: 162,
    startMode: 'runway',
  },
  airdrop: {
    id: 'airdrop',
    code: 'MISSION 02 · LIGHTHOUSE AIR-DROP',
    name: '灯塔空投',
    summary: '驾机北上飞抵灯塔岛上空，在合适高度按空格投下带降落伞的补给箱，随后返航降落主岛跑道。',
    checklist: [
      '沿航向指引飞往北方灯塔岛的橙白十字空投区',
      '离地 25–155 m 内，预测圈变绿时按空格。三箱独立计分，18 m 内另有靶心奖。',
      '三箱投完并至少命中一箱后返航；也可放弃剩余箱，但只结算已命中的箱',
    ],
    parTime: 190,
    startMode: 'runway',
  },
  canyon: {
    id: 'canyon',
    code: 'MISSION 03 · AMBER CANYON SKIM',
    name: '琥珀峡谷',
    summary: '低空切入西方琥珀峡谷，连续穿过 7 个贴水低空环；飞得越低倍率越高，切忌擦碰岩壁，出谷后返航降落。',
    checklist: [
      '沿西侧峡谷入口切入，依次穿过 7 个低空金色信标环',
      '穿环时保持低高度可获得最高 ×2.8 低空倍率加分，擦碰岩壁将累积机体损伤',
      '驶出峡谷后右转返航主岛跑道，安全着陆停稳完成结算',
    ],
    parTime: 158,
    startMode: 'canyon_entry',
  },
};

function buildRingRoute(missionId) {
  if (missionId === 'rings') {
    // 8 环逆时针绕翡翠群岛，第 5 环朝向落日（也是封面环），末环对准 36 号跑道进近。
    return [
      { x: 0, y: 78, z: -430, radius: 24, heading: 0.25 },
      { x: 320, y: 125, z: -720, radius: 24, heading: 0.95 },
      { x: 760, y: 150, z: -610, radius: 24, heading: 1.72 },
      { x: 860, y: 165, z: -130, radius: 24, heading: 2.95 },
      { x: 460, y: 145, z: -260, radius: 24, heading: 5.38 },
      { x: 185, y: 128, z: 210, radius: 24, heading: 3.65 },
      { x: 20, y: 95, z: 620, radius: 24, heading: 5.95 },
      { x: 0, y: 37, z: 390, radius: 27, heading: 0.0 },
    ];
  }
  if (missionId === 'canyon') {
    // 7 个低空环沿峡谷中线北上，朝向由中线走向决定。
    const zStops = [250, 75, -100, -280, -470, -660, -860];
    const heights = [42, 34, 32, 30, 34, 36, 46];
    return zStops.map((z, idx) => {
      const cx = getCanyonCenterX(z);
      const dx = getCanyonCenterX(z - 80) - cx;
      return { x: cx, y: heights[idx], z, radius: 21, heading: Math.atan2(dx, 80) };
    });
  }
  return [];
}

export function loadBestScores() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

export function saveBestScore(missionId, score, rank) {
  try {
    const all = loadBestScores();
    const prev = all[missionId];
    const isNewBest = !prev || score > prev.score;
    if (isNewBest) {
      all[missionId] = { score, rank };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    }
    return { isNewBest, best: all[missionId] };
  } catch {
    return { isNewBest: false, best: { score, rank } };
  }
}

// 预测落点标记：贴地圆环 + 中心点，入区变绿、区外琥珀。
function buildImpactMarker() {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffd283, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 7.2, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 20;
  const dot = new THREE.Mesh(new THREE.CircleGeometry(1.3, 20), ringMat.clone());
  dot.rotation.x = -Math.PI / 2;
  dot.renderOrder = 20;
  group.add(ring, dot);
  return group;
}

// 补给箱：橙色箱体 + 白条纹 + 降落伞（开伞后可见）。
function buildCrateMesh() {
  const group = new THREE.Group();
  const crate = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.2, 2.6),
    new THREE.MeshStandardMaterial({ color: 0xd96426, flatShading: true, roughness: 0.7 })
  );
  crate.castShadow = true;
  group.add(crate);
  group.add(new THREE.Mesh(
    new THREE.BoxGeometry(2.7, 0.55, 2.7),
    new THREE.MeshStandardMaterial({ color: 0xf7ecd6, flatShading: true })
  ));

  const chuteGroup = new THREE.Group();
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(4.8, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52),
    new THREE.MeshStandardMaterial({
      color: 0xf8efe0, emissive: 0x5c3618, emissiveIntensity: 0.18,
      flatShading: true, side: THREE.DoubleSide,
    })
  );
  canopy.position.y = 5.4;
  chuteGroup.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd8cdb8 });
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const pts = [
      new THREE.Vector3(Math.cos(ang) * 0.9, 1.1, Math.sin(ang) * 0.9),
      new THREE.Vector3(Math.cos(ang) * 4.4, 5.5, Math.sin(ang) * 4.4),
    ];
    chuteGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  }
  chuteGroup.visible = false;
  group.add(chuteGroup);
  group.userData = { chuteGroup };
  return group;
}

export class MissionManager {
  constructor(scene, seed) {
    this.scene = scene;
    this.seed = seed;
    this.missionGroup = new THREE.Group();
    scene.add(this.missionGroup);
    this.effects = new RingEffects(scene, seed);

    this.missionId = 'rings';
    this.elapsed = 0;
    this.rings = [];
    this.ringIndex = 0;
    this.ringAccuracies = [];
    this.canyonMultipliers = [];
    this.currentCanyonBonus = 1.0;
    this.crates = [];
    this.crateDistances = [];
    this.dropRemaining = 3;
    this.impactMarker = null;
    this.predictedDist = null;
    this.nextPrediction = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.gatePopup = null;
    this.gateScore = 0;
    this.recorder = new FlightRecorder(0.45);
    this.previous = null;
    this.objectivesDone = false;
    this.pulseTime = 0;
    this.failed = null;
  }

  clearSceneObjects() {
    while (this.missionGroup.children.length > 0) {
      const child = this.missionGroup.children[0];
      child.traverse((o) => {
        o.geometry?.dispose();
        if (o.material && !Array.isArray(o.material)) o.material.dispose();
      });
      this.missionGroup.remove(child);
    }
    this.rings = [];
    this.impactMarker = null;
    this.predictedDist = null;
  }

  start(missionId) {
    this.clearSceneObjects();
    this.missionId = missionId;
    this.elapsed = 0;
    this.ringIndex = 0;
    this.ringAccuracies = [];
    this.canyonMultipliers = [];
    this.currentCanyonBonus = 1.0;
    this.crates = [];
    this.crateDistances = [];
    this.dropRemaining = 3;
    this.nextPrediction = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.gatePopup = null;
    this.gateScore = 0;
    this.recorder = new FlightRecorder(0.45);
    this.previous = null;
    this.effects.reset();
    this.failed = null;
    this.objectivesDone = false;
    this.pulseTime = 0;

    for (const spec of buildRingRoute(missionId)) {
      const mesh = createSkyRingMesh(spec.radius);
      mesh.position.set(spec.x, spec.y, spec.z);
      mesh.rotation.y = -spec.heading; // 环面法向对准航向，飞机正穿环心
      this.missionGroup.add(mesh);
      this.rings.push({ ...spec, mesh, passed: false, prevSide: null });
    }
    this._refreshRingVisuals();

    if (missionId === 'airdrop') {
      this.impactMarker = buildImpactMarker();
      this.impactMarker.visible = false;
      this.missionGroup.add(this.impactMarker);
    }
  }

  predictedImpact(flightState) {
    return predictCrate(flightState, this.seed);
  }

  _refreshRingVisuals() {
    this.rings.forEach((r, i) => {
      if (r.passed) setSkyRingState(r.mesh, 'done');
      else if (i === this.ringIndex) setSkyRingState(r.mesh, 'active');
      else if (i === this.ringIndex + 1) setSkyRingState(r.mesh, 'upcoming');
      else setSkyRingState(r.mesh, 'hidden');
    });
  }

  // 投放窗口：离地 25–155 米且距靶心 290 米内。
  canRelease(s) {
    const dz = WORLD.BEACON_DROP;
    const agl = s.position.y - Math.max(0, sampleTerrainHeight(s.position.x, s.position.z, this.seed));
    return agl >= 25 && agl <= 155 && Math.hypot(s.position.x - dz.X, s.position.z - dz.Z) <= 290;
  }

  tryDropSupply(flightState) {
    if (this.missionId !== 'airdrop' || !this.dropRemaining || flightState.onGround || flightState.crashed) {
      return { ok: false };
    }
    if (!this.canRelease(flightState)) {
      return { ok: false, reason: '离地 25–155 m，且距灯塔不到 290 m 时可投放' };
    }
    const crate = releaseState(flightState);
    crate.mesh = buildCrateMesh();
    crate.mesh.position.copy(crate.pos);
    this.missionGroup.add(crate.mesh);
    this.crates.push(crate);
    this.dropRemaining -= 1;
    return { ok: true };
  }

  // 峡谷低空倍率：离地越低倍率越高（1.0–2.8）。
  lowMultiplier(flightState) {
    if (this.missionId !== 'canyon') return 1;
    const p = flightState.position;
    const agl = p.y - Math.max(0, sampleTerrainHeight(p.x, p.z, this.seed));
    return clamp(2.8 - (agl / 65) * 1.6, 1, 2.8);
  }

  update(flightState, dt) {
    this.elapsed += dt;
    this.pulseTime += dt;
    this.effects.update(dt);
    // COMBO 计时：14 秒内没有穿环，倍率衰减回 ×1.0，逼飞行员保持节奏。
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 1;
    }
    if (this.gatePopup) {
      this.gatePopup.t += dt;
      if (this.gatePopup.t > 1.6) this.gatePopup = null;
    }
    const p = flightState.position;
    this.recorder.record(p, dt);
    const notes = [];

    this._updateRings(flightState, notes);
    if (this.previous) this.previous.copy(p);
    else this.previous = p.clone();
    if (this.missionId === 'airdrop') this._updateAirdrop(flightState, dt, notes);
    return notes;
  }

  // 穿环判定：本步位移线段与航环平面的交点距环心 <= 半径即算穿过。
  _updateRings(flightState, notes) {
    const active = this.rings[this.ringIndex];
    if (!active) return;
    active.mesh.scale.setScalar(1 + Math.sin(this.pulseTime * 4.2) * 0.055);
    this.currentCanyonBonus = this.lowMultiplier(flightState);

    const prior = this.previous;
    if (!prior || flightState.onGround || flightState.crashed) return;
    const p = flightState.position;
    const nx = Math.sin(active.heading);
    const nz = -Math.cos(active.heading);
    const side = (v) => (v.x - active.x) * nx + (v.z - active.z) * nz;
    const a = side(prior);
    const b = side(p);
    if (a * b > 0 || Math.abs(a - b) <= 0.00001) return;

    const k = a / (a - b);
    const offset = Math.hypot(
      prior.x + (p.x - prior.x) * k - active.x,
      prior.y + (p.y - prior.y) * k - active.y,
      prior.z + (p.z - prior.z) * k - active.z
    );

    if (offset <= active.radius) {
      const precision = clamp(1 - offset / active.radius, 0, 1);
      const mult = this.lowMultiplier(flightState);
      this.combo = precision >= 0.65 ? Math.min(2, this.combo + 0.2) : 1;
      this.comboTimer = 14;
      const gained = Math.round((188 + precision * 190) * this.combo * mult);
      this.gateScore += gained;
      this.gatePopup = { score: gained, precision, combo: this.combo, perfect: precision >= 0.85, t: 0 };
      this.ringAccuracies.push(precision);
      if (this.missionId === 'canyon') this.canyonMultipliers.push(mult);
      active.passed = true;
      this.effects.burst(active);
      this.ringIndex += 1;
      this.objectivesDone = this.ringIndex === this.rings.length;
      this._refreshRingVisuals();
      notes.push({
        type: 'ring',
        precision,
        combo: this.combo,
        title: this.objectivesDone ? '航环已全部穿过 · 返航' : `穿环 ${this.ringIndex}/${this.rings.length}`,
        sub: `居中 ${Math.round(precision * 100)}% · COMBO ×${this.combo.toFixed(1)}`,
      });
    } else if (offset <= active.radius * 3.6 && this.combo > 1) {
      this.combo = 1;
      notes.push({ type: 'miss', title: '错过航环', sub: '连环倍率重置；掉头重新穿环。' });
    }
  }

  _updateAirdrop(flightState, dt, notes) {
    const dz = WORLD.BEACON_DROP;
    for (const c of this.crates) {
      if (c.landed) continue;
      c.landed = stepCrate(c, this.seed, dt);
      c.mesh.position.copy(c.pos);
      c.mesh.userData.chuteGroup.visible = c.open && !c.landed;
      c.mesh.rotation.z = c.landed ? 0 : Math.sin(c.age * 3.2) * 0.14;
      if (!c.landed) continue;
      const distance = Math.hypot(c.pos.x - dz.X, c.pos.z - dz.Z);
      c.distance = distance;
      this.crateDistances.push(distance);
      const hit = distance <= DROP_RADIUS;
      this.objectivesDone ||= hit;
      notes.push({
        type: 'drop_landed',
        hit,
        title: hit ? (distance <= 18 ? '补给命中靶心！' : '补给送达') : '补给偏离靶区',
        sub: `偏差 ${distance.toFixed(1)} m · 剩余 ${this.dropRemaining} 箱`,
      });
    }
    if (!this.dropRemaining && this.crateDistances.length === 3 && !this.objectivesDone) {
      this.failed = '三箱均落在评分区之外';
    }

    // 预测落点标记：每 0.1 秒刷新一次（与真实投放共用积分器）。
    if (!this.dropRemaining || flightState.onGround || flightState.crashed || !this.canRelease(flightState)) {
      this.impactMarker.visible = false;
      this.predictedDist = null;
    } else if (this.pulseTime >= this.nextPrediction) {
      this.nextPrediction = this.pulseTime + 0.1;
      const impact = this.predictedImpact(flightState);
      this.predictedDist = impact ? Math.hypot(impact.x - dz.X, impact.z - dz.Z) : null;
      this.impactMarker.visible = Boolean(impact);
      if (impact) {
        this.impactMarker.position.copy(impact);
        this.impactMarker.position.y += 0.4;
        const color = this.predictedDist <= DROP_RADIUS ? 0x82ffda : 0xffd283;
        this.impactMarker.children.forEach((o) => o.material.color.setHex(color));
      }
    }
  }

  getActiveObjective(flightState) {
    const returnToRunway =
      this.objectivesDone &&
      (this.missionId !== 'airdrop' ||
        !this.dropRemaining ||
        Math.hypot(flightState.position.x - WORLD.BEACON_DROP.X, flightState.position.z - WORLD.BEACON_DROP.Z) > 340);
    if (returnToRunway) {
      const rw = WORLD.RUNWAY;
      const pos = new THREE.Vector3(rw.X, rw.Y + 4, rw.Z + 80);
      return {
        kind: 'runway',
        position: pos,
        distance: flightState.position.distanceTo(pos),
        label: 'LAND RWY 36',
        subLabel: flightState.onRunway ? 'HOLD [SPACE] BRAKE' : 'ALIGN GLIDESLOPE',
        progressText: 'FINAL APPROACH',
      };
    }

    if (this.missionId === 'rings' || this.missionId === 'canyon') {
      const r = this.rings[this.ringIndex];
      const pos = new THREE.Vector3(r.x, r.y, r.z);
      return {
        kind: 'ring',
        position: pos,
        distance: flightState.position.distanceTo(pos),
        label: `RING ${this.ringIndex + 1}/${this.rings.length}`,
        subLabel: this.missionId === 'canyon' ? `LOW ALT ×${this.currentCanyonBonus.toFixed(1)}` : 'NEXT GATE',
        progressText: `COMBO ×${this.combo.toFixed(1)} · GATE ${this.ringIndex + 1}/${this.rings.length}`,
        comboFrac: this.combo > 1 ? Math.max(0, this.comboTimer / 14) : 0,
        gatePopup: this.gatePopup,
      };
    }

    const dz = WORLD.BEACON_DROP;
    const pos = new THREE.Vector3(dz.X, dz.Y + 6, dz.Z);
    const ready = this.dropRemaining > 0 && this.predictedDist !== null && this.predictedDist <= DROP_RADIUS;
    return {
      kind: 'dropzone',
      position: pos,
      distance: flightState.position.distanceTo(pos),
      dropReady: ready,
      predictedDist: this.predictedDist,
      label: 'BEACON DROP ZONE',
      subLabel: ready
        ? `DROP READY · ${Math.round(this.predictedDist)}m`
        : this.predictedDist !== null
          ? `PREDICTED IMPACT ${Math.round(this.predictedDist)}m`
          : 'APPROACH LIGHTHOUSE',
      progressText: `${this.dropRemaining} CARGO · ${this.crateDistances.filter((d) => d <= DROP_RADIUS).length} HITS`,
    };
  }

  _progressSummary() {
    if (this.missionId === 'airdrop') {
      return this.crateDistances.length > 0 ? '补给已投达，返航途中' : '尚未完成空投';
    }
    return `已穿环 ${this.ringIndex}/${this.rings.length}`;
  }

  buildDebrief(flightState, success, failReason = '', preview = false) {
    const spec = MISSION_CATALOG[this.missionId];
    const fuelPct = Math.round(flightState.fuel);
    const timeSec = Math.max(1, Math.round(this.elapsed));
    const gates = this.rings.map((r) => ({ x: r.x, z: r.z }));

    if (!success) {
      const best = loadBestScores()[this.missionId];
      return {
        success: false,
        missionId: this.missionId,
        missionName: spec.name,
        title: '出击失败',
        eyebrow: 'SORTIE TERMINATED',
        reason: failReason || flightState.crashReason || '未能安全返航着陆',
        rank: 'F',
        totalScore: 0,
        isNewBest: false,
        bestScore: best ? best.score : 0,
        route: this.recorder.getRoute(),
        gates,
        rows: [
          { label: '飞行用时', detail: `${timeSec} s`, pts: '—' },
          { label: '任务进度', detail: this._progressSummary(), pts: '—' },
          { label: '机体完整度', detail: `${Math.max(0, Math.round(100 - flightState.damage))}%`, pts: '—' },
          { label: '剩余燃油', detail: `${fuelPct}%`, pts: '—' },
        ],
      };
    }

    const earlyBonus = Math.round(clamp((spec.parTime - timeSec) * 22, 0, 1400));
    const timeBonus = 1250 + earlyBonus;

    let missionPts = 0;
    let missionLabel = '航环精准度 RING ACC';
    let missionDetail = '—';
    if (this.missionId === 'rings') {
      const avgAcc = this.ringAccuracies.length
        ? this.ringAccuracies.reduce((a, b) => a + b, 0) / this.ringAccuracies.length
        : 0.85;
      missionPts = this.gateScore;
      missionDetail = `${Math.round(avgAcc * 100)}% (${this.rings.length}/${this.rings.length})`;
    } else if (this.missionId === 'airdrop') {
      missionLabel = '空投落点 AIRDROP';
      const cargoScores = this.crateDistances.map((d) => (d <= DROP_RADIUS ? Math.round(1100 - d * 11) + (d <= 18 ? 330 : 0) : 0));
      missionPts = cargoScores.reduce((a, b) => a + b, 0);
      missionDetail = `${cargoScores.filter(Boolean).length}/3 箱命中`;
    } else {
      missionLabel = '峡谷低飞 CANYON';
      const avgMult = this.canyonMultipliers.length
        ? this.canyonMultipliers.reduce((a, b) => a + b, 0) / this.canyonMultipliers.length
        : 1.8;
      missionPts = this.gateScore;
      missionDetail = `平均 ×${avgMult.toFixed(2)}`;
    }

    const grade = flightState.landingGrade || 'B';
    const landingPts = { S: 2200, A: 1700, B: 1200, C: 750 }[grade] || 1000;
    const fuelPts = Math.round(fuelPct * 16);
    const dmgPenalty = Math.round(flightState.damage * 14);
    const tdzPts = flightState.touchdownZone?.points || 0;
    const totalScore = Math.max(500, timeBonus + missionPts + landingPts + tdzPts + fuelPts - dmgPenalty);

    let rank = 'C';
    if (totalScore >= 7600 && grade !== 'C' && flightState.damage < 25) rank = 'S';
    else if (totalScore >= 6000) rank = 'A';
    else if (totalScore >= 4400) rank = 'B';

    const saved = preview ? { isNewBest: true, best: { score: totalScore } } : saveBestScore(this.missionId, totalScore, rank);

    const rows = [
      { label: '任务基础分 BASE', detail: `${timeSec} s / PAR ${spec.parTime} s`, pts: '+1250' },
      { label: '提前完赛 TIME BONUS', detail: `提前 ${Math.max(0, spec.parTime - timeSec)} s`, pts: `+${earlyBonus}` },
      { label: missionLabel, detail: missionDetail, pts: `+${missionPts}` },
      { label: '跑道降落 LANDING', detail: `评级 ${grade} · 下滑 ${flightState.landingSinkRate.toFixed(1)} m/s`, pts: `+${landingPts}` },
      { label: '接地点 TDZ ZONE', detail: tdzPts ? '接地区内 / 居中' : '未获接地点奖励', pts: `+${tdzPts}` },
      { label: '燃油余量 FUEL', detail: `剩余 ${fuelPct}%`, pts: `+${fuelPts}` },
    ];
    if (this.missionId === 'airdrop') {
      this.crateDistances.forEach((d, i) => {
        rows.splice(3 + i, 0, {
          label: `补给箱 ${i + 1}`,
          detail: `${d.toFixed(1)} m${d <= 18 ? ' · 靶心' : ''}`,
          pts: d <= DROP_RADIUS ? `+${Math.round(1100 - d * 11) + (d <= 18 ? 330 : 0)}` : '+0',
        });
      });
    }
    if (dmgPenalty > 0) {
      rows.push({ label: '机体维修 REPAIR', detail: `损伤 ${Math.round(flightState.damage)}%`, pts: `-${dmgPenalty}` });
    }

    return {
      success: true,
      missionId: this.missionId,
      missionName: spec.name,
      title: `${spec.name} · 圆满送达`,
      eyebrow: 'SORTIE COMPLETE',
      reason: `跑道 36 平稳着陆（降落评级 ${grade}），邮包已安全签收。`,
      rank,
      totalScore,
      isNewBest: saved.isNewBest,
      bestScore: saved.best ? saved.best.score : totalScore,
      rows,
      route: this.recorder.getRoute(),
      gates,
    };
  }
}
