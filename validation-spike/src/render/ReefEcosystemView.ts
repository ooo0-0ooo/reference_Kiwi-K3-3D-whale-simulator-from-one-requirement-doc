import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { floorHeight, reefSiteSpecs } from '../ocean/Seafloor.js';

export const REEF_PLANT_TYPES = [
  'branching-coral',
  'sea-fan',
  'table-coral',
  'brain-coral',
  'tube-sponge',
  'anemone',
  'sea-grass',
  'kelp',
  'soft-coral',
  'sea-whip',
  'mushroom-coral',
  'feather-coral',
] as const;

const TYPE_COLORS = [
  0xf06b5f,
  0xd85f9d,
  0xe9b949,
  0x8d6ac8,
  0xf08a56,
  0x56bfc6,
  0x5ba879,
  0x3f8f78,
  0xee799f,
  0xbca5df,
  0xe5d58b,
  0x73b7d3,
] as const;

function transformed(
  geometry: THREE.BufferGeometry,
  position: THREE.Vector3,
  rotation = new THREE.Euler(),
  scale = new THREE.Vector3(1, 1, 1),
): THREE.BufferGeometry {
  const matrix = new THREE.Matrix4().compose(position, new THREE.Quaternion().setFromEuler(rotation), scale);
  return geometry.clone().applyMatrix4(matrix);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((part) => {
    if (!part.index) return part;
    const nonIndexed = part.toNonIndexed();
    part.dispose();
    return nonIndexed;
  });
  const geometry = mergeGeometries(normalized, false);
  for (const part of normalized) part.dispose();
  if (!geometry) throw new Error('珊瑚几何合并失败');
  geometry.computeVertexNormals();
  return geometry;
}

function cylinder(radiusTop: number, radiusBottom: number, height: number, radial = 7): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radial, 1, false);
}

function makePlantGeometry(kind: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const p = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const r = (x = 0, y = 0, z = 0) => new THREE.Euler(x, y, z);
  const s = (x = 1, y = x, z = x) => new THREE.Vector3(x, y, z);

  switch (kind) {
    case 0: { // branching coral
      parts.push(transformed(cylinder(0.22, 0.34, 2.8), p(0, 1.4, 0)));
      for (const [x, y, z, tilt] of [[-0.55, 1.65, 0, 0.62], [0.58, 2.0, 0.08, -0.58], [0.3, 1.25, 0.42, -0.45]] as const) {
        parts.push(transformed(cylinder(0.12, 0.22, 1.65, 7), p(x, y, z), r(0, 0, tilt)));
      }
      break;
    }
    case 1: { // sea fan
      parts.push(transformed(cylinder(0.09, 0.18, 2.7, 6), p(0, 1.35, 0), r(0, 0, 0.04), s(1, 1, 0.55)));
      for (let i = -4; i <= 4; i++) {
        const x = i * 0.28;
        const h = 1.7 - Math.abs(i) * 0.14;
        parts.push(transformed(cylinder(0.045, 0.075, h, 5), p(x * 0.55, 1.6, 0), r(0, 0, -i * 0.12), s(1, 1, 0.5)));
      }
      break;
    }
    case 2: { // table coral
      parts.push(transformed(cylinder(0.18, 0.32, 1.45, 8), p(0, 0.72, 0)));
      parts.push(transformed(new THREE.CylinderGeometry(1.55, 1.3, 0.24, 14), p(0, 1.52, 0), r(0.04, 0, -0.03), s(1, 1, 0.78)));
      parts.push(transformed(new THREE.TorusGeometry(1.25, 0.12, 5, 14), p(0, 1.62, 0), r(Math.PI / 2, 0, 0), s(1, 1, 0.78)));
      break;
    }
    case 3: { // brain coral
      parts.push(transformed(new THREE.IcosahedronGeometry(1, 2), p(0, 0.72, 0), r(0, 0.2, 0), s(1.25, 0.78, 1.05)));
      for (let i = 0; i < 3; i++) {
        parts.push(transformed(new THREE.TorusGeometry(0.72 - i * 0.12, 0.055, 5, 18), p(0, 0.85 + i * 0.18, 0.72 - i * 0.18), r(0, 0, 0), s(1, 0.65, 0.6)));
      }
      break;
    }
    case 4: { // tube sponge
      for (let i = 0; i < 6; i++) {
        const a = i * 2.399;
        const radius = 0.13 + (i % 3) * 0.035;
        const height = 1.1 + (i % 4) * 0.38;
        parts.push(transformed(new THREE.CylinderGeometry(radius, radius * 1.4, height, 9, 1, true), p(Math.cos(a) * 0.55, height / 2, Math.sin(a) * 0.5), r(0.04, a, 0.05)));
      }
      break;
    }
    case 5: { // anemone
      parts.push(transformed(new THREE.SphereGeometry(0.62, 10, 6), p(0, 0.35, 0), r(), s(1.15, 0.55, 1.15)));
      for (let i = 0; i < 15; i++) {
        const a = (i / 15) * Math.PI * 2;
        const radius = 0.18 + (i % 3) * 0.18;
        parts.push(transformed(new THREE.CapsuleGeometry(0.055, 0.65 + (i % 4) * 0.12, 3, 5), p(Math.cos(a) * radius, 0.92, Math.sin(a) * radius), r(Math.sin(a) * 0.32, 0, -Math.cos(a) * 0.32)));
      }
      break;
    }
    case 6: { // sea grass
      for (let i = 0; i < 16; i++) {
        const a = i * 2.13;
        const height = 1.2 + (i % 5) * 0.28;
        parts.push(transformed(new THREE.PlaneGeometry(0.13, height, 1, 4), p(Math.cos(a) * (0.18 + i * 0.022), height / 2, Math.sin(a) * (0.18 + i * 0.018)), r(0, a, (i % 3 - 1) * 0.12)));
      }
      break;
    }
    case 7: { // kelp
      parts.push(transformed(cylinder(0.045, 0.08, 3.5, 5), p(0, 1.75, 0), r(0, 0, 0.08)));
      for (let i = 0; i < 7; i++) {
        const side = i % 2 === 0 ? 1 : -1;
        parts.push(transformed(new THREE.SphereGeometry(0.5, 8, 5), p(side * 0.38, 0.65 + i * 0.43, 0), r(0, 0, side * 0.58), s(1.25, 0.18, 0.42)));
      }
      break;
    }
    case 8: { // soft coral fingers
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4;
        const height = 0.8 + (i % 5) * 0.3;
        parts.push(transformed(new THREE.CapsuleGeometry(0.14 + (i % 2) * 0.035, height, 4, 6), p(Math.cos(a) * 0.48, height / 2 + 0.18, Math.sin(a) * 0.45), r(Math.sin(a) * 0.13, 0, -Math.cos(a) * 0.13)));
      }
      break;
    }
    case 9: { // sea whip
      for (let arm = 0; arm < 3; arm++) {
        const points: THREE.Vector3[] = [];
        for (let i = 0; i < 9; i++) {
          const y = i * 0.38;
          points.push(p(Math.sin(i * 0.72 + arm * 2.1) * (0.16 + y * 0.08), y, Math.cos(i * 0.58 + arm) * 0.12));
        }
        parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 28, 0.055, 5, false));
      }
      break;
    }
    case 10: { // mushroom coral
      parts.push(transformed(cylinder(0.25, 0.38, 0.65, 8), p(0, 0.32, 0)));
      parts.push(transformed(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), p(0, 0.62, 0), r(), s(1.25, 0.58, 1.05)));
      break;
    }
    default: { // feather coral
      parts.push(transformed(cylinder(0.07, 0.13, 3.1, 6), p(0, 1.55, 0), r(0, 0, -0.08)));
      for (let i = 0; i < 9; i++) {
        const y = 0.55 + i * 0.29;
        for (const side of [-1, 1]) {
          parts.push(transformed(cylinder(0.025, 0.05, 0.72 - i * 0.035, 5), p(side * 0.24, y, 0), r(0, 0, side * (0.8 + i * 0.025))));
        }
      }
      break;
    }
  }
  return merge(parts);
}

export class ReefEcosystemView {
  readonly group = new THREE.Group();
  readonly typeCount = REEF_PLANT_TYPES.length;
  readonly count: number;
  private readonly timeUniform: THREE.IUniform<number> = { value: 0 };
  private readonly meshes: THREE.InstancedMesh[] = [];

  constructor(scene: THREE.Scene, seed: number) {
    const rng = new SeededRandom(seed * 7001 + 83);
    const sites = reefSiteSpecs();
    let total = 0;
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();

    for (let kind = 0; kind < REEF_PLANT_TYPES.length; kind++) {
      const count = 24 + (kind % 4) * 3;
      total += count;
      const geometry = makePlantGeometry(kind);
      const flexible = kind === 1 || kind === 5 || kind === 6 || kind === 7 || kind === 9 || kind === 11;
      const baseColor = new THREE.Color(TYPE_COLORS[kind]!);
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: flexible ? 0.78 : 0.68,
        metalness: 0,
        // Preserve the palette in deep water without turning coral into neon props.
        emissive: baseColor.clone().multiplyScalar(0.16),
        emissiveIntensity: 0.5,
        side: THREE.DoubleSide,
      });
      if (flexible) {
        material.onBeforeCompile = (shader) => {
          shader.uniforms.uReefTime = this.timeUniform;
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uReefTime;')
            .replace(
              '#include <begin_vertex>',
              '#include <begin_vertex>\nfloat reefSway = sin(uReefTime * 0.52 + position.y * 1.65 + position.x * 2.1) * smoothstep(0.0, 2.8, position.y);\ntransformed.x += reefSway * 0.075;\ntransformed.z += reefSway * 0.045;',
            );
        };
        material.customProgramCacheKey = () => `reef-sway-${kind}`;
      }
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      for (let i = 0; i < count; i++) {
        const site = sites[(kind * 3 + i) % sites.length]!;
        const angle = rng.range(0, Math.PI * 2);
        // Most plants compose the reef crown; every fifth plant continues down the
        // shoulder so the deep world has a soft ecological transition instead of a rim.
        const onOuterShelf = i % 5 === 0;
        const radialMin = onOuterShelf ? site.radius * 0.48 : 0;
        const radialMax = site.radius * (onOuterShelf ? 0.84 : 0.5);
        const distance = Math.sqrt(THREE.MathUtils.lerp(radialMin * radialMin, radialMax * radialMax, rng.next()));
        const x = site.x + Math.cos(angle) * distance;
        const z = site.z + Math.sin(angle) * distance;
        const y = floorHeight(x, z) + 0.08;
        const size = rng.range(0.9, 1.8) * (kind === 6 ? 0.82 : 1);
        position.set(x, y, z);
        quaternion.setFromEuler(new THREE.Euler(rng.range(-0.08, 0.08), rng.range(0, Math.PI * 2), rng.range(-0.06, 0.06)));
        scale.set(size * rng.range(0.82, 1.16), size * rng.range(0.9, 1.35), size * rng.range(0.82, 1.16));
        matrix.compose(position, quaternion, scale);
        mesh.setMatrixAt(i, matrix);
        color.copy(baseColor).offsetHSL((site.palette - 1.5) * 0.018 + rng.range(-0.018, 0.018), rng.range(-0.04, 0.08), rng.range(-0.06, 0.08));
        mesh.setColorAt(i, color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
      this.meshes.push(mesh);
    }
    this.count = total;
    scene.add(this.group);
  }

  update(time: number): void {
    this.timeUniform.value = time;
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.group.removeFromParent();
  }
}
