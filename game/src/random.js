// 确定性随机与噪声：同一种子永远生成同一片群岛。
// SeededRandom 是 Mulberry32 风格的 32 位 PRNG；地形高度由整数格点哈希
// 插值出的值噪声叠加（fbm）得到，截图摆拍与实机飞行看到的是同一世界。

export class SeededRandom {
  constructor(seed = 202604) {
    this.seed = (seed >>> 0) || 1;
    this.state = this.seed;
  }

  next() {
    // Mulberry32 一步：加常数、两次乘法混洗、取高位。
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min, max) {
    return min + this.next() * (max - min);
  }

  int(min, max) {
    return Math.floor(this.range(min, max + 1));
  }

  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

// 整数格点哈希 -> [0,1)，是值噪声的采样源。
export function hash2D(ix, iz, seed = 202604) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 平滑插值的值噪声：格点值按 smoothstep 权重双线性混合。
export function valueNoise2D(x, z, seed = 202604) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const nw = hash2D(ix, iz, seed);
  const ne = hash2D(ix + 1, iz, seed);
  const sw = hash2D(ix, iz + 1, seed);
  const se = hash2D(ix + 1, iz + 1, seed);

  const north = nw + (ne - nw) * ux;
  const south = sw + (se - sw) * ux;
  return north + (south - north) * uz;
}

// 多倍频叠加：每层频率翻倍、振幅减半，结果归一到 [0,1)。
export function fbm2D(x, z, seed = 202604, octaves = 4) {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(x * frequency, z * frequency, seed + i * 97);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.02;
  }
  return value / norm;
}

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// 经典 smoothstep：edge0>edge1 时即反向过渡，地形塑形常用。
export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
