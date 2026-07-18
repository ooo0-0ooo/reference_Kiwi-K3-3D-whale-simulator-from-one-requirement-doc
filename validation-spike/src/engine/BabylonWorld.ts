import {
  Color3,
  Color4,
  Effect,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  PhysicsAggregate,
  PhysicsShapeType,
  PointLight,
  Quaternion,
  Scene,
  ShaderMaterial,
  StandardMaterial,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';

import type { SeededRandom } from '../core/SeededRandom.js';
import type { BubbleNet } from '../fish/BubbleNet.js';
import { fishSizeClassForIndex, type FishSchool } from '../fish/FishSchool.js';
import type { OceanSurface } from '../ocean/OceanSurface.js';
import { floorHeight } from '../ocean/Seafloor.js';
import type { WhaleMotor } from '../whale/WhaleMotor.js';

Effect.ShadersStore.deepBlueOceanVertexShader = `
precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 worldViewProjection;
uniform mat4 world;
uniform float time;
varying vec3 vWorld;
varying vec3 vNormal;
void main(void) {
  vec3 p = position;
  float w0 = sin((p.x * 0.128 + p.z * 0.046) + time * 0.79) * 0.48;
  float w1 = sin((-p.x * 0.158 + p.z * 0.221) + time * 1.12 + 1.7) * 0.26;
  float w2 = sin((p.x * 0.114 - p.z * 0.559) + time * 1.60 + 3.9) * 0.14;
  p.y += w0 + w1 + w2;
  float dx = cos((p.x * 0.128 + p.z * 0.046) + time * 0.79) * 0.061
           - cos((-p.x * 0.158 + p.z * 0.221) + time * 1.12 + 1.7) * 0.041
           + cos((p.x * 0.114 - p.z * 0.559) + time * 1.60 + 3.9) * 0.016;
  float dz = cos((p.x * 0.128 + p.z * 0.046) + time * 0.79) * 0.022
           + cos((-p.x * 0.158 + p.z * 0.221) + time * 1.12 + 1.7) * 0.057
           - cos((p.x * 0.114 - p.z * 0.559) + time * 1.60 + 3.9) * 0.078;
  vNormal = normalize(mat3(world) * vec3(-dx, 1.0, -dz));
  vWorld = (world * vec4(p, 1.0)).xyz;
  gl_Position = worldViewProjection * vec4(p, 1.0);
}`;

Effect.ShadersStore.deepBlueOceanFragmentShader = `
precision highp float;
uniform vec3 cameraPosition;
uniform vec3 sunDirection;
varying vec3 vWorld;
varying vec3 vNormal;
void main(void) {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 N = normalize(vNormal);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  vec3 R = reflect(-normalize(sunDirection), N);
  float glint = pow(max(dot(R, V), 0.0), 96.0);
  vec3 deep = vec3(0.015, 0.12, 0.17);
  vec3 sky = vec3(0.30, 0.61, 0.68);
  vec3 color = mix(deep, sky, 0.24 + fresnel * 0.76) + glint * vec3(1.0, 0.88, 0.62) * 1.8;
  gl_FragColor = vec4(color, 0.70 + fresnel * 0.25);
}`;

interface Boat {
  mesh: Mesh;
  aggregate: PhysicsAggregate;
  mass: number;
}

function material(scene: Scene, name: string, color: Color3, roughness = 0.8): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = color;
  mat.metallic = 0;
  mat.roughness = roughness;
  return mat;
}

export class BabylonFishView {
  private readonly meshes: Record<'small' | 'medium' | 'large', Mesh>;
  private readonly buffers: Record<'small' | 'medium' | 'large', Float32Array>;
  private readonly indices: Record<'small' | 'medium' | 'large', number[]> = { small: [], medium: [], large: [] };
  private readonly matrix = Matrix.Identity();
  private readonly rotation = Quaternion.Identity();
  private readonly direction = new Vector3();
  private readonly scale = new Vector3();
  private readonly position = new Vector3();

  constructor(scene: Scene, fish: FishSchool) {
    for (let i = 0; i < fish.vehicles.length; i++) this.indices[fishSizeClassForIndex(i)].push(i);
    this.meshes = {
      small: this.makeFishMesh(scene, 'small-fish', new Color3(0.76, 0.79, 0.62)),
      medium: this.makeFishMesh(scene, 'medium-fish', new Color3(0.20, 0.53, 0.58)),
      large: this.makeFishMesh(scene, 'large-fish', new Color3(0.18, 0.28, 0.33)),
    };
    this.buffers = {
      small: new Float32Array(this.indices.small.length * 16),
      medium: new Float32Array(this.indices.medium.length * 16),
      large: new Float32Array(this.indices.large.length * 16),
    };
    for (const size of ['small', 'medium', 'large'] as const) {
      this.meshes[size].thinInstanceSetBuffer('matrix', this.buffers[size], 16, true);
    }
  }

  update(fish: FishSchool): void {
    for (const size of ['small', 'medium', 'large'] as const) {
      const out = this.buffers[size];
      const list = this.indices[size];
      for (let j = 0; j < list.length; j++) {
        const index = list[j]!;
        const vehicle = fish.vehicles[index]!;
        const visible = fish.isVisible(index);
        const visualScale = fish.scaleOf(index);
        this.position.set(vehicle.position.x, vehicle.position.y, vehicle.position.z);
        this.direction.set(vehicle.velocity.x, vehicle.velocity.y, vehicle.velocity.z);
        if (this.direction.lengthSquared() < 0.001) this.direction.set(0, 0, 1);
        this.direction.normalize();
        Quaternion.FromLookDirectionLHToRef(this.direction, Vector3.UpReadOnly, this.rotation);
        this.scale.set(visualScale * 0.36, visualScale * 0.19, visualScale * 0.72);
        if (!visible) this.scale.setAll(0);
        Matrix.ComposeToRef(this.scale, this.rotation, this.position, this.matrix);
        this.matrix.copyToArray(out, j * 16);
      }
      this.meshes[size].thinInstanceBufferUpdated('matrix');
    }
  }

  private makeFishMesh(scene: Scene, name: string, color: Color3): Mesh {
    const mesh = MeshBuilder.CreateSphere(name, { diameter: 1, segments: 8 }, scene);
    const mat = material(scene, `${name}-material`, color, 0.62);
    mat.emissiveColor = color.scale(0.16);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    return mesh;
  }
}

export class BabylonBubbleView {
  private readonly mesh: Mesh;
  private matrices = new Float32Array(16);
  private readonly matrix = Matrix.Identity();
  private readonly scale = new Vector3();
  private readonly position = new Vector3();
  private readonly rotation = Quaternion.Identity();

  constructor(scene: Scene) {
    this.mesh = MeshBuilder.CreateSphere('bubble-instance', { diameter: 1, segments: 7 }, scene);
    const mat = new StandardMaterial('bubble-material', scene);
    mat.diffuseColor = new Color3(0.55, 0.87, 0.92);
    mat.emissiveColor = new Color3(0.08, 0.24, 0.28);
    mat.alpha = 0.3;
    mat.backFaceCulling = false;
    this.mesh.material = mat;
    this.mesh.isPickable = false;
  }

  update(net: BubbleNet): void {
    const count = net.bubbles.length;
    if (this.matrices.length !== Math.max(1, count * 16)) {
      this.matrices = new Float32Array(Math.max(1, count * 16));
      this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, true);
    }
    for (let i = 0; i < count; i++) {
      const b = net.bubbles[i]!;
      this.position.set(b.x, b.y, b.z);
      this.scale.setAll(b.r);
      Matrix.ComposeToRef(this.scale, this.rotation, this.position, this.matrix);
      this.matrix.copyToArray(this.matrices, i * 16);
    }
    this.mesh.thinInstanceCount = count;
    this.mesh.thinInstanceBufferUpdated('matrix');
  }
}

class BabylonWakeView {
  private static readonly COUNT = 96;
  private readonly mesh: Mesh;
  private readonly matrices = new Float32Array(BabylonWakeView.COUNT * 16);
  private readonly positions = new Float32Array(BabylonWakeView.COUNT * 3);
  private readonly velocities = new Float32Array(BabylonWakeView.COUNT * 3);
  private readonly life = new Float32Array(BabylonWakeView.COUNT);
  private readonly matrix = Matrix.Identity();
  private readonly rotation = Quaternion.Identity();
  private readonly scale = new Vector3();
  private readonly position = new Vector3();
  private readonly direction = new Vector3();
  private cursor = 0;
  private emitAccumulator = 0;

  constructor(scene: Scene, private readonly rng: SeededRandom) {
    this.mesh = MeshBuilder.CreateSphere('whale-wake-streak', { diameter: 1, segments: 6 }, scene);
    const mat = new StandardMaterial('whale-wake-material', scene);
    mat.diffuseColor = new Color3(0.7, 0.92, 0.94);
    mat.emissiveColor = new Color3(0.08, 0.24, 0.27);
    mat.alpha = 0.24;
    mat.disableLighting = true;
    this.mesh.material = mat;
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.thinInstanceSetBuffer('matrix', this.matrices, 16, true);
  }

  update(dt: number, whale: WhaleMotor): void {
    const speed = whale.speed();
    if (speed > 0.65 && whale.contact !== 'air') {
      this.emitAccumulator += dt * Math.min(28, 4 + speed * 4.2);
      while (this.emitAccumulator >= 1) {
        this.emitAccumulator -= 1;
        this.spawn(whale, speed);
      }
    }

    for (let i = 0; i < BabylonWakeView.COUNT; i++) {
      const o = i * 3;
      this.life[i] = Math.max(0, this.life[i]! - dt);
      if (this.life[i]! <= 0) {
        this.scale.setAll(0);
        Matrix.ComposeToRef(this.scale, this.rotation, Vector3.ZeroReadOnly, this.matrix);
        this.matrix.copyToArray(this.matrices, i * 16);
        continue;
      }
      this.positions[o] = this.positions[o]! + this.velocities[o]! * dt;
      this.positions[o + 1] = this.positions[o + 1]! + this.velocities[o + 1]! * dt + 0.08 * dt;
      this.positions[o + 2] = this.positions[o + 2]! + this.velocities[o + 2]! * dt;
      const t = Math.min(1, this.life[i]! / 1.4);
      this.position.set(this.positions[o]!, this.positions[o + 1]!, this.positions[o + 2]!);
      this.direction.set(this.velocities[o]!, this.velocities[o + 1]!, this.velocities[o + 2]!);
      if (this.direction.lengthSquared() < 0.001) this.direction.set(0, 0, 1);
      this.direction.normalize();
      Quaternion.FromLookDirectionLHToRef(this.direction, Vector3.UpReadOnly, this.rotation);
      this.scale.set(0.055 * t, 0.055 * t, (0.36 + speed * 0.045) * t);
      Matrix.ComposeToRef(this.scale, this.rotation, this.position, this.matrix);
      this.matrix.copyToArray(this.matrices, i * 16);
    }
    this.mesh.thinInstanceBufferUpdated('matrix');
  }

  private spawn(whale: WhaleMotor, speed: number): void {
    const i = this.cursor++ % BabylonWakeView.COUNT;
    const o = i * 3;
    const fx = whale.forwardX();
    const fy = whale.forwardY();
    const fz = whale.forwardZ();
    const side = this.rng.range(-1.25, 1.25);
    this.positions[o] = whale.x - fx * 6.2 + fz * side;
    this.positions[o + 1] = whale.y - fy * 6.2 + this.rng.range(-0.35, 0.35);
    this.positions[o + 2] = whale.z - fz * 6.2 - fx * side;
    const drift = this.rng.range(0.15, 0.42) + speed * 0.08;
    this.velocities[o] = -fx * drift + this.rng.range(-0.08, 0.08);
    this.velocities[o + 1] = -fy * drift + this.rng.range(-0.04, 0.1);
    this.velocities[o + 2] = -fz * drift + this.rng.range(-0.08, 0.08);
    this.life[i] = this.rng.range(0.75, 1.45);
  }
}

export class BabylonWorld {
  readonly fishView: BabylonFishView;
  readonly bubbleView: BabylonBubbleView;
  readonly water: Mesh;
  impactCount = 0;
  lastImpactStrength = 0;

  private readonly waterMaterial: ShaderMaterial;
  private readonly boats: Boat[] = [];
  private readonly velocity = new Vector3();
  private readonly force = new Vector3();
  private readonly impulse = new Vector3();
  private readonly sun = new Vector3(-0.28, 0.9, 0.31).normalize();
  private readonly wakeView: BabylonWakeView;
  private boatImpactCooldown = 0;

  constructor(
    private readonly scene: Scene,
    private readonly ocean: OceanSurface,
    fish: FishSchool,
    private readonly rng: SeededRandom,
    lightShafts: boolean,
    private readonly onBoatImpact?: (strength: number) => void,
  ) {
    scene.clearColor = new Color4(0.015, 0.09, 0.13, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0085;
    scene.fogColor = new Color3(0.025, 0.18, 0.23);

    const hemi = new HemisphericLight('ocean-ambient', new Vector3(0.1, 1, 0.05), scene);
    hemi.intensity = 1.02;
    hemi.diffuse = new Color3(0.36, 0.67, 0.72);
    hemi.groundColor = new Color3(0.015, 0.055, 0.07);
    const sun = new PointLight('sun-through-water', new Vector3(-90, 100, 65), scene);
    sun.diffuse = new Color3(1, 0.88, 0.65);
    sun.intensity = 3.8;
    sun.range = 420;

    this.createSky();
    this.water = MeshBuilder.CreateGround('engine-ocean', { width: 1100, height: 1100, subdivisions: 180 }, scene);
    this.waterMaterial = new ShaderMaterial('engine-ocean-material', scene, {
      vertex: 'deepBlueOcean',
      fragment: 'deepBlueOcean',
    }, {
      attributes: ['position', 'normal'],
      uniforms: ['world', 'worldViewProjection', 'time', 'cameraPosition', 'sunDirection'],
      needAlphaBlending: true,
    });
    this.waterMaterial.backFaceCulling = false;
    this.waterMaterial.setVector3('sunDirection', this.sun);
    this.water.material = this.waterMaterial;
    this.water.isPickable = false;

    this.createSeafloor();
    this.createReef();
    this.createBoats();
    if (lightShafts) this.createLightShafts();
    this.fishView = new BabylonFishView(scene, fish);
    this.bubbleView = new BabylonBubbleView(scene);
    this.wakeView = new BabylonWakeView(scene, rng);
  }

  update(time: number, dt: number, fish: FishSchool, bubbleNet: BubbleNet, whale: WhaleMotor): void {
    this.waterMaterial.setFloat('time', time);
    this.fishView.update(fish);
    this.bubbleView.update(bubbleNet);
    this.wakeView.update(dt, whale);
    this.updateBoats(time);
    this.detectBoatContact(dt, whale);
  }

  setCameraDepth(cameraY: number, surfaceY: number): void {
    const depth = Math.max(0, surfaceY - cameraY);
    if (depth < 0.2) {
      this.scene.clearColor.set(0.34, 0.63, 0.74, 1);
      this.scene.fogColor.set(0.32, 0.58, 0.65);
      this.scene.fogDensity = 0.0022;
    } else {
      const deep = Math.min(1, depth / 95);
      this.scene.clearColor.set(0.012, 0.09 * (1 - deep * 0.72), 0.125 * (1 - deep * 0.65), 1);
      this.scene.fogColor.set(0.025, 0.18 * (1 - deep * 0.68), 0.23 * (1 - deep * 0.6));
      this.scene.fogDensity = 0.0058 + deep * 0.009;
    }
  }

  private createSky(): void {
    const sky = MeshBuilder.CreateSphere('sky-dome', { diameter: 1500, segments: 24 }, this.scene);
    const mat = new StandardMaterial('sky-material', this.scene);
    mat.backFaceCulling = false;
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.28, 0.58, 0.68);
    mat.diffuseColor = Color3.Black();
    sky.material = mat;
    sky.isPickable = false;
  }

  private createSeafloor(): void {
    const ground = MeshBuilder.CreateGround('abyss-seafloor', { width: 900, height: 900, subdivisions: 72, updatable: true }, this.scene);
    const positions = ground.getVerticesData(VertexBuffer.PositionKind)!;
    const indices = ground.getIndices()!;
    for (let i = 0; i < positions.length; i += 3) positions[i + 1] = floorHeight(positions[i]!, positions[i + 2]!);
    const normals = new Float32Array(positions.length);
    VertexData.ComputeNormals(positions, indices, normals);
    ground.updateVerticesData(VertexBuffer.PositionKind, positions);
    ground.updateVerticesData(VertexBuffer.NormalKind, normals);
    ground.material = material(this.scene, 'seafloor-material', new Color3(0.018, 0.055, 0.058), 0.98);
    ground.receiveShadows = true;
    ground.isPickable = false;
  }

  private createReef(): void {
    const rockMat = material(this.scene, 'rock-material', new Color3(0.055, 0.09, 0.085), 0.96);
    const coralMat = material(this.scene, 'coral-material', new Color3(0.28, 0.24, 0.17), 0.9);
    for (let i = 0; i < 34; i++) {
      const x = this.rng.range(-150, 150);
      const z = this.rng.range(-150, 150);
      const radius = this.rng.range(1.2, 5.5);
      const rock = MeshBuilder.CreateSphere(`reef-rock-${i}`, { diameter: radius * 2, segments: 8 }, this.scene);
      rock.scaling.set(this.rng.range(0.8, 1.5), this.rng.range(0.45, 1.1), this.rng.range(0.8, 1.5));
      rock.position.set(x, floorHeight(x, z) + radius * 0.35, z);
      rock.material = i % 5 === 0 ? coralMat : rockMat;
      new PhysicsAggregate(rock, PhysicsShapeType.BOX, { mass: 0, friction: 0.85, restitution: 0.12 }, this.scene);
    }
  }

  private createBoats(): void {
    const hullMat = material(this.scene, 'boat-hull-material', new Color3(0.72, 0.73, 0.65), 0.66);
    const trimMat = material(this.scene, 'boat-trim-material', new Color3(0.55, 0.12, 0.07), 0.72);
    const personMat = material(this.scene, 'person-material', new Color3(0.88, 0.62, 0.36), 0.82);
    const starts = [
      [0, 10], [35, 12], [-52, -36], [62, -42],
    ] as const;
    for (let i = 0; i < starts.length; i++) {
      const [x, z] = starts[i]!;
      const hull = MeshBuilder.CreateBox(`boat-${i}-hull`, { width: 4.8, height: 0.9, depth: 10 }, this.scene);
      hull.scaling.x = 0.68;
      hull.position.set(x, 1.2, z);
      hull.rotationQuaternion = Quaternion.RotationYawPitchRoll(this.rng.range(-Math.PI, Math.PI), 0, 0);
      hull.material = hullMat;
      const deck = MeshBuilder.CreateBox(`boat-${i}-deck`, { width: 3.1, height: 0.35, depth: 6.8 }, this.scene);
      deck.parent = hull;
      deck.position.y = 0.65;
      deck.material = trimMat;
      for (const side of [-1, 1]) {
        const person = MeshBuilder.CreateCapsule(`boat-${i}-person-${side}`, { height: 1.55, radius: 0.24 }, this.scene);
        person.parent = hull;
        person.position.set(side * 0.78, 1.65, side * 1.2);
        person.material = personMat;
      }
      const mass = 180;
      const aggregate = new PhysicsAggregate(hull, PhysicsShapeType.BOX, { mass, friction: 0.45, restitution: 0.18 }, this.scene);
      aggregate.body.setLinearDamping(0.72);
      aggregate.body.setAngularDamping(0.84);
      this.boats.push({ mesh: hull, aggregate, mass });
    }
  }

  private updateBoats(time: number): void {
    for (const [i, boat] of this.boats.entries()) {
      boat.aggregate.body.getLinearVelocityToRef(this.velocity);
      const waterY = this.ocean.sampleHeight(boat.mesh.position.x, boat.mesh.position.z, time) + 0.9;
      const error = waterY - boat.mesh.position.y;
      const buoyancy = boat.mass * 9.81 + error * 720 - this.velocity.y * 190;
      this.force.set(0, Math.max(-boat.mass * 5, Math.min(boat.mass * 18, buoyancy)), 0);
      boat.aggregate.body.applyForce(this.force, boat.mesh.position);
      const drift = 8 + (i % 2) * 3;
      this.force.set(Math.sin(time * 0.13 + i) * drift, 0, Math.cos(time * 0.1 + i) * drift);
      boat.aggregate.body.applyForce(this.force, boat.mesh.position);
    }
  }

  private detectBoatContact(dt: number, whale: WhaleMotor): void {
    this.boatImpactCooldown = Math.max(0, this.boatImpactCooldown - dt);
    if (this.boatImpactCooldown > 0 || whale.speed() < 0.7) return;
    const fx = whale.forwardX();
    const fy = whale.forwardY();
    const fz = whale.forwardZ();
    for (const boat of this.boats) {
      const dx = boat.mesh.position.x - whale.x;
      const dy = boat.mesh.position.y - whale.y;
      const dz = boat.mesh.position.z - whale.z;
      const along = Math.max(-6.2, Math.min(6.2, dx * fx + dy * fy + dz * fz));
      const sx = dx - fx * along;
      const sy = dy - fy * along;
      const sz = dz - fz * along;
      const distance = Math.hypot(sx, sy, sz);
      if (distance > 4.1) continue;
      const inv = 1 / Math.max(0.2, Math.hypot(sx, sz));
      const strength = Math.min(12, 2.5 + whale.speed() * 1.8);
      this.impulse.set(sx * inv * strength * boat.mass, strength * boat.mass * 0.22, sz * inv * strength * boat.mass);
      boat.aggregate.body.applyImpulse(this.impulse, boat.mesh.position);
      this.boatImpactCooldown = 0.8;
      this.impactCount++;
      this.lastImpactStrength = strength;
      this.onBoatImpact?.(strength);
      break;
    }
  }

  private createLightShafts(): void {
    const mat = new StandardMaterial('light-shaft-material', this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.72, 0.83, 0.68);
    mat.alpha = 0.045;
    mat.backFaceCulling = false;
    for (let i = 0; i < 9; i++) {
      const shaft = MeshBuilder.CreateCylinder(`tyndall-${i}`, {
        height: 105,
        diameterTop: 2 + (i % 3),
        diameterBottom: 21 + (i % 4) * 3,
        tessellation: 18,
      }, this.scene);
      shaft.position.set(-90 + i * 23, -48, -45 + (i % 4) * 35);
      shaft.rotation.z = 0.05 + (i % 3) * 0.025;
      shaft.material = mat;
      shaft.isPickable = false;
    }
  }
}
