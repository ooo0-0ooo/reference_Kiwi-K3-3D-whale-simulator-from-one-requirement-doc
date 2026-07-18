/**
 * 玩家附近的 GPU 局部水波高度场。
 *
 * Adapted from the ping-pong heightfield architecture in jeantimex/threejs-water
 * (MIT, original work Copyright 2011 Evan Wallace; modified work Copyright
 * 2026 Yong Su). This implementation is rewritten for an unbounded ocean patch
 * and the renderer lifecycle used by this project.
 */

import * as THREE from 'three';

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const STEP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uState;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 state = texture2D(uState, vUv);
  vec2 dx = vec2(uTexel.x, 0.0);
  vec2 dz = vec2(0.0, uTexel.y);
  float laplacian =
    texture2D(uState, vUv + dx).r + texture2D(uState, vUv - dx).r +
    texture2D(uState, vUv + dz).r + texture2D(uState, vUv - dz).r -
    state.r * 4.0;
  float velocity = (state.g + laplacian * 0.29) * 0.986;
  float height = (state.r + velocity) * 0.9992;
  float edge = smoothstep(0.0, 0.055, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  gl_FragColor = vec4(height * mix(0.91, 1.0, edge), velocity * mix(0.86, 1.0, edge), 0.0, 1.0);
}
`;

const DROP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uState;
uniform vec2 uCenter;
uniform float uRadius;
uniform float uStrength;
uniform float uPatchSize;
varying vec2 vUv;
void main() {
  vec4 state = texture2D(uState, vUv);
  vec2 offsetMeters = (vUv - uCenter) * uPatchSize;
  float profile = max(0.0, 1.0 - length(offsetMeters) / max(uRadius, 0.001));
  profile = 0.5 - 0.5 * cos(profile * 3.14159265359);
  state.r += profile * uStrength;
  gl_FragColor = state;
}
`;

export class LocalWaterDisturbance {
  readonly center = new THREE.Vector2();
  readonly patchSize: number;
  readonly resolution: number;

  private targetA: THREE.WebGLRenderTarget;
  private targetB: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly stepMaterial: THREE.ShaderMaterial;
  private readonly dropMaterial: THREE.ShaderMaterial;
  private initialized = false;
  private stepCarry = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, resolution = 128, patchSize = 112) {
    this.resolution = resolution;
    this.patchSize = patchSize;
    const options: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.targetA = new THREE.WebGLRenderTarget(resolution, resolution, options);
    this.targetB = new THREE.WebGLRenderTarget(resolution, resolution, options);
    const texel = new THREE.Vector2(1 / resolution, 1 / resolution);
    this.stepMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: STEP_FRAG,
      uniforms: { uState: { value: null }, uTexel: { value: texel } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.dropMaterial = new THREE.ShaderMaterial({
      vertexShader: QUAD_VERT,
      fragmentShader: DROP_FRAG,
      uniforms: {
        uState: { value: null },
        uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uRadius: { value: 1 },
        uStrength: { value: 0 },
        uPatchSize: { value: patchSize },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.stepMaterial);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.clear();
  }

  get texture(): THREE.Texture {
    return this.targetA.texture;
  }

  get texelSize(): number {
    return 1 / this.resolution;
  }

  addDrop(worldX: number, worldZ: number, radiusMeters: number, strengthMeters: number): void {
    this.ensureCentered(worldX, worldZ);
    const u = (worldX - this.center.x) / this.patchSize + 0.5;
    const v = (worldZ - this.center.y) / this.patchSize + 0.5;
    if (u <= 0.02 || u >= 0.98 || v <= 0.02 || v >= 0.98) return;
    this.dropMaterial.uniforms.uState!.value = this.targetA.texture;
    (this.dropMaterial.uniforms.uCenter!.value as THREE.Vector2).set(u, v);
    this.dropMaterial.uniforms.uRadius!.value = radiusMeters;
    this.dropMaterial.uniforms.uStrength!.value = strengthMeters;
    this.runPass(this.dropMaterial);
  }

  update(dt: number): void {
    if (!this.initialized) return;
    this.stepCarry += Math.min(dt, 0.05) * 60;
    const steps = Math.min(3, Math.floor(this.stepCarry));
    this.stepCarry -= steps;
    for (let i = 0; i < steps; i++) {
      this.stepMaterial.uniforms.uState!.value = this.targetA.texture;
      this.runPass(this.stepMaterial);
    }
  }

  private ensureCentered(worldX: number, worldZ: number): void {
    if (!this.initialized) {
      this.center.set(worldX, worldZ);
      this.initialized = true;
      return;
    }
    const dx = worldX - this.center.x;
    const dz = worldZ - this.center.y;
    if (Math.hypot(dx, dz) > this.patchSize * 0.34) {
      this.center.set(worldX, worldZ);
      this.clear();
      this.initialized = true;
    }
  }

  private runPass(material: THREE.ShaderMaterial): void {
    const previousTarget = this.renderer.getRenderTarget();
    this.quad.material = material;
    this.renderer.setRenderTarget(this.targetB);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(previousTarget);
    const swap = this.targetA;
    this.targetA = this.targetB;
    this.targetB = swap;
  }

  private clear(): void {
    const previousTarget = this.renderer.getRenderTarget();
    const previousColor = new THREE.Color();
    this.renderer.getClearColor(previousColor);
    const previousAlpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setRenderTarget(this.targetA);
    this.renderer.clear();
    this.renderer.setRenderTarget(this.targetB);
    this.renderer.clear();
    this.renderer.setRenderTarget(previousTarget);
    this.renderer.setClearColor(previousColor, previousAlpha);
  }
}
