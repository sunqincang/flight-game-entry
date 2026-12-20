// 主岛机场与海岸场景：程序化跑道标线、随进近角变色的 PAPI 灯、塔台与机库、
// 条纹 AVGAS 油罐、风向袋、风力发电机、海岸村落、码头小船与浪花岸线。
// 返回的 update 函数按时间与飞机位置驱动灯光与动画。

import { WORLD } from './config.js';
import { SeededRandom, lerp } from './random.js';
import { TDZ_OFFSET, TDZ_DEPTH, WEATHER, glideLights } from './navigation.js';

function srgb(tex) {
  if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 跑道贴图：沥青颗粒、接地橡胶痕、边线、琴键阈值、瞄准点、中线与跑道号。
function createRunwayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#2a2f35';
  ctx.fillRect(0, 0, 256, 1024);

  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect((i * 73) % 256, (i * 197) % 1024, 3, 5);
  }

  ctx.fillStyle = 'rgba(15, 17, 21, 0.45)';
  for (const y of [128, 738]) {
    ctx.fillRect(90, y, 26, 158);
    ctx.fillRect(140, y, 26, 158);
  }

  ctx.fillStyle = '#f3ead6';
  ctx.fillRect(14, 18, 8, 988);
  ctx.fillRect(234, 18, 8, 988);

  for (let i = 0; i < 6; i++) {
    ctx.fillRect(34 + i * 32, 34, 18, 66);
    ctx.fillRect(34 + i * 32, 924, 18, 66);
  }

  for (const y of [196, 774]) {
    ctx.fillRect(54, y, 36, 54);
    ctx.fillRect(166, y, 36, 54);
  }

  for (let y = 128; y < 890; y += 64) ctx.fillRect(123, y, 10, 36);

  ctx.fillStyle = '#efe5cf';
  ctx.font = 'bold 46px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('36', 128, 888);
  ctx.save();
  ctx.translate(128, 146);
  ctx.rotate(Math.PI);
  ctx.fillText('18', 0, 12);
  ctx.restore();

  const tex = srgb(new THREE.CanvasTexture(canvas));
  tex.anisotropy = 4;
  return tex;
}

// 油罐贴图：象牙罐体 + 红橙安全带 + AVGAS 100LL 模板字。
function createFuelTankTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#e7decb';
  ctx.fillRect(0, 0, 256, 128);

  ctx.fillStyle = 'rgba(40, 44, 52, 0.14)';
  for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 0, 2, 128);

  ctx.fillStyle = '#cf4926';
  ctx.fillRect(0, 22, 256, 22);
  ctx.fillStyle = '#2d3540';
  ctx.fillRect(0, 44, 256, 5);
  ctx.fillStyle = '#d99a3c';
  ctx.fillRect(0, 96, 256, 9);

  ctx.fillStyle = '#fff5e0';
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AVGAS 100LL', 64, 38);
  ctx.fillText('AVGAS 100LL', 192, 38);

  return srgb(new THREE.CanvasTexture(canvas));
}

export function buildAirfieldAndCoast(parent, height, seed) {
  const group = new THREE.Group();
  parent.add(group);
  const rw = WORLD.RUNWAY;
  const rng = new SeededRandom(seed + 371);

  const cube = new THREE.BoxGeometry(1, 1, 1);
  const block = (mat, x, y, z, w, h, d, target = group) => {
    const m = new THREE.Mesh(cube, mat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    target.add(m);
    return m;
  };

  // ---- 跑道条、路堤与灯光 ----
  const baseMesh = new THREE.Mesh(
    new THREE.BoxGeometry(rw.WIDTH + 10, 4.5, rw.LENGTH + 18),
    new THREE.MeshStandardMaterial({ color: 0x5c5b55, flatShading: true, roughness: 0.95 })
  );
  baseMesh.position.set(rw.X, rw.Y - 2.35, rw.Z);
  baseMesh.receiveShadow = true;
  group.add(baseMesh);

  const stripGeom = new THREE.PlaneGeometry(rw.WIDTH, rw.LENGTH);
  stripGeom.rotateX(-Math.PI / 2);
  const stripMesh = new THREE.Mesh(
    stripGeom,
    new THREE.MeshStandardMaterial({ map: createRunwayTexture(), roughness: 0.88, metalness: 0.04 })
  );
  stripMesh.position.set(rw.X, rw.Y + 0.05, rw.Z);
  stripMesh.receiveShadow = true;
  group.add(stripMesh);

  const bulbGeom = new THREE.SphereGeometry(0.62, 6, 6);
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffdf8c });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x5eff9e });
  const redMat = new THREE.MeshBasicMaterial({ color: 0xff5a4a });
  const approachMat = new THREE.MeshBasicMaterial({ color: 0xff9f45 });

  const halfW = rw.WIDTH * 0.5 + 1.5;
  const halfL = rw.LENGTH * 0.5;
  for (let z = -halfL; z <= halfL; z += 26) {
    for (const side of [-1, 1]) {
      const bulb = new THREE.Mesh(bulbGeom, edgeMat);
      bulb.position.set(rw.X + side * halfW, rw.Y + 0.65, rw.Z + z);
      group.add(bulb);
    }
  }
  for (let x = -11; x <= 11; x += 4.4) {
    const southThr = new THREE.Mesh(bulbGeom, greenMat);
    southThr.position.set(rw.X + x, rw.Y + 0.72, rw.Z + halfL + 1.5);
    group.add(southThr);
    const northThr = new THREE.Mesh(bulbGeom, redMat);
    northThr.position.set(rw.X + x, rw.Y + 0.72, rw.Z - halfL - 1.5);
    group.add(northThr);
  }
  const approachLamp = new THREE.SphereGeometry(0.7,6,6);
  for (const sign of [1,-1]) for (let i = 1; i <= 8; i++) {
    const approachBulb = new THREE.Mesh(approachLamp, approachMat);
    approachBulb.position.set(rw.X, rw.Y + 0.85, rw.Z + sign*(halfL + i * 16));
    group.add(approachBulb);
  }

  // ---- 塔台与机库 ----
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xf0e4cf, flatShading: true, roughness: 0.8 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xd95629, flatShading: true, roughness: 0.75 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x26485c, roughness: 0.25, metalness: 0.35 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x454e59, flatShading: true, roughness: 0.65, metalness: 0.3 });

  const towerGroup = new THREE.Group();
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(8, 16, 8), creamMat);
  shaft.position.y = 8;
  shaft.castShadow = true;
  towerGroup.add(shaft);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 5.2, 4.5, 6), glassMat);
  cab.position.y = 18;
  cab.castShadow = true;
  towerGroup.add(cab);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.6, 6), orangeMat);
  roof.position.y = 21.5;
  towerGroup.add(roof);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.95, 6, 6), new THREE.MeshBasicMaterial({ color: 0xffc65c }));
  beacon.position.y = 23.2;
  towerGroup.add(beacon);
  towerGroup.position.set(rw.X + 34, rw.Y, rw.Z - 35);
  group.add(towerGroup);

  const hangar = new THREE.Mesh(
    new THREE.CylinderGeometry(11, 11, 24, 8, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x9aa3ab, flatShading: true, roughness: 0.7 })
  );
  hangar.rotation.z = Math.PI / 2;
  hangar.rotation.y = Math.PI / 2;
  hangar.position.set(rw.X + 38, rw.Y, rw.Z + 18);
  hangar.castShadow = true;
  hangar.receiveShadow = true;
  group.add(hangar);
  block(orangeMat, rw.X + 38, rw.Y + 9.8, rw.Z + 6, 22.4, 2.2, 1.4);

  // ---- PAPI 灯与 TDZ 瞄准条（两端各一组） ----
  const paints = {
    walls: new THREE.MeshStandardMaterial({ color: 0xe7cfaa, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ color: 0x993a2e, roughness: 0.88 }),
    timber: new THREE.MeshStandardMaterial({ color: 0x64463d, roughness: 0.88 }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xffc478 }),
    white: new THREE.MeshBasicMaterial({ color: 0xffeed2 }),
    boat: new THREE.MeshStandardMaterial({ color: 0x284b60, roughness: 0.85 }),
  };

  const papi = [];
  for (const end of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      const x = end*(-22 - i * 2.3);
      const z = rw.Z + end * (rw.LENGTH / 2 - TDZ_OFFSET - 12);
      block(steelMat, x, rw.Y + 0.46, z, 1.5, 1.0, 1.2);
      const material = new THREE.MeshBasicMaterial({ color: i < 2 ? 0xff594d : 0xfff4df });
      papi.push({ end, i, material });
      block(material, x, rw.Y + 1.0, z + end * 0.64, 1.35, 0.54, 0.22);
    }
    for (const d of [TDZ_OFFSET, TDZ_OFFSET + TDZ_DEPTH]) {
      for (const side of [-1, 1]) {
        block(paints.white, side * 7, rw.Y + 0.03, rw.Z + end * (rw.LENGTH / 2 - d), 1.0, 0.04, 13);
      }
    }
  }

  // ---- AVGAS 油罐区：三只条纹罐 + 管桥 + 院灯 ----
  const tankMat = new THREE.MeshStandardMaterial({ map: createFuelTankTexture(), roughness: 0.65, metalness: 0.12 });
  const padY = Math.max(rw.Y - 0.1, height(-63, -111));
  block(new THREE.MeshStandardMaterial({ color: 0x4b4f56, roughness: 0.92 }), -63, padY + 0.2, -111, 34, 0.6, 13);
  for (const x of [-52, -63, -74]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 7.6, 16), tankMat);
    tank.position.set(x, padY + 4.1, -111);
    tank.castShadow = true;
    tank.receiveShadow = true;
    group.add(tank);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.95, 1.4, 16), steelMat);
    cap.position.set(x, padY + 8.6, -111);
    group.add(cap);
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.1, 8), orangeMat);
    vent.position.set(x, padY + 9.45, -111);
    group.add(vent);
  }
  block(steelMat, -63, padY + 8.4, -111, 24, 0.35, 0.9);
  block(orangeMat, -63, padY + 9.1, -111.55, 24, 0.16, 0.16);
  block(steelMat, -46, padY + 4.2, -106, 0.35, 8.4, 0.35);
  block(paints.lamp, -46, padY + 8.5, -106, 1.1, 0.55, 1.1);

  // ---- 风向袋与风力发电机 ----
  const pole = new THREE.Group();
  pole.position.set(24, rw.Y, rw.Z + 112);
  group.add(pole);
  block(paints.walls, 0, 3, 0, 0.24, 6, 0.24, pole);
  const sock = new THREE.Group();
  sock.position.y = 6;
  pole.add(sock);
  for (let i = 0; i < 5; i++) {
    const section = new THREE.Mesh(
      new THREE.CylinderGeometry(0.63 - i * 0.095, 0.73 - i * 0.095, 0.59, 10, 1, true),
      new THREE.MeshStandardMaterial({ color: i % 2 ? 0xf5dfbe : 0xe75c36, side: THREE.DoubleSide, roughness: 0.94 })
    );
    section.rotation.z = -Math.PI / 2;
    section.position.set(i * 0.54 + 0.32, -i * 0.11, 0);
    sock.add(section);
  }

  const tx = 169;
  const tz = 14;
  const ty = height(tx, tz);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 1.15, 35, 8), paints.walls);
  mast.position.set(tx, ty + 17.5, tz);
  group.add(mast);
  const turbine = new THREE.Group();
  turbine.position.set(tx, ty + 34, tz);
  group.add(turbine);
  for (let i = 0; i < 3; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (i * Math.PI * 2) / 3;
    block(paints.walls, 0, 8, 0, 0.85, 15, 0.28, pivot);
    block(orangeMat, 0, 14, 0, 0.9, 2.0, 0.3, pivot);
    turbine.add(pivot);
  }

  // ---- 海岸村落 ----
  function house(x, z) {
    const y = height(x, z);
    const body = block(paints.walls, x, y + 3.1, z, 12, 6.2, 9);
    body.rotation.y = rng.range(-0.3, 0.3);
    const gable = new THREE.Mesh(new THREE.CylinderGeometry(0, 8, 4.2, 4), paints.roof);
    gable.rotation.y = 0.785;
    gable.scale.z = 0.77;
    gable.position.set(x, y + 7.6, z);
    group.add(gable);
    for (const a of [-3.3, 3.3]) {
      block(paints.lamp, x + a, y + 3.7, z + 4.6, 1.7, 1.35, 0.25);
      block(paints.lamp, x + a, y + 3.7, z - 4.6, 1.7, 1.35, 0.25);
    }
  }
  for (const [cx, cz] of [[108, -32], [340, -401], [502, -1125]]) {
    for (let i = 0; i < 9; i++) {
      const x = cx + ((i % 3) - 1) * 23 + rng.range(-5, 5);
      const z = cz + (Math.floor(i / 3) - 1) * 21 + rng.range(-4, 4);
      if (height(x, z) > 2) house(x, z);
    }
  }

  // ---- 码头与小船（沿岸线找到水边才建） ----
  function pier(x, z, dir) {
    block(paints.timber, x, 2.2, z + dir * 25, 11, 0.8, 58);
    for (let i = 0; i < 6; i++) {
      for (const s of [-1, 1]) {
        const zz = z + dir * i * 9;
        block(paints.timber, x + s * 4.5, 0.3, zz, 0.85, 5.1, 0.85);
        if (i % 2 === 0) block(paints.lamp, x + s * 4.5, 3.05, zz, 0.6, 0.68, 0.6);
      }
    }
    for (let i = 0; i < 3; i++) {
      const v = new THREE.Group();
      v.position.set(x + ((i % 2) * 2 - 1) * 15, 0.15, z + dir * (12 + i * 17));
      v.rotation.y = (i % 2) * 0.47;
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.65, 1.6, 5), paints.boat);
      hull.rotation.x = Math.PI / 2;
      hull.scale.set(1, 4.8, 0.75);
      v.add(hull);
      block(paints.walls, 0, 0.85, 0.4, 2.2, 1.55, 3.1, v);
      block(paints.lamp, 0, 1, 0.5, 2.3, 0.34, 0.6, v);
      group.add(v);
    }
  }
  for (const [x, z0, dir] of [[107, 55, 1], [525, -1260, -1]]) {
    for (let z = z0, n = 0; n < 45; z += dir * 10, n++) {
      if (height(x, z) < 0.9) {
        pier(x, z, dir);
        break;
      }
    }
  }

  // ---- 浪花岸线：对高度场做等高线提取，画成发光线段 ----
  const coast = [];
  const step = 22;
  const limit = 1950;
  for (let z = -limit; z < limit; z += step) {
    for (let x = -limit; x < limit; x += step) {
      const points = [[x, z], [x + step, z], [x + step, z + step], [x, z + step]];
      const heights = points.map(([px, pz]) => height(px, pz) - 0.7);
      const crossings = [];
      for (let a = 0; a < 4; a++) {
        const b = (a + 1) % 4;
        if (heights[a] * heights[b] >= 0) continue;
        const k = heights[a] / (heights[a] - heights[b]);
        crossings.push([lerp(points[a][0], points[b][0], k), 0.72, lerp(points[a][1], points[b][1], k)]);
      }
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        coast.push(...crossings[i], ...crossings[i + 1]);
      }
    }
  }
  const shoreGeo = new THREE.BufferGeometry();
  shoreGeo.setAttribute('position', new THREE.Float32BufferAttribute(coast, 3));
  const foam = new THREE.LineSegments(
    shoreGeo,
    new THREE.LineBasicMaterial({ color: 0xc8f0e4, transparent: true, opacity: 0.42, depthWrite: false })
  );
  group.add(foam);

  // Collapse identical static lamps, roofs and building pieces into instanced batches.
  const batches = new Map();
  for (const obj of group.children) {
    if (!obj.isMesh || obj.children.length || obj.material.transparent || obj.geometry!==cube && obj.geometry!==bulbGeom && obj.geometry!==approachLamp) continue;
    const id = [obj.geometry.uuid,obj.material.uuid,obj.castShadow,obj.receiveShadow].join('/');
    if (!batches.has(id)) batches.set(id,[]);
    batches.get(id).push(obj);
  }
  for (const parts of batches.values()) {
    if (parts.length<2) continue;
    const first=parts[0];
    const mesh=new THREE.InstancedMesh(first.geometry,first.material,parts.length);
    mesh.castShadow=first.castShadow;mesh.receiveShadow=first.receiveShadow;
    parts.forEach((obj,i)=>{obj.updateMatrix();mesh.setMatrixAt(i,obj.matrix);group.remove(obj);});
    mesh.computeBoundingSphere(); group.add(mesh);
  }
  // 每帧更新：风机转、浪花呼吸、风向袋指向当前风、PAPI 按进近角变色。
  return (time, position, heading, mission) => {
    turbine.rotation.z = time * 1.65;
    foam.material.opacity = 0.36 + 0.14 * Math.sin(time * 2.5);
    const wind = WEATHER[mission] || WEATHER.rings;
    sock.rotation.y = ((wind.from - 90) * Math.PI) / 180;
    sock.rotation.z = 0.09 + Math.sin(time * 4.9) * 0.11;

    const signal = position ? glideLights(position, heading || 0) : null;
    const end = Math.cos(heading || 0) >= 0 ? 1 : -1;
    greenMat.color.setHex(end>0?0x5eff9e:0xff5a4a);
    redMat.color.setHex(end>0?0xff5a4a:0x5eff9e);
    for (const p of papi) {
      const whiteCount = p.end === end && signal ? signal.white : 2;
      p.material.color.setHex(p.i < whiteCount ? 0xfff4df : 0xff5247);
    }
  };
}
