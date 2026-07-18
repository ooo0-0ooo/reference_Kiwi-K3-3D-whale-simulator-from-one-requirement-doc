/**
 * ParticleSystem — 水花 / 水汽 / 水下气泡粒子。
 *
 * 预分配 TypedArray，热路径零分配；死粒子与队尾交换压缩。
 * 四层跃水水花（visual-audio §3.3）：主体冲击水花（spray）、细雾（mist）、
 * 泡沫环（foam ring mesh）、水下气泡（uwBubbles）；尺度匹配 13.5m 鲸体。
 * 呼吸（SCI-03）：两个呼吸孔各喷一股向上水汽柱，先呼气后吸气由 BreathSystem 事件驱动。
 */

import * as THREE from 'three';
import { makeSoftCircleSprite } from './WhaleTextures.js';

interface Pool {
  positions: Float32Array;
  velocities: Float32Array;
  life: Float32Array;
  maxLife: Float32Array;
  alive: number;
  points: THREE.Points;
  gravity: number;
  buoyancy: number;
  drag: number;
}

function makePool(
  scene: THREE.Scene,
  capacity: number,
  opts: { size: number; color: number; opacity: number; additive: boolean; gravity: number; buoyancy?: number; drag: number },
): Pool {
  const positions = new Float32Array(capacity * 3);
  const velocities = new Float32Array(capacity * 3);
  const life = new Float32Array(capacity);
  const maxLife = new Float32Array(capacity);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setDrawRange(0, 0);
  const mat = new THREE.PointsMaterial({
    size: opts.size,
    map: makeSoftCircleSprite(),
    transparent: true,
    opacity: opts.opacity,
    color: opts.color,
    depthWrite: false,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 8;
  scene.add(points);
  return {
    positions,
    velocities,
    life,
    maxLife,
    alive: 0,
    points,
    gravity: opts.gravity,
    buoyancy: opts.buoyancy ?? 0,
    drag: opts.drag,
  };
}

function spawnParticle(
  pool: Pool,
  x: number, y: number, z: number,
  vx: number, vy: number, vz: number,
  lifeSec: number,
): void {
  const cap = pool.life.length;
  if (pool.alive >= cap) return;
  const i = pool.alive++;
  pool.positions[i * 3] = x;
  pool.positions[i * 3 + 1] = y;
  pool.positions[i * 3 + 2] = z;
  pool.velocities[i * 3] = vx;
  pool.velocities[i * 3 + 1] = vy;
  pool.velocities[i * 3 + 2] = vz;
  pool.life[i] = lifeSec;
  pool.maxLife[i] = lifeSec;
}

function updatePool(pool: Pool, dt: number): void {
  const { positions: p, velocities: v, life, alive } = pool;
  let i = 0;
  while (i < pool.alive) {
    life[i]! -= dt;
    if (life[i]! <= 0) {
      // 与队尾交换压缩
      const last = pool.alive - 1;
      if (i !== last) {
        p[i * 3] = p[last * 3]!; p[i * 3 + 1] = p[last * 3 + 1]!; p[i * 3 + 2] = p[last * 3 + 2]!;
        v[i * 3] = v[last * 3]!; v[i * 3 + 1] = v[last * 3 + 1]!; v[i * 3 + 2] = v[last * 3 + 2]!;
        life[i] = life[last]!;
        pool.maxLife[i] = pool.maxLife[last]!;
      }
      pool.alive--;
      continue;
    }
    v[i * 3 + 1]! += (pool.buoyancy - pool.gravity) * dt;
    const d = Math.max(0, 1 - pool.drag * dt);
    v[i * 3]! *= d; v[i * 3 + 1]! *= d; v[i * 3 + 2]! *= d;
    p[i * 3]! += v[i * 3]! * dt;
    p[i * 3 + 1]! += v[i * 3 + 1]! * dt;
    p[i * 3 + 2]! += v[i * 3 + 2]! * dt;
    i++;
  }
  void alive;
  pool.points.geometry.setDrawRange(0, pool.alive);
  (pool.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
}

interface FoamRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  t: number;
  active: boolean;
  maxRadius: number;
}

export class ParticleSystem {
  private readonly spray: Pool;
  private readonly mist: Pool;
  private readonly uwBubbles: Pool;
  private readonly rings: FoamRing[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    // 主体冲击水花：大颗粒、重力回落
    this.spray = makePool(scene, 900, { size: 1.5, color: 0xeaf7fa, opacity: 0.85, additive: false, gravity: 9.5, drag: 0.4 });
    // 细雾：加法混合、慢落、持久
    this.mist = makePool(scene, 400, { size: 3.2, color: 0xd9f0f2, opacity: 0.22, additive: true, gravity: 1.2, drag: 0.9 });
    // 水下气泡：上浮
    this.uwBubbles = makePool(scene, 700, { size: 0.55, color: 0xcfeef2, opacity: 0.55, additive: false, gravity: 0, buoyancy: 3.2, drag: 1.2 });

    for (let i = 0; i < 6; i++) {
      const geo = new THREE.RingGeometry(0.82, 1.0, 48);
      geo.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: 0xeaf7f8,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }));
      mesh.visible = false;
      mesh.renderOrder = 7;
      scene.add(mesh);
      this.rings.push({ mesh, t: 0, active: false, maxRadius: 12 });
    }
  }

  /** 跃水落水冲击：四层粒子（visual-audio §3.3），尺度匹配 13.5m 鲸 */
  spawnSplash(x: number, y: number, z: number, impactSpeed: number, rng: () => number): void {
    const s = Math.min(1.6, Math.max(0.6, impactSpeed / 7));
    // 1) 主体冲击水花
    const nSpray = Math.floor(90 * s);
    for (let i = 0; i < nSpray; i++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * 4.5 * s;
      const up = (3.5 + rng() * 7) * s;
      spawnParticle(this.spray, x + Math.cos(a) * r * 0.5, y + 0.3, z + Math.sin(a) * r * 0.5,
        Math.cos(a) * r * 1.1, up, Math.sin(a) * r * 1.1, 0.9 + rng() * 1.1);
    }
    // 2) 细雾
    const nMist = Math.floor(40 * s);
    for (let i = 0; i < nMist; i++) {
      const a = rng() * Math.PI * 2;
      const r = (2 + rng() * 6) * s;
      spawnParticle(this.mist, x + Math.cos(a) * r * 0.4, y + 0.5 + rng() * 1.5, z + Math.sin(a) * r * 0.4,
        Math.cos(a) * (1 + rng() * 2), 1.2 + rng() * 2.2, Math.sin(a) * (1 + rng() * 2), 1.8 + rng() * 1.6);
    }
    // 3) 泡沫环
    this.spawnFoamRing(x, y, z, 9 + 5 * s);
    // 4) 水下气泡尾流
    const nBub = Math.floor(70 * s);
    for (let i = 0; i < nBub; i++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * 5 * s;
      spawnParticle(this.uwBubbles, x + Math.cos(a) * r, y - 0.5 - rng() * 3.5 * s, z + Math.sin(a) * r,
        Math.cos(a) * 0.6, -0.3 + rng() * 0.8, Math.sin(a) * 0.6, 2.2 + rng() * 2.5);
    }
  }

  /** 呼气水汽柱（SCI-03：每个呼吸孔一股；温暖湿气凝结，不是喷海水） */
  /**
   * 双呼吸孔单股发射：窄而高的水汽柱 + 向外微散（两孔各一股，SCI-03 双股可辨）。
   * splayX/splayZ 为该孔相对体中线的外推方向（水平单位向量）。
   */
  spawnBlow(x: number, y: number, z: number, splayX: number, splayZ: number, rng: () => number): void {
    const baseY = y + 0.35;
    // 主柱：窄、高、略向外
    for (let i = 0; i < 30; i++) {
      const a = rng() * Math.PI * 2;
      const spread = rng() * 0.22;
      spawnParticle(this.spray, x + Math.cos(a) * 0.1, baseY, z + Math.sin(a) * 0.1,
        Math.cos(a) * spread + splayX * 0.85, 5.5 + rng() * 3.5, Math.sin(a) * spread + splayZ * 0.85, 0.7 + rng() * 0.5);
    }
    // 柱顶细雾
    for (let i = 0; i < 12; i++) {
      const a = rng() * Math.PI * 2;
      spawnParticle(this.mist, x + splayX * 0.4, baseY + 1.2 + rng() * 1.6, z + splayZ * 0.4,
        Math.cos(a) * 0.5 + splayX * 0.55, 1.2 + rng() * 0.9, Math.sin(a) * 0.5 + splayZ * 0.55, 1.4 + rng() * 0.8);
    }
  }

  /** 入水点水下气泡（跃水回落 / 快速下潜扰动） */
  spawnUnderwaterBubbles(x: number, y: number, z: number, count: number, rng: () => number): void {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = rng() * 2.5;
      spawnParticle(this.uwBubbles, x + Math.cos(a) * r, y - rng() * 1.5, z + Math.sin(a) * r,
        Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4, 1.5 + rng() * 1.5);
    }
  }

  /** 巡航尾迹：少量细泡从尾柄脱落，形成速度参照，不做持续喷气。 */
  spawnWakeBubbles(x: number, y: number, z: number, count: number, rng: () => number): void {
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 0.12 + rng() * 0.48;
      spawnParticle(
        this.uwBubbles,
        x + Math.cos(a) * r,
        y + (rng() - 0.5) * 0.42,
        z + Math.sin(a) * r,
        Math.cos(a) * 0.12,
        0.05 + rng() * 0.18,
        Math.sin(a) * 0.12,
        1.2 + rng() * 1.4,
      );
    }
  }

  private spawnFoamRing(x: number, y: number, z: number, maxRadius: number): void {
    let ring = this.rings.find((r) => !r.active);
    if (!ring) ring = this.rings[0]!;
    ring.active = true;
    ring.t = 0;
    ring.maxRadius = maxRadius;
    ring.mesh.position.set(x, y + 0.12, z);
    ring.mesh.visible = true;
  }

  update(dt: number): void {
    updatePool(this.spray, dt);
    updatePool(this.mist, dt);
    updatePool(this.uwBubbles, dt);
    for (const r of this.rings) {
      if (!r.active) continue;
      r.t += dt;
      const k = r.t / 2.6;
      if (k >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const rad = 1.5 + (r.maxRadius - 1.5) * Math.pow(k, 0.55);
      r.mesh.scale.setScalar(rad);
      r.mesh.material.opacity = 0.55 * (1 - k);
    }
  }

  dispose(): void {
    for (const pool of [this.spray, this.mist, this.uwBubbles]) {
      pool.points.geometry.dispose();
      (pool.points.material as THREE.PointsMaterial).map?.dispose();
      (pool.points.material as THREE.Material).dispose();
      pool.points.removeFromParent();
    }
    for (const r of this.rings) {
      r.mesh.geometry.dispose();
      r.mesh.material.dispose();
      r.mesh.removeFromParent();
    }
    void this.scene;
  }
}
