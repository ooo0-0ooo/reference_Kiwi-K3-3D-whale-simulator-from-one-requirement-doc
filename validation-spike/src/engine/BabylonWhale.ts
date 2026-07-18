import {
  Color3,
  Color4,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core';

import type { WhaleMotor } from '../whale/WhaleMotor.js';

interface BodyRing {
  z: number;
  rx: number;
  top: number;
  bottom: number;
  cy?: number;
  /** 2 = ellipse; larger values flatten the rostrum cross-section. */
  power?: number;
}

function humpbackMaterial(scene: Scene, name: string): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.White();
  mat.metallic = 0;
  mat.roughness = 0.86;
  return mat;
}

function skinColor(z: number, x: number, vertical: number): Color4 {
  const irregular = Math.sin(z * 1.57 + x * 0.71) * 0.12 + Math.sin(z * 3.1 - x * 1.4) * 0.055;
  const pale = Math.max(0, Math.min(1, (-vertical + 0.12 + irregular) * 2.35));
  const scar = Math.max(0, Math.sin(z * 4.7 + x * 3.9) * 0.035);
  return new Color4(
    0.075 + pale * 0.48 + scar,
    0.12 + pale * 0.47 + scar,
    0.13 + pale * 0.43 + scar,
    1,
  );
}

function createLoft(
  scene: Scene,
  name: string,
  parent: TransformNode,
  rings: readonly BodyRing[],
  radialSegments: number,
  material: PBRMaterial,
  localOffset = Vector3.Zero(),
  capStart = true,
  capEnd = true,
): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const columns = radialSegments + 1;

  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r]!;
    const cy = ring.cy ?? 0;
    const exponent = 2 / (ring.power ?? 2);
    for (let s = 0; s <= radialSegments; s++) {
      const theta = (s / radialSegments) * Math.PI * 2;
      const c = Math.cos(theta);
      const sn = Math.sin(theta);
      const sx = Math.sign(c) * Math.pow(Math.abs(c), exponent);
      const sy = Math.sign(sn) * Math.pow(Math.abs(sn), exponent);
      const radiusY = sy >= 0 ? ring.top : ring.bottom;
      const x = sx * ring.rx;
      const y = cy + sy * radiusY;
      positions.push(x + localOffset.x, y + localOffset.y, ring.z + localOffset.z);
      uvs.push(s / radialSegments, r / (rings.length - 1));
      const color = skinColor(ring.z, x, sy);
      colors.push(color.r, color.g, color.b, color.a);
    }
  }

  for (let r = 0; r < rings.length - 1; r++) {
    for (let s = 0; s < radialSegments; s++) {
      const a = r * columns + s;
      const b = a + columns;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }

  const cap = (ringIndex: number, forward: boolean): void => {
    const ring = rings[ringIndex]!;
    const center = positions.length / 3;
    positions.push(localOffset.x, (ring.cy ?? 0) + localOffset.y, ring.z + localOffset.z);
    uvs.push(0.5, ringIndex === 0 ? 0 : 1);
    const c = skinColor(ring.z, 0, 0);
    colors.push(c.r, c.g, c.b, c.a);
    const base = ringIndex * columns;
    for (let s = 0; s < radialSegments; s++) {
      if (forward) indices.push(center, base + s + 1, base + s);
      else indices.push(center, base + s, base + s + 1);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(rings.length - 1, false);

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

function createWing(
  scene: Scene,
  name: string,
  parent: TransformNode,
  side: -1 | 1,
  material: PBRMaterial,
): Mesh {
  const stations = 10;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1);
    const reach = 0.12 + 5.65 * t;
    const centerZ = -0.15 - 2.4 * t + Math.sin(t * Math.PI) * 0.28;
    const chord = 1.15 * Math.pow(1 - t, 0.42) + 0.1;
    const thickness = 0.17 * (1 - t) + 0.045;
    const x = side * reach;
    const leading = centerZ + chord;
    const trailing = centerZ - chord * 0.72;
    const values = [
      [x, thickness, leading, 0],
      [x, thickness, trailing, 0],
      [x, -thickness, leading, 1],
      [x, -thickness, trailing, 1],
    ] as const;
    for (const [vx, vy, vz, underside] of values) {
      positions.push(vx, vy, vz);
      const pale = underside ? 0.78 : 0;
      const edgeMottle = Math.max(0, Math.sin(t * 19 + vz * 4) * 0.08);
      colors.push(0.09 + pale * 0.55 + edgeMottle, 0.14 + pale * 0.52 + edgeMottle, 0.15 + pale * 0.48 + edgeMottle, 1);
      uvs.push(t, underside);
    }
  }

  for (let i = 0; i < stations - 1; i++) {
    const a = i * 4;
    const b = a + 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  indices.push(0, 1, 2, 1, 3, 2);
  const end = (stations - 1) * 4;
  indices.push(end, end + 2, end + 1, end + 1, end + 2, end + 3);

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

function createFluke(
  scene: Scene,
  name: string,
  parent: TransformNode,
  side: -1 | 1,
  material: PBRMaterial,
): Mesh {
  const stations = 9;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1);
    const x = side * (0.08 + 4.15 * t);
    const centerZ = -0.18 - 0.9 * Math.sin(t * Math.PI * 0.72);
    const chord = Math.max(0.12, 0.5 + Math.sin(t * Math.PI) * 0.82 - t * 0.18);
    const thickness = 0.14 * (1 - t) + 0.045;
    const values = [
      [x, thickness, centerZ + chord * 0.55, 0],
      [x, thickness, centerZ - chord, 0],
      [x, -thickness, centerZ + chord * 0.55, 1],
      [x, -thickness, centerZ - chord, 1],
    ] as const;
    for (const [vx, vy, vz, underside] of values) {
      positions.push(vx, vy, vz);
      const pale = underside ? 0.62 + Math.sin(t * 9) * 0.12 : 0;
      colors.push(0.075 + pale, 0.12 + pale * 0.92, 0.13 + pale * 0.84, 1);
      uvs.push(t, underside);
    }
  }
  for (let i = 0; i < stations - 1; i++) {
    const a = i * 4;
    const b = a + 4;
    indices.push(a, b, a + 1, a + 1, b, b + 1);
    indices.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);
    indices.push(a, a + 2, b, a + 2, b + 2, b);
    indices.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  data.uvs = uvs;
  data.colors = colors;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.useVertexColors = true;
  mesh.hasVertexAlpha = false;
  mesh.parent = parent;
  mesh.material = material;
  mesh.isPickable = false;
  return mesh;
}

function createDorsalFin(scene: Scene, parent: TransformNode, material: PBRMaterial): Mesh {
  const positions = [
    -0.13, 0, -0.86,
    -0.1, 0.58, -0.34,
    -0.16, 0, 0.68,
    0.13, 0, -0.86,
    0.1, 0.58, -0.34,
    0.16, 0, 0.68,
  ];
  const indices = [
    0, 1, 2,
    3, 5, 4,
    0, 3, 1, 1, 3, 4,
    1, 4, 2, 2, 4, 5,
    2, 5, 0, 0, 5, 3,
  ];
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const data = new VertexData();
  data.positions = positions;
  data.indices = indices;
  data.normals = normals;
  const fin = new Mesh('humpback-dorsal-fin', scene);
  data.applyToMesh(fin);
  fin.parent = parent;
  fin.position.set(0, 1.62, -2.5);
  fin.material = material;
  fin.isPickable = false;
  return fin;
}

function createThroatGrooves(scene: Scene, jaw: TransformNode, material: PBRMaterial): void {
  const lanes = 9;
  const samples = 12;
  for (let laneIndex = 0; laneIndex < lanes; laneIndex++) {
    const lane = ((laneIndex / (lanes - 1)) * 2 - 1) * 0.78;
    const path: Vector3[] = [];
    for (let sample = 0; sample < samples; sample++) {
      const t = sample / (samples - 1);
      const z = 0.25 + t * 3.78;
      const rx = 2.18 + Math.sin(t * Math.PI) * 0.55;
      const bottom = 0.54 + Math.sin(t * Math.PI) * 0.14;
      const y = -bottom * Math.sqrt(Math.max(0.05, 1 - lane * lane)) - 0.025;
      path.push(new Vector3(lane * rx, y, z));
    }
    const groove = MeshBuilder.CreateTube(`humpback-throat-groove-${laneIndex}`, {
      path,
      radius: 0.022,
      tessellation: 5,
      cap: Mesh.CAP_ALL,
      updatable: false,
    }, scene);
    groove.parent = jaw;
    groove.material = material;
    groove.isPickable = false;
  }
}

/** Babylon-native humpback mesh reconstructed from orthographic references. */
export class BabylonWhale {
  readonly root: TransformNode;
  readonly collisionProxy: Mesh;

  private readonly tailBase: TransformNode;
  private readonly tailTip: TransformNode;
  private readonly leftFin: TransformNode;
  private readonly rightFin: TransformNode;
  private readonly jaw: TransformNode;
  private readonly throat: Mesh;
  private readonly forward = new Vector3(0, 0, 1);
  private readonly up = Vector3.Up();

  constructor(scene: Scene) {
    this.root = new TransformNode('player-whale', scene);
    this.root.rotationQuaternion = Quaternion.Identity();

    const skin = humpbackMaterial(scene, 'humpback-skin');
    const eyeMaterial = humpbackMaterial(scene, 'humpback-eye');
    eyeMaterial.albedoColor = new Color3(0.004, 0.006, 0.007);
    eyeMaterial.roughness = 0.3;
    const mouthMaterial = humpbackMaterial(scene, 'humpback-mouth');
    mouthMaterial.albedoColor = new Color3(0.025, 0.018, 0.02);
    mouthMaterial.roughness = 0.92;
    const dorsalMaterial = humpbackMaterial(scene, 'humpback-dorsal');
    dorsalMaterial.albedoColor = new Color3(0.035, 0.065, 0.07);
    dorsalMaterial.unlit = true;

    createLoft(scene, 'humpback-body', this.root, [
      { z: 7.75, rx: 2.2, top: 0.52, bottom: 0.76, cy: 0.24, power: 4.2 },
      { z: 7.0, rx: 2.72, top: 0.72, bottom: 1.02, cy: 0.18, power: 3.8 },
      { z: 5.8, rx: 2.9, top: 1.05, bottom: 1.35, cy: 0.08, power: 3.1 },
      { z: 4.35, rx: 2.82, top: 1.48, bottom: 1.72, cy: 0, power: 2.45 },
      { z: 2.5, rx: 2.72, top: 1.82, bottom: 1.98, cy: -0.08 },
      { z: 0.35, rx: 2.55, top: 2.02, bottom: 2.12, cy: -0.12 },
      { z: -1.8, rx: 2.25, top: 1.85, bottom: 1.92, cy: -0.08 },
      { z: -3.65, rx: 1.78, top: 1.46, bottom: 1.5, cy: -0.02 },
      { z: -5.15, rx: 1.25, top: 0.98, bottom: 1.02 },
      { z: -5.8, rx: 1.08, top: 0.8, bottom: 0.84 },
    ], 34, skin, Vector3.Zero(), true, false);

    this.jaw = new TransformNode('humpback-jaw-pivot', scene);
    this.jaw.parent = this.root;
    this.jaw.position.set(0, -0.82, 3.35);
    this.throat = createLoft(scene, 'humpback-jaw', this.jaw, [
      { z: 0, rx: 2.15, top: 0.2, bottom: 0.56, power: 3.1 },
      { z: 1.6, rx: 2.62, top: 0.24, bottom: 0.7, power: 3.6 },
      { z: 3.15, rx: 2.68, top: 0.2, bottom: 0.64, power: 4 },
      { z: 4.35, rx: 2.15, top: 0.14, bottom: 0.38, power: 4.4 },
    ], 28, skin);

    const mouth = MeshBuilder.CreatePlane('humpback-mouth-seam', { width: 5.2, height: 3.9 }, scene);
    mouth.parent = this.jaw;
    mouth.position.set(0, 0.13, 2.25);
    mouth.rotation.x = Math.PI / 2;
    mouth.material = mouthMaterial;
    mouth.isPickable = false;
    createThroatGrooves(scene, this.jaw, mouthMaterial);

    this.leftFin = new TransformNode('humpback-left-fin-pivot', scene);
    this.leftFin.parent = this.root;
    this.leftFin.position.set(-2.05, -0.25, 2.45);
    createWing(scene, 'humpback-left-pectoral', this.leftFin, -1, skin);
    this.rightFin = new TransformNode('humpback-right-fin-pivot', scene);
    this.rightFin.parent = this.root;
    this.rightFin.position.set(2.05, -0.25, 2.45);
    createWing(scene, 'humpback-right-pectoral', this.rightFin, 1, skin);

    this.tailBase = new TransformNode('humpback-tail-base', scene);
    this.tailBase.parent = this.root;
    this.tailBase.position.set(0, 0, -5.72);
    createLoft(scene, 'humpback-tailstock', this.tailBase, [
      { z: 0, rx: 1.12, top: 0.82, bottom: 0.86 },
      { z: -1.15, rx: 0.76, top: 0.6, bottom: 0.63 },
      { z: -2.2, rx: 0.5, top: 0.42, bottom: 0.44 },
      { z: -2.85, rx: 0.38, top: 0.32, bottom: 0.34 },
    ], 24, skin, Vector3.Zero(), false, true);
    this.tailTip = new TransformNode('humpback-tail-tip', scene);
    this.tailTip.parent = this.tailBase;
    this.tailTip.position.set(0, 0, -2.72);
    createFluke(scene, 'humpback-left-fluke', this.tailTip, -1, skin);
    createFluke(scene, 'humpback-right-fluke', this.tailTip, 1, skin);

    createDorsalFin(scene, this.root, dorsalMaterial);

    for (const side of [-1, 1] as const) {
      const eye = MeshBuilder.CreateSphere(`humpback-eye-${side}`, { diameter: 0.22, segments: 10 }, scene);
      eye.parent = this.root;
      eye.position.set(side * 2.42, 0.38, 5.55);
      eye.material = eyeMaterial;
      eye.isPickable = false;
    }

    const tubercleMaterial = humpbackMaterial(scene, 'humpback-tubercles');
    tubercleMaterial.albedoColor = new Color3(0.075, 0.12, 0.13);
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 6 - row; i++) {
        const side = row === 0 ? 0 : row === 1 ? -1 : 1;
        const bump = MeshBuilder.CreateSphere(`humpback-tubercle-${row}-${i}`, { diameter: 0.16, segments: 7 }, scene);
        bump.parent = this.root;
        bump.position.set(side * (0.65 + i * 0.26), 0.93 - i * 0.035, 7.2 - i * 0.36);
        bump.scaling.y = 0.62;
        bump.material = tubercleMaterial;
        bump.isPickable = false;
      }
    }

    for (const side of [-1, 1] as const) {
      const hole = MeshBuilder.CreateSphere(`humpback-blowhole-${side}`, { diameter: 0.3, segments: 9 }, scene);
      hole.parent = this.root;
      hole.position.set(side * 0.26, 1.31, 5.55);
      hole.scaling.set(1.2, 0.25, 0.58);
      hole.material = mouthMaterial;
      hole.isPickable = false;
    }

    this.collisionProxy = MeshBuilder.CreateCapsule('whale-physics-proxy', { height: 12, radius: 2.2 }, scene);
    this.collisionProxy.isVisible = false;
    this.collisionProxy.isPickable = false;
    this.collisionProxy.rotationQuaternion = Quaternion.Identity();
  }

  update(motor: WhaleMotor, dt: number): void {
    this.root.position.set(motor.x, motor.y, motor.z);
    this.forward.set(motor.forwardX(), motor.forwardY(), motor.forwardZ()).normalize();
    this.root.rotationQuaternion = Quaternion.FromLookDirectionLH(this.forward, this.up);

    const stroke = Math.sin(motor.tailPhase) * motor.strokeIntensity;
    const settle = 1 - Math.exp(-dt * 10);
    this.tailBase.rotation.x += (stroke * 0.25 - this.tailBase.rotation.x) * settle;
    this.tailTip.rotation.x += (-stroke * 0.46 - this.tailTip.rotation.x) * settle;

    const steer = Math.max(-1, Math.min(1, motor.yawRate / 0.8));
    this.leftFin.rotation.z += ((-0.08 - steer * 0.14) - this.leftFin.rotation.z) * settle;
    this.rightFin.rotation.z += ((0.08 - steer * 0.14) - this.rightFin.rotation.z) * settle;

    this.jaw.rotation.x = motor.mouthOpen * 0.38;
    this.throat.scaling.y = 1 + motor.throatInflate * 0.36;

    this.collisionProxy.position.copyFrom(this.root.position);
    this.collisionProxy.rotationQuaternion!.copyFrom(this.root.rotationQuaternion);
  }
}
