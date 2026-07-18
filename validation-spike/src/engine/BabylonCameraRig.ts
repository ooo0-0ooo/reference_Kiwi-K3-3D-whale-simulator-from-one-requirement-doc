import { Scene, UniversalCamera, Vector3 } from '@babylonjs/core';

import type { WhaleInput, WhaleMotor } from '../whale/WhaleMotor.js';

export type BabylonCameraMode = 'hero' | 'chase' | 'head';

const MODE_LABEL: Record<BabylonCameraMode, string> = {
  hero: '英雄视角',
  chase: '追尾视角',
  head: '鲸首视角',
};

export class BabylonCameraRig {
  readonly camera: UniversalCamera;
  mode: BabylonCameraMode = 'hero';
  followYaw = 0;
  viewYaw = 0;

  private orbitYaw = 0.82;
  private orbitPitch = 0.16;
  private releaseTimer = 0;
  private readonly desired = new Vector3();
  private readonly target = new Vector3();
  private readonly forward = new Vector3();

  constructor(scene: Scene, reducedMotion: boolean) {
    this.camera = new UniversalCamera('whale-camera', new Vector3(14, 7, -18), scene);
    this.camera.minZ = 0.08;
    this.camera.maxZ = 1800;
    this.camera.fov = reducedMotion ? 0.82 : 0.9;
    this.camera.inputs.clear();
    scene.activeCamera = this.camera;
  }

  cycleMode(): { mode: BabylonCameraMode; label: string } {
    this.mode = this.mode === 'hero' ? 'chase' : this.mode === 'chase' ? 'head' : 'hero';
    return { mode: this.mode, label: MODE_LABEL[this.mode] };
  }

  addMouseDelta(dx: number, dy: number): void {
    this.orbitYaw -= dx * 0.0022;
    this.orbitPitch = Math.max(-0.58, Math.min(0.68, this.orbitPitch - dy * 0.0018));
  }

  update(motor: WhaleMotor, input: WhaleInput, dt: number): void {
    const turning = Math.abs(input.yaw) > 0.05;
    if (turning) {
      this.releaseTimer = 0.7;
    } else {
      this.releaseTimer = Math.max(0, this.releaseTimer - dt);
      if (this.releaseTimer <= 0) {
        const delta = Math.atan2(Math.sin(motor.yaw - this.followYaw), Math.cos(motor.yaw - this.followYaw));
        this.followYaw += delta * (1 - Math.exp(-dt * 1.55));
      }
    }
    this.viewYaw = this.followYaw + this.orbitYaw;

    this.forward.set(motor.forwardX(), motor.forwardY(), motor.forwardZ()).normalize();
    if (this.mode === 'head') {
      this.camera.position.set(
        motor.x + this.forward.x * 5.5,
        motor.y + 1.25 + this.forward.y * 5.5,
        motor.z + this.forward.z * 5.5,
      );
      this.target.copyFrom(this.camera.position).addInPlace(this.forward.scale(30));
      this.camera.setTarget(this.target);
      return;
    }

    const distance = this.mode === 'hero' ? 22 : 17;
    const height = this.mode === 'hero' ? 8.2 : 5.3;
    const cosPitch = Math.cos(this.orbitPitch);
    const offsetX = Math.sin(this.viewYaw) * cosPitch * distance;
    const offsetZ = Math.cos(this.viewYaw) * cosPitch * distance;
    const offsetY = height + Math.sin(this.orbitPitch) * distance;
    this.desired.set(motor.x - offsetX, motor.y + offsetY, motor.z - offsetZ);

    const follow = 1 - Math.exp(-dt * (this.mode === 'hero' ? 4.2 : 6.2));
    Vector3.LerpToRef(this.camera.position, this.desired, follow, this.camera.position);
    this.target.set(
      motor.x + this.forward.x * 2.4,
      motor.y + 0.45 + this.forward.y * 2.4,
      motor.z + this.forward.z * 2.4,
    );
    this.camera.setTarget(this.target);
  }
}
