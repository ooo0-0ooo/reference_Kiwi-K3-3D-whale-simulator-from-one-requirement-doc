/**
 * WhaleCameraRig — 第三人称后上方跟随相机。
 *
 * visual-audio §5：距离随速度自适应；目标略领先鲸头；转向轻微滞后；
 * FOV 常态 55°，burst/跃水最多 +8°；水上/水下用 OceanSurface 采样 + 迟滞；
 * Pointer Lock 鼠标环绕为有限偏移并回弹；默认不穿模、不穿鲸体与海床。
 */

import * as THREE from 'three';
import type { OceanSurface } from '../ocean/OceanSurface.js';
import { floorHeight } from '../ocean/Seafloor.js';
import type { SwimState } from '../whale/WhaleMotor.js';

export type CameraWaterState = 'above' | 'under';
export type CameraMode = 'hero' | 'chase' | 'whale';

export interface CameraPoseSource {
  x: number;
  y: number;
  z: number;
  /** 前向（单位向量） */
  fx: number;
  fy: number;
  fz: number;
  headX: number;
  headY: number;
  headZ: number;
  headLookX: number;
  headLookY: number;
  headLookZ: number;
  speed: number;
  roll: number;
  /** A/D 当前转向输入；只用于决定自动镜头何时暂停追随。 */
  turnInput: number;
  state: SwimState;
}

export class WhaleCameraRig {
  readonly camera: THREE.PerspectiveCamera;
  waterState: CameraWaterState = 'under';
  mode: CameraMode = 'hero';

  private readonly ocean: OceanSurface;
  private readonly reducedMotion: boolean;
  private fov = 52;

  /** 平滑后的鲸前向（转向滞后来源） */
  private readonly smoothFwd = new THREE.Vector3(0, 0, 1);
  private readonly smoothTarget = new THREE.Vector3();
  private orbitYaw = 0;
  private orbitPitch = 0;
  private initialized = false;
  private steeringHold = 0;
  private readonly lastSourcePosition = new THREE.Vector3();
  private readonly viewDirection = new THREE.Vector3();

  get followYaw(): number {
    return Math.atan2(this.smoothFwd.x, this.smoothFwd.z);
  }

  get viewYaw(): number {
    this.camera.getWorldDirection(this.viewDirection);
    return Math.atan2(this.viewDirection.x, this.viewDirection.z);
  }

  // 复用临时对象，热路径零分配
  private readonly tmpDesired = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpLook = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpTranslation = new THREE.Vector3();
  private readonly tmpSide = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3(0, 1, 0);

  constructor(ocean: OceanSurface, aspect: number, reducedMotion: boolean) {
    this.ocean = ocean;
    this.reducedMotion = reducedMotion;
    this.camera = new THREE.PerspectiveCamera(this.fov, aspect, 0.1, 2600);
  }

  cycleMode(): { mode: CameraMode; label: string } {
    this.mode = this.mode === 'hero' ? 'chase' : this.mode === 'chase' ? 'whale' : 'hero';
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    return {
      mode: this.mode,
      label: this.mode === 'hero' ? '英雄视角' : this.mode === 'chase' ? '追尾视角' : '鲸首视角',
    };
  }

  /** Pointer Lock 鼠标增量 → 有限环绕偏移（可低头看海床） */
  onMouseDelta(dx: number, dy: number): void {
    const k = this.reducedMotion ? 0.0012 : 0.0022;
    const yawLimit = this.mode === 'whale' ? 0.7 : 1.25;
    const pitchMin = this.mode === 'whale' ? -0.7 : -1.05;
    const pitchMax = this.mode === 'whale' ? 0.5 : 0.7;
    this.orbitYaw = THREE.MathUtils.clamp(this.orbitYaw - dx * k, -yawLimit, yawLimit);
    this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch - dy * k, pitchMin, pitchMax);
  }

  update(dt: number, src: CameraPoseSource, time: number): void {
    const cam = this.camera;
    const baseDamp = this.mode === 'hero' ? 2.8 : this.mode === 'chase' ? 4.8 : 5.6;
    const damp = this.reducedMotion ? baseDamp * 0.55 : baseDamp;

    if (Math.abs(src.turnInput) > 0.05) this.steeringHold = 0.7;
    else this.steeringHold = Math.max(0, this.steeringHold - dt);
    const lockView = this.initialized && this.steeringHold > 0;
    const moveX = this.initialized ? src.x - this.lastSourcePosition.x : 0;
    const moveY = this.initialized ? src.y - this.lastSourcePosition.y : 0;
    const moveZ = this.initialized ? src.z - this.lastSourcePosition.z : 0;
    this.lastSourcePosition.set(src.x, src.y, src.z);
    if (lockView) {
      // A/D 期间相机和注视点只随鲸体平移，不改变最终画面方向。
      cam.position.add(this.tmpTranslation.set(moveX, moveY, moveZ));
      this.smoothTarget.add(this.tmpTranslation);
    }

    // 松开转向键后，平滑前向才缓慢追上鲸体水平前向。
    let hx = src.fx, hz = src.fz;
    const hl = Math.hypot(hx, hz);
    if (hl > 1e-4) {
      hx /= hl; hz /= hl;
    } else {
      hx = this.smoothFwd.x; hz = this.smoothFwd.z;
    }
    const headingFollow = this.mode === 'hero' ? 0.72 : this.mode === 'chase' ? 1.35 : 3.8;
    const fwdLerp = lockView ? 0 : Math.min(1, dt * headingFollow * (this.reducedMotion ? 0.65 : 1));
    this.smoothFwd.x += (hx - this.smoothFwd.x) * fwdLerp;
    this.smoothFwd.z += (hz - this.smoothFwd.z) * fwdLerp;
    this.smoothFwd.y = 0;
    if (this.smoothFwd.lengthSq() < 1e-6) this.smoothFwd.set(0, 0, 1);
    this.smoothFwd.normalize();

    // 环绕偏移回弹（放慢，让玩家能「扶住」一个视角看海床/远景）
    const decay = Math.min(1, dt * (this.mode === 'hero' ? 0.55 : 0.9));
    this.orbitYaw -= this.orbitYaw * decay;
    this.orbitPitch -= this.orbitPitch * decay;

    // 距离随速度自适应
    // 竖屏水平视野很窄，需要自动后退以完整容纳 13.5m 鲸体。
    const portraitBoost = THREE.MathUtils.clamp(1 / Math.max(cam.aspect, 0.5), 1, 1.75);
    let baseFov: number;
    if (this.mode === 'whale') {
      // 使用模型真实锚点，确保吻部进入画面边缘，不依赖运动学轴向猜测。
      this.tmpDesired.set(src.headX, src.headY, src.headZ);
      baseFov = 62;
    } else {
      const hero = this.mode === 'hero';
      const dist = hero
        ? THREE.MathUtils.clamp((21 + src.speed * 1.35) * portraitBoost, 21, 46)
        : THREE.MathUtils.clamp((13.5 + src.speed * 0.9) * portraitBoost, 13.5, 31);
      const height = (hero ? 3.1 : 2.6) + dist * (hero ? 0.09 : 0.07) - src.fy * dist * 0.1;
      const shoulder = hero ? 5.8 : 1.1;
      this.tmpOffset.set(
        -this.smoothFwd.x * dist + this.smoothFwd.z * shoulder,
        height,
        -this.smoothFwd.z * dist - this.smoothFwd.x * shoulder,
      );
      if (Math.abs(this.orbitYaw) > 1e-4 || Math.abs(this.orbitPitch) > 1e-4) {
        this.tmpQ.setFromAxisAngle(this.tmpUp, this.orbitYaw);
        this.tmpOffset.applyQuaternion(this.tmpQ);
        this.tmpSide.crossVectors(this.smoothFwd, this.tmpUp).normalize();
        this.tmpQ.setFromAxisAngle(this.tmpSide, -this.orbitPitch);
        this.tmpOffset.applyQuaternion(this.tmpQ);
      }
      this.tmpDesired.set(src.x + this.tmpOffset.x, src.y + this.tmpOffset.y, src.z + this.tmpOffset.z);
      baseFov = hero ? 52 : 58;
    }

    // 鲸仍在水下时，相机不能先越过水面；接近换气时保留一层薄薄的水幕。
    const desiredWaterH = this.ocean.sampleHeight(this.tmpDesired.x, this.tmpDesired.z, time);
    const whaleWaterH = this.ocean.sampleHeight(src.x, src.z, time);
    if (src.y < whaleWaterH - 1.65 && this.tmpDesired.y > desiredWaterH - 0.65) {
      this.tmpDesired.y = desiredWaterH - 0.65;
    }

    // 约束：不穿海床；不钻进鲸体（最小中心距）
    const floor = floorHeight(this.tmpDesired.x, this.tmpDesired.z) + 0.7;
    if (this.tmpDesired.y < floor) this.tmpDesired.y = floor;
    const dx = this.tmpDesired.x - src.x;
    const dy = this.tmpDesired.y - src.y;
    const dz = this.tmpDesired.z - src.z;
    const dWhale = Math.hypot(dx, dy, dz);
    if (dWhale < 4.2 && dWhale > 1e-4) {
      const push = 4.2 / dWhale;
      this.tmpDesired.set(src.x + dx * push, src.y + dy * push, src.z + dz * push);
    }

    if (!this.initialized) {
      cam.position.copy(this.tmpDesired);
      this.smoothTarget.set(src.x + src.fx * 3.2, src.y + src.fy * 2.0, src.z + src.fz * 3.2);
      this.initialized = true;
    } else if (!lockView) {
      const k = Math.min(1, dt * damp);
      cam.position.lerp(this.tmpDesired, k);
    }

    // 目标略领先鲸头；环绕俯仰同时偏移目标点——低头时真的看到海床而不是只倾斜
    if (this.mode === 'whale') {
      this.tmpLook.set(
        src.headLookX + this.smoothFwd.z * this.orbitYaw * 12,
        src.headLookY + this.orbitPitch * 10,
        src.headLookZ - this.smoothFwd.x * this.orbitYaw * 12,
      );
    } else {
      this.tmpLook.set(
        src.x + this.smoothFwd.x * 3.2,
        src.y + src.fy * 2.0 + 0.75 + this.orbitPitch * 7.5,
        src.z + this.smoothFwd.z * 3.2,
      );
    }
    if (!lockView) this.smoothTarget.lerp(this.tmpLook, Math.min(1, dt * (damp + 1.6)));
    cam.up.set(0, 1, 0);
    cam.lookAt(this.smoothTarget);
    // 轻微随鲸侧倾（reducedMotion 关闭）
    if (!this.reducedMotion && Math.abs(src.roll) > 1e-3) {
      // 垂直游动时保持地平线稳定，避免回正中的微小 roll 被感知成斜着升降。
      const verticalLevel = THREE.MathUtils.clamp(Math.abs(src.fy) / 0.32, 0, 1);
      cam.rotateZ(-src.roll * 0.12 * (1 - verticalLevel));
    }

    // FOV：常态 55，burst/跃水最多 +8
    const boost = src.state === 'burst' || src.state === 'airborne' ? Math.min(8, src.speed * 0.6) : 0;
    const targetFov = this.reducedMotion ? baseFov : baseFov + boost;
    this.fov += (targetFov - this.fov) * Math.min(1, dt * 2.5);
    if (Math.abs(cam.fov - this.fov) > 0.05) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }

    // 水上/水下状态：OceanSurface 采样 + 迟滞
    const waterH = this.ocean.sampleHeight(cam.position.x, cam.position.z, time);
    if (this.waterState === 'under') {
      if (cam.position.y > waterH + 0.28) this.waterState = 'above';
    } else {
      if (cam.position.y < waterH - 0.28) this.waterState = 'under';
    }
  }
}
