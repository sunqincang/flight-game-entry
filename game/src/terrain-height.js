// Shared landforms, airfield and the same tapered cliff profiles as the rendered walls.
import { WORLD, DEFAULT_SEED } from './config.js';
import { fbm2D, lerp, smoothstep, SeededRandom, clamp } from './random.js';

// 峡谷中线随 z 缓弯，飞行与地形共用同一条曲线。
export function getCanyonCenterX(z) {
  return WORLD.CANYON.CENTER_X + Math.sin((z - 100) * 0.0042) * 84;
}

const ISLAND_SPECS = [
  { x: 640, z: -560, radius: 340, height: 118, ridge: 0.35 },
  { x: 1140, z: -160, radius: 380, height: 152, ridge: 0.42 },
  { x: 740, z: 460, radius: 310, height: 96, ridge: 0.25 },
  { x: -380, z: 900, radius: 300, height: 84, ridge: 0.28 },
  { x: -240, z: -1200, radius: 340, height: 132, ridge: 0.38 },
  { x: -1360, z: 760, radius: 340, height: 114, ridge: 0.32 },
  { x: 1420, z: -980, radius: 310, height: 108, ridge: 0.3 },
];

// 主岛：带跑道平台的台地，东北侧一座小丘。
function homeIslandHeight(x, z, nDetail) {
  const rx = x - WORLD.RUNWAY.X;
  const rz = z - WORLD.RUNWAY.Z;
  const dist = Math.hypot(rx * 1.15, rz * 0.88);
  if (dist >= 440) return -Infinity;
  const base = smoothstep(440, 120, dist);
  let h = -10 + base * (WORLD.HOME_ELEVATION + 12) + (nDetail - 0.5) * 9 * base;

  const knollDist = Math.hypot(rx - 195, rz + 45);
  if (knollDist < 175) h += smoothstep(175, 25, knollDist) * 38;

  // 跑道垫层：把台地中部压平到跑道标高。
  const padDist = Math.hypot(Math.max(0, Math.abs(rx) - 46), Math.max(0, Math.abs(rz) - 208));
  return lerp(h, WORLD.HOME_ELEVATION, smoothstep(72, 0, padDist));
}

// 灯塔岛：空投靶区压平，灯塔所在的海角隆起。
function beaconIslandHeight(x, z, nLarge, nDetail) {
  const bx = x - WORLD.BEACON_DROP.X;
  const bz = z - WORLD.BEACON_DROP.Z;
  const dist = Math.hypot(bx, bz);
  if (dist >= 380) return -Infinity;
  const base = smoothstep(380, 90, dist);
  let h = -10 + base * 42 + (nLarge - 0.5) * 20 * base + (nDetail - 0.5) * 8 * base;

  const headlandDist = Math.hypot(bx - 122, bz + 84);
  if (headlandDist < 140) h += smoothstep(140, 15, headlandDist) * 46;

  return lerp(h, WORLD.BEACON_DROP.Y, smoothstep(127, 87, dist));
}

// 景观岛屿：一座座带山脊噪声的锥形岛。
function scenicIslandHeight(x, z, nLarge, nDetail) {
  let best = -Infinity;
  for (const isl of ISLAND_SPECS) {
    const dist = Math.hypot(x - isl.x, z - isl.z);
    if (dist >= isl.radius) continue;
    const t = 1 - dist / isl.radius;
    const shape = Math.pow(t, 1.55);
    const ridge = Math.abs(nLarge - 0.5) * 2 * isl.ridge;
    const h = -10 + shape * (isl.height + 16) * (0.76 + nLarge * 0.44 - ridge) + (nDetail - 0.5) * 14 * t;
    if (h > best) best = h;
  }
  return best;
}

// 琥珀峡谷：两道岩壁夹一条淹水峡谷，z 向两端收口。
function canyonHeight(x, z, nLarge, nDetail) {
  if (z <= WORLD.CANYON.END_Z - 260 || z >= WORLD.CANYON.START_Z + 260) return -Infinity;
  const absDx = Math.abs(x - getCanyonCenterX(z));
  if (absDx >= 430) return -Infinity;
  const zEnv =
    smoothstep(WORLD.CANYON.END_Z - 240, WORLD.CANYON.END_Z + 60, z) *
    smoothstep(WORLD.CANYON.START_Z + 240, WORLD.CANYON.START_Z - 60, z);
  const outer = smoothstep(430, 195, absDx);
  const wallRise = smoothstep(WORLD.CANYON.HALF_WIDTH - 6, WORLD.CANYON.HALF_WIDTH + 68, absDx);
  const crag = 0.78 + nLarge * 0.42 + (nDetail - 0.5) * 0.22;
  return -10 + zEnv * outer * wallRise * 195 * crag;
}

// 任意点的地表高度：各 landform 取最高者，海底基线 -12。
export function sampleTerrainHeight(x, z, seed = DEFAULT_SEED) {
  const nLarge = fbm2D(x * 0.0024, z * 0.0024, seed, 4);
  const nDetail = fbm2D(x * 0.0095, z * 0.0095, seed + 511, 3);
  return Math.max(
    -12,
    homeIslandHeight(x, z, nDetail),
    beaconIslandHeight(x, z, nLarge, nDetail),
    scenicIslandHeight(x, z, nLarge, nDetail),
    canyonHeight(x, z, nLarge, nDetail)
  );
}

export function isOnRunway(x, z, margin = 0) {
  return (
    Math.abs(x - WORLD.RUNWAY.X) <= WORLD.RUNWAY.WIDTH * 0.5 + margin &&
    Math.abs(z - WORLD.RUNWAY.Z) <= WORLD.RUNWAY.LENGTH * 0.5 + margin
  );
}

export function isInCanyonCorridor(x, z) {
  if (z > WORLD.CANYON.START_Z + 40 || z < WORLD.CANYON.END_Z - 40) return false;
  return Math.abs(x - getCanyonCenterX(z)) < WORLD.CANYON.HALF_WIDTH + 48;
}

export const CLIFF_SHAPES = [[46,155,1.1],[54,185,2.7],[42,138,4.3],[58,170,5.9]];
let cachedSeed, cliffs;
export function canyonCliffs(seed = DEFAULT_SEED) {
  if (cachedSeed === seed) return cliffs;
  cachedSeed = seed;
  cliffs = [];
  const rng = new SeededRandom(seed + 777);
  for (let z = WORLD.CANYON.START_Z - 35; z >= WORLD.CANYON.END_Z + 35; z -= 88) {
    for (const side of [-1, 1]) {
      const type = rng.int(0, CLIFF_SHAPES.length - 1);
      const sy = rng.range(0.84, 1.14);
      const sx = rng.range(0.92, 1.1);
      const cz = z + rng.range(-17,17);
      const x = getCanyonCenterX(cz) + side * (WORLD.CANYON.HALF_WIDTH + rng.range(43, 59));
      cliffs.push({x, z:cz, y:62*sy, type, sx, sy, sz:sx*rng.range(1.05,1.3), yaw:rng.range(0,Math.PI*2)});
    }
  }
  return cliffs;
}
export function cliffProfile(h, a, phase) {
  const ridge = 1 + 0.16*Math.sin(a*3 + phase) + 0.10*Math.cos(h*11+phase*1.7);
  return ridge * (1 - 0.10*Math.sin(h*Math.PI*3));
}
// Signed clearance to nearby rock columns, positive outside. The polygonal mesh
// approximates this continuous profile, which also handles a wing passing over the top.
export function cliffClearance(x,y,z,seed) {
  let gap = Infinity;
  for (const c of canyonCliffs(seed)) {
    const dx=x-c.x, dz=z-c.z;
    if (Math.abs(dz)>130 || Math.abs(dx)>115) continue;
    const [r,height,phase]=CLIFF_SHAPES[c.type];
    const h=(y-c.y)/c.sy/height+0.5;
    if (h>1 || h<0) continue;
    const u=(dx*Math.cos(c.yaw)-dz*Math.sin(c.yaw))/c.sx;
    const v=(dx*Math.sin(c.yaw)+dz*Math.cos(c.yaw))/c.sz;
    const radius=r*lerp(1.15,0.36,clamp(h,0,1))*cliffProfile(h,Math.atan2(v,u),phase);
    gap=Math.min(gap,Math.hypot(u,v)-radius);
  }
  return gap;
}
