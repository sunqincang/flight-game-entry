// 游戏入口：组装渲染器与各系统，驱动固定步长主循环与界面状态机
// （标题 -> 简报 -> 飞行 -> 暂停 -> 结算）。物理按 1/60 秒定步长推进，
// 渲染按显示器帧率；截图摆拍模式走 shots.js 的确定性场景。

import { WEATHER } from './navigation.js';
import { drawFlightMap } from './route-map.js';
import { FIXED_DT, MAX_FRAME_DT, WORLD } from './config.js';
import { InputController } from './input.js';
import { FlightAudio } from './audio.js';
import { buildWorld, getCanyonCenterX } from './terrain.js';
import { AircraftRig } from './aircraft.js';
import { FlightModel } from './flight-model.js';
import { CameraRig } from './camera-rig.js';
import { FlightHUD } from './hud.js';
import { MISSION_CATALOG, MissionManager, loadBestScores } from './missions.js';
import { parseShotParams, applyShotScene } from './shots.js';

export class GoldenRunwayApp {
  constructor() {
    this.shotConfig = parseShotParams();
    this.seed = this.shotConfig.seed;
    this.screen = 'title'; // title | briefing | flying | paused | debrief | shot
    this.selectedMission = 'rings';
    this.accumulator = 0;
    this.lastTime = 0;
    this.worldTime = 0;
    this.bannerTimer = 0;
    this.crashDelay = 0;
    this.titleTime = 0;
    this.fuelOutTime = 0;

    this.dom = this._queryDom();
    if (!window.THREE) {
      this.dom.screenTitle.classList.add('hidden');
      this.dom.screenError.classList.remove('hidden');
      return;
    }

    this._initRenderer();
    this._initSystems();
    this._bindUI();
    this._refreshBestScoreCards();

    if (this.shotConfig.shot) {
      this.screen = 'shot';
      applyShotScene(this.shotConfig.shot, {
        flight: this.flight,
        missions: this.missions,
        aircraft: this.aircraft,
        cameraRig: this.cameraRig,
        world: this.world,
        hud: this.hud,
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        ui: this,
      });
      return;
    }

    this._stageTitleShowcase();
    this.lastTime = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _queryDom() {
    const byId = (id) => document.getElementById(id);
    return {
      sceneCanvas: byId('scene-canvas'),
      hudCanvas: byId('hud-canvas'),
      screenTitle: byId('screen-title'),
      screenBriefing: byId('screen-briefing'),
      screenPause: byId('screen-pause'),
      screenDebrief: byId('screen-debrief'),
      screenError: byId('screen-error'),
      bannerToast: byId('banner-toast'),
      bannerTitle: byId('banner-title'),
      bannerSub: byId('banner-sub'),
      missionCards: Array.from(document.querySelectorAll('.mission-card')),
      bestRings: byId('best-rings'),
      bestAirdrop: byId('best-airdrop'),
      bestCanyon: byId('best-canyon'),
      btnLaunch: byId('btn-launch'),
      chkMouseYoke: byId('chk-mouse-yoke'),
      chkInvertPitch: byId('chk-invert-pitch'),
      briefCode: byId('brief-code'),
      briefTitle: byId('brief-title'),
      briefSummary: byId('brief-summary'),
      briefChecklist: byId('brief-checklist'),
      btnBriefBack: byId('btn-brief-back'),
      btnBriefStart: byId('btn-brief-start'),
      volume: byId('pause-volume'),
      map: byId('route-map'),
      btnResume: byId('btn-resume'),
      btnRestartPause: byId('btn-restart-pause'),
      btnMenuPause: byId('btn-menu-pause'),
      debriefEyebrow: byId('debrief-eyebrow'),
      debriefTitle: byId('debrief-title'),
      debriefReason: byId('debrief-reason'),
      debriefRank: byId('debrief-rank'),
      debriefRows: byId('debrief-rows'),
      debriefTotal: byId('debrief-total'),
      debriefBestBadge: byId('debrief-best-badge'),
      btnRetry: byId('btn-retry'),
      btnDebriefMenu: byId('btn-debrief-menu'),
    };
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.dom.sceneCanvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    if ('outputColorSpace' in this.renderer && THREE.SRGBColorSpace) {
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.4, 9000);
  }

  _initSystems() {
    this.world = buildWorld(this.scene, this.seed);
    this.aircraft = new AircraftRig(this.scene, this.seed);
    this.flight = new FlightModel(this.seed);
    this.cameraRig = new CameraRig(this.camera);
    this.hud = new FlightHUD(this.dom.hudCanvas);
    this.missions = new MissionManager(this.scene, this.seed);
    this.audio = this._guardAudio(new FlightAudio(this.seed));
    this.input = new InputController(this.dom.sceneCanvas);
    this._bindInputCallbacks();

    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.hud.resize();
    });
  }

  // 音频是增强项：任何音频方法抛错都只停用音频，不影响飞行。
  _guardAudio(audio) {
    const methods = new Map();
    return new Proxy(audio, {
      get(target, key) {
        const value = target[key];
        if (typeof value !== 'function') return value;
        if (!methods.has(key)) {
          methods.set(key, (...args) => {
            try {
              return value.apply(target, args);
            } catch {
              target.running = false;
              return key === 'toggleMute' ? target.muted : undefined;
            }
          });
        }
        return methods.get(key);
      },
    });
  }

  _bindInputCallbacks() {
    this.input.callbacks.onFirstInteract = () => this.audio.init();

    this.input.callbacks.onToggleCamera = () => {
      if (this.screen !== 'flying') return;
      const mode = this.cameraRig.toggleMode();
      this.aircraft.setCockpitMode(mode === 'cockpit');
      this.showBanner(mode === 'cockpit' ? '座舱视角' : '追尾视角', '按 C 随时切换');
    };

    this.input.callbacks.onTogglePause = () => {
      if (this.screen === 'flying') this.pauseGame();
      else if (this.screen === 'paused') this.resumeGame();
    };

    this.input.callbacks.onToggleMute = () => {
      const muted = this.audio.toggleMute();
      this.showBanner(muted ? '已静音' : '音效已开启', '按 M 切换声音');
    };

    this.input.callbacks.onConfirm = () => {
      if (this.screen === 'title') this.openBriefing();
      else if (this.screen === 'briefing') this.startSortie();
      else if (this.screen === 'debrief') this.startSortie();
    };

    this.input.callbacks.onAction = () => {
      if (this.screen !== 'flying') return;
      if (this.selectedMission === 'airdrop' && !this.flight.state.onGround) {
        const res = this.missions.tryDropSupply(this.flight.state);
        if (res.ok) {
          this.audio.playCrateDrop();
          this.showBanner('补给箱已释放！', '降落伞即将展开，观察着陆点');
        } else if (res.reason) {
          this.showBanner('暂未到达空投区', res.reason);
        }
      }
    };

    this.input.callbacks.onQuickThrottle = (target) => {
      if (this.screen !== 'flying') return;
      this.flight.setQuickThrottle(target);
    };
  }

  _bindUI() {
    for (const card of this.dom.missionCards) {
      card.addEventListener('click', () => {
        this.selectedMission = card.dataset.mission;
        for (const c of this.dom.missionCards) c.classList.toggle('selected', c === card);
      });
    }
    this.dom.chkMouseYoke.addEventListener('change', (e) => {
      this.input.mouseYokeEnabled = e.target.checked;
    });
    this.dom.chkInvertPitch.addEventListener('change', (e) => {
      this.input.invertPitch = e.target.checked;
    });
    this.dom.btnLaunch.addEventListener('click', () => this.openBriefing());
    this.dom.btnBriefBack.addEventListener('click', () => this.showTitle());
    this.dom.btnBriefStart.addEventListener('click', () => this.startSortie());
    this.dom.volume.addEventListener('input', () => this.audio.setVolume(this.dom.volume.value));
    this.dom.btnResume.addEventListener('click', () => this.resumeGame());
    this.dom.btnRestartPause.addEventListener('click', () => this.startSortie());
    this.dom.btnMenuPause.addEventListener('click', () => this.showTitle());
    this.dom.btnRetry.addEventListener('click', () => this.startSortie());
    this.dom.btnDebriefMenu.addEventListener('click', () => this.showTitle());
  }

  _refreshBestScoreCards() {
    const scores = loadBestScores();
    const fmt = (id) => {
      const entry = scores[id];
      return `PAR ${MISSION_CATALOG[id].parTime}s · ${entry ? '★ ' + entry.rank + ' / ' + entry.score + ' 分' : '尚无纪录'}`;
    };
    this.dom.bestRings.textContent = fmt('rings');
    this.dom.bestAirdrop.textContent = fmt('airdrop');
    this.dom.bestCanyon.textContent = fmt('canyon');
  }

  hideAllScreens() {
    this.dom.screenTitle.classList.add('hidden');
    this.dom.screenBriefing.classList.add('hidden');
    this.dom.screenPause.classList.add('hidden');
    this.dom.screenDebrief.classList.add('hidden');
    this.dom.bannerToast.classList.add('hidden');
  }

  showBanner(title, sub = '', duration = 2.6) {
    this.dom.bannerTitle.textContent = title;
    this.dom.bannerSub.textContent = sub;
    this.dom.bannerToast.classList.remove('hidden');
    this.bannerTimer = duration;
  }

  // 标题屏背景：飞机绕主岛缓飞，镜头追尾。
  _stageTitleShowcase() {
    this.titleTime = 0;
    this.flight.resetAirborne({ x: 320, y: 112, z: 260, heading: 4.7, pitch: 0.015, bank: 0.25, speed: 44, throttle: 0.64 });
    this.aircraft.clearSmoke();
    this.aircraft.setCockpitMode(false);
    this.cameraRig.setMode('chase');
    this.cameraRig.snapToAircraft(this.flight.state);
    this.hud.clear();
  }

  showTitle() {
    this.screen = 'title';
    this.audio.silenceFlightLoop();
    this.hideAllScreens();
    this._refreshBestScoreCards();
    this._stageTitleShowcase();
    this.dom.screenTitle.classList.remove('hidden');
  }

  openBriefing() {
    this.screen = 'briefing';
    this.hideAllScreens();
    const spec = MISSION_CATALOG[this.selectedMission];
    const w = WEATHER[this.selectedMission];
    this.dom.briefCode.textContent = spec.code;
    this.dom.briefTitle.textContent = spec.name;
    this.dom.briefSummary.textContent =
      `${spec.summary} 风向 ${w.from}° / ${w.speed} m/s${w.gust ? '，峡谷有确定性阵风' : ''}；目标时间 ${spec.parTime} s。`;
    this.dom.briefChecklist.innerHTML = '';
    for (const item of spec.checklist) {
      const li = document.createElement('li');
      li.textContent = item;
      this.dom.briefChecklist.appendChild(li);
    }
    this.dom.screenBriefing.classList.remove('hidden');
  }

  startSortie() {
    this.audio.init();
    this.hideAllScreens();
    this.screen = 'flying';
    this.crashDelay = 0;
    this.accumulator = 0;
    this.fuelOutTime = 0;

    const spec = MISSION_CATALOG[this.selectedMission];
    this.flight.missionId = this.selectedMission;
    this.missions.start(this.selectedMission);
    this.aircraft.clearSmoke();
    this.aircraft.setCockpitMode(false);
    this.cameraRig.setMode('chase');

    if (spec.startMode === 'canyon_entry') {
      // 峡谷任务空中切入：谷口南侧对准中线。
      const zStart = WORLD.CANYON.START_Z + 145;
      this.flight.resetAirborne({
        x: getCanyonCenterX(zStart),
        y: 66,
        z: zStart,
        heading: 0.0,
        pitch: -0.02,
        bank: 0,
        speed: 48,
        throttle: 0.78,
        fuel: 100,
      });
      this.showBanner('琥珀峡谷低空切入', '穿环越低倍率越高 · 避开两侧岩壁', 3.4);
    } else {
      this.flight.resetToRunway(0);
      this.flight.state.throttle = 0.85;
      this.showBanner(`${spec.name} · 准许起飞`, '推油门加速至 58 KT 后轻拉 S/↓ 离地', 3.4);
    }

    this.aircraft.sync(this.flight.state, null, FIXED_DT);
    this.cameraRig.snapToAircraft(this.flight.state);
  }

  pauseGame() {
    this.screen = 'paused';
    this.audio.silenceFlightLoop();
    this.dom.screenPause.classList.remove('hidden');
  }

  resumeGame() {
    this.screen = 'flying';
    this.dom.screenPause.classList.add('hidden');
    this.lastTime = performance.now();
  }

  showDebrief(report) {
    this.hideAllScreens();
    this.dom.debriefEyebrow.textContent = report.eyebrow;
    this.dom.debriefTitle.textContent = report.title;
    this.dom.debriefReason.textContent = report.reason;
    this.dom.debriefRank.textContent = report.rank;
    this.dom.debriefRank.classList.toggle('rank-fail', !report.success);

    this.dom.debriefRows.innerHTML = '';
    for (const row of report.rows) {
      const div = document.createElement('div');
      div.className = 'score-row';
      const left = document.createElement('div');
      const lbl = document.createElement('span');
      lbl.className = 'sr-label';
      lbl.textContent = row.label;
      const det = document.createElement('span');
      det.className = 'sr-detail';
      det.textContent = row.detail;
      left.append(lbl, det);
      const pts = document.createElement('div');
      pts.className = 'sr-pts';
      pts.textContent = row.pts;
      div.append(left, pts);
      this.dom.debriefRows.appendChild(div);
    }

    this.dom.debriefTotal.textContent = report.totalScore.toLocaleString();
    this.dom.debriefBestBadge.textContent = report.isNewBest
      ? `新纪录！历史最佳：${report.bestScore.toLocaleString()}`
      : `历史最佳：${report.bestScore.toLocaleString()}`;

    drawFlightMap(this.dom.map, report.route || [], { seed: this.seed, gates: report.gates || [] });
    this.dom.screenDebrief.classList.remove('hidden');
  }

  _finishSortie(success, reason = '') {
    this.screen = 'debrief';
    this.audio.silenceFlightLoop();
    if (success) this.audio.playSuccessFanfare();
    this.cameraRig.setMode('orbit');
    this.aircraft.setCockpitMode(false);
    this.hud.clear();
    this.showDebrief(this.missions.buildDebrief(this.flight.state, success, reason));
  }

  // 一步飞行：物理推进 -> 事件播报 -> 任务判定 -> 模型/相机/音频同步。
  _stepFlight(dt) {
    const cmd = this.input.sample();
    const state = this.flight.step(cmd, dt);

    for (const ev of state.events) {
      if (ev.type === 'liftoff') {
        this.showBanner('离地升空', '保持爬升姿态并按目标箭标导航', 2.2);
      } else if (ev.type === 'flameout') {
        this.showBanner('燃油耗尽！', '发动机熄火，请滑翔迫降主岛跑道', 3.5);
      } else if (ev.type === 'scrape') {
        this.audio.playScrape();
        this.cameraRig.addShake(0.65);
        this.showBanner('擦碰峡谷岩壁！', `机体受损 +${ev.amount}% · 注意向中线修正`, 2.0);
      } else if (ev.type === 'touchdown') {
        this.audio.playTouchdown(ev.sinkRate);
        this.cameraRig.touchdown(ev.sinkRate);
        this.aircraft.spawnTouchdownSmoke(state, ev.sinkRate);
        this.showBanner(
          ev.hard ? `重着陆 (评级 ${ev.grade})` : `平稳接地 · 评级 ${ev.grade}`,
          ev.hard ? '按住空格刹车停稳，注意保护起落架' : '按住空格刹车停稳以结算任务',
          ev.hard ? 2.5 : 2.6
        );
        if (ev.hard) this.cameraRig.addShake(0.55);
      } else if (ev.type === 'crash') {
        this.audio.playCrash();
        if (/着陆|触地/.test(ev.reason)) this.audio.playTouchdown(5.8, true);
        this.cameraRig.addShake(1.4);
        this.crashDelay = 1.45;
        this.showBanner('机体坠毁', ev.reason, 2.2);
      } else if (ev.type === 'runway_stop') {
        if (this.missions.objectivesDone) {
          this._finishSortie(true);
          return;
        }
        if (state.engineOut) {
          this._finishSortie(false, '燃油耗尽迫降跑道，未完成全部航程目标');
          return;
        }
        this.showBanner('主岛跑道待命', '仍有未完成目标，可推油门再次起飞', 2.4);
      }
    }

    // 接地后滑出跑道并停住：任务失败。
    if (!state.crashed && state.touchdownCount && state.onGround && !state.onRunway && state.speed < 2) {
      this._finishSortie(false, '滑跑冲出跑道，未停在指定区域');
      return;
    }

    // 坠毁后延迟进结算，让玩家看清撞击。
    if (state.crashed) {
      this.crashDelay -= dt;
      if (this.crashDelay <= 0) {
        this._finishSortie(false, state.crashReason);
        return;
      }
    }

    // 熄火滑翔救援窗口：36 秒内没落回跑道即失败。
    if (state.engineOut && !state.crashed) {
      this.fuelOutTime += dt;
      if (this.fuelOutTime >= 36 || (state.onGround && state.speed < 2 && !state.touchdownCount)) {
        this._finishSortie(false, '燃油耗尽，滑翔救援窗口已截止');
        return;
      }
    }

    const notes = this.missions.update(state, dt);
    if (this.missions.failed && !state.crashed) {
      this._finishSortie(false, this.missions.failed);
      return;
    }
    for (const n of notes) {
      if (n.type === 'ring') this.audio.playRingPass(n.precision, n.combo);
      else if (n.type === 'drop_landed' && n.hit) this.audio.playRingPass(1.0, 1.3);
      this.showBanner(n.title, n.sub, 2.6);
    }

    this.aircraft.sync(state, cmd, dt);
    this.cameraRig.update(state, dt);
    this.audio.updateFlight(state, dt);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const frameDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.worldTime += frameDt;

    if (this.bannerTimer > 0) {
      this.bannerTimer -= frameDt;
      if (this.bannerTimer <= 0) this.dom.bannerToast.classList.add('hidden');
    }

    if (this.screen === 'flying') {
      this.accumulator += frameDt;
      while (this.accumulator >= FIXED_DT) {
        this._stepFlight(FIXED_DT);
        this.accumulator -= FIXED_DT;
        if (this.screen !== 'flying') break;
      }

      this.world.update(this.worldTime, this.flight.state.position, this.flight.state.heading, this.selectedMission);
      this.renderer.render(this.scene, this.camera);

      if (this.screen === 'flying') {
        this.hud.render(this.flight.state, this.missions.getActiveObjective(this.flight.state), this.camera, {
          elapsed: this.missions.elapsed,
          missionId: this.selectedMission,
          missionName: MISSION_CATALOG[this.selectedMission].name,
          cameraMode: this.cameraRig.mode,
          muted: this.audio.muted,
        });
      }
    } else if (this.screen === 'title' || this.screen === 'briefing' || this.screen === 'debrief') {
      if (this.screen === 'title' || this.screen === 'briefing') {
        // 标题背景：飞机绕主岛盘旋展示。
        this.titleTime += frameDt;
        const a = 1 + this.titleTime * 0.105;
        const s = this.flight.state;
        s.position.set(Math.sin(a) * 380, 117 + Math.sin(a * 1.6) * 18, Math.cos(a) * 380 + 20);
        s.heading = a + Math.PI / 2;
        s.bank = 0.25 + Math.sin(a) * 0.11;
        s.pitch = 0.016 * Math.cos(a * 1.6);
      }
      this.aircraft.sync(this.flight.state, null, frameDt);
      this.cameraRig.update(this.flight.state, frameDt);
      this.world.update(this.worldTime, this.flight.state.position, this.flight.state.heading, this.selectedMission);
      this.renderer.render(this.scene, this.camera);
    } else if (this.screen === 'paused') {
      this.renderer.render(this.scene, this.camera);
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__goldenRunway = new GoldenRunwayApp();
});
