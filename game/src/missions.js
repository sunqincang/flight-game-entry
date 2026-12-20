// 任务系统：三项任务的定义与航线、穿环判定、空投三箱计分、
// COMBO 连环倍率、峡谷低空倍率、结算评分与 S/A/B/C 评级、最佳成绩存档。
// 穿环判定用线段与航环平面的交点算偏心距，高速下也不会漏判。

import { FlightRecorder } from './flight-recorder.js';
import { buildRingRoute } from './routes.js';
import { sortieReport } from './score.js';
import { WORLD } from './config.js';
import { DROP_RADIUS, BULLSEYE } from './navigation.js';
import { predictCrate, releaseState, stepCrate } from './supply-physics.js';
import { RingEffects } from './ring-effects.js';
import { clamp } from './random.js';
import { sampleTerrainHeight } from './terrain-height.js';
import { buildCrateMesh, buildImpactMarker, createSkyRingMesh, setSkyRingState } from './mission-meshes.js';
export { MISSION_CATALOG } from './routes.js';
export { loadBestScores } from './score.js';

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
    this.crates = [];
    this.impactMarker = null;
    this.predictedDist = null;
  }

  start(missionId, training = '') {
    this.training = training;
    this.firstMiss = null;
    this.exitCleared = false;
    this.missionGroup.visible = true;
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

    const route = buildRingRoute(missionId);
    if (training==='landing') this.objectivesDone = true;
    for (const spec of route.slice(0,training==='landing'?0:training==='takeoff'?1:route.length)) {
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
    crate.prediction = this.predictedImpact(flightState);
    crate.id = this.crates.length+1;
    this.recorder.mark('投放 '+crate.id, flightState.position, this.elapsed,'release');
    crate.mesh = buildCrateMesh();
    crate.mesh.position.copy(crate.pos);
    this.missionGroup.add(crate.mesh);
    this.crates.push(crate);
    this.dropRemaining -= 1;
    this.nextPrediction = 0;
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
    this.recorder.record(flightState, this.elapsed);
    if (p.z < -1340 || p.y > 230) this.exitCleared = true;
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
    active.mesh.userData.halo.scale.setScalar(1 + Math.sin(this.pulseTime * 4.2) * 0.055);
    this.currentCanyonBonus = this.lowMultiplier(flightState);

    const prior = this.previous;
    if (!prior || flightState.onGround || flightState.crashed) return;
    const p = flightState.position;
    const nx = Math.sin(active.heading);
    const nz = -Math.cos(active.heading);
    const side = (v) => (v.x - active.x) * nx + (v.z - active.z) * nz;
    const a = side(prior);
    const b = side(p);
    if (Math.abs(b) > active.radius * 1.5) active.missed = false;
    if (a === 0 || a * b > 0 || Math.abs(a - b) <= 0.00001) return;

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
      this.recorder.mark('穿环 '+(this.ringIndex+1),p,this.elapsed);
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
    } else if (offset <= active.radius * 3.6 && !active.missed) {
      active.missed = true;
      this.combo = 1;
      this.comboTimer = 0;
      const dx = (p.x-active.x)*Math.cos(flightState.heading)+(p.z-active.z)*Math.sin(flightState.heading);
      const dy = p.y-active.y;
      const sideLabel = Math.abs(dy)>Math.abs(dx) ? (dy>0?'偏高':'偏低') : (dx>0?'偏右':'偏左');
      this.firstMiss ||= this.ringIndex+1;
      this.recorder.mark('错过 '+(this.ringIndex+1)+' 号环',p,this.elapsed,'miss');
      notes.push({type:'miss',title:'错过航环 · '+sideLabel+' '+Math.round(offset)+' m',
        sub:(dx>0?'左转':'右转')+' 绕回，按箭头重新对准环心'});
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
      this.crateDistances[c.id-1] = distance;
      const hit = distance <= DROP_RADIUS;
      this.objectivesDone ||= hit;
      this.recorder.mark(c.id+' 号箱 · '+distance.toFixed(1)+' m',c.pos,this.elapsed,hit?'hit':'miss');
      notes.push({
        type: 'drop_landed',
        hit,
        title: hit ? (distance <= BULLSEYE ? '补给命中靶心！' : '补给送达') : '补给偏离靶区',
        sub: `${c.id} 号箱 · 偏差 ${distance.toFixed(1)} m · 剩余 ${this.dropRemaining} 箱`,
      });
    }
    if (!this.dropRemaining && this.crates.every(c=>c.landed) && !this.objectivesDone) {
      this.failed = '三箱均落在评分区之外';
    }

    // 预测落点标记：每 0.1 秒刷新一次（与真实投放共用积分器）。
    if (!this.dropRemaining || flightState.onGround || flightState.crashed || !this.canRelease(flightState)) {
      this.impactMarker.visible = false;
      this.predictedDist = null;
    } else if (this.pulseTime >= this.nextPrediction) {
      // Refresh each near-target tick so the green boundary reflects this exact state.
      this.nextPrediction = this.pulseTime + (this.predictedDist===null || Math.abs(this.predictedDist-DROP_RADIUS)<12 ? 0 : 0.08);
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
    const returnToRunway = !this.training || this.training==='landing' ?
      this._returning(flightState) : false;
    if (this.training==='takeoff' && this.objectivesDone) return null;
    return this._objective(flightState,returnToRunway);
  }

  _returning(flightState) {
    return this.objectivesDone &&
      (this.missionId !== 'airdrop' ||
        !this.dropRemaining ||
        Math.hypot(flightState.position.x - WORLD.BEACON_DROP.X, flightState.position.z - WORLD.BEACON_DROP.Z) > 340);
  }

  _objective(flightState,returnToRunway) {
    if (returnToRunway) {
      const rw = WORLD.RUNWAY;
      if (this.missionId==='canyon' && !this.exitCleared && flightState.position.x < -700) {
        const pos = new THREE.Vector3(-919,110,-1430);
        return {kind:'exit',position:pos,distance:flightState.position.distanceTo(pos),
          label:'峡谷出口',subLabel:'先直行爬升 · 出谷再右转',progressText:'下一站　18 号跑道',gatePopup:this.gatePopup};
      }
      const sign = flightState.onGround && flightState.landing ? (flightState.landing.runway==='36'?1:-1)
        : Math.abs(flightState.position.z-rw.Z)>170 ? Math.sign(flightState.position.z-rw.Z)
        : Math.cos(flightState.heading)>=0 ? 1:-1;
      const pos = new THREE.Vector3(rw.X,rw.Y+1.55,rw.Z+sign*115);
      return {
        kind: 'runway',
        position: pos,
        distance: flightState.position.distanceTo(pos),
        label: 'LAND RWY '+(sign===1?'36':'18'),
        gatePopup:this.gatePopup,
        subLabel: flightState.onRunway ? 'HOLD [SPACE] BRAKE' : 'ALIGN GLIDESLOPE',
        progressText: flightState.onGround?'收油 · 按住空格刹车':'65–73 KT · 两白两红',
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
      label: ready ? '可投放 · SPACE' : '灯塔空投  [V] 观察',
      subLabel: '离地 '+Math.round(flightState.altitudeAGL)+' m · '+(this.predictedDist!==null?'偏差 '+this.predictedDist.toFixed(1)+' m':this.dropRemaining?'限 25–155 m':'等候着地'),
      progressText: '剩余 '+this.dropRemaining+' 箱 · 命中 '+this.crateDistances.filter(d=>d<=DROP_RADIUS).length+' 箱',
    };
  }

  buildDebrief(state, success, reason='', preview=false) {
    this.recorder.record(state, this.elapsed, true);
    return sortieReport(this,state,success,reason,preview);
  }
}
