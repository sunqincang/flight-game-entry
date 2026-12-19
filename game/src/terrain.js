// 世界地形：种子化群岛高度场 + 琥珀峡谷分层岩壁 + 实例化森林与礁石 +
// 灯塔岛空投靶区与灯塔 + 金色航环网格。buildWorld 把大气、机场与地形组装成
// 一个可更新的世界对象；sampleTerrainHeight 是全游戏共用的高度真值源
// （物理、空投预测、航迹小地图都读它），改它等于改世界，务必慎重。

import { WORLD, PALETTE, DEFAULT_SEED } from './config.js';
import { SeededRandom, fbm2D, clamp, lerp, smoothstep } from './random.js';
import { buildAtmosphere } from './atmosphere.js';
import { buildAirfieldAndCoast } from './airfield.js';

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

  return lerp(h, WORLD.BEACON_DROP.Y, smoothstep(118, 56, dist));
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

// 空投靶区贴图：橙白双环 + 十字 + 靶心，画在 Canvas 上。
function createDropZoneTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, 256, 256);
  ctx.strokeStyle = '#ff9a3d';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(128, 128, 72, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#e85826';
  ctx.fillRect(114, 48, 28, 160);
  ctx.fillRect(48, 114, 160, 28);

  ctx.fillStyle = '#fff5df';
  ctx.beginPath();
  ctx.arc(128, 128, 18, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 按高度、坡度与是否在峡谷内给顶点上色（低多边形平涂）。
function terrainVertexColor(x, y, z, normalY, seed, color) {
  const slope = 1 - clamp(normalY, 0, 1);
  const inCanyon =
    z > WORLD.CANYON.END_Z - 260 &&
    z < WORLD.CANYON.START_Z + 260 &&
    Math.abs(x - getCanyonCenterX(z)) < 440;

  if (y < 0.35) color.setHex(0x286f78); // 浅礁绿松石
  else if (y < 4.8) color.setHex(0xe2c088); // 暖沙滩
  else if (inCanyon && (slope > 0.14 || y > 16)) {
    // 峡谷岩壁按高度分层着色，读出沉积岩层理。
    const strata = Math.sin(y * 0.18) * 0.5 + 0.5;
    if (y > 125) color.setHex(0xc88f64);
    else if (strata > 0.55) color.setHex(0xb3643e);
    else color.setHex(0x7e4835);
  } else if (slope > 0.34) color.setHex(0x7c6a5d); // 风化玄武岩
  else if (y < 34) color.setHex(0x5c9149); // 阳光草甸
  else if (y < 88) color.setHex(0x3f6e42); // 深松山坡
  else if (y < 124) color.setHex(0x6d7758); // 高山脊
  else color.setHex(0xbaa188); // 金色山巅石

  const tint = (fbm2D(x * 0.016, z * 0.016, seed + 91, 2) - 0.5) * 0.09;
  color.offsetHSL(0, 0, tint);
  return color;
}

function buildHeightfieldMesh(seed) {
  const geom = new THREE.PlaneGeometry(WORLD.SIZE, WORLD.SIZE, WORLD.GRID_SEGMENTS, WORLD.GRID_SEGMENTS);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, sampleTerrainHeight(pos.getX(i), pos.getZ(i), seed));
  }
  geom.computeVertexNormals();

  const norms = geom.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    terrainVertexColor(pos.getX(i), pos.getY(i), pos.getZ(i), norms.getY(i), seed, color);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92, metalness: 0.02 })
  );
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

// 灯塔岛地标：靶区贴图、竖直光柱、红白条纹灯塔与旋转光束。
function buildBeaconLandmark(seed) {
  const group = new THREE.Group();
  const dz = WORLD.BEACON_DROP;

  const padGeom = new THREE.PlaneGeometry(dz.RADIUS * 1.45, dz.RADIUS * 1.45);
  padGeom.rotateX(-Math.PI / 2);
  const pad = new THREE.Mesh(
    padGeom,
    new THREE.MeshBasicMaterial({ map: createDropZoneTexture(), transparent: true, depthWrite: false })
  );
  pad.position.set(dz.X, dz.Y + 0.35, dz.Z);
  group.add(pad);

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.2, 5.5, 95, 8, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffa64d,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  beam.position.set(dz.X, dz.Y + 47.5, dz.Z);
  group.add(beam);

  const lx = dz.X + 122;
  const lz = dz.Z - 84;
  const ly = sampleTerrainHeight(lx, lz, seed);
  const lhGroup = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7efe0, flatShading: true });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd94726, flatShading: true });

  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Mesh(
      new THREE.CylinderGeometry(5.5 - i * 0.7, 6.2 - i * 0.7, 7.2, 8),
      i % 2 === 0 ? whiteMat : redMat
    );
    seg.position.y = 3.6 + i * 7.2;
    seg.castShadow = true;
    lhGroup.add(seg);
  }

  const lantern = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.2, 4.2, 8),
    new THREE.MeshBasicMaterial({ color: 0xffe49c })
  );
  lantern.position.y = 30.8;
  lhGroup.add(lantern);

  const dome = new THREE.Mesh(new THREE.ConeGeometry(4.0, 3.4, 8), redMat);
  dome.position.y = 34.4;
  lhGroup.add(dome);

  lhGroup.position.set(lx, ly - 1.5, lz);
  group.add(lhGroup);

  const sweep = new THREE.Group();
  sweep.position.set(0, 30.8, 0);
  const cone = new THREE.Mesh(
    new THREE.CylinderGeometry(26, 1.6, 320, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd589,
      transparent: true,
      opacity: 0.17,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  cone.rotation.z = -Math.PI / 2;
  cone.position.x = 160;
  sweep.add(cone);
  lhGroup.add(sweep);

  return { group, beam, sweep };
}

// 分层岩柱几何：圆柱逐顶点按角度与高度扰动，做出阶梯状岩壁而非烟囱。
function createStratifiedButtressGeometry(radius, height, seedOffset) {
  const geom = new THREE.CylinderGeometry(radius * 0.36, radius * 1.15, height, 7, 6);
  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(0x6e3d2d);
  const cMid = new THREE.Color(0xa95c3a);
  const cHigh = new THREE.Color(0xcf8e60);
  const col = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const hNorm = clamp((y + height * 0.5) / height, 0, 1);
    const ang = Math.atan2(z, x);
    const ridge = 1 + 0.24 * Math.sin(ang * 3 + seedOffset) + 0.16 * Math.cos(hNorm * 11 + seedOffset * 1.7);
    const shelf = 1 - 0.12 * Math.sin(hNorm * Math.PI * 3);
    pos.setXYZ(i, x * ridge * shelf, y, z * ridge * shelf);

    const band = Math.sin(hNorm * 16 + seedOffset) * 0.5 + 0.5;
    col.copy(cLow).lerp(cMid, hNorm * 0.8 + band * 0.2);
    if (hNorm > 0.58) col.lerp(cHigh, (hNorm - 0.58) * 1.9);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

// 沿峡谷两壁排布 4 种岩柱变体。
function buildCanyonRockCliffs(seed) {
  const rng = new SeededRandom(seed + 777);
  const group = new THREE.Group();
  const cliffMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0x452216,
    emissiveIntensity: 0.34,
    flatShading: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  const variants = [
    createStratifiedButtressGeometry(46, 155, 1.1),
    createStratifiedButtressGeometry(54, 185, 2.7),
    createStratifiedButtressGeometry(42, 138, 4.3),
    createStratifiedButtressGeometry(58, 170, 5.9),
  ];

  for (let z = WORLD.CANYON.START_Z - 35; z >= WORLD.CANYON.END_Z + 35; z -= 88) {
    const cx = getCanyonCenterX(z);
    for (const side of [-1, 1]) {
      const x = cx + side * (WORLD.CANYON.HALF_WIDTH + rng.range(24, 52));
      const crag = new THREE.Mesh(rng.pick(variants), cliffMat);
      const sy = rng.range(0.84, 1.14);
      const sxz = rng.range(0.88, 1.24);
      crag.scale.set(sxz, sy, sxz * rng.range(0.95, 1.35));
      crag.position.set(x, 62 * sy, z + rng.range(-22, 22));
      crag.rotation.y = rng.range(0, Math.PI * 2);
      crag.rotation.z = side * rng.range(-0.07, 0.09);
      crag.castShadow = true;
      crag.receiveShadow = true;
      group.add(crag);
    }
  }
  return group;
}

// 实例化植被与礁石：约 540 棵松树 + 海岸礁石，避开跑道、靶区与峡谷。
function buildSceneryFlora(seed) {
  const rng = new SeededRandom(seed + 303);
  const group = new THREE.Group();

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c402c, flatShading: true });
  const leafMatA = new THREE.MeshStandardMaterial({ color: 0x33633a, flatShading: true });
  const leafMatB = new THREE.MeshStandardMaterial({ color: 0x4b7e42, flatShading: true });
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x77685b, flatShading: true, roughness: 0.95 });

  const trunkGeom = new THREE.CylinderGeometry(0.55, 0.9, 4.4, 5);
  const lowerCrownGeom = new THREE.ConeGeometry(4.1, 8.2, 6);
  const upperCrownGeom = new THREE.ConeGeometry(2.9, 6.8, 6);
  const boulderGeom = new THREE.DodecahedronGeometry(3.4, 0);

  const treeSpots = [];
  const rockSpots = [];
  for (let i = 0; i < 1500; i++) {
    const x = rng.range(-1680, 1680);
    const z = rng.range(-1550, 1250);
    if (isOnRunway(x, z, 44)) continue;
    if (Math.hypot(x - WORLD.BEACON_DROP.X, z - WORLD.BEACON_DROP.Z) < 88) continue;
    if (isInCanyonCorridor(x, z)) continue;
    const y = sampleTerrainHeight(x, z, seed);
    if (y > 6.5 && y < 86 && treeSpots.length < 540) {
      treeSpots.push({ x, y, z, s: rng.range(0.8, 1.75), rot: rng.range(0, Math.PI * 2), alt: rng.next() > 0.45 });
    } else if (y > 0.6 && y < 7.5 && rockSpots.length < 130 && !(Math.abs(x) < 110 && z > 120 && z < 440)) {
      rockSpots.push({
        x, y, z,
        sx: rng.range(0.8, 2.2), sy: rng.range(0.45, 1.15), sz: rng.range(0.8, 2.1),
        rot: rng.range(0, Math.PI),
      });
    }
  }

  const dummy = new THREE.Object3D();
  const addInstanced = (geometry, material, list, place, castShadow) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((sp, i) => {
      place(sp);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  };

  const placeTreePart = (yOffset) => (sp) => {
    dummy.position.set(sp.x, sp.y - 0.5 + yOffset * sp.s, sp.z);
    dummy.rotation.set(0, sp.rot, 0);
    dummy.scale.setScalar(sp.s);
  };
  const groupA = treeSpots.filter((o) => o.alt);
  const groupB = treeSpots.filter((o) => !o.alt);
  addInstanced(trunkGeom, trunkMat, treeSpots, placeTreePart(2.1), false);
  addInstanced(lowerCrownGeom, leafMatA, groupA, placeTreePart(6.4), true);
  addInstanced(upperCrownGeom, leafMatA, groupA, placeTreePart(10.6), false);
  addInstanced(lowerCrownGeom, leafMatB, groupB, placeTreePart(6.4), true);
  addInstanced(upperCrownGeom, leafMatB, groupB, placeTreePart(10.6), false);

  addInstanced(boulderGeom, rockMat, rockSpots, (r) => {
    dummy.position.set(r.x, r.y + r.sy * 0.6, r.z);
    dummy.rotation.set(0.2, r.rot, 0.15);
    dummy.scale.set(r.sx, r.sy, r.sz);
  }, false);

  return group;
}

// 金色航环：发光圆环 + 半透明光晕 + 四个方向刻度。
export function createSkyRingMesh(radius = 22) {
  const group = new THREE.Group();

  const outerMat = new THREE.MeshStandardMaterial({
    color: PALETTE.RING_ACTIVE,
    emissive: 0xffa834,
    emissiveIntensity: 0.9,
    roughness: 0.3,
    metalness: 0.35,
  });
  const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.35, 10, 32), outerMat);
  group.add(torus);

  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffe296,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(radius * 0.94, radius * 1.15, 32), haloMat);
  group.add(halo);

  const tickGeom = new THREE.BoxGeometry(1.4, 3.8, 2.2);
  const tickMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    const tick = new THREE.Mesh(tickGeom, tickMat);
    tick.position.set(Math.sin(ang) * (radius + 2.4), Math.cos(ang) * (radius + 2.4), 0);
    tick.rotation.z = -ang;
    group.add(tick);
  }

  group.userData = { outerMat, haloMat, torus, halo, ticks: group.children.slice(2) };
  return group;
}

// 航环四态：当前环金色、下一环半透明青色、已过环绿色、其余隐藏。
export function setSkyRingState(ringGroup, state) {
  const { outerMat, haloMat, ticks } = ringGroup.userData;
  outerMat.transparent = state === 'upcoming';
  outerMat.opacity = state === 'upcoming' ? 0.42 : 1;
  outerMat.depthWrite = state !== 'upcoming';
  ticks.forEach((tick) => {
    tick.visible = state !== 'upcoming';
  });

  if (state === 'active') {
    ringGroup.visible = true;
    outerMat.color.setHex(PALETTE.RING_ACTIVE);
    outerMat.emissive.setHex(0xffa42e);
    outerMat.emissiveIntensity = 0.95;
    haloMat.color.setHex(0xffe59b);
    haloMat.opacity = 0.22;
  } else if (state === 'upcoming') {
    ringGroup.visible = true;
    outerMat.color.setHex(PALETTE.RING_NEXT);
    outerMat.emissive.setHex(0x3a8ea3);
    outerMat.emissiveIntensity = 0.45;
    haloMat.color.setHex(0x9be4f0);
    haloMat.opacity = 0.08;
  } else if (state === 'done') {
    ringGroup.visible = true;
    outerMat.color.setHex(PALETTE.RING_DONE);
    outerMat.emissive.setHex(0x2f8a58);
    outerMat.emissiveIntensity = 0.3;
    haloMat.opacity = 0.03;
  } else {
    ringGroup.visible = false;
  }
}

// 组装整个世界并返回更新接口。
export function buildWorld(scene, seed = DEFAULT_SEED) {
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);
  const height = (x, z) => sampleTerrainHeight(x, z, seed);

  const atmosphere = buildAtmosphere(scene, worldGroup, seed); // 天空、海面、云、落日光
  worldGroup.add(buildHeightfieldMesh(seed)); // 群岛高度场
  const updateAirfield = buildAirfieldAndCoast(worldGroup, height, seed); // 机场与海岸
  const beaconLandmark = buildBeaconLandmark(seed); // 灯塔岛
  worldGroup.add(beaconLandmark.group);
  worldGroup.add(buildCanyonRockCliffs(seed)); // 峡谷岩壁
  worldGroup.add(buildSceneryFlora(seed)); // 森林与礁石

  return {
    seed,
    terrainHeight: height,
    worldGroup,
    seaMesh: atmosphere.seaMesh,
    clouds: atmosphere.clouds,
    beaconBeam: beaconLandmark.beam,
    sunLight: atmosphere.sunLight,
    update(time, focusPos, heading = 0, mission = 'rings') {
      atmosphere.update(time, focusPos);
      updateAirfield(time, focusPos, heading, mission);
      beaconLandmark.beam.material.opacity = 0.11 + Math.sin(time * 2.4) * 0.04;
      beaconLandmark.sweep.rotation.y = time * 0.62;
    },
  };
}
