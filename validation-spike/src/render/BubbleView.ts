/**
 * BubbleView — 气泡网渲染：InstancedMesh 半透明球，与 BubbleNet 纯逻辑层同步。
 */

import * as THREE from 'three';
import type { BubbleNet } from '../fish/BubbleNet.js';

export class BubbleView {
  readonly mesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly m = new THREE.Matrix4();

  constructor(scene: THREE.Scene, capacity = 700) {
    this.capacity = capacity;
    const geo = new THREE.SphereGeometry(1, 8, 6);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd8f2f6,
      transparent: true,
      opacity: 0.32,
      roughness: 0.15,
      metalness: 0.0,
      depthWrite: false,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
  }

  sync(net: BubbleNet): void {
    const n = Math.min(net.bubbles.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const b = net.bubbles[i]!;
      this.m.makeScale(b.r, b.r, b.r);
      this.m.setPosition(b.x, b.y, b.z);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}
