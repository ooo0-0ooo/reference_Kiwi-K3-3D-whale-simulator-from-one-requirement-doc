/**
 * FishSchool — 鱼群模拟层（不含渲染）。
 *
 * 使用 yuka Vehicle + SteeringManager；每条鱼是轻量运动体，不建刚体。
 * 固定 seed 生成；NaN/越界个体隔离重置，不污染整群。
 */

import { AlignmentBehavior, CohesionBehavior, EntityManager, SeparationBehavior, Vehicle, Vector3 } from 'yuka';
import type { SeededRandom } from '../core/SeededRandom.js';
import type { BubbleNet, BubbleNetDebug } from './BubbleNet.js';
import { BaitBallBehavior, BoundsBehavior, BubbleNetBehavior, WhaleAvoidBehavior, type WhaleInfluence } from './FishSteering.js';
import { floorHeight, reefSiteSpecs } from '../ocean/Seafloor.js';

export interface FishSchoolParams {
  count: number;
  neighborRadius: number;
  maxSpeed: number;
  maxForce: number;
  /** 饵球中心 */
  centerX: number;
  centerY: number;
  centerZ: number;
  spawnRadius: number;
  /** 游戏运行时启用中央饵群 + 四处礁区群；纯逻辑场景可保持单群。 */
  distributedHabitats: boolean;
}

export type FishSizeClass = 'small' | 'medium' | 'large';

export function fishSizeClassForIndex(index: number): FishSizeClass {
  const band = index % 10;
  if (band === 0) return 'large';
  if (band <= 3) return 'medium';
  return 'small';
}

export function fishScaleForIndex(index: number): number {
  const size = fishSizeClassForIndex(index);
  return size === 'large' ? 4.1 : size === 'medium' ? 2.1 : 1.05;
}

export function defaultFishSchoolParams(count = 150, distributedHabitats = false): FishSchoolParams {
  return {
    count,
    neighborRadius: 4.5,
    maxSpeed: 4.2,
    maxForce: 9,
    centerX: 0,
    centerY: -11,
    centerZ: 0,
    spawnRadius: 32,
    distributedHabitats,
  };
}

export class FishSchool {
  readonly params: FishSchoolParams;
  readonly entityManager = new EntityManager();
  readonly vehicles: Vehicle[] = [];
  readonly bubbleBehavior: BubbleNetBehavior;
  readonly whaleAvoid: WhaleAvoidBehavior;
  readonly baitBall: BaitBallBehavior;
  readonly bounds: BoundsBehavior;
  private readonly neighborRadiusSq: number;
  /** 被隔离重置次数（调试用） */
  resetCount = 0;
  /** 鲸体真正穿入鱼体积时累积，供音效与 E2E 读取。 */
  impactCount = 0;
  lastImpactStrength = 0;
  lastImpactScale = 1;
  eatenCount = 0;
  lastMealCount = 0;
  private whales: ReadonlyArray<WhaleInfluence> = [];
  private readonly hiddenUntil: Float32Array;
  private readonly habitatIds: Int8Array;
  private currentTime = 0;

  constructor(params: FishSchoolParams, bubbleNet: BubbleNet, rng: SeededRandom) {
    this.params = params;
    this.neighborRadiusSq = params.neighborRadius * params.neighborRadius;
    this.hiddenUntil = new Float32Array(params.count);
    this.habitatIds = new Int8Array(params.count);
    this.bubbleBehavior = new BubbleNetBehavior(bubbleNet);
    this.bubbleBehavior.weight = 1.0;
    this.whaleAvoid = new WhaleAvoidBehavior();
    this.baitBall = new BaitBallBehavior();
    this.baitBall.center = { x: params.centerX, y: params.centerY, z: params.centerZ };
    this.bounds = new BoundsBehavior();
    const reefSites = reefSiteSpecs();

    const p = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < params.count; i++) {
      // 三分之一保留中央饵群；其余分配到四处珊瑚台地，不再全部围着玩家。
      const central = !params.distributedHabitats || i % 3 === 0;
      const reefIndex = Math.floor(i / 3) % reefSites.length;
      const reef = reefSites[reefIndex]!;
      this.habitatIds[i] = central ? 0 : reefIndex + 1;
      rng.insideSphere(p, central ? Math.min(18, params.spawnRadius) : reef.radius * 0.46);
      const v = new Vehicle();
      if (central) {
        v.position.set(params.centerX + p.x, params.centerY + p.y * 0.5, params.centerZ + p.z);
      } else {
        const x = reef.x + p.x;
        const z = reef.z + p.z;
        const reefFloor = floorHeight(x, z);
        v.position.set(x, Math.min(-3, reefFloor + 7 + Math.abs(p.y) * 0.24 + (i % 5) * 1.2), z);
      }
      v.maxSpeed = params.maxSpeed * rng.range(0.85, 1.15);
      v.maxForce = params.maxForce;
      const scale = fishScaleForIndex(i);
      v.mass = 0.7 + scale * 0.24;
      if (scale > 3) v.maxSpeed *= 0.72;
      else if (scale > 1.5) v.maxSpeed *= 0.86;
      // 初始随机游动方向
      rng.insideSphere(p, 1);
      v.velocity.set(p.x, p.y * 0.3, p.z).normalize().multiplyScalar(v.maxSpeed * 0.5);

      const cohesion = new CohesionBehavior();
      cohesion.weight = 1.2;
      const alignment = new AlignmentBehavior();
      alignment.weight = 1.1;
      const separation = new SeparationBehavior();
      separation.weight = 2.2;
      v.steering.add(cohesion);
      v.steering.add(alignment);
      v.steering.add(separation);
      if (central) {
        v.steering.add(this.baitBall);
      } else {
        const habitat = new BaitBallBehavior();
        habitat.center = {
          x: reef.x,
          y: floorHeight(reef.x, reef.z) + 12,
          z: reef.z,
        };
        habitat.strength = 0.48;
        habitat.range = reef.radius * 0.95;
        v.steering.add(habitat);
      }
      v.steering.add(this.whaleAvoid);
      v.steering.add(this.bubbleBehavior);
      v.steering.add(this.bounds);

      this.entityManager.add(v);
      this.vehicles.push(v);
    }
  }

  setTime(t: number): void {
    this.currentTime = t;
    this.bounds.time = t;
  }

  update(dt: number): void {
    // 邻居重建（O(n²)，n≤300 可接受；只在模拟层做）
    const r2 = this.neighborRadiusSq;
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i]!;
      const neighbors = a.neighbors;
      neighbors.length = 0;
      for (let j = 0; j < vs.length; j++) {
        if (i === j) continue;
        if (this.habitatIds[i] !== this.habitatIds[j]) continue;
        const b = vs[j]!;
        if (a.position.squaredDistanceTo(b.position) <= r2) neighbors.push(b);
      }
    }
    this.entityManager.update(dt);
    this.applyWhaleBodyDisplacement();

    // NaN / 越界隔离重置
    for (const v of vs) {
      const p = v.position;
      if (!Number.isFinite(p.x + p.y + p.z) || Math.abs(p.x) > 2000 || Math.abs(p.y) > 2000 || Math.abs(p.z) > 2000) {
        p.set(this.baitBall.center.x, this.baitBall.center.y, this.baitBall.center.z);
        v.velocity.set(0, 0, 0);
        this.resetCount++;
      }
    }
  }

  /** 渲染同步用：位置写入 Float32Array（xyz 连续） */
  writePositions(out: Float32Array): void {
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const p = vs[i]!.position;
      out[i * 3] = p.x;
      out[i * 3 + 1] = p.y;
      out[i * 3 + 2] = p.z;
    }
  }

  velocityOf(i: number): Vector3 {
    return this.vehicles[i]!.velocity;
  }

  scaleOf(i: number): number {
    return fishScaleForIndex(i);
  }

  isReefFish(i: number): boolean {
    return i % 3 !== 0;
  }

  isOrnateReefFish(i: number): boolean {
    return this.isReefFish(i) && fishSizeClassForIndex(i) === 'small';
  }

  isVisible(i: number): boolean {
    return this.currentTime >= this.hiddenUntil[i]!;
  }

  fishList(): ReadonlyArray<{ x: number; y: number; z: number }> {
    return this.vehicles.filter((_, i) => this.isVisible(i)).map((v) => v.position);
  }

  /** 张口突进时捕获进入口腔体积的中小鱼；大型鱼只参与碰撞，不可整条吞下。 */
  captureNearMouth(whale: WhaleInfluence, mouthOpen: number, time: number): number {
    if (mouthOpen < 0.18) return 0;
    const fx = whale.forwardX?.() ?? 0;
    const fy = whale.forwardY?.() ?? 0;
    const fz = whale.forwardZ?.() ?? 1;
    let captured = 0;
    for (let i = 0; i < this.vehicles.length; i++) {
      if (!this.isVisible(i) || fishSizeClassForIndex(i) === 'large') continue;
      const fish = this.vehicles[i]!;
      const dx = fish.position.x - whale.x;
      const dy = fish.position.y - whale.y;
      const dz = fish.position.z - whale.z;
      const along = dx * fx + dy * fy + dz * fz;
      if (along < 0.6 || along > 9.2) continue;
      const sx = dx - fx * along;
      const sy = dy - fy * along;
      const sz = dz - fz * along;
      // 张口突进会连同一大团海水吞入，捕获体积是向前展开的漏斗而非小碰撞球。
      const funnel = Math.min(1, along / 5.5);
      const mouthRadius = 1.0 + mouthOpen * (2.25 + funnel * 1.15) + Math.min(0.32, this.scaleOf(i) * 0.1);
      if (Math.hypot(sx, sy * 1.25, sz) > mouthRadius) continue;
      this.hiddenUntil[i] = time + 12 + (i % 5) * 0.7;
      fish.velocity.set(0, 0, 0);
      captured++;
    }
    if (captured > 0) {
      this.eatenCount += captured;
      this.lastMealCount = captured;
    }
    return captured;
  }

  debugMetrics(net: BubbleNet): BubbleNetDebug {
    const fish = this.params.distributedHabitats
      ? this.vehicles.filter((_, i) => i % 3 === 0 && this.isVisible(i)).map((v) => v.position)
      : this.fishList();
    return net.debugMetrics(fish);
  }

  setWhales(whales: ReadonlyArray<WhaleInfluence>, lunging: ReadonlyArray<WhaleInfluence>): void {
    this.whales = whales;
    this.whaleAvoid.whales = whales;
    this.whaleAvoid.lunging = lunging;
  }

  private applyWhaleBodyDisplacement(): void {
    for (const whale of this.whales) {
      const speed = Math.hypot(whale.vx ?? 0, whale.vy ?? 0, whale.vz ?? 0);
      if (speed < 0.55) continue;
      let fx = whale.forwardX?.() ?? 0;
      let fy = whale.forwardY?.() ?? 0;
      let fz = whale.forwardZ?.() ?? 0;
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-4) {
        const vl = Math.max(speed, 1e-4);
        fx = (whale.vx ?? 0) / vl;
        fy = (whale.vy ?? 0) / vl;
        fz = (whale.vz ?? 0) / vl;
      } else {
        fx /= fl; fy /= fl; fz /= fl;
      }
      for (let i = 0; i < this.vehicles.length; i++) {
        const fish = this.vehicles[i]!;
        const dx = fish.position.x - whale.x;
        const dy = fish.position.y - whale.y;
        const dz = fish.position.z - whale.z;
        const along = dx * fx + dy * fy + dz * fz;
        const bodyHalfLength = whale.bodyHalfLength ?? 7.2;
        if (along < -bodyHalfLength || along > bodyHalfLength) continue;
        let sx = dx - fx * along;
        let sy = dy - fy * along;
        let sz = dz - fz * along;
        let sideDistance = Math.hypot(sx, sy, sz);
        const scale = fishScaleForIndex(i);
        const bodyRadius = (whale.bodyRadius ?? 2.25) + Math.min(0.7, scale * 0.16);
        if (sideDistance >= bodyRadius) continue;
        if (sideDistance < 1e-4) {
          sx = -fz; sy = 0.35; sz = fx;
          sideDistance = Math.hypot(sx, sy, sz);
        }
        sx /= sideDistance; sy /= sideDistance; sz /= sideDistance;
        const penetration = bodyRadius - sideDistance;
        const impulse = (1.4 + speed * 1.35) * Math.min(1, 0.3 + penetration / bodyRadius);
        fish.position.x += sx * penetration * 0.82;
        fish.position.y += sy * penetration * 0.82;
        fish.position.z += sz * penetration * 0.82;
        fish.velocity.x += sx * impulse + fx * speed * 0.18;
        fish.velocity.y += sy * impulse + fy * speed * 0.18;
        fish.velocity.z += sz * impulse + fz * speed * 0.18;
        this.impactCount++;
        this.lastImpactStrength = Math.max(this.lastImpactStrength * 0.85, impulse);
        this.lastImpactScale = scale;
      }
    }
  }
}
