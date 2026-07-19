/**
 * FishView — five instanced fish silhouettes with vertex-painted markings.
 * Each archetype keeps one draw call while retaining fins, eyes and animated tails.
 */

import * as THREE from 'three';
import { fishSizeClassForIndex, type FishSchool } from '../fish/FishSchool.js';
import { GLOBAL_TIME } from './WhaleTextures.js';

type FishKind = 'school' | 'medium' | 'large' | 'clown' | 'butterfly';

interface FishModelSpec {
  length: number;
  height: number;
  width: number;
  tailLength: number;
  tailHeight: number;
  dorsalHeight: number;
  pectoralLength: number;
  bodyColor: (along: number, vertical: number) => number;
  finColor: number;
}

class FishGeometryBuilder {
  readonly positions: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  private readonly color = new THREE.Color();

  vertex(x: number, y: number, z: number, hex: number): number {
    this.color.setHex(hex);
    this.positions.push(x, y, z);
    this.colors.push(this.color.r, this.color.g, this.color.b);
    return this.positions.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, c, b, b, c, d);
  }

  addTriPrism(points: ReadonlyArray<readonly [number, number]>, halfWidth: number, color: number): void {
    const front: number[] = [];
    const back: number[] = [];
    for (const [y, z] of points) {
      front.push(this.vertex(halfWidth, y, z, color));
      back.push(this.vertex(-halfWidth, y, z, color));
    }
    this.tri(front[0]!, front[1]!, front[2]!);
    this.tri(back[0]!, back[2]!, back[1]!);
    for (let i = 0; i < 3; i++) {
      const next = (i + 1) % 3;
      this.quad(front[i]!, front[next]!, back[i]!, back[next]!);
    }
  }

  addTail(points: ReadonlyArray<readonly [number, number]>, halfWidth: number, color: number): void {
    const front = points.map(([y, z]) => this.vertex(halfWidth, y, z, color));
    const back = points.map(([y, z]) => this.vertex(-halfWidth, y, z, color));
    for (let i = 1; i < points.length - 1; i++) {
      this.tri(front[0]!, front[i]!, front[i + 1]!);
      this.tri(back[0]!, back[i + 1]!, back[i]!);
    }
    for (let i = 0; i < points.length; i++) {
      const next = (i + 1) % points.length;
      this.quad(front[i]!, front[next]!, back[i]!, back[next]!);
    }
  }

  addEye(x: number, y: number, z: number, radius: number, side: 1 | -1): void {
    const rows = 4;
    const segments = 8;
    const grid: number[][] = [];
    for (let row = 0; row <= rows; row++) {
      const polar = (row / rows) * Math.PI;
      const ring: number[] = [];
      for (let segment = 0; segment < segments; segment++) {
        const azimuth = (segment / segments) * Math.PI * 2;
        ring.push(this.vertex(
          x + Math.cos(polar) * radius,
          y + Math.sin(polar) * Math.sin(azimuth) * radius,
          z + Math.sin(polar) * Math.cos(azimuth) * radius,
          0x05090b,
        ));
      }
      grid.push(ring);
    }
    for (let row = 0; row < rows; row++) {
      for (let segment = 0; segment < segments; segment++) {
        const next = (segment + 1) % segments;
        this.quad(grid[row]![segment]!, grid[row]![next]!, grid[row + 1]![segment]!, grid[row + 1]![next]!);
      }
    }
    // One pale vertex-sized glint is enough to keep the eyes readable in deep water.
    const glintX = x + side * radius * 0.86;
    const glint = this.vertex(glintX, y + radius * 0.33, z + radius * 0.32, 0xeafcff);
    const g1 = this.vertex(glintX + side * radius * 0.06, y + radius * 0.06, z + radius * 0.38, 0xeafcff);
    const g2 = this.vertex(glintX + side * radius * 0.06, y + radius * 0.4, z + radius * 0.08, 0xeafcff);
    this.tri(glint, g1, g2);
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function blendHex(a: number, b: number, amount: number): number {
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  ca.lerp(cb, THREE.MathUtils.clamp(amount, 0, 1));
  return ca.getHex();
}

function makeFishGeometry(spec: FishModelSpec): THREE.BufferGeometry {
  const builder = new FishGeometryBuilder();
  const stationRadius = [0.1, 0.62, 0.92, 1, 0.95, 0.76, 0.44, 0.13];
  const sides = 12;
  const rings: number[][] = [];

  for (let station = 0; station < stationRadius.length; station++) {
    const along = station / (stationRadius.length - 1);
    const z = spec.length * (0.5 - along);
    const taper = stationRadius[station]!;
    const ring: number[] = [];
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const vertical = Math.sin(angle);
      const shoulder = 0.88 + Math.sin(along * Math.PI) * 0.12;
      ring.push(builder.vertex(
        Math.cos(angle) * spec.width * 0.5 * taper,
        vertical * spec.height * 0.5 * taper * shoulder,
        z,
        spec.bodyColor(along, vertical),
      ));
    }
    rings.push(ring);
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const next = (side + 1) % sides;
      builder.quad(rings[ring]![side]!, rings[ring]![next]!, rings[ring + 1]![side]!, rings[ring + 1]![next]!);
    }
  }

  const rear = -spec.length * 0.5;
  const tailRear = rear - spec.tailLength;
  builder.addTail([
    [spec.height * 0.06, rear],
    [spec.tailHeight * 0.5, tailRear],
    [0, tailRear + spec.tailLength * 0.16],
    [-spec.tailHeight * 0.5, tailRear],
    [-spec.height * 0.06, rear],
  ], spec.width * 0.045, spec.finColor);

  // A dimensional dorsal fin and paired swept pectorals make the silhouette readable.
  builder.addTriPrism([
    [spec.height * 0.42, spec.length * 0.08],
    [spec.height * 0.5 + spec.dorsalHeight, -spec.length * 0.1],
    [spec.height * 0.32, -spec.length * 0.24],
  ], spec.width * 0.035, spec.finColor);
  const pectoralZ = spec.length * 0.08;
  for (const side of [-1, 1] as const) {
    const rootX = side * spec.width * 0.43;
    const tipX = side * (spec.width * 0.5 + spec.pectoralLength);
    const a = builder.vertex(rootX, -spec.height * 0.08, pectoralZ, spec.finColor);
    const b = builder.vertex(tipX, -spec.height * 0.25, pectoralZ - spec.length * 0.24, spec.finColor);
    const c = builder.vertex(rootX, -spec.height * 0.3, pectoralZ - spec.length * 0.3, spec.finColor);
    if (side > 0) builder.tri(a, b, c);
    else builder.tri(a, c, b);
  }

  const eyeRadius = Math.max(0.018, spec.height * 0.075);
  const eyeY = spec.height * 0.12;
  const eyeZ = spec.length * 0.27;
  builder.addEye(spec.width * 0.48, eyeY, eyeZ, eyeRadius, 1);
  builder.addEye(-spec.width * 0.48, eyeY, eyeZ, eyeRadius, -1);
  return builder.build();
}

function fishSpecs(): Record<FishKind, FishModelSpec> {
  return {
    school: {
      length: 0.55, height: 0.17, width: 0.13, tailLength: 0.18, tailHeight: 0.25,
      dorsalHeight: 0.09, pectoralLength: 0.08, finColor: 0x5c8994,
      bodyColor: (along, vertical) => {
        if (vertical < -0.22) return 0xd8ece7;
        if (Math.abs(vertical) < 0.28) return 0x4c7c8d;
        return blendHex(0x9fc9c5, 0x7299a4, along);
      },
    },
    medium: {
      length: 0.68, height: 0.25, width: 0.18, tailLength: 0.22, tailHeight: 0.34,
      dorsalHeight: 0.14, pectoralLength: 0.12, finColor: 0xe3b65c,
      bodyColor: (along, vertical) => {
        if (vertical < -0.28) return 0xd7eee2;
        if (along > 0.72) return 0xd4a84c;
        if (Math.abs(vertical) < 0.2) return 0x276f78;
        return blendHex(0x48aaa1, 0x337e88, along);
      },
    },
    large: {
      length: 0.9, height: 0.34, width: 0.3, tailLength: 0.28, tailHeight: 0.43,
      dorsalHeight: 0.19, pectoralLength: 0.18, finColor: 0x294d62,
      bodyColor: (along, vertical) => {
        if (vertical < -0.18) return blendHex(0xb8d4d1, 0x7faaa9, along);
        if (Math.abs(vertical) < 0.16) return 0x315f72;
        return blendHex(0x355b70, 0x1d394c, along);
      },
    },
    clown: {
      length: 0.56, height: 0.31, width: 0.17, tailLength: 0.16, tailHeight: 0.3,
      dorsalHeight: 0.14, pectoralLength: 0.1, finColor: 0x231c28,
      bodyColor: (along, vertical) => {
        const whiteBand = Math.abs(along - 0.28) < 0.075 || Math.abs(along - 0.62) < 0.065;
        const inkEdge = Math.abs(along - 0.205) < 0.025 || Math.abs(along - 0.355) < 0.025
          || Math.abs(along - 0.555) < 0.022 || Math.abs(along - 0.69) < 0.022;
        if (inkEdge) return 0x241b26;
        if (whiteBand) return 0xffefd0;
        if (vertical < -0.45) return 0xe85d35;
        return 0xff7644;
      },
    },
    butterfly: {
      length: 0.53, height: 0.39, width: 0.13, tailLength: 0.14, tailHeight: 0.27,
      dorsalHeight: 0.17, pectoralLength: 0.08, finColor: 0xf0c84f,
      bodyColor: (along, vertical) => {
        if (along < 0.17) return 0x25202b;
        if (Math.abs(along - 0.46) < 0.09) return 0xfff0bd;
        if (Math.abs(along - 0.72) < 0.045) return 0x302432;
        if (vertical < -0.58) return 0xf5d76b;
        return blendHex(0xffdc54, 0xe9a83f, along);
      },
    },
  };
}

function makeFishMaterial(kind: FishKind, length: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: kind === 'school' ? 0.48 : 0.62,
    metalness: kind === 'school' ? 0.12 : 0.02,
    emissive: kind === 'clown' || kind === 'butterfly' ? 0x160d05 : 0x061b22,
    emissiveIntensity: 0.18,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFishTime = GLOBAL_TIME;
    shader.uniforms.uFishLength = { value: length };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFishTime;\nuniform float uFishLength;')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position);
        float fishPhase = 0.0;
        #ifdef USE_INSTANCING
          fishPhase = dot(instanceMatrix[3].xyz, vec3(0.117, 0.071, 0.093));
        #endif
        float rear = clamp(-transformed.z / max(uFishLength, 0.001) + 0.5, 0.0, 1.4);
        float tailMask = smoothstep(0.68, 1.02, rear);
        transformed.x += sin(uFishTime * 7.5 + fishPhase + rear * 2.4) * tailMask * uFishLength * 0.055;`,
      );
  };
  material.customProgramCacheKey = () => `fish-tail-${kind}-v2`;
  return material;
}

export class FishView {
  /** Kept as public aliases for debug tooling. */
  readonly mesh: THREE.InstancedMesh;
  readonly reefMesh: THREE.InstancedMesh;
  private readonly capacity: number;
  private readonly meshes: Record<FishKind, THREE.InstancedMesh>;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly previousDirections: Float32Array;
  private static readonly FORWARD = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene, capacity: number) {
    this.capacity = capacity;
    this.previousDirections = new Float32Array(capacity * 3);
    for (let i = 0; i < capacity; i++) this.previousDirections[i * 3 + 2] = 1;
    const specs = fishSpecs();
    const makeMesh = (kind: FishKind): THREE.InstancedMesh => {
      const spec = specs[kind];
      const mesh = new THREE.InstancedMesh(makeFishGeometry(spec), makeFishMaterial(kind, spec.length), capacity);
      mesh.name = `fish-${kind}`;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };
    this.meshes = {
      school: makeMesh('school'),
      medium: makeMesh('medium'),
      large: makeMesh('large'),
      clown: makeMesh('clown'),
      butterfly: makeMesh('butterfly'),
    };
    this.mesh = this.meshes.school;
    this.reefMesh = this.meshes.clown;
  }

  /** Sync simulation positions and smoothed travel direction into archetype instances. */
  sync(school: FishSchool, positions: Float32Array): void {
    const n = Math.min(school.vehicles.length, this.capacity);
    const counts: Record<FishKind, number> = { school: 0, medium: 0, large: 0, clown: 0, butterfly: 0 };
    for (let i = 0; i < n; i++) {
      this.p.set(positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!);
      const vel = school.velocityOf(i);
      const pi = i * 3;
      const horizontalSpeed = Math.hypot(vel.x, vel.z);
      if (horizontalSpeed > 0.04) {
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
      this.q.setFromUnitVectors(FishView.FORWARD, this.v.normalize());

      const size = fishSizeClassForIndex(i);
      let kind: FishKind;
      if (school.isOrnateReefFish(i)) kind = i % 2 === 0 ? 'clown' : 'butterfly';
      else if (size === 'large') kind = 'large';
      else if (size === 'medium') kind = 'medium';
      else kind = 'school';

      const scale = school.isVisible(i) ? school.scaleOf(i) : 0;
      const modelScale = kind === 'large' ? 0.9 : kind === 'medium' ? 0.96 : 1;
      this.s.setScalar(scale * modelScale);
      this.m.compose(this.p, this.q, this.s);
      this.meshes[kind].setMatrixAt(counts[kind]++, this.m);
    }

    for (const kind of Object.keys(this.meshes) as FishKind[]) {
      const mesh = this.meshes[kind];
      mesh.count = counts[kind];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of Object.values(this.meshes)) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.removeFromParent();
    }
  }
}
