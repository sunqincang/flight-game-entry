import { PALETTE } from './config.js';
// Render-only game objects. Keep mission rules independent of terrain rendering.
// 预测落点标记：贴地圆环 + 中心点，入区变绿、区外琥珀。
export function buildImpactMarker() {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffd283, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(5.4, 7.2, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 20;
  const dot = new THREE.Mesh(new THREE.CircleGeometry(1.3, 20), ringMat.clone());
  dot.rotation.x = -Math.PI / 2;
  dot.renderOrder = 20;
  group.add(ring, dot);
  return group;
}

// 补给箱：橙色箱体 + 白条纹 + 降落伞（开伞后可见）。
export function buildCrateMesh() {
  const group = new THREE.Group();
  const crate = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 2.2, 2.6),
    new THREE.MeshStandardMaterial({ color: 0xd96426, flatShading: true, roughness: 0.7 })
  );
  crate.castShadow = true;
  group.add(crate);
  group.add(new THREE.Mesh(
    new THREE.BoxGeometry(2.7, 0.55, 2.7),
    new THREE.MeshStandardMaterial({ color: 0xf7ecd6, flatShading: true })
  ));

  const chuteGroup = new THREE.Group();
  const silk = new THREE.SphereGeometry(5,16,8,0,Math.PI*2,0,Math.PI*0.52).toNonIndexed();
  const colors = [];
  for (let i=0;i<silk.attributes.position.count;i+=3) {
    const pos = silk.attributes.position;
    const a=Math.atan2(pos.getX(i)+pos.getX(i+1)+pos.getX(i+2),pos.getZ(i)+pos.getZ(i+1)+pos.getZ(i+2));
    const color = new THREE.Color(Math.floor(a*8/Math.PI)%2 ? 0xff5924 : 0xfff9e0);
    for (let k=0;k<3;k++) colors.push(color.r,color.g,color.b);
  }
  silk.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  const canopy = new THREE.Mesh(
    silk,
    new THREE.MeshStandardMaterial({
      vertexColors:true, emissive: 0x5c3618, emissiveIntensity: 0.18,
      flatShading: true, side: THREE.DoubleSide,
    })
  );
  canopy.position.y = 5.4;
  chuteGroup.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xd8cdb8 });
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    const pts = [
      new THREE.Vector3(Math.cos(ang) * 0.9, 1.1, Math.sin(ang) * 0.9),
      new THREE.Vector3(Math.cos(ang) * 4.4, 5.5, Math.sin(ang) * 4.4),
    ];
    chuteGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  }
  chuteGroup.visible = false;
  group.add(chuteGroup);
  group.userData = { chuteGroup };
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
  const torus = new THREE.Mesh(new THREE.TorusGeometry(radius, 1.6, 10, 32), outerMat);
  group.add(torus);

  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffe296,
    transparent: true,
    opacity: 0.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(new THREE.RingGeometry(radius * 0.94, radius * 1.22, 32), haloMat);
  group.add(halo);

  const tickGeom = new THREE.BoxGeometry(1.7, 4.6, 2.2);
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
    outerMat.emissiveIntensity = 1.25;
    haloMat.color.setHex(0xffe59b);
    haloMat.opacity = 0.3;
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
