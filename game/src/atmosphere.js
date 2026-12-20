// 黄昏大气：天空穹顶渐变、低角度落日光、多向海浪着色器（带金色太阳光路）、
// 暖色低多边形云团与高空卷云带。海面着色器注入在 Phong 材质的尾部，
// 用五组非正交波叠出无规则网格感的海面，并按解析坡度算菲涅尔与太阳闪光。

import { WORLD, PALETTE, DEFAULT_SEED } from './config.js';
import { SeededRandom, clamp } from './random.js';

function srgb(tex) {
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 天空贴图：垂直渐变 + 地平线附近的太阳光晕。
export function createSkyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, PALETTE.SKY_ZENITH);
  grad.addColorStop(0.28, '#283d63');
  grad.addColorStop(0.43, '#6d4e73');
  grad.addColorStop(0.52, '#d87a4c');
  grad.addColorStop(0.585, '#ffbe6d');
  grad.addColorStop(0.625, '#ffe09b');
  grad.addColorStop(0.69, '#d68a58');
  grad.addColorStop(1.0, '#173647');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  const sunGlow = ctx.createRadialGradient(340, 304, 6, 340, 304, 195);
  sunGlow.addColorStop(0.0, 'rgba(255, 250, 224, 0.96)');
  sunGlow.addColorStop(0.16, 'rgba(255, 214, 128, 0.76)');
  sunGlow.addColorStop(0.48, 'rgba(246, 138, 72, 0.36)');
  sunGlow.addColorStop(1.0, 'rgba(246, 138, 72, 0.0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, 512, 512);

  return srgb(new THREE.CanvasTexture(canvas));
}

// 云团几何：二十面体压扁并按高度上色（顶部奶油、侧面杏色、底部暮紫）。
function createSunlitCloudGeometry(seed) {
  const geom = new THREE.IcosahedronGeometry(1, 1);
  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const topCol = new THREE.Color(0xfff1d4);
  const midCol = new THREE.Color(0xf6b583);
  const botCol = new THREE.Color(0x9b6d82);
  const c = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n = Math.sin(vx * 3.7 + seed) * Math.cos(vz * 4.1 - seed) * 0.11;
    const ny = vy * 0.72 + (vy < 0 ? 0.12 : 0);
    pos.setXYZ(i, vx * (1 + n), ny, vz * (1 - n * 0.7));

    const t = clamp((ny + 0.75) / 1.5, 0, 1);
    if (t > 0.5) c.copy(midCol).lerp(topCol, (t - 0.5) * 2);
    else c.copy(botCol).lerp(midCol, t * 2);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();
  return geom;
}

export function buildSunlitClouds(parent, seed = DEFAULT_SEED) {
  const rng = new SeededRandom(seed + 909);
  const group = new THREE.Group();

  // 暖色自发光让云团背光时也不发黑。
  const cloudMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0xa66348,
    emissiveIntensity: 0.44,
    flatShading: true,
    roughness: 0.96,
    metalness: 0.0,
  });
  const puffGeom = createSunlitCloudGeometry(seed);

  for (let i = 0; i < 24; i++) {
    const cluster = new THREE.Group();
    const puffs = rng.int(3, 5);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeom, cloudMat);
      m.scale.set(rng.range(28, 58), rng.range(11, 22), rng.range(24, 46));
      m.position.set((p - (puffs - 1) * 0.5) * 26, rng.range(-4, 7), rng.range(-16, 16));
      m.rotation.y = rng.range(0, Math.PI);
      cluster.add(m);
    }
    cluster.position.set(rng.range(-1950, 1950), rng.range(255, 450), rng.range(-1950, 1750));
    group.add(cluster);
  }
  parent.add(group);

  // 高空卷云带：径向渐变拼出的柔和云絮贴图，环绕地平线一圈精灵。
  const texCan = document.createElement('canvas');
  texCan.width = 256;
  texCan.height = 96;
  const ctx = texCan.getContext('2d');
  for (let i = 0; i < 22; i++) {
    const x = rng.range(36, 220);
    const y = rng.range(28, 60);
    const r = rng.range(20, 40);
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(255, 224, 180, 0.30)');
    grad.addColorStop(0.55, 'rgba(242, 168, 128, 0.14)');
    grad.addColorStop(1, 'rgba(220, 148, 128, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const cirrusTex = srgb(new THREE.CanvasTexture(texCan));

  const upperBand = new THREE.Group();
  const cirrusMat = new THREE.SpriteMaterial({
    map: cirrusTex,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    fog: false,
  });
  for (let i = 0; i < 22; i++) {
    const sprite = new THREE.Sprite(cirrusMat);
    const a = (i / 22) * Math.PI * 2;
    const d = rng.range(2200, 4300);
    sprite.position.set(Math.sin(a) * d, rng.range(320, 760), Math.cos(a) * d);
    sprite.scale.set(rng.range(520, 1240), rng.range(85, 240), 1);
    upperBand.add(sprite);
  }
  parent.add(upperBand);

  return { group, upperBand };
}

// 海洋着色器片段：五组无理比波向的海浪 + 解析坡度 -> 法线、菲涅尔、太阳闪光与波峰沫光。
// 用行数组拼接成 GLSL 字符串，避免多行字面量出问题。
const OCEAN_FRAGMENT = [
  'vec2 p = vOceanWorld.xz;',
  'float w1 = sin(dot(p, vec2(0.053, 0.089)) + oceanClock * 1.15);',
  'float w2 = sin(dot(p, vec2(-0.071, 0.044)) - oceanClock * 0.92);',
  'float w3 = sin(dot(p, vec2(0.031, -0.067)) + oceanClock * 0.74);',
  'float w4 = sin(dot(p, vec2(0.118, 0.029)) + oceanClock * 1.65);',
  'float w5 = sin(dot(p, vec2(-0.046, -0.107)) - oceanClock * 1.42);',
  'vec2 slope = vec2(',
  '  0.053 * cos(dot(p, vec2(0.053, 0.089)) + oceanClock * 1.15)',
  '  - 0.071 * cos(dot(p, vec2(-0.071, 0.044)) - oceanClock * 0.92)',
  '  + 0.031 * cos(dot(p, vec2(0.031, -0.067)) + oceanClock * 0.74)',
  '  + 0.065 * cos(dot(p, vec2(0.118, 0.029)) + oceanClock * 1.65),',
  '  0.089 * cos(dot(p, vec2(0.053, 0.089)) + oceanClock * 1.15)',
  '  + 0.044 * cos(dot(p, vec2(-0.071, 0.044)) - oceanClock * 0.92)',
  '  - 0.067 * cos(dot(p, vec2(0.031, -0.067)) + oceanClock * 0.74)',
  '  - 0.060 * cos(dot(p, vec2(-0.046, -0.107)) - oceanClock * 1.42)',
  ');',
  'vec3 N = normalize(vec3(-slope.x * 1.45, 1.0, -slope.y * 1.45));',
  'vec3 V = normalize(cameraPosition - vOceanWorld);',
  'float dist = length(cameraPosition - vOceanWorld);',
  'float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);',
  'float crest = clamp((w1 * 0.34 + w2 * 0.28 + w3 * 0.20 + w4 * 0.10 + w5 * 0.08) * 0.5 + 0.5, 0.0, 1.0);',
  'vec3 deepTint = mix(vec3(0.07, 0.22, 0.30), vec3(0.14, 0.35, 0.40), crest);',
  'vec3 skyReflect = vec3(0.76, 0.45, 0.29);',
  'gl_FragColor.rgb = mix(gl_FragColor.rgb * 0.45 + deepTint * 0.65, skyReflect, fresnel * 0.52);',
  'vec3 H = normalize(oceanSun + V);',
  'float specBroad = pow(max(dot(N, H), 0.0), 26.0);',
  'float specSparkle = pow(max(dot(N, H), 0.0), 140.0);',
  'float distFade = exp(-dist * 0.00028);',
  'gl_FragColor.rgb += vec3(0.95, 0.58, 0.26) * specBroad * 0.46 * distFade;',
  'gl_FragColor.rgb += vec3(1.00, 0.88, 0.58) * specSparkle * 0.85 * distFade;',
  'float nearFoam = smoothstep(0.74, 0.96, crest) * exp(-dist * 0.00095);',
  'gl_FragColor.rgb += vec3(0.24, 0.26, 0.22) * nearFoam * 0.38;',
].join('\n');

export function attachOceanShader(material, sunDir) {
  const clock = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.oceanClock = clock;
    shader.uniforms.oceanSun = { value: sunDir.clone().normalize() };
    shader.vertexShader =
      'varying vec3 vOceanWorld;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvOceanWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader =
      'uniform float oceanClock; uniform vec3 oceanSun; varying vec3 vOceanWorld;\n' +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        OCEAN_FRAGMENT + '\n#include <dithering_fragment>'
      );
  };
  return (time) => {
    clock.value = time;
  };
}

export function buildAtmosphere(scene, worldGroup, seed = DEFAULT_SEED) {
  scene.fog = new THREE.FogExp2(PALETTE.FOG, 0.00025);

  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(6200, 32, 20),
    new THREE.MeshBasicMaterial({ map: createSkyTexture(), side: THREE.BackSide, fog: false, depthWrite: false })
  );
  worldGroup.add(skyDome);

  // 低角度落日方向光 + 阴影相机（阴影范围跟随飞机焦点移动）。
  const sunDir = new THREE.Vector3(-0.77, 0.11, -0.63).normalize();
  const sunLight = new THREE.DirectionalLight(PALETTE.SUN_LIGHT, 2.38);
  sunLight.position.copy(sunDir).multiplyScalar(1400);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 1024;
  sunLight.shadow.mapSize.height = 1024;
  sunLight.shadow.camera.near = 200;
  sunLight.shadow.camera.far = 3200;
  const shadowRange = 950;
  sunLight.shadow.camera.left = -shadowRange;
  sunLight.shadow.camera.right = shadowRange;
  sunLight.shadow.camera.top = shadowRange;
  sunLight.shadow.camera.bottom = -shadowRange;
  sunLight.shadow.bias = -0.0008;
  scene.add(sunLight);
  scene.add(sunLight.target);

  scene.add(new THREE.HemisphereLight(PALETTE.HEMI_SKY, PALETTE.HEMI_GROUND, 0.96));

  // 太阳圆盘 + 加色光晕精灵。
  const sunDisc = new THREE.Mesh(
    new THREE.SphereGeometry(185, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff2c2, fog: false })
  );
  sunDisc.position.copy(sunDir).multiplyScalar(5100);
  worldGroup.add(sunDisc);

  const glowCan = document.createElement('canvas');
  glowCan.width = 128;
  glowCan.height = 128;
  const glowCtx = glowCan.getContext('2d');
  const gradient = glowCtx.createRadialGradient(64, 64, 5, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255, 232, 162, 0.68)');
  gradient.addColorStop(0.45, 'rgba(255, 182, 92, 0.30)');
  gradient.addColorStop(1, 'rgba(255, 138, 53, 0)');
  glowCtx.fillStyle = gradient;
  glowCtx.fillRect(0, 0, 128, 128);

  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCan),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    })
  );
  sunGlow.position.copy(sunDir).multiplyScalar(4960);
  sunGlow.scale.set(1480, 1480, 1);
  worldGroup.add(sunGlow);

  // 海面：Phong 材质 + 上面的波浪着色器。
  const seaGeom = new THREE.PlaneGeometry(11000, 11000, 48, 48);
  seaGeom.rotateX(-Math.PI / 2);
  const seaMat = new THREE.MeshPhongMaterial({
    color: PALETTE.SEA_DEEP,
    specular: 0xffc67d,
    shininess: 36,
    flatShading: false,
  });
  const updateOcean = attachOceanShader(seaMat, sunDir);
  const seaMesh = new THREE.Mesh(seaGeom, seaMat);
  seaMesh.position.y = WORLD.SEA_LEVEL;
  seaMesh.receiveShadow = true;
  worldGroup.add(seaMesh);

  const clouds = buildSunlitClouds(worldGroup, seed);

  return {
    sunDir,
    sunLight,
    seaMesh,
    clouds: clouds.group,
    update(time, focusPos) {
      updateOcean(time);
      clouds.group.position.x = Math.sin(time * 0.012) * 45;
      clouds.upperBand.position.x = Math.sin(time * 0.08) * 52;
      seaMesh.position.y = Math.sin(time * 1.1) * 0.14;
      if (focusPos) {
        sunLight.target.position.set(focusPos.x, 0, focusPos.z);
        sunLight.position.set(focusPos.x + sunDir.x * 1100, sunDir.y * 1100, focusPos.z + sunDir.z * 1100);
        sunLight.target.updateMatrixWorld();
      }
    },
  };
}
