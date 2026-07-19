/**
 * FishSteering — yuka 适配层。
 *
 * SPEC 要求鱼群使用 yuka 的成熟 steering 能力并通过适配层隔离。
 * 这里封装：聚合/对齐/分离（yuka 内建）+ 自定义行为（气泡网约束、
 * 避鲸、突进逃逸、海床避让、饵球中心吸引、世界边界）。
 */

import { SteeringBehavior, Vector3 } from 'yuka';
import type { Vehicle } from 'yuka';
import type { BubbleNet } from './BubbleNet.js';

export interface WhaleInfluence {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  forwardX?: () => number;
  forwardY?: () => number;
  forwardZ?: () => number;
  bodyRadius?: number;
  bodyHalfLength?: number;
}

/** 鲸体避让：常态温和避开，鲸突进时切换为强逃逸 */
export class WhaleAvoidBehavior extends SteeringBehavior {
  whales: ReadonlyArray<WhaleInfluence> = [];
  avoidRadius = 5.5;
  /** 突进中的鲸索引集合 → 对这些鲸强逃逸 */
  lunging: ReadonlyArray<WhaleInfluence> = [];
  fleeRadius = 16;

  constructor() {
    super();
  }

  override calculate(vehicle: Vehicle, force: Vector3, _delta: number): Vector3 {
    force.set(0, 0, 0);
    for (const w of this.whales) {
      const wvx = w.vx ?? 0;
      const wvy = w.vy ?? 0;
      const wvz = w.vz ?? 0;
      const speed = Math.hypot(wvx, wvy, wvz);
      const radius = Math.max(this.avoidRadius, (w.bodyRadius ?? 2.25) + 3.25) + Math.min(4, speed * 0.8);
      const dx = vehicle.position.x - w.x;
      const dy = vehicle.position.y - w.y;
      const dz = vehicle.position.z - w.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > radius * radius || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      // 鲸体排水冲击按相对速度增加：高速穿群必须比慢慢靠近更有支配感。
      const f = (1 - d / radius) * (4 + speed * 3.2);
      force.x += (dx / d) * f;
      force.y += (dy / d) * f * 0.5;
      force.z += (dz / d) * f;

      if (speed > 0.6) {
        const invSpeed = 1 / speed;
        const dirX = wvx * invSpeed;
        const dirY = wvy * invSpeed;
        const dirZ = wvz * invSpeed;
        const along = dx * dirX + dy * dirY + dz * dirZ;
        // 鲸后方的尾流把鱼向路径两侧推开，形成可读的“切开鱼群”空腔。
        if (along < 1.5 && along > -radius * 1.7) {
          const sideX = -dirZ;
          const sideZ = dirX;
          const sideDot = dx * sideX + dz * sideZ;
          const sideSign = sideDot >= 0 ? 1 : -1;
          const wake = (1 - d / radius) * speed * 2.2;
          force.x += sideX * sideSign * wake;
          force.y += (dy - dirY * along) * 0.08 * wake;
          force.z += sideZ * sideSign * wake;
        }
      }
    }
    for (const w of this.lunging) {
      const dx = vehicle.position.x - w.x;
      const dy = vehicle.position.y - w.y;
      const dz = vehicle.position.z - w.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > this.fleeRadius * this.fleeRadius || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const f = (1 - d / this.fleeRadius) * 18.0;
      force.x += (dx / d) * f;
      force.y += (dy / d) * f * 0.6;
      force.z += (dz / d) * f;
    }
    return force;
  }
}

/** 气泡网约束：把 BubbleNet 纯逻辑力场接进 yuka */
export class BubbleNetBehavior extends SteeringBehavior {
  net: BubbleNet;
  private tmp = { x: 0, y: 0, z: 0 };

  constructor(net: BubbleNet) {
    super();
    this.net = net;
  }

  override calculate(vehicle: Vehicle, force: Vector3, _delta: number): Vector3 {
    this.tmp.x = 0; this.tmp.y = 0; this.tmp.z = 0;
    this.net.computeForce(vehicle.position, this.tmp);
    force.set(this.tmp.x, this.tmp.y, this.tmp.z);
    return force;
  }
}

/** 饵球中心吸引：弱、持续，让鱼群保持聚集核 */
export class BaitBallBehavior extends SteeringBehavior {
  center = { x: 0, y: -10, z: 0 };
  strength = 0.2;
  range = 90;

  override calculate(vehicle: Vehicle, force: Vector3, _delta: number): Vector3 {
    const dx = this.center.x - vehicle.position.x;
    const dy = this.center.y - vehicle.position.y;
    const dz = this.center.z - vehicle.position.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    if (d > this.range) {
      force.set(0, 0, 0);
      return force;
    }
    const f = this.strength * Math.min(1, d / 8);
    force.set((dx / d) * f, (dy / d) * f * 0.7, (dz / d) * f);
    return force;
  }
}

/** 海床与世界边界：软约束转向回安全区 */
export class BoundsBehavior extends SteeringBehavior {
  floorHeight: (x: number, z: number) => number = () => -60;
  floorMargin = 3;
  surfaceMargin = 1.2;
  worldRadius = 320;
  waterHeight: (x: number, z: number, t: number) => number = () => 0;
  time = 0;

  override calculate(vehicle: Vehicle, force: Vector3, _delta: number): Vector3 {
    force.set(0, 0, 0);
    const p = vehicle.position;
    const floor = this.floorHeight(p.x, p.z) + this.floorMargin;
    if (p.y < floor) force.y += (floor - p.y) * 1.5;
    const surf = this.waterHeight(p.x, p.z, this.time) - this.surfaceMargin;
    if (p.y > surf) force.y -= (p.y - surf) * 2.0;
    const dr = Math.hypot(p.x, p.z);
    if (dr > this.worldRadius) {
      force.x -= (p.x / dr) * (dr - this.worldRadius) * 0.6;
      force.z -= (p.z / dr) * (dr - this.worldRadius) * 0.6;
    }
    return force;
  }
}
