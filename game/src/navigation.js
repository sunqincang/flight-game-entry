// 导航与着陆助航的共享模型：风、接地区（TDZ）、PAPI 下滑道判读、杆量整形。
// 飞行模型、机场灯光与 HUD 都读这里，保证三处口径一致。

import { WORLD } from './config.js';
import { clamp } from './random.js';

// 每项任务的固定风况（from 为来向方位角，speed 为 m/s；峡谷另有确定性阵风）。
export const WEATHER = {
  rings: { from: 292, speed: 2.8 },
  airdrop: { from: 226, speed: 5.6 },
  canyon: { from: 192, speed: 1.8, gust: 2.2 },
};

// 某时刻某纬度带（z）的风矢量。阵风是时间与 z 的确定性函数，
// 所以同一航线每次飞遇到的风完全一样，可复现、可练习。
export function windAt(id, seed, time, z = 0) {
  const spec = WEATHER[id] || WEATHER.rings;
  const a = (spec.from * Math.PI) / 180;
  const gust = (spec.gust || 0) * Math.sin(time * 0.74 + z * 0.009 + (seed % 97));
  return {
    x: -Math.sin(a) * spec.speed + gust,
    z: Math.cos(a) * spec.speed + gust * 0.31,
  };
}

export const BULLSEYE = 18;
export const DROP_RADIUS = 52; // 空投评分区半径（米）
export const TDZ_DEPTH = 106; // 接地区纵深
export const TDZ_OFFSET = 43; // 接地区距跑道入口的起始距离

// 接地点是否落在 TDZ 内：按进近方向算纵深、按横向偏移给分。
export function touchdownZone(position, heading) {
  const r = WORLD.RUNWAY;
  const sign = Math.cos(heading) >= 0 ? 1 : -1; // 向北进近为 +1
  const depth = r.LENGTH / 2 - sign * (position.z - r.Z);
  const offset = Math.abs(position.x - r.X);
  const valid = depth >= TDZ_OFFSET && depth <= TDZ_OFFSET + TDZ_DEPTH && offset <= 6;
  return { depth, offset, valid, points: valid ? Math.round(550 - offset * 37) : 0 };
}

// PAPI 判读：按 3° 下滑道的四档角度阈值数白灯个数（2 白 2 红 = 在道上）。
// 不在进近走廊内（太远、偏航道太远或航向不对）时返回 null，灯不亮。
export function glideLights(position, heading) {
  const r = WORLD.RUNWAY;
  const sign = Math.cos(heading) >= 0 ? 1 : -1;
  const distance = sign * (position.z - r.Z) - (r.LENGTH / 2 - TDZ_OFFSET - 12);
  if (
    distance < 27 ||
    distance > 1250 ||
    Math.abs(position.x - r.X) > 135 ||
    Math.abs(Math.sin(heading)) > 0.44
  ) {
    return null;
  }
  const angle = (Math.atan2(position.y - r.Y - 1.55, distance) * 180) / Math.PI;
  const white = [2.45, 2.8, 3.22, 3.57].filter((edge) => angle >= edge).length;
  return { white, angle, label: white === 2 ? 'ON SLOPE' : white > 2 ? 'HIGH' : 'LOW' };
}

// 杆量软整形：小杆量更细腻，大杆量仍能打满。
export function softStick(value) {
  return clamp(value * (0.74 + 0.26 * value * value), -1, 1);
}
