// 穿环特效：一次性的粒子迸发 + 扩散光圈。
// 固定大小的粒子池与单个光圈网格反复复用，穿环时零分配、不卡帧。

import { SeededRandom } from './random.js';

const PARTICLE_COUNT = 48;
const EFFECT_LIFE = 0.84; // 特效总时长（秒）

export class RingEffects {
  constructor(parent, seed) {
    this.random = new SeededRandom(seed);
    this.capacity = PARTICLE_COUNT;
    this.positions = new Float32Array(this.capacity * 3);
    this.velocity = new Float32Array(this.capacity * 3);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage)
    );
    this.points = new THREE.Points(
      this.geo,
      new THREE.PointsMaterial({
        color: 0xa3ffe0,
        size: 2.2,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.points.frustumCulled = false;

    this.ripple = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.035, 6, 45),
      new THREE.MeshBasicMaterial({
        color: 0x72ffd0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );

    parent.add(this.points, this.ripple);
    this.reset();
  }

  reset() {
    this.age = 1;
    this.points.visible = false;
    this.ripple.visible = false;
  }

  // 在航环平面内沿环周撒粒子，并把光圈对齐到航环姿态。
  burst(gate) {
    this.age = 0;
    this.radius = gate.radius;
    this.ripple.position.copy(gate.mesh.position);
    this.ripple.rotation.copy(gate.mesh.rotation);

    const cosH = Math.cos(gate.heading);
    const sinH = Math.sin(gate.heading);
    for (let i = 0; i < this.capacity; i += 1) {
      const angle = this.random.range(0, Math.PI * 2);
      const x = Math.cos(angle);
      const y = Math.sin(angle);
      const r = gate.radius * this.random.range(0.74, 1);
      this.positions.set([gate.x + x * r * cosH, gate.y + y * r, gate.z + x * r * sinH], i * 3);
      const speed = this.random.range(9, 29);
      this.velocity.set([x * speed * cosH, y * speed, x * speed * sinH], i * 3);
    }

    this.points.visible = true;
    this.ripple.visible = true;
    this.update(0);
  }

  update(dt) {
    if (!this.points.visible) return;
    this.age += dt;
    if (this.age >= EFFECT_LIFE) {
      this.reset();
      return;
    }
    const fade = 1 - this.age / EFFECT_LIFE;
    for (let i = 0; i < this.positions.length; i += 1) {
      this.positions[i] += this.velocity[i] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.points.material.opacity = fade;
    this.ripple.material.opacity = fade * 0.7;
    this.ripple.scale.setScalar(this.radius * (1 + this.age * 1.55));
  }
}
