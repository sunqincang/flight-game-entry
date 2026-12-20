// 空投补给箱的下降物理：预测落点与真实投放共用同一个积分器，
// 所以 HUD 上变绿的预测圈就是箱子真正会落到的地方，不玩虚的。

import { FIXED_DT, WORLD } from './config.js';
import { sampleTerrainHeight } from './terrain-height.js';

const CHUTE_DELAY = 0.45; // 离机后自由落体时长（秒），之后开伞
const CHUTE_SINK_CAP = -7.5; // 开伞后最大下降率 m/s
const RELEASE_SPEED_FACTOR = 0.55; // 离机初速为飞机地速的比例（已扣风）

// 由飞机当前状态生成一箱补给的初始状态。
export function releaseState(aircraft) {
  const wind = aircraft.wind || { x: 0, z: 0 };
  const velocity = aircraft.velocity.clone();
  velocity.x -= wind.x; // 先扣掉风，得到相对气流的速度
  velocity.z -= wind.z;
  velocity.multiplyScalar(RELEASE_SPEED_FACTOR);
  return {
    pos: aircraft.position.clone().add(new THREE.Vector3(0, -1.8, 0)),
    vel: velocity,
    wind: { x: wind.x, z: wind.z },
    age: 0,
    open: false,
  };
}

// 推进一步；落地返回 true 并把位置钉在地表。
export function stepCrate(crate, seed, dt = FIXED_DT) {
  crate.age += dt;
  crate.open = crate.age > CHUTE_DELAY;
  crate.vel.y -= 9.81 * dt;
  if (crate.open) {
    // 伞衣阻力：水平速度衰减、下降率封顶。
    crate.vel.x *= Math.max(0, 1 - dt * 1.6);
    crate.vel.z *= Math.max(0, 1 - dt * 1.6);
    crate.vel.y = Math.max(CHUTE_SINK_CAP, crate.vel.y);
  }
  crate.pos.addScaledVector(crate.vel, dt);
  // 风漂移：未开伞时只吃一部分风，开伞后完全随风。
  const drift = crate.open ? 1 : 0.45;
  crate.pos.x += crate.wind.x * drift * dt;
  crate.pos.z += crate.wind.z * drift * dt;
  const ground = Math.max(WORLD.SEA_LEVEL, sampleTerrainHeight(crate.pos.x, crate.pos.z, seed)) + 1.1;
  if (crate.pos.y > ground) return false;
  crate.pos.y = ground;
  return true;
}

// 预测落点：用同一积分器把虚拟箱子推到落地（上限 40 秒模拟时间）。
export function predictCrate(aircraft, seed) {
  const crate = releaseState(aircraft);
  for (let tick = 0; tick < 2400; tick += 1) {
    if (stepCrate(crate, seed)) return crate.pos;
  }
  return null;
}
