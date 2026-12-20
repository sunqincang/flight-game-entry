// Deterministic browser renders. No mock scoreboard or persistent records.
import { WORLD, DEFAULT_SEED, FIXED_DT } from './config.js';
import { getCanyonCenterX } from './terrain-height.js';
import { setSkyRingState } from './mission-meshes.js';

const VALID_SHOTS = ['cover','runway','canyon','delivery'];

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
      cameraMode: ctx.cameraRig.mode,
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
    // 封面：黄昏时分右坡度转向第 7 环（落日环），已过环隐藏保持画面干净。
    missions.start('rings');
    for (let i = 0; i < 6; i++) {
      missions.rings[i].passed = true;
      setSkyRingState(missions.rings[i].mesh, 'hidden');
    }
    missions.ringIndex = 6;
    missions.combo = 1.8;
    missions.comboTimer = 5;
    missions.elapsed = 94;
    missions._refreshRingVisuals();
    for (let i = 0; i < 6; i++) setSkyRingState(missions.rings[i].mesh, 'hidden');

    const targetRing = missions.rings[6];
    const approachHeading = targetRing.heading;
    const backDist = 142;
    flight.missionId = 'rings';
    flight.resetAirborne({
      x: targetRing.x - Math.sin(approachHeading) * backDist - 12,
      y: targetRing.y + 8,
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
      y: 25.5,
      z: WORLD.RUNWAY.Z + 300,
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
    missions.comboTimer = 11;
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

  if (shotName === 'delivery') {
    missions.start('airdrop');
    flight.missionId = 'airdrop';
    flight.resetAirborne({x:460,y:117,z:-1178,heading:0.57,speed:34,throttle:0.11});
    const cmd = {roll:0,pitch:0,brake:false,throttleDelta:0};
    missions.tryDropSupply(flight.state);
    for (let i=0; i<76; i++) {
      flight.step(cmd,FIXED_DT);
      missions.update(flight.state,FIXED_DT);
      aircraft.sync(flight.state,cmd,FIXED_DT);
    }
    const dz = WORLD.BEACON_DROP;
    cameraRig.setMode('observe');
    cameraRig.observe(flight.state,new THREE.Vector3(dz.X,dz.Y,dz.Z),missions.crates[0]);
    world.update(28,flight.state.position,flight.state.heading,'airdrop');
    stageHud(ctx,'airdrop','灯塔空投',missions.elapsed);
  }
}
