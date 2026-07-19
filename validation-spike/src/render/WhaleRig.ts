/**
 * WhaleRig — 程序化座头鲸骨骼绑定（基线资产，非最终美术）。
 *
 * 解剖依据（docs/whale-science.md）：
 *  - SCI-01：尾鳍背腹运动。本骨架中尾柄/尾鳍只绕局部 Z 轴（左右水平轴）摆动，
 *    即身体后段在 X-Y 平面内波动，绝不做鱼类式左右摆尾（不绕 Y 轴）。
 *  - SCI-02：胸鳍长约体长 1/3，前缘带结节凸起（几何 displacement）。
 *  - SCI-03：头顶左右各一呼吸孔锚点（与 WhaleMotor.blowholeOffsets 同坐标）。
 *  - SCI-11：jaw 骨张口、throat 骨缩放使喉腹区域膨胀（非整体放大）。
 *  - SCI-12：尾鳍腹面花纹按 seed 生成，个体可辨。
 *
 * 体轴局部坐标约定与 WhaleMotor 一致：+X 朝头、+Y 朝上、+Z 朝右。
 * 根运动全部来自外部（Game 用 motor 状态调 setPose），骨骼动画只改局部姿态。
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { WhaleMotor } from '../whale/WhaleMotor.js';
import { GLOBAL_TIME, makeBodyMaps, makeCausticsTexture, makeFlukeMap, makePectoralMap } from './WhaleTextures.js';

/** 骨索引（与 buildBones 的顺序一致） */
const BONE = {
  root: 0,
  spine_01: 1,
  head: 2,
  jaw: 3,
  throat: 4,
  pectoral_l: 5,
  pectoral_r: 6,
  spine_02: 7,
  spine_03: 8,
  spine_04: 9,
  spine_05: 10,
  tailstock: 11,
  fluke_l: 12,
  fluke_r: 13,
} as const;

/** 躯干链锚点 x（世界=局部，绑定姿态下两者相同） */
const CHAIN: ReadonlyArray<readonly [number, number]> = [
  [4.9, BONE.head],
  [3.2, BONE.spine_01],
  [-0.6, BONE.spine_02],
  [-2.2, BONE.spine_03],
  [-3.6, BONE.spine_04],
  [-4.7, BONE.spine_05],
  [-5.6, BONE.tailstock],
];

interface BodyStation {
  x: number;
  top: number;
  bottom: number;
  rz: number;
  cy: number;
  /** Superellipse power: lower values make the broad rostrum less torpedo-like. */
  exponent?: number;
}

/** Reference-driven side/top silhouette: broad rostrum, long belly and late tail taper. */
const PROFILE: ReadonlyArray<BodyStation> = [
  { x: 7.05, top: 0.42, bottom: 0.62, rz: 1.2, cy: 0.12, exponent: 0.56 },
  { x: 6.7, top: 0.54, bottom: 0.78, rz: 1.52, cy: 0.12, exponent: 0.56 },
  { x: 6.15, top: 0.68, bottom: 0.94, rz: 1.7, cy: 0.1, exponent: 0.58 },
  { x: 5.45, top: 0.82, bottom: 1.08, rz: 1.78, cy: 0.08, exponent: 0.62 },
  { x: 4.65, top: 1.0, bottom: 1.25, rz: 1.75, cy: 0.04, exponent: 0.72 },
  { x: 3.65, top: 1.2, bottom: 1.48, rz: 1.68, cy: -0.02 },
  { x: 2.45, top: 1.36, bottom: 1.66, rz: 1.62, cy: -0.06 },
  { x: 1.05, top: 1.43, bottom: 1.74, rz: 1.58, cy: -0.08 },
  { x: -0.45, top: 1.4, bottom: 1.67, rz: 1.48, cy: -0.06 },
  { x: -1.85, top: 1.28, bottom: 1.5, rz: 1.3, cy: -0.01 },
  { x: -3.05, top: 1.08, bottom: 1.2, rz: 1.05, cy: 0.04 },
  { x: -4.05, top: 0.84, bottom: 0.84, rz: 0.78, cy: 0.08 },
  { x: -4.9, top: 0.59, bottom: 0.55, rz: 0.52, cy: 0.08 },
  { x: -5.65, top: 0.38, bottom: 0.33, rz: 0.34, cy: 0.05 },
  { x: -6.3, top: 0.22, bottom: 0.18, rz: 0.22, cy: 0.03 },
  { x: -6.78, top: 0.13, bottom: 0.11, rz: 0.16, cy: 0.01 },
];

const RADIAL = 24;

function buildBones(): THREE.Bone[] {
  const mk = (name: string, x: number, y: number, z: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    return b;
  };
  const bones: THREE.Bone[] = new Array<THREE.Bone>(14);
  bones[BONE.root] = mk('root', 0, 0, 0);
  bones[BONE.spine_01] = mk('spine_01', 3.2, 0, 0);
  bones[BONE.head] = mk('head', 1.7, 0.15, 0); // 世界 (4.9, 0.15, 0)
  bones[BONE.jaw] = mk('jaw', 0.1, -0.1, 0); // 世界 (5.0, 0.05, 0)
  bones[BONE.throat] = mk('throat', 0.4, -0.2, 0); // 世界 (3.6, -0.2, 0)
  bones[BONE.pectoral_l] = mk('pectoral_l', -0.2, -0.45, -1.05);
  bones[BONE.pectoral_r] = mk('pectoral_r', -0.2, -0.45, 1.05);
  bones[BONE.spine_02] = mk('spine_02', -0.6, 0, 0);
  bones[BONE.spine_03] = mk('spine_03', -1.6, 0, 0);
  bones[BONE.spine_04] = mk('spine_04', -1.4, 0, 0);
  bones[BONE.spine_05] = mk('spine_05', -1.1, 0, 0);
  bones[BONE.tailstock] = mk('tailstock', -0.9, 0, 0);
  bones[BONE.fluke_l] = mk('fluke_l', -0.35, 0, -0.15);
  bones[BONE.fluke_r] = mk('fluke_r', -0.35, 0, 0.15);

  const root = bones[BONE.root]!;
  root.add(bones[BONE.spine_01]!);
  root.add(bones[BONE.spine_02]!);
  bones[BONE.spine_01]!.add(bones[BONE.head]!, bones[BONE.throat]!, bones[BONE.pectoral_l]!, bones[BONE.pectoral_r]!);
  bones[BONE.head]!.add(bones[BONE.jaw]!);
  bones[BONE.spine_02]!.add(bones[BONE.spine_03]!);
  bones[BONE.spine_03]!.add(bones[BONE.spine_04]!);
  bones[BONE.spine_04]!.add(bones[BONE.spine_05]!);
  bones[BONE.spine_05]!.add(bones[BONE.tailstock]!);
  bones[BONE.tailstock]!.add(bones[BONE.fluke_l]!, bones[BONE.fluke_r]!);
  return bones;
}

/** 顶点构建期累积器：每顶点最多 4 个骨影响 */
class VertexSkin {
  private readonly w = new Float32Array(14);
  add(bone: number, weight: number): void {
    if (weight > 0) this.w[bone] = (this.w[bone] ?? 0) + weight;
  }
  /** 所有现有权重按比例缩小（为覆盖骨让出权重） */
  scaleAll(f: number): void {
    for (let i = 0; i < 14; i++) this.w[i] = (this.w[i] ?? 0) * f;
  }
  /** 写出归一化后的 4 元组 */
  write(indices: number[], weights: number[]): void {
    let total = 0;
    for (let i = 0; i < 14; i++) total += this.w[i] ?? 0;
    if (total <= 0) {
      indices.push(BONE.spine_02, 0, 0, 0);
      weights.push(1, 0, 0, 0);
      return;
    }
    const top: number[] = [];
    for (let i = 0; i < 14; i++) {
      const wi = this.w[i] ?? 0;
      if (wi > 1e-5) top.push(i);
    }
    top.sort((a, b) => (this.w[b] ?? 0) - (this.w[a] ?? 0));
    for (let k = 0; k < 4; k++) {
      const bi = top[k];
      if (bi === undefined) {
        indices.push(0);
        weights.push(0);
      } else {
        indices.push(bi);
        weights.push((this.w[bi] ?? 0) / total);
      }
    }
  }
}

/** 按 x 在躯干链上取两个相邻骨的线性混合 */
function chainWeights(x: number, skin: VertexSkin): void {
  if (x >= CHAIN[0]![0]) {
    skin.add(BONE.head, 1);
    return;
  }
  for (let i = 0; i < CHAIN.length - 1; i++) {
    const [xHi, bHi] = CHAIN[i]!;
    const [xLo, bLo] = CHAIN[i + 1]!;
    if (x <= xHi && x >= xLo) {
      const t = (x - xLo) / (xHi - xLo);
      skin.add(bHi, t);
      skin.add(bLo, 1 - t);
      return;
    }
  }
  skin.add(BONE.tailstock, 1);
}

/** 身体顶点蒙皮：躯干链 + 下颌/喉腹覆盖（SCI-11） */
function skinBodyVertex(x: number, y: number, skin: VertexSkin): void {
  chainWeights(x, skin);
  // 下颌覆盖：头部腹侧顶点部分权重转给 jaw
  if (x > 4.55 && y < 0.18) {
    const jw = Math.min(1, (x - 4.55) / 0.7) * Math.min(1, (0.18 - y) / 0.6) * 0.9;
    if (jw > 0) {
      skin.scaleAll(1 - jw);
      skin.add(BONE.jaw, jw);
    }
  }
  // 喉腹覆盖：头后腹侧顶点部分权重转给 throat（充气时喉腹扩张）
  if (x > 2.0 && x < 4.7 && y < -0.05) {
    const edge = Math.min(1, (x - 2.0) / 0.5, (4.7 - x) / 0.5);
    const tw = Math.min(0.75, -y / 1.4) * Math.max(0, edge);
    if (tw > 0) {
      skin.scaleAll(1 - tw);
      skin.add(BONE.throat, tw);
    }
  }
}

/** 几何构建器：分段写入同一 BufferGeometry（材质分组） */
class GeometryBuilder {
  positions: number[] = [];
  uvs: number[] = [];
  indices: number[] = [];
  skinIndices: number[] = [];
  skinWeights: number[] = [];
  groups: Array<{ start: number; count: number; materialIndex: number }> = [];

  vertCount(): number {
    return this.positions.length / 3;
  }

  addVertex(x: number, y: number, z: number, u: number, v: number, skin: VertexSkin): number {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    skin.write(this.skinIndices, this.skinWeights);
    return this.vertCount() - 1;
  }

  addTri(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  beginGroup(materialIndex: number): void {
    this.groups.push({ start: this.indices.length, count: 0, materialIndex });
  }

  endGroup(): void {
    const g = this.groups[this.groups.length - 1];
    if (g) g.count = this.indices.length - g.start;
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeights, 4));
    geo.setIndex(this.indices);
    for (const g of this.groups) geo.addGroup(g.start, g.count, g.materialIndex);
    geo.computeVertexNormals();
    return geo;
  }
}

/** 主体管面（椭球渐变截面，非球体拼接） */
function buildBodyTube(gb: GeometryBuilder): void {
  gb.beginGroup(0);
  const N = PROFILE.length;
  const grid: number[][] = [];
  for (let i = 0; i < N; i++) {
    const { x, top, bottom, rz, cy, exponent = 1 } = PROFILE[i]!;
    const ring: number[] = [];
    for (let j = 0; j <= RADIAL; j++) {
      const theta = (j / RADIAL) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const shapedCos = Math.sign(cos) * Math.pow(Math.abs(cos), exponent);
      const shapedSin = Math.sign(sin) * Math.pow(Math.abs(sin), exponent);
      const y = cy + shapedCos * (shapedCos >= 0 ? top : bottom);
      const z = rz * shapedSin;
      const u = (x + 6.78) / 13.83;
      const skin = new VertexSkin();
      skinBodyVertex(x, y, skin);
      ring.push(gb.addVertex(x, y, z, u, j / RADIAL, skin));
    }
    grid.push(ring);
  }
  for (let i = 0; i < N - 1; i++) {
    const r0 = grid[i]!;
    const r1 = grid[i + 1]!;
    for (let j = 0; j < RADIAL; j++) {
      const a = r0[j]!, b = r0[j + 1]!, c = r1[j]!, d = r1[j + 1]!;
      gb.addTri(a, c, b);
      gb.addTri(b, c, d);
    }
  }
  // 吻端封口
  const lastRing = grid[N - 1]!;
  void lastRing;
  const firstRing = grid[0]!;
  const noseSkin = new VertexSkin();
  skinBodyVertex(7.05, 0.12, noseSkin);
  const noseIdx = gb.addVertex(7.085, 0.12, 0, 1, 0.5, noseSkin);
  for (let j = 0; j < RADIAL; j++) gb.addTri(firstRing[j]!, firstRing[j + 1]!, noseIdx);
  gb.endGroup();
}

/** 背鳍（小三角，躯干后段背部） */
function buildDorsalFin(gb: GeometryBuilder): void {
  gb.beginGroup(0);
  const s = new VertexSkin();
  s.add(BONE.spine_04, 1);
  const baseY = 1.04;
  const v0 = gb.addVertex(-2.9, baseY, 0, 0.3, 0, s);
  const v1 = gb.addVertex(-3.9, baseY + 0.02, 0, 0.24, 0, s);
  const v2 = gb.addVertex(-3.48, baseY + 0.27, 0, 0.26, 0, s);
  const t = 0.05;
  const w0 = gb.addVertex(-2.9, baseY, t, 0.3, 0, s);
  const w1 = gb.addVertex(-3.9, baseY + 0.02, t, 0.24, 0, s);
  const w2 = gb.addVertex(-3.48, baseY + 0.27, t, 0.26, 0, s);
  gb.addTri(v0, v1, v2);
  gb.addTri(w0, w2, w1);
  gb.addTri(v0, w0, v1);
  gb.addTri(v1, w0, w1);
  gb.addTri(v1, w1, v2);
  gb.addTri(v2, w1, w2);
  gb.endGroup();
}

/**
 * 尾鳍（左右各一，水平展开）。
 * 腹面（-Y）用花纹材质（materialIndex 2，SCI-12），背面深色（materialIndex 1）。
 */
function buildFluke(gb: GeometryBuilder, right: boolean): void {
  const sign = right ? 1 : -1;
  const bone = right ? BONE.fluke_r : BONE.fluke_l;
  const SPAN = 10, CHORD = 4;
  const skin = new VertexSkin();
  skin.add(bone, 1);

  const buildFace = (down: boolean): void => {
    gb.beginGroup(down ? 2 : 1);
    const grid: number[][] = [];
    for (let i = 0; i <= SPAN; i++) {
      const s = i / SPAN;
      const row: number[] = [];
      for (let j = 0; j <= CHORD; j++) {
        const t = j / CHORD;
        // 后掠 + 弦长向尖渐缩
        const xLead = -6.34 - 0.28 * s - 0.18 * s * s;
        const chord = Math.pow(1 - s, 0.55) + 0.12;
        const x = xLead - chord * t;
        const z = sign * (0.1 + Math.sin(s * Math.PI * 0.5) * 2.55);
        // 轻微上反角与厚度
        const yBase = 0.02 + s * 0.12;
        const thick = 0.07 * (1 - s * 0.6) * Math.sin(Math.PI * Math.min(1, t * 1.2));
        const y = yBase + (down ? -thick : thick);
        row.push(gb.addVertex(x, y, z, s, t, skin));
      }
      grid.push(row);
    }
    for (let i = 0; i < SPAN; i++) {
      for (let j = 0; j < CHORD; j++) {
        const a = grid[i]![j]!, b = grid[i]![j + 1]!, c = grid[i + 1]![j]!, d = grid[i + 1]![j + 1]!;
        if (right !== down) {
          gb.addTri(a, b, c);
          gb.addTri(b, d, c);
        } else {
          gb.addTri(a, c, b);
          gb.addTri(b, c, d);
        }
      }
    }
    gb.endGroup();
  };
  buildFace(false);
  buildFace(true);
}

/** 长胸鳍（SCI-02：约体长 1/3，前缘结节凸起） */
function buildPectoral(gb: GeometryBuilder, right: boolean): void {
  const sign = right ? 1 : -1;
  const bone = right ? BONE.pectoral_r : BONE.pectoral_l;
  const SPAN = 10, CHORD = 3;

  const buildFace = (down: boolean): void => {
    gb.beginGroup(down ? 3 : 4);
    const grid: number[][] = [];
    for (let i = 0; i <= SPAN; i++) {
      const s = i / SPAN;
      // 根部权重向 spine_01 过渡，鳍面主体归胸鳍骨
      const skin = new VertexSkin();
      const wPec = Math.min(1, s / 0.3);
      skin.add(bone, wPec);
      skin.add(BONE.spine_01, 1 - wPec);
      const row: number[] = [];
      for (let j = 0; j <= CHORD; j++) {
        const t = j / CHORD;
        const chord = 1.45 * (1 - s * 0.62);
        // 前缘结节：5~6 个圆滑凸起（座头鲸标志性特征）
        const bump = s < 0.9 ? 0.17 * Math.pow(Math.max(0, Math.sin(s * Math.PI * 6)), 1.5) : 0;
        // 后掠：越向鳍尖越向后收，巡航姿态呈优雅镰刀形而非直板
        const sweep = 1.25 * s + 1.08 * s * s;
        const cx = 3.15 - sweep;
        const x = cx + chord * (0.45 - t) + (t === 0 ? bump : 0);
        // 鳍尖下弯弧度：根部平、尖部自然下垂
        const droopArc = -0.42 - 0.16 * s - 0.5 * s * s;
        const y = droopArc + (down ? -1 : 1) * 0.09 * (1 - s * 0.7) * Math.sin(Math.PI * Math.min(1, t * 1.3));
        const z = sign * (1.28 + 4.55 * s);
        row.push(gb.addVertex(x, y, z, s, t, skin));
      }
      grid.push(row);
    }
    for (let i = 0; i < SPAN; i++) {
      for (let j = 0; j < CHORD; j++) {
        const a = grid[i]![j]!, b = grid[i]![j + 1]!, c = grid[i + 1]![j]!, d = grid[i + 1]![j + 1]!;
        if (right !== down) {
          gb.addTri(a, b, c);
          gb.addTri(b, d, c);
        } else {
          gb.addTri(a, c, b);
          gb.addTri(b, c, d);
        }
      }
    }
    gb.endGroup();
  };
  buildFace(false);
  buildFace(true);
}

/** WhaleRig 构造参数 */
export interface WhaleRigOptions {
  /** 尾鳍花纹/皮肤 seed（SCI-12 个体识别） */
  seed: number;
  /** 体型缩放（个体差异） */
  scale?: number;
  /** 皮肤贴图乘色；玩家默认白色，AI 个体使用不同冷暖色调。 */
  tint?: number;
  /** 尾鳍与胸鳍背面强调色。 */
  accent?: number;
}

interface ExternalWhaleUniforms {
  phase: THREE.IUniform<number>;
  stroke: THREE.IUniform<number>;
  mouth: THREE.IUniform<number>;
  throat: THREE.IUniform<number>;
  turn: THREE.IUniform<number>;
}

export class WhaleRig {
  readonly group = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[];
  readonly cameraAnchor = new THREE.Object3D();
  readonly cameraLookAnchor = new THREE.Object3D();
  /** 两个呼吸孔粒子发射锚点（SCI-03，与 WhaleMotor.blowholeOffsets 一致） */
  readonly blowholeAnchors: [THREE.Object3D, THREE.Object3D];
  private readonly skeleton: THREE.Skeleton;
  private readonly decorations: THREE.Mesh[] = [];
  private externalModel: THREE.Group | null = null;
  private externalUniforms: ExternalWhaleUniforms | null = null;
  private externalMouthInterior: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial> | null = null;
  private externalMouthOpenHeight = 0;
  private externalMouthBaseY = 0;
  private readonly externalGeometries = new Set<THREE.BufferGeometry>();
  private readonly externalMaterials = new Set<THREE.Material>();

  get usesExternalModel(): boolean {
    return this.externalModel !== null;
  }

  constructor(opts: WhaleRigOptions) {
    this.bones = buildBones();
    const gb = new GeometryBuilder();
    buildBodyTube(gb);
    buildDorsalFin(gb);
    buildFluke(gb, false);
    buildFluke(gb, true);
    buildPectoral(gb, false);
    buildPectoral(gb, true);
    const geo = gb.build();

    const bodyMaps = makeBodyMaps(opts.seed);
    const bodyMat = new THREE.MeshStandardMaterial({
      map: bodyMaps.map,
      roughnessMap: bodyMaps.roughnessMap,
      color: opts.tint ?? 0xffffff,
      roughness: 1.0,
      metalness: 0.0,
    });
    // 鲸身浅水焦散（水感关键：光穿过波面落在鲸背上；深度衰减，深水无焦散）
    bodyMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCaustics = { value: makeCausticsTexture() };
      shader.uniforms.uTime = GLOBAL_TIME;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWhaleWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWhaleWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWhaleWorldPos;\nuniform sampler2D uCaustics;\nuniform float uTime;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            float causticFade = smoothstep(-34.0, -6.0, vWhaleWorldPos.y);
            if (causticFade > 0.001) {
              vec2 cuv = vWhaleWorldPos.xz * 0.06;
              float c1 = texture2D(uCaustics, cuv + vec2(uTime * 0.015, uTime * 0.019)).r;
              float c2 = texture2D(uCaustics, cuv * 1.8 - vec2(uTime * 0.012, uTime * 0.021)).r;
              totalEmissiveRadiance += vec3(0.65, 0.9, 0.85) * (c1 * c2 * 2.2) * causticFade * 0.5;
            }
          }`,
        );
    };
    const flukeTopMat = new THREE.MeshStandardMaterial({ color: opts.accent ?? 0x2c3840, roughness: 0.55, metalness: 0.0 });
    const flukeUnderMat = new THREE.MeshStandardMaterial({
      map: makeFlukeMap(opts.seed),
      roughness: 0.6,
      metalness: 0.0,
    });
    const pectoralUnderMat = new THREE.MeshStandardMaterial({
      map: makePectoralMap(opts.seed),
      color: 0xd6ddda,
      roughness: 0.82,
      metalness: 0,
    });
    const pectoralTopMat = new THREE.MeshStandardMaterial({
      color: opts.accent ?? 0x26363b,
      roughness: 0.72,
      metalness: 0,
    });

    this.mesh = new THREE.SkinnedMesh(geo, [bodyMat, flukeTopMat, flukeUnderMat, pectoralUnderMat, pectoralTopMat]);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false; // 骨骼动画范围大，避免误剔除
    this.skeleton = new THREE.Skeleton(this.bones);
    this.mesh.add(this.bones[BONE.root]!);
    this.mesh.bind(this.skeleton);

    this.group.add(this.mesh);
    this.cameraAnchor.name = 'camera_head_anchor';
    this.cameraAnchor.position.set(1.8, 3.0, 1.8);
    this.cameraLookAnchor.name = 'camera_head_look';
    this.cameraLookAnchor.position.set(16, 0.45, 0.55);
    this.group.add(this.cameraAnchor, this.cameraLookAnchor);
    const s = opts.scale ?? 1;
    this.group.scale.setScalar(s);

    // 呼吸孔锚点（体轴局部坐标 +X 头 / +Y 上 / +Z 右）
    const a0 = new THREE.Object3D();
    a0.name = 'blowhole_l';
    a0.position.set(3.1, 1.25, -0.38);
    const a1 = new THREE.Object3D();
    a1.name = 'blowhole_r';
    a1.position.set(3.1, 1.25, 0.38);
    this.group.add(a0, a1);
    this.blowholeAnchors = [a0, a1];

    // 眼睛（治愈感关键件：深色圆眼 + 高光点，挂头骨随动）
    const orbitMat = new THREE.MeshStandardMaterial({ color: 0x34454a, roughness: 0.8, metalness: 0 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x05090b, roughness: 0.2, metalness: 0.05 });
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xdff2f5 });
    const headBone = this.bones[BONE.head]!;
    for (const side of [-1, 1]) {
      const orbit = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), orbitMat);
      orbit.position.set(-0.28, -0.08, side * 1.7);
      orbit.scale.set(1.35, 0.9, 0.42);
      headBone.add(orbit);
      this.decorations.push(orbit);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), eyeMat);
      eye.position.set(-0.28, -0.08, side * 1.77);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), glintMat);
      glint.position.set(0.055, 0.05, side * 0.075); // 相对眼球的前上高光
      eye.add(glint);
      headBone.add(eye);
    }

    // Paired blowholes remain visible even when no exhale particle is playing.
    const blowholeMat = new THREE.MeshStandardMaterial({ color: 0x05090b, roughness: 0.95 });
    for (const side of [-1, 1]) {
      const blowhole = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), blowholeMat);
      blowhole.position.set(-0.9, 1.02, side * 0.28);
      blowhole.scale.set(1.45, 0.22, 0.68);
      headBone.add(blowhole);
      this.decorations.push(blowhole);
    }

    // 吻部结节：座头鲸最直接的物种识别点，纯剪影下也能打破“鲨鱼头”轮廓。
    const tubercleMat = bodyMat.clone();
    tubercleMat.roughness = 1;
    const tubercles: ReadonlyArray<readonly [number, number, number, number]> = [
      [0.35, 0.72, 0, 1.0],
      [0.75, 0.62, -0.46, 0.9],
      [0.75, 0.62, 0.46, 0.9],
      [1.15, 0.48, -0.8, 1.1],
      [1.15, 0.48, 0.8, 1.1],
      [1.5, 0.32, -1.02, 0.85],
      [1.5, 0.32, 1.02, 0.85],
    ];
    for (const [x, y, z, scale] of tubercles) {
      const tubercle = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045 * scale, 1), tubercleMat);
      tubercle.position.set(x, y, z);
      headBone.add(tubercle);
      this.decorations.push(tubercle);
    }
  }

  /**
   * 由 motor 状态驱动骨骼动画（不改世界位置，根运动见 setPose）。
   * 尾拍波向尾渐增、头部稳定（SCI-01 / 动画检查：巡航头部稳定）。
   */
  animate(motor: WhaleMotor): void {
    const phase = motor.tailPhase;
    const amp = 0.2 + 0.8 * motor.strokeIntensity;
    const bone = (i: number): THREE.Bone => this.bones[i]!;

    // 躯干后段波动：绕局部 Z 轴 = 背腹方向；振幅向尾渐增，相位向尾滞后
    const segAmp = [0.028, 0.055, 0.095, 0.15, 0.21];
    const segLag = [0.35, 0.7, 1.05, 1.4, 1.7];
    const segBones = [BONE.spine_02, BONE.spine_03, BONE.spine_04, BONE.spine_05, BONE.tailstock];
    for (let i = 0; i < 5; i++) {
      bone(segBones[i]!).rotation.z = segAmp[i]! * Math.sin(phase - segLag[i]!) * amp;
    }
    // 尾鳍随尾柄加一层俯仰（尾鳍摆幅叠加后约 12°–25°）
    const flukePitch = 0.16 * Math.sin(phase - 1.95) * amp;
    bone(BONE.fluke_l).rotation.z = flukePitch;
    bone(BONE.fluke_r).rotation.z = flukePitch;
    // 头部稳定：胸段反向微补偿
    bone(BONE.spine_01).rotation.z = -0.03 * Math.sin(phase) * amp;
    bone(BONE.head).rotation.z = 0.02 * Math.sin(phase - 0.2) * amp + motor.mouthOpen * 0.16;

    // 下颌（SCI-11：张口吞水）
    bone(BONE.jaw).rotation.z = -motor.mouthOpen * 0.62;
    // 喉腹褶扩张：只缩放喉腹区域，不是整头鲸放大
    const ti = motor.throatInflate;
    bone(BONE.throat).scale.set(1 + 0.3 * ti, 1 + 1.05 * ti, 1 + 0.5 * ti);

    // 胸鳍：转向侧倾先行（身体姿态领先航向变化）+ 尾拍微颤 + 滑翔下垂
    const verticalLevel = 1 - THREE.MathUtils.clamp(
      Math.max(Math.abs(motor.pitch) / 0.36, motor.verticalIntent),
      0,
      1,
    );
    const bank = (-motor.roll * 0.9 + motor.yawRate * 0.25) * verticalLevel;
    const flap = 0.06 * Math.sin(phase - 0.5) * amp;
    const droop = motor.state === 'airborne' ? 0.35 : 0.22;
    bone(BONE.pectoral_r).rotation.x = bank + flap + droop;
    bone(BONE.pectoral_l).rotation.x = -(bank + flap) - droop;

    if (this.externalUniforms) {
      this.externalUniforms.phase.value = phase;
      const feeding = motor.state === 'lunge' || motor.state === 'filter';
      this.externalUniforms.stroke.value = feeding
        ? 0.16
        : 0.42 + motor.strokeIntensity * (motor.state === 'burst' ? 1.1 : 0.92);
      this.externalUniforms.mouth.value = motor.mouthOpen;
      this.externalUniforms.throat.value = motor.throatInflate;
      this.externalUniforms.turn.value = THREE.MathUtils.clamp(motor.yawRate / 1.18, -1, 1);
    }
    if (this.externalMouthInterior) {
      const open = THREE.MathUtils.smoothstep(motor.mouthOpen, 0.08, 0.72);
      this.externalMouthInterior.material.opacity = open * 0.96;
      this.externalMouthInterior.scale.y = this.externalMouthOpenHeight * (0.08 + open * 0.92);
      this.externalMouthInterior.position.y = this.externalMouthBaseY - open * this.externalMouthOpenHeight * 0.14;
    }
  }

  /** 根位姿（世界坐标），姿态约定与 WhaleMotor 的 forward/blowhole 公式一致 */
  private static readonly mBasis = new THREE.Matrix4();
  private static readonly qPose = new THREE.Quaternion();
  private static readonly qRoll = new THREE.Quaternion();
  private static readonly vX = new THREE.Vector3();
  private static readonly vY = new THREE.Vector3();
  private static readonly vZ = new THREE.Vector3();

  /** 把 Motor 的 yaw/pitch/roll 转为模型根四元数；公开供姿态合同测试使用。 */
  static composePoseQuaternion(yaw: number, pitch: number, roll: number, out: THREE.Quaternion): THREE.Quaternion {
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    // 与 WhaleMotor.forwardX/Y/Z 相同的基向量构造
    WhaleRig.vX.set(sy * cp, sp, cy * cp);
    // 模型局部 +X 是头部前向。局部 +Z 必须指向前向的左侧，才能与 +X/+Y
    // 构成右手基底；旧实现使用相反侧轴，矩阵行列式为 -1，转换为四元数后
    // yaw 会被丢失，表现为运动航向改变但鲸体始终不转。
    WhaleRig.vZ.set(-cy, 0, sy);
    WhaleRig.vY.crossVectors(WhaleRig.vZ, WhaleRig.vX);
    WhaleRig.mBasis.makeBasis(WhaleRig.vX, WhaleRig.vY, WhaleRig.vZ);
    out.setFromRotationMatrix(WhaleRig.mBasis);
    WhaleRig.qRoll.setFromAxisAngle(WhaleRig.vX.set(1, 0, 0), roll);
    return out.multiply(WhaleRig.qRoll);
  }

  setPose(x: number, y: number, z: number, yaw: number, pitch: number, roll: number): void {
    this.group.position.set(x, y, z);
    this.group.quaternion.copy(WhaleRig.composePoseQuaternion(yaw, pitch, roll, WhaleRig.qPose));
  }

  /**
   * 用用户提供的 GLB 替换玩家鲸外观。GLB 没有骨骼，因此通过局部坐标 Shader
   * 保留尾拍、胸鳍反馈、张口与喉腹扩张；运动、碰撞和相机仍使用同一根姿态。
   */
  async loadExternalWhale(url: string): Promise<boolean> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const source = gltf.scene;
      source.updateMatrixWorld(true);
      const sourceBounds = new THREE.Box3().setFromObject(source);
      if (sourceBounds.isEmpty()) throw new Error('GLB does not contain visible geometry');

      const sourceSize = sourceBounds.getSize(new THREE.Vector3());
      const sourceCenter = sourceBounds.getCenter(new THREE.Vector3());
      if (!Number.isFinite(sourceSize.x) || sourceSize.x <= 1e-5) throw new Error('GLB has invalid bounds');

      const dynamics: ExternalWhaleUniforms = {
        phase: { value: 0 },
        stroke: { value: 0.42 },
        mouth: { value: 0 },
        throat: { value: 0 },
        turn: { value: 0 },
      };
      this.externalUniforms = dynamics;

      source.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        child.castShadow = true;
        child.receiveShadow = true;
        child.frustumCulled = false;
        const geometry = child.geometry as THREE.BufferGeometry;
        geometry.computeBoundingBox();
        const bounds = geometry.boundingBox;
        if (!bounds) return;
        this.externalGeometries.add(geometry);
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) {
          this.externalMaterials.add(material);
          if (material instanceof THREE.MeshStandardMaterial) {
            material.roughness = Math.max(0.86, material.roughness);
            material.metalness = 0;
            material.envMapIntensity = 0.65;
          }
          const minX = bounds.min.x;
          const maxX = bounds.max.x;
          const minY = bounds.min.y;
          const maxY = bounds.max.y;
          const maxAbsZ = Math.max(Math.abs(bounds.min.z), Math.abs(bounds.max.z), 1e-4);
          material.onBeforeCompile = (shader: THREE.WebGLProgramParametersWithUniforms) => {
            shader.uniforms.uWhalePhase = dynamics.phase;
            shader.uniforms.uWhaleStroke = dynamics.stroke;
            shader.uniforms.uWhaleMouth = dynamics.mouth;
            shader.uniforms.uWhaleThroat = dynamics.throat;
            shader.uniforms.uWhaleTurn = dynamics.turn;
            shader.uniforms.uWhaleMinX = { value: minX };
            shader.uniforms.uWhaleMaxX = { value: maxX };
            shader.uniforms.uWhaleMinY = { value: minY };
            shader.uniforms.uWhaleMaxY = { value: maxY };
            shader.uniforms.uWhaleMaxAbsZ = { value: maxAbsZ };
            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>
                uniform float uWhalePhase;
                uniform float uWhaleStroke;
                uniform float uWhaleMouth;
                uniform float uWhaleThroat;
                uniform float uWhaleTurn;
                uniform float uWhaleMinX;
                uniform float uWhaleMaxX;
                uniform float uWhaleMinY;
                uniform float uWhaleMaxY;
                uniform float uWhaleMaxAbsZ;`,
              )
              .replace(
                '#include <begin_vertex>',
                `vec3 transformed = vec3(position);
                float whaleLength = max(0.0001, uWhaleMaxX - uWhaleMinX);
                float whaleHeight = max(0.0001, uWhaleMaxY - uWhaleMinY);
                float bodyX = clamp((position.x - uWhaleMinX) / whaleLength, 0.0, 1.0);
                float bodyY = clamp((position.y - uWhaleMinY) / whaleHeight, 0.0, 1.0);

                // The model faces +X. Articulate the rear half around a virtual tailstock
                // instead of translating it as one rigid slab. Two overlapping waves make
                // the peduncle lead and the flukes follow with a larger vertical excursion.
                float rear = 1.0 - bodyX;
                float peduncle = smoothstep(0.36, 0.82, rear);
                float fluke = smoothstep(0.7, 0.98, rear);
                float pivotX = uWhaleMinX + whaleLength * 0.64;

                float turnBend = -uWhaleTurn * peduncle * (0.08 + fluke * 0.1);
                float turnCos = cos(turnBend);
                float turnSin = sin(turnBend);
                vec2 turnRelative = vec2(transformed.x - pivotX, transformed.z);
                transformed.x = pivotX + turnCos * turnRelative.x - turnSin * turnRelative.y;
                transformed.z = turnSin * turnRelative.x + turnCos * turnRelative.y;

                float strokeBend = sin(uWhalePhase - rear * 1.55) * uWhaleStroke
                  * (peduncle * 0.15 + fluke * 0.11);
                float strokeCos = cos(strokeBend);
                float strokeSin = sin(strokeBend);
                vec2 strokeRelative = vec2(transformed.x - pivotX, transformed.y);
                transformed.x = pivotX + strokeCos * strokeRelative.x - strokeSin * strokeRelative.y;
                transformed.y = strokeSin * strokeRelative.x + strokeCos * strokeRelative.y;
                transformed.y += sin(uWhalePhase - 1.7) * uWhaleStroke * fluke * whaleHeight * 0.1;

                // The outer, lower side vertices approximate both pectoral fins.
                float side = clamp(abs(position.z) / uWhaleMaxAbsZ, 0.0, 1.0);
                float finMask = smoothstep(0.58, 0.94, side)
                  * smoothstep(0.05, 0.52, 1.0 - bodyY)
                  * smoothstep(0.48, 0.82, bodyX);
                float finFlap = sin(uWhalePhase - 0.5) * 0.065 * uWhaleStroke;
                transformed.y += (finFlap + sign(position.z) * uWhaleTurn * 0.075)
                  * finMask * whaleHeight;

                // A soft lower-head deformation keeps feeding readable on a single static mesh.
                float headMask = smoothstep(0.68, 0.98, bodyX);
                float lowerHead = smoothstep(0.25, 0.56, 1.0 - bodyY) * headMask;
                transformed.y -= uWhaleMouth * lowerHead * whaleHeight * 0.13;
                transformed.x += uWhaleMouth * lowerHead * whaleLength * 0.018;

                float throatX = smoothstep(0.48, 0.67, bodyX) * (1.0 - smoothstep(0.84, 0.97, bodyX));
                float throatMask = throatX * smoothstep(0.18, 0.62, 1.0 - bodyY);
                transformed.y -= uWhaleThroat * throatMask * whaleHeight * 0.06;
                transformed.z += (position.z / uWhaleMaxAbsZ) * uWhaleThroat * throatMask * uWhaleMaxAbsZ * 0.18;`,
              );
          };
          material.customProgramCacheKey = () => 'external-humpback-deform-v2';
          material.needsUpdate = true;
        }
      });

      const container = new THREE.Group();
      container.name = 'external_humpback_whale';
      source.position.sub(sourceCenter);
      container.add(source);

      // The supplied GLB is a closed single mesh. A continuously expanding dark layer
      // provides the missing oral cavity while the shader lowers the original jaw surface.
      const mouthGeometry = new THREE.SphereGeometry(1, 32, 18);
      const mouthMaterial = new THREE.MeshStandardMaterial({
        color: 0x07151a,
        emissive: 0x061014,
        emissiveIntensity: 0.12,
        roughness: 0.94,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mouthInterior = new THREE.Mesh(mouthGeometry, mouthMaterial);
      // Keep the cavity tucked into the lower lip. The supplied mesh has a very broad,
      // rounded face, so a head-width opening reads as a mask instead of an open mouth.
      this.externalMouthOpenHeight = sourceSize.y * 0.045;
      this.externalMouthBaseY = -sourceSize.y * 0.215;
      mouthInterior.position.set(sourceSize.x * 0.503, this.externalMouthBaseY, 0);
      mouthInterior.scale.set(sourceSize.x * 0.006, this.externalMouthOpenHeight * 0.08, sourceSize.z * 0.12);
      mouthInterior.renderOrder = 2;
      container.add(mouthInterior);
      this.externalMouthInterior = mouthInterior;
      this.externalGeometries.add(mouthGeometry);
      this.externalMaterials.add(mouthMaterial);

      container.scale.setScalar(13.5 / sourceSize.x);
      this.group.add(container);
      this.externalModel = container;
      this.mesh.visible = false;

      // The supplied model has a larger head than the procedural baseline.
      this.cameraAnchor.position.set(4.6, 3.5, 2.6);
      this.cameraLookAnchor.position.set(15.5, 0.4, 0.65);
      return true;
    } catch (error) {
      console.warn('[whale-sim] external whale model failed; using procedural fallback', error);
      this.externalUniforms = null;
      return false;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const mats = Array.isArray(this.mesh.material) ? this.mesh.material : [this.mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      std.map?.dispose();
      std.roughnessMap?.dispose();
      m.dispose();
    }
    const decorationMaterials = new Set<THREE.Material>();
    for (const mesh of this.decorations) {
      mesh.geometry.dispose();
      decorationMaterials.add(mesh.material as THREE.Material);
      mesh.removeFromParent();
    }
    for (const material of decorationMaterials) material.dispose();
    this.externalModel?.removeFromParent();
    for (const geometry of this.externalGeometries) geometry.dispose();
    for (const material of this.externalMaterials) {
      if (material instanceof THREE.MeshStandardMaterial) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.roughnessMap?.dispose();
        material.metalnessMap?.dispose();
      }
      material.dispose();
    }
    this.externalGeometries.clear();
    this.externalMaterials.clear();
  }
}
