/**
 * FishView — 鱼群渲染：InstancedMesh 与 FishSchool 同步，朝向对齐速度方向。
 * 鱼体为程序化低模（纺锤身 + 三角尾），每帧只写矩阵与计数，不新建对象。
 */

import * as THREE from 'three';
import { fishSizeClassForIndex, type FishSchool } from '../fish/FishSchool.js';

function makeFishGeometry(): THREE.BufferGeometry {
  // 纺锤形身体（沿 +Z 为游动方向）+ 尾鳍三角
  const positions: number[] = [];
  const indices: number[] = [];
  // 身体：八边椭圆截面，从任何观察角度都保留体积，不会退化成薄片。
  const rings: Array<[number, number, number]> = [
    [0.22, 0.0, 0.0], // 鼻尖 (z, ry, rx)
    [0.08, 0.06, 0.052], // 前段
    [-0.08, 0.052, 0.043], // 后段
    [-0.16, 0.014, 0.012], // 尾柄
  ];
  const sides = 8;
  for (const [z, ry, rx] of rings) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      positions.push(Math.cos(angle) * rx, Math.sin(angle) * ry, z);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let j = 0; j < sides; j++) {
      const a = r * sides + j;
      const b = r * sides + ((j + 1) % sides);
      const c = (r + 1) * sides + j;
      const d = (r + 1) * sides + ((j + 1) % sides);
      indices.push(a, c, b, b, c, d);
    }
  }
  // 尾鳍（垂直三角，扇形摆动靠整体朝向即可）
  const tail0 = positions.length / 3;
  positions.push(0, 0, -0.16, 0, 0.075, -0.27, 0, -0.06, -0.25);
  indices.push(tail0, tail0 + 1, tail0 + 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** 礁区小鱼：橙白条纹、深色鳍缘与分叉尾，形成可辨识的群体色块。 */
function makeOrnateReefFishGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const orange = new THREE.Color(0xff7847);
  const warmWhite = new THREE.Color(0xfff1d2);
  const ink = new THREE.Color(0x261b28);
  const rings: Array<[number, number, number, THREE.Color]> = [
    [0.3, 0.018, 0.018, ink],
    [0.22, 0.085, 0.062, orange],
    [0.12, 0.11, 0.078, warmWhite],
    [0.02, 0.12, 0.082, orange],
    [-0.08, 0.105, 0.072, ink],
    [-0.16, 0.072, 0.05, warmWhite],
    [-0.23, 0.025, 0.02, orange],
  ];
  const sides = 10;
  for (const [z, ry, rx, color] of rings) {
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      positions.push(Math.cos(angle) * rx, Math.sin(angle) * ry, z);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + ((side + 1) % sides);
      const c = (ring + 1) * sides + side;
      const d = (ring + 1) * sides + ((side + 1) % sides);
      indices.push(a, c, b, b, c, d);
    }
  }
  const addFin = (points: ReadonlyArray<readonly [number, number, number]>, color: THREE.Color): void => {
    const start = positions.length / 3;
    for (const [x, y, z] of points) {
      positions.push(x, y, z);
      colors.push(color.r, color.g, color.b);
    }
    for (let i = 1; i < points.length - 1; i++) indices.push(start, start + i, start + i + 1);
  };
  addFin([[0, 0, -0.21], [0, 0.15, -0.39], [0, 0.018, -0.34], [0, -0.13, -0.39]], ink);
  addFin([[0, 0.09, 0.08], [0, 0.2, -0.06], [0, 0.07, -0.13]], ink);
  addFin([[0.02, -0.02, 0.05], [0.15, -0.065, -0.08], [0.018, -0.045, -0.15]], orange);
  addFin([[0.02, -0.02, 0.05], [-0.15, -0.065, -0.08], [-0.018, -0.045, -0.15]], orange);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export class FishView {
  readonly mesh: THREE.InstancedMesh;
  readonly reefMesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly previousDirections: Float32Array;
  private static readonly FORWARD = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene, capacity: number) {
    this.capacity = capacity;
    this.previousDirections = new Float32Array(capacity * 3);
    for (let i = 0; i < capacity; i++) this.previousDirections[i * 3 + 2] = 1;
    const geo = makeFishGeometry();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x78949b,
      roughness: 0.72,
      metalness: 0.08,
      emissive: 0x092631,
      emissiveIntensity: 0.38,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const reefMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.46,
      metalness: 0.02,
      emissive: 0x2b1008,
      emissiveIntensity: 0.2,
      side: THREE.DoubleSide,
    });
    this.reefMesh = new THREE.InstancedMesh(makeOrnateReefFishGeometry(), reefMaterial, capacity);
    this.reefMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.reefMesh.frustumCulled = false;
    scene.add(this.mesh, this.reefMesh);
  }

  /** 从模拟层同步（FishSchool.writePositions + velocityOf） */
  sync(school: FishSchool, positions: Float32Array): void {
    const n = Math.min(school.vehicles.length, this.capacity);
    let oceanCount = 0;
    let reefCount = 0;
    for (let i = 0; i < n; i++) {
      this.p.set(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      const vel = school.velocityOf(i);
      const pi = i * 3;
      const horizontalSpeed = Math.hypot(vel.x, vel.z);
      if (horizontalSpeed > 0.04) {
        // 鱼会随水层缓慢升降，但不会像纸片一样突然竖直翻转。
        const renderY = THREE.MathUtils.clamp(vel.y, -horizontalSpeed * 0.5, horizontalSpeed * 0.5);
        this.v.set(vel.x, renderY, vel.z).normalize();
        this.v.set(
          THREE.MathUtils.lerp(this.previousDirections[pi]!, this.v.x, 0.28),
          THREE.MathUtils.lerp(this.previousDirections[pi + 1]!, this.v.y, 0.28),
          THREE.MathUtils.lerp(this.previousDirections[pi + 2]!, this.v.z, 0.28),
        ).normalize();
      } else {
        this.v.set(
          this.previousDirections[pi]!,
          this.previousDirections[pi + 1]!,
          this.previousDirections[pi + 2]!,
        );
      }
      this.previousDirections[pi] = this.v.x;
      this.previousDirections[pi + 1] = this.v.y;
      this.previousDirections[pi + 2] = this.v.z;
      this.v.normalize();
      this.q.setFromUnitVectors(FishView.FORWARD, this.v);
      const scale = school.isVisible(i) ? school.scaleOf(i) : 0;
      const ornate = school.isOrnateReefFish(i);
      this.s.setScalar(ornate ? scale * 0.92 : scale);
      this.m.compose(this.p, this.q, this.s);
      if (ornate) {
        this.reefMesh.setMatrixAt(reefCount++, this.m);
      } else {
        this.mesh.setMatrixAt(oceanCount, this.m);
        const size = fishSizeClassForIndex(i);
        if (size === 'large') this.color.setHSL(0.55, 0.25, 0.34 + (i % 3) * 0.03);
        else if (size === 'medium') this.color.setHSL(0.5, 0.2, 0.43 + (i % 4) * 0.025);
        else this.color.setHSL(0.53, 0.12 + (i % 7) * 0.012, 0.5 + (i % 5) * 0.02);
        this.mesh.setColorAt(oceanCount++, this.color);
      }
    }
    this.mesh.count = oceanCount;
    this.reefMesh.count = reefCount;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.reefMesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
    this.reefMesh.geometry.dispose();
    (this.reefMesh.material as THREE.Material).dispose();
    this.reefMesh.removeFromParent();
  }
}
