// 截图摆拍模式：URL 带 ?shot=cover|runway|canyon|debrief&seed=N 时，
// 把飞机、任务进度、HUD 数值与相机摆到确定性的展示状态，渲染两帧后
// 置 window.__shotReady = true，供无头浏览器截取真实渲染图。

import { getShowcaseSortie } from './flight-recorder.js';
import { WORLD, DEFAULT_SEED } from './config.js';
import { getCanyonCenterX, setSkyRingState } from './terrain.js';

const VALID_SHOTS = ['cover', 'runway', 'canyon', 'debrief'];

export function parseShotParams() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  const seedRaw = params.get('seed');
  const parsedSeed = seedRaw !== null ? Number(seedRaw) : DEFAULT_SEED;
  return {
    shot: VALID_SHOTS.includes(shot) ? shot : null,
    seed: Number.isFinite(parsedSeed) && parsedSeed > 0 ? Math.floor(parsedSeed) : DEFAULT_SEED,
  };
}

// 渲染两帧（第二帧确保尾迹与阴影稳定）后宣布就绪。
function renderTwoFrames(renderer, scene, camera, afterRender) {
  window.__shotReady = false;
  requestAnimationFrame(() => {
    renderer.render(scene, camera);
    if (afterRender) afterRender();
    requestAnimationFrame(() => {
      renderer.render(scene, camera);
      if (afterRender) afterRender();
      window.__shotReady = true;
    });
  });
}

function stageHud(ctx, missionId, missionName, elapsed) {
  const { flight, missions, hud, renderer, scene, camera, world } = ctx;
  flight.state.altitudeAGL = Math.max(
    0,
    flight.state.position.y - world.terrainHeight(flight.state.position.x, flight.state.position.z)
  );
  missions.currentCanyonBonus = missions.lowMultiplier(flight.state);
  const obj = missions.getActiveObjective(flight.state);
  renderTwoFrames(renderer, scene, camera, () => {
    hud.render(flight.state, obj, camera, {
      elapsed,
      missionId,
      missionName,
      cameraMode: 'chase',
      muted: false,
    });
  });
}

export function applyShotScene(shotName, ctx) {
  const { flight, missions, aircraft, cameraRig, world, hud, renderer, scene, camera, ui } = ctx;

  ui.hideAllScreens();
  aircraft.clearSmoke();
  aircraft.setCockpitMode(false);

  if (shotName === 'cover') {
    // 封面：黄昏时分右坡度转向第 5 环（落日环），已过环隐藏保持画面干净。
    missions.start('rings');
    for (let i = 0; i < 4; i++) {
      missions.rings[i].passed = true;
      setSkyRingState(missions.rings[i].mesh, 'hidden');
    }
    missions.ringIndex = 4;
    missions.combo = 1.8;
    missions.elapsed = 58;
    missions._refreshRingVisuals();
    for (let i = 0; i < 4; i++) setSkyRingState(missions.rings[i].mesh, 'hidden');

    const targetRing = missions.rings[4];
    const approachHeading = targetRing.heading;
    const backDist = 110;
    flight.missionId = 'rings';
    flight.resetAirborne({
      x: targetRing.x - Math.sin(approachHeading) * backDist - 12,
      y: targetRing.y - 6.5,
      z: targetRing.z + Math.cos(approachHeading) * backDist + 8,
      heading: approachHeading - 0.06,
      pitch: 0.04,
      bank: 0.36,
      speed: 47.4,
      throttle: 0.74,
      fuel: 78,
      damage: 0,
    });

    cameraRig.setMode('chase');
    aircraft.sync(flight.state, { roll: 0.34, pitch: 0.08 }, 0.016);
    aircraft.seedWingtipTrails(flight.state);
    cameraRig.frameCover(flight.state, targetRing.mesh.position);
    world.update(18.5, flight.state.position, flight.state.heading, 'rings');
    stageHud(ctx, 'rings', '群岛邮环', missions.elapsed);
    return;
  }

  if (shotName === 'runway') {
    // 跑道进近：36 号跑道 3° 下滑道上，PAPI 正好 2 白 2 红。
    missions.start('rings');
    for (const r of missions.rings) {
      r.passed = true;
      setSkyRingState(r.mesh, 'hidden');
    }
    missions.ringIndex = missions.rings.length;
    missions.objectivesDone = true;
    missions.elapsed = 114;

    flight.missionId = 'rings';
    flight.resetAirborne({
      x: WORLD.RUNWAY.X + 2.0,
      y: 29.9,
      z: WORLD.RUNWAY.Z + 385,
      heading: 0.0,
      pitch: -0.055,
      bank: -0.025,
      speed: 33.4,
      throttle: 0.38,
      fuel: 54,
      damage: 8,
    });

    cameraRig.setMode('chase');
    aircraft.sync(flight.state, { roll: -0.04, pitch: -0.06 }, 0.016);
    cameraRig.snapToAircraft(flight.state);
    world.update(24.0, flight.state.position, flight.state.heading, 'rings');
    stageHud(ctx, 'rings', '群岛邮环', missions.elapsed);
    return;
  }

  if (shotName === 'canyon') {
    // 峡谷低飞：分层岩壁之间朝第 4 环压坡度。
    missions.start('canyon');
    for (let i = 0; i < 3; i++) {
      missions.rings[i].passed = true;
    }
    missions.ringIndex = 3;
    missions.combo = 1.6;
    missions.elapsed = 44;
    missions._refreshRingVisuals();
    for (let i = 0; i < 3; i++) setSkyRingState(missions.rings[i].mesh, 'hidden');

    const targetRing = missions.rings[3];
    const zPlane = targetRing.z + 96;
    const xPlane = getCanyonCenterX(zPlane) + 5;
    const headingToRing = Math.atan2(targetRing.x - xPlane, -(targetRing.z - zPlane));

    flight.missionId = 'canyon';
    flight.resetAirborne({
      x: xPlane,
      y: 34.5,
      z: zPlane,
      heading: headingToRing,
      pitch: -0.02,
      bank: -0.26,
      speed: 55.6,
      throttle: 0.88,
      fuel: 66,
      damage: 12,
    });

    cameraRig.setMode('chase');
    aircraft.sync(flight.state, { roll: -0.25, pitch: 0.02 }, 0.016);
    aircraft.seedWingtipTrails(flight.state);
    cameraRig.snapToAircraft(flight.state);
    world.update(31.0, flight.state.position, flight.state.heading, 'canyon');
    stageHud(ctx, 'canyon', '琥珀峡谷', missions.elapsed);
    return;
  }

  if (shotName === 'debrief') {
    // 结算：GR-036 停在跑道上，右侧露出机身、AVGAS 油罐与落日，左侧结算卡。
    const showcase = getShowcaseSortie();
    missions.start('rings');
    missions.elapsed = showcase.stats.elapsed;
    missions.objectivesDone = true;
    missions.ringIndex = missions.rings.length;
    missions.missionGroup.visible = false;

    flight.missionId = 'rings';
    flight.resetToRunway(0);
    flight.state.position.set(WORLD.RUNWAY.X + 1.5, WORLD.RUNWAY.Y + 1.55, WORLD.RUNWAY.Z - 26);
    flight.state.heading = -0.34;
    Object.assign(flight.state, showcase.stats, { speed: 0, throttle: 0.08, touchdownCount: 1 });

    aircraft.sync(flight.state, { roll: 0, pitch: 0 }, 0.016);
    cameraRig.frameDebrief(flight.state);

    const portraitLight = new THREE.DirectionalLight(0xffe7c5, 1.42);
    portraitLight.position.copy(camera.position).add(new THREE.Vector3(4, 10, 6));
    portraitLight.target.position.copy(flight.state.position);
    scene.add(portraitLight, portraitLight.target);

    ui.dom.screenDebrief.classList.add('staged-debrief');
    for (const button of [ui.dom.btnRetry, ui.dom.btnDebriefMenu]) {
      button.addEventListener(
        'click',
        (event) => {
          event.stopImmediatePropagation();
          const url = new URL(window.location.href);
          url.searchParams.delete('shot');
          window.location.assign(url.href);
        },
        { capture: true }
      );
    }

    world.update(12.0, flight.state.position, flight.state.heading, 'rings');
    hud.clear();
    ui.showDebrief({ ...showcase.report, gates: missions.rings.map((r) => ({ x: r.x, z: r.z })) });
    renderTwoFrames(renderer, scene, camera, () => hud.clear());
  }
}
