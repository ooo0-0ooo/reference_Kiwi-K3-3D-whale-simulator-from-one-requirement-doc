/**
 * OceanView — 海洋渲染层。
 *
 * 水面 shader 的波分量直接来自 OceanSurface 实例（唯一真源）的 components，
 * 公式与 CPU 完全一致：h += A·sin((dirX·x+dirZ·z)·k + speed·k·t + phase)，k=2π/λ。
 * GPU 只按画质档裁剪分量数量（uniform uWaveCount），不写第二套高度函数。
 *
 * 水下以垂直空间为核心：上方透亮、下方深暗；颗粒只提供极少量近景视差。
 */

import * as THREE from 'three';
import type { OceanSurface } from '../ocean/OceanSurface.js';
import { LocalWaterDisturbance } from '../ocean/LocalWaterDisturbance.js';
import { floorHeight, rockSpecs } from '../ocean/Seafloor.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { GLOBAL_TIME, makeCausticsTexture } from '../render/WhaleTextures.js';
import { ReefEcosystemView } from './ReefEcosystemView.js';

/** 日光方向（高角度，柔金） */
export const SUN_DIR = new THREE.Vector3(0.42, 0.78, 0.3).normalize();

function makeStarSprite(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('星光 Canvas 2D 不可用');
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.12, 'rgba(255,255,255,0.95)');
  glow.addColorStop(0.38, 'rgba(255,255,255,0.26)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(32, 5); ctx.lineTo(32, 59);
  ctx.moveTo(5, 32); ctx.lineTo(59, 32);
  ctx.stroke();
  return new THREE.CanvasTexture(canvas);
}

const WATER_VERT = /* glsl */ `
uniform float uTime;
uniform vec4 uWaveA[4]; // dirX, dirZ, amplitude, k
uniform vec4 uWaveB[4]; // speed*k, phase, -, -
uniform int uWaveCount;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vWaveSlope;
#include <fog_pars_vertex>
void main() {
  vec3 p = position;
  float h = 0.0;
  float dhx = 0.0;
  float dhz = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uWaveCount) break;
    vec4 a = uWaveA[i];
    vec4 b = uWaveB[i];
    float arg = (a.x * p.x + a.y * p.z) * a.w + b.x * uTime + b.y;
    h += a.z * sin(arg);
    float d = a.z * a.w * cos(arg);
    dhx += d * a.x;
    dhz += d * a.y;
  }
  p.y += h;
  vNormalW = normalize(vec3(-dhx, 1.0, -dhz));
  vWaveSlope = length(vec2(dhx, dhz));
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorldPos = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const WATER_FRAG = /* glsl */ `
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uDeepColor;
uniform vec3 uScatterColor;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyZenith;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uWarmth;
uniform sampler2D uLocalWave;
uniform vec2 uLocalWaveCenter;
uniform float uLocalWaveSize;
uniform float uLocalWaveTexel;
uniform float uLocalWaveEnabled;
varying vec3 vWorldPos;
varying vec3 vNormalW;
varying float vWaveSlope;
#include <fog_pars_fragment>

vec3 skyColor(vec3 d) {
  float t = clamp(d.y, 0.0, 1.0);
  return mix(uSkyHorizon, uSkyZenith, pow(t, 0.7));
}

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 N = normalize(vNormalW);
  // 宽缓的法线扰动让高光连成流动水纹，不形成密集白色噪点。
  float rip = sin(vWorldPos.x * 0.42 + uTime * 0.48) * sin(vWorldPos.z * 0.37 - uTime * 0.36);
  float rip2 = sin(vWorldPos.x * 0.91 - uTime * 0.31) * sin(vWorldPos.z * 0.76 + uTime * 0.42);
  float localEnergy = 0.0;
  vec2 localGradient = vec2(0.0);
  vec2 localUv = (vWorldPos.xz - uLocalWaveCenter) / uLocalWaveSize + 0.5;
  float localInside = step(0.0, localUv.x) * step(localUv.x, 1.0) * step(0.0, localUv.y) * step(localUv.y, 1.0);
  if (uLocalWaveEnabled > 0.5 && localInside > 0.5) {
    vec2 tx = vec2(uLocalWaveTexel, 0.0);
    vec2 tz = vec2(0.0, uLocalWaveTexel);
    float localH = texture2D(uLocalWave, localUv).r;
    float localL = texture2D(uLocalWave, localUv - tx).r;
    float localR = texture2D(uLocalWave, localUv + tx).r;
    float localD = texture2D(uLocalWave, localUv - tz).r;
    float localU = texture2D(uLocalWave, localUv + tz).r;
    float cellMeters = uLocalWaveSize * uLocalWaveTexel;
    localGradient = vec2(localR - localL, localU - localD) / max(2.0 * cellMeters, 0.001);
    localEnergy = (abs(localR - localL) + abs(localU - localD)) * 4.2;
  }
  vec3 N2 = normalize(N + vec3(
    rip * 0.035 + rip2 * 0.014 - localGradient.x * 0.72,
    0.0,
    rip * 0.03 - rip2 * 0.012 - localGradient.y * 0.72
  ));
  vec3 col;
  if (gl_FrontFacing) {
    // 水上：菲涅耳 + 天空渐变反射 + 适度透射
    vec3 R = reflect(-V, N2);
    R.y = abs(R.y);
    float fres = pow(1.0 - max(dot(V, N2), 0.0), 3.0);
    fres = mix(0.05, 1.0, fres);
    vec3 refl = skyColor(R);
    vec3 body = mix(uDeepColor, uScatterColor, 0.30 + 0.35 * max(V.y, 0.0));
    col = mix(body, refl, fres);
    float spec = pow(max(dot(R, uSunDir), 0.0), 240.0);
    col += uSunColor * spec * 1.45 + vec3(0.035, 0.018, 0.002) * uWarmth;
    // 长浪浪脊形成连续亮带；按高度、坡度与传播方向共同筛选，不产生白色噪点。
    float rollingBand = 0.58 + 0.42 * sin(vWorldPos.x * 0.11 + vWorldPos.z * 0.045 - uTime * 0.72);
    float crest = smoothstep(0.24, 0.72, vWorldPos.y + vWaveSlope * 0.9);
    col += mix(vec3(0.035, 0.12, 0.13), vec3(0.19, 0.31, 0.28), rollingBand) * crest * 0.42;
    float localRipple = smoothstep(0.018, 0.16, localEnergy);
    col += vec3(0.06, 0.15, 0.14) * localRipple * (0.55 + rollingBand * 0.45);
  } else {
    // 水下看水面：实体 Snell 窗 + 深水反射。这里不使用透明度，避免透明
    // 双面网格在掠射角暴露三角形和规则网格线。
    float up = clamp(-V.y + rip * 0.035, 0.0, 1.0);
    float window = smoothstep(0.06, 0.88, up);
    vec3 through = mix(uScatterColor * 0.58, uSkyHorizon * 1.08, window);
    vec3 deepMirror = mix(uDeepColor * 0.7, uScatterColor * 0.48, smoothstep(0.0, 0.3, up));
    float sunGlow = pow(max(dot(-V, uSunDir), 0.0), 10.0);
    float broadGlow = pow(max(dot(-V, uSunDir), 0.0), 2.0);
    float surgeShadow = 0.94 + 0.06 * sin(vWorldPos.x * 0.16 - vWorldPos.z * 0.07 - uTime * 0.9);
    col = mix(deepMirror, through, window) * surgeShadow;
    col += uSunColor * (sunGlow * 0.42 + broadGlow * 0.08) * window;
    col += vec3(0.045, 0.025, 0.006) * uWarmth * (0.2 + up * 0.8);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <fog_fragment>
}
`;

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w; // 永远最远
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uHorizon;
uniform vec3 uZenith;
uniform vec3 uSunColor;
uniform float uCamY;
uniform float uWarmth;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float mediumBlend = 1.0 - smoothstep(-0.8, 0.8, uCamY);
  float depth = pow(clamp(-uCamY / 135.0, 0.0, 1.0), 0.62);
  float up = smoothstep(-0.72, 0.82, d.y);
  vec3 upper = mix(vec3(0.10, 0.46, 0.52), vec3(0.045, 0.14, 0.26), depth);
  vec3 lower = mix(vec3(0.014, 0.12, 0.18), vec3(0.018, 0.055, 0.13), depth);
  vec3 underCol = mix(lower, upper, pow(up, 0.72));
  underCol += vec3(0.032, 0.019, 0.004) * uWarmth * (0.25 + up * 0.75) * (1.0 - depth * 0.4);
  underCol += vec3(0.018, 0.075, 0.09) * pow(up, 2.2) * (1.0 - depth * 0.62);
  float underGlow = pow(max(dot(d, uSunDir), 0.0), 18.0) * (0.14 + (1.0 - depth) * 0.86);
  underCol += uSunColor * underGlow * 0.2;

  float t = clamp(d.y, 0.0, 1.0);
  vec3 aboveCol = mix(uHorizon, uZenith, pow(t, 0.65));
  // 日盘与柔金光晕
  float s = max(dot(d, uSunDir), 0.0);
  aboveCol += uSunColor * (pow(s, 600.0) * 3.0 + pow(s, 24.0) * 0.35);
  // 地平线下混向水色，避免穿帮
  aboveCol = mix(aboveCol, uHorizon * 0.75, smoothstep(0.0, -0.25, d.y));
  vec3 col = mix(aboveCol, underCol, mediumBlend);
  gl_FragColor = vec4(col, 1.0);
}
`;

const SHAFT_VERT = /* glsl */ `
uniform float uTime;
uniform float uPhase;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vUv = uv;
  vec3 p = position;
  // 光束离开水面后逐渐展开，并跟随波动做极轻微横向漂移。
  p.x *= mix(0.38, 1.0, uv.y);
  float surge = sin(p.y * 0.075 + uTime * 0.34 + uPhase) * 0.48;
  float roll = sin(uTime * 0.19 + uPhase * 1.7) * 0.34;
  p.x += (surge + roll) * uv.y;
  vWorldPos = (modelMatrix * vec4(p, 1.0)).xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const SHAFT_FRAG = /* glsl */ `
uniform float uTime;
uniform float uPhase;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  float lateral = pow(max(sin(vUv.x * 3.14159265), 0.0), 1.75);
  float topFade = smoothstep(0.0, 0.1, vUv.y);
  float deepFade = 1.0 - smoothstep(0.68, 1.0, vUv.y);
  float ribbons = 0.78 + 0.22 * sin(vUv.y * 27.0 - uTime * 0.32 + uPhase);
  float shimmer = 0.86 + 0.14 * sin(vUv.x * 15.0 + uTime * 0.21 + uPhase * 1.7);
  float facing = abs(dot(normalize(cameraPosition - vWorldPos), normalize(vWorldNormal)));
  float viewFade = smoothstep(0.06, 0.34, facing);
  float alpha = lateral * topFade * deepFade * ribbons * shimmer * viewFade * uOpacity;
  gl_FragColor = vec4(vec3(0.78, 0.96, 0.88), alpha);
}
`;

export interface OceanViewOptions {
  waveComponents: number;
  lightShafts: boolean;
  particleCount: number;
}

export class OceanView {
  private readonly scene: THREE.Scene;
  private readonly water: THREE.Mesh;
  private readonly waterUniforms: Record<string, THREE.IUniform>;
  private readonly sky: THREE.Mesh;
  private readonly skyStars: THREE.Points;
  private readonly skyStarMaterial: THREE.PointsMaterial;
  private readonly skyUniforms: Record<string, THREE.IUniform>;
  private readonly shafts: THREE.Group;
  private shaftStrength: number;
  private readonly motes: THREE.LineSegments;
  private readonly moteAnchors: Float32Array;
  private readonly motePositions: Float32Array;
  private readonly moteLengths: Float32Array;
  private readonly moteMaterial: THREE.LineBasicMaterial;
  private readonly moteCount: number;
  private readonly distantWhales: DistantWhale[] = [];
  private readonly replyWhale: DistantWhale;
  private readonly timeUniform: THREE.IUniform<number> = { value: 0 };
  private readonly seabed: THREE.Mesh;
  private readonly rocks = new THREE.Group();
  readonly reef: ReefEcosystemView;
  private readonly shaftForward = new THREE.Vector3();
  private readonly localDisturbance: LocalWaterDisturbance;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, ocean: OceanSurface, seed: number, opts: OceanViewOptions) {
    this.scene = scene;
    this.shaftStrength = opts.lightShafts ? 1 : 0.35;
    const rng = new SeededRandom(seed * 101 + 7);
    this.localDisturbance = new LocalWaterDisturbance(renderer, opts.particleCount >= 140 ? 160 : 128, 112);

    // ---------- 水面（CPU 真源分量 → uniform） ----------
    const waveA: THREE.Vector4[] = [];
    const waveB: THREE.Vector4[] = [];
    for (let i = 0; i < 4; i++) {
      const c = ocean.components[Math.min(i, ocean.components.length - 1)]!;
      const k = (Math.PI * 2) / c.wavelength;
      waveA.push(new THREE.Vector4(c.dirX, c.dirZ, c.amplitude, k));
      waveB.push(new THREE.Vector4(c.speed * k, c.phase, 0, 0));
    }
    this.waterUniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]) as Record<string, THREE.IUniform>;
    Object.assign(this.waterUniforms, {
      uTime: this.timeUniform as THREE.IUniform,
      uWaveA: { value: waveA },
      uWaveB: { value: waveB },
      uWaveCount: { value: opts.waveComponents },
      uLocalWave: { value: this.localDisturbance.texture },
      uLocalWaveCenter: { value: this.localDisturbance.center },
      uLocalWaveSize: { value: this.localDisturbance.patchSize },
      uLocalWaveTexel: { value: this.localDisturbance.texelSize },
      uLocalWaveEnabled: { value: 0 },
      uCamPos: { value: new THREE.Vector3() },
      uSunDir: { value: SUN_DIR },
      uDeepColor: { value: new THREE.Color(0x0b4a5e) },
      uScatterColor: { value: new THREE.Color(0x2b93a6) },
      uSkyHorizon: { value: new THREE.Color(0xcfe9e2) },
      uSkyZenith: { value: new THREE.Color(0x5fb6d9) },
      uSunColor: { value: new THREE.Color(0xffe6b8) },
      uWarmth: { value: 0 },
    });
    // 220 段仍能覆盖 11m 最短逻辑波长；细节来自片元法线，不必每帧变换 9 万顶点。
    const waterGeo = new THREE.PlaneGeometry(1000, 1000, 220, 220);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: this.waterUniforms,
      side: THREE.DoubleSide,
      fog: true,
      transparent: false,
      depthWrite: true,
    });
    this.water = new THREE.Mesh(waterGeo, waterMat);
    this.water.frustumCulled = false;
    scene.add(this.water);

    // ---------- 天空穹顶 ----------
    this.skyUniforms = {
      uSunDir: { value: SUN_DIR },
      uHorizon: { value: new THREE.Color(0xd8ecdf) },
      uZenith: { value: new THREE.Color(0x63bce0) },
      uSunColor: { value: new THREE.Color(0xffe6b8) },
      uCamY: { value: -18 },
      uWarmth: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 24, 16), skyMat);
    this.sky.frustumCulled = false;
    scene.add(this.sky);

    // ---------- 水面天空星群：柔和彩色，只在水面以上可见 ----------
    const starCount = 220;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    const starPalette = [0xfff2c2, 0xc8ecff, 0xffcfe2, 0xd9d0ff, 0xffffff];
    const starColor = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const azimuth = rng.range(0, Math.PI * 2);
      const elevation = rng.range(0.03, 0.92);
      const radius = rng.range(760, 1080);
      const horizontal = Math.cos(elevation) * radius;
      starPositions[i * 3] = Math.cos(azimuth) * horizontal;
      starPositions[i * 3 + 1] = Math.sin(elevation) * radius;
      starPositions[i * 3 + 2] = Math.sin(azimuth) * horizontal;
      starColor.setHex(starPalette[i % starPalette.length]!).offsetHSL(rng.range(-0.018, 0.018), 0, rng.range(-0.06, 0.06));
      starColors[i * 3] = starColor.r;
      starColors[i * 3 + 1] = starColor.g;
      starColors[i * 3 + 2] = starColor.b;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    this.skyStarMaterial = new THREE.PointsMaterial({
      map: makeStarSprite(),
      size: 8.5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.76,
      vertexColors: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
    });
    this.skyStars = new THREE.Points(starGeometry, this.skyStarMaterial);
    this.skyStars.frustumCulled = false;
    this.skyStars.renderOrder = -1;
    scene.add(this.skyStars);

    // ---------- 海床（floorHeight 真源 + 浅水焦散） ----------
    const bedGeo = new THREE.PlaneGeometry(1100, 1100, 110, 110);
    bedGeo.rotateX(-Math.PI / 2);
    const bp = bedGeo.attributes.position!;
    const bedColors = new Float32Array(bp.count * 3);
    const bedColor = new THREE.Color();
    const deepBedColor = new THREE.Color(0x071b24);
    const shelfBedColor = new THREE.Color(0x29463e);
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i);
      const z = bp.getZ(i);
      const y = floorHeight(x, z);
      bp.setY(i, y);
      const shelf = THREE.MathUtils.smoothstep(y, -150, -38);
      const broadVariation = Math.sin(x * 0.021 + 0.7) * Math.cos(z * 0.018 - 1.1) * 0.5 + 0.5;
      bedColor.copy(deepBedColor).lerp(shelfBedColor, shelf * (0.62 + broadVariation * 0.26));
      bedColor.offsetHSL((broadVariation - 0.5) * 0.035, 0, (broadVariation - 0.5) * 0.055);
      bedColors[i * 3] = bedColor.r;
      bedColors[i * 3 + 1] = bedColor.g;
      bedColors[i * 3 + 2] = bedColor.b;
    }
    bedGeo.setAttribute('color', new THREE.BufferAttribute(bedColors, 3));
    bedGeo.computeVertexNormals();
    const bedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.99, metalness: 0 });
    const causticsTex = makeCausticsTexture();
    const timeU = this.timeUniform;
    bedMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCaustics = { value: causticsTex };
      shader.uniforms.uTime = timeU as THREE.IUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBedWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvBedWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBedWorldPos;\nuniform sampler2D uCaustics;\nuniform float uTime;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          {
            vec2 cuv = vBedWorldPos.xz * 0.05;
            float c1 = texture2D(uCaustics, cuv + vec2(uTime * 0.013, uTime * 0.017)).r;
            float c2 = texture2D(uCaustics, cuv * 1.7 - vec2(uTime * 0.011, uTime * 0.019)).r;
            float caustic = c1 * c2 * 2.6;
            float depthFade = smoothstep(-36.0, -11.0, vBedWorldPos.y);
            totalEmissiveRadiance += vec3(0.72, 0.95, 0.88) * caustic * depthFade * 0.6;
            float bedVariation = sin(vBedWorldPos.x * 0.027 + 0.8) * sin(vBedWorldPos.z * 0.021 - 1.2) * 0.5 + 0.5;
            totalEmissiveRadiance += mix(vec3(0.004, 0.014, 0.017), vec3(0.012, 0.038, 0.042), bedVariation);
          }`,
        );
    };
    this.seabed = new THREE.Mesh(bedGeo, bedMat);
    this.seabed.receiveShadow = true;
    scene.add(this.seabed);

    // ---------- 岩石（落位与 Rapier 碰撞体共用 Seafloor.rockSpecs） ----------
    for (const [ri, spec] of rockSpecs().entries()) {
      const rockGeo = new THREE.IcosahedronGeometry(spec.r, 1);
      const rp = rockGeo.attributes.position!;
      const rrng = new SeededRandom(seed * 31 + ri * 17 + 5);
      for (let i = 0; i < rp.count; i++) {
        const f = 0.75 + rrng.next() * 0.5;
        rp.setXYZ(i, rp.getX(i) * f, rp.getY(i) * f * 0.8, rp.getZ(i) * f);
      }
      rockGeo.computeVertexNormals();
      const rock = new THREE.Mesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0x12313a, roughness: 0.97 }));
      rock.position.set(spec.x, floorHeight(spec.x, spec.z) + spec.r * 0.25, spec.z);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.rocks.add(rock);
    }
    scene.add(this.rocks);
    this.reef = new ReefEcosystemView(scene, seed);

    // ---------- 丁达尔体积光束（交叉柔边平面，浅水下行阳光） ----------
    this.shafts = new THREE.Group();
    const downSun = SUN_DIR.clone().negate();
    const beamRotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), downSun);
    const heroShafts = [
      { side: -10, ahead: 12, width: 15 },
      { side: 5, ahead: 19, width: 18 },
      { side: 15, ahead: 29, width: 13 },
    ];
    for (let i = 0; i < 9; i++) {
      const hero = heroShafts[i];
      const length = hero ? rng.range(52, 62) : rng.range(40, 58);
      const width = hero?.width ?? rng.range(7.5, 13.5);
      const phase = rng.range(0, Math.PI * 2);
      const geo = new THREE.PlaneGeometry(width, length, 1, 12);
      const mat = new THREE.ShaderMaterial({
        vertexShader: SHAFT_VERT,
        fragmentShader: SHAFT_FRAG,
        uniforms: {
          uTime: this.timeUniform,
          uPhase: { value: phase },
          uOpacity: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const beam = new THREE.Group();
      const planeA = new THREE.Mesh(geo, mat);
      const planeB = new THREE.Mesh(geo, mat);
      planeB.rotation.y = Math.PI / 2;
      // 水面也是透明材质；明确后绘制才能让水下体积光参与最终合成。
      planeA.renderOrder = 3;
      planeB.renderOrder = 3;
      beam.add(planeA, planeB);
      beam.quaternion.copy(beamRotation);
      if (hero) {
        beam.userData.heroSide = hero.side;
        beam.userData.heroAhead = hero.ahead;
      } else {
        const a = rng.range(0, Math.PI * 2);
        const d = rng.range(28, 78);
        beam.userData.offsetX = Math.cos(a) * d;
        beam.userData.offsetZ = Math.sin(a) * d;
      }
      beam.userData.length = length;
      beam.userData.phase = phase;
      this.shafts.add(beam);
    }
    scene.add(this.shafts);

    // ---------- 近景水流轨迹 ----------
    this.moteCount = opts.particleCount;
    this.moteAnchors = new Float32Array(this.moteCount * 3);
    this.motePositions = new Float32Array(this.moteCount * 6);
    this.moteLengths = new Float32Array(this.moteCount);
    const CUBE = 55;
    for (let i = 0; i < this.moteCount; i++) {
      this.moteAnchors[i * 3] = rng.range(-CUBE / 2, CUBE / 2);
      this.moteAnchors[i * 3 + 1] = rng.range(-CUBE / 2, CUBE / 2);
      this.moteAnchors[i * 3 + 2] = rng.range(-CUBE / 2, CUBE / 2);
      this.moteLengths[i] = rng.range(0.45, 1.2);
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(this.motePositions, 3));
    this.moteMaterial = new THREE.LineBasicMaterial({
      transparent: true,
      opacity: 0.08,
      color: 0x9bcbd2,
      depthWrite: false,
    });
    this.motes = new THREE.LineSegments(moteGeo, this.moteMaterial);
    this.motes.frustumCulled = false;
    scene.add(this.motes);

    // ---------- 远景鲸影剪影（雾中三层尺度的远景层；轨道半径须在雾可见距离内） ----------
    for (let i = 0; i < 3; i++) {
      const w = new DistantWhale(0.5 + i * 0.12);
      w.setColor([0x376875, 0x6d5879, 0x456b5c][i]!);
      const dist = rng.range(85, 150);
      const ang = rng.range(0, Math.PI * 2);
      w.group.position.set(Math.sin(ang) * dist, rng.range(-22, -10), Math.cos(ang) * dist);
      w.orbitRadius = dist;
      w.orbitAngle = Math.atan2(w.group.position.x, w.group.position.z);
      w.orbitSpeed = rng.range(0.006, 0.016) * (i % 2 === 0 ? 1 : -1);
      w.baseY = w.group.position.y;
      this.scene.add(w.group);
      this.distantWhales.push(w);
    }
    // 回应鲸：初始更远更淡，「先听见后看见」由它呈现
    this.replyWhale = this.distantWhales[0]!;
    this.replyWhale.group.scale.setScalar(1.15);
    this.replyWhale.setColor(0x527887);
    this.replyWhale.setOpacity(0.22);
    this.replyWhale.group.position.set(230, -18, 160);
  }

  /** 回应鲸：调度后先移到对应方位（不可见），被听见数秒后再浮现 */
  placeReplyWhale(azimuthDeg: number, distanceMeters: number, playerX: number, playerZ: number): void {
    const a = (azimuthDeg * Math.PI) / 180;
    // 视觉距离做可读性压缩；音频仍保留原始 300–500m 距离与传播延迟。
    const d = Math.min(distanceMeters, 70);
    this.replyWhale.group.position.set(playerX + Math.sin(a) * d, -17, playerZ + Math.cos(a) * d);
    this.replyWhale.group.rotation.y = a;
    this.replyWhale.baseY = -17;
    this.replyWhale.stationed = true;
    this.replyWhale.setOpacity(0.12);
    this.replyWhale.revealed = false;
  }

  revealReplyWhale(): void {
    this.replyWhale.revealed = true;
    this.replyWhale.revealT = 0;
  }

  setWaveComponents(n: number): void {
    (this.waterUniforms.uWaveCount as THREE.IUniform<number>).value = n;
  }

  setConnectionWarmth(value: number): void {
    const warmth = THREE.MathUtils.clamp(value, 0, 1);
    (this.waterUniforms.uWarmth as THREE.IUniform<number>).value = warmth;
    (this.skyUniforms.uWarmth as THREE.IUniform<number>).value = warmth;
  }

  addSurfaceDisturbance(x: number, z: number, radius: number, strength: number): void {
    this.localDisturbance.addDrop(x, z, radius, strength);
    (this.waterUniforms.uLocalWave as THREE.IUniform<THREE.Texture>).value = this.localDisturbance.texture;
    (this.waterUniforms.uLocalWaveEnabled as THREE.IUniform<number>).value = 1;
  }

  get localWavesActive(): boolean {
    return (this.waterUniforms.uLocalWaveEnabled as THREE.IUniform<number>).value > 0.5;
  }

  setShaftsVisible(v: boolean): void {
    this.shaftStrength = v ? 1 : 0.35;
  }

  private static readonly CUBE = 55;

  update(
    dt: number,
    time: number,
    camera: THREE.PerspectiveCamera,
    _cameraUnderwater: boolean,
    swimVx: number,
    swimVy: number,
    swimVz: number,
  ): void {
    const camPos = camera.position;
    this.localDisturbance.update(dt);
    (this.waterUniforms.uLocalWave as THREE.IUniform<THREE.Texture>).value = this.localDisturbance.texture;
    this.timeUniform.value = time;
    GLOBAL_TIME.value = time;
    (this.waterUniforms.uCamPos as THREE.IUniform<THREE.Vector3>).value.copy(camPos);
    this.sky.position.copy(camPos);
    this.skyStars.position.copy(camPos);
    this.skyStars.rotation.y = time * 0.0025;
    const underwaterBlend = 1 - THREE.MathUtils.smoothstep(camPos.y, -0.8, 1.2);
    this.skyStarMaterial.opacity = (0.7 + Math.sin(time * 0.32) * 0.1) * (1 - underwaterBlend);
    (this.skyUniforms.uCamY as THREE.IUniform<number>).value = camPos.y;

    // 水上或深渊隐藏；浅水光束随深度与波动柔和衰减。
    const depth = Math.max(0, -camPos.y);
    const shaftDepthFade = 1 - THREE.MathUtils.smoothstep(depth, 18, 48);
    this.shafts.position.set(camPos.x, 0, camPos.z);
    camera.getWorldDirection(this.shaftForward);
    this.shaftForward.y = 0;
    if (this.shaftForward.lengthSq() < 1e-4) this.shaftForward.set(0, 0, 1);
    this.shaftForward.normalize();
    for (const child of this.shafts.children) {
      const beam = child as THREE.Group;
      const length = beam.userData.length as number;
      const phase = beam.userData.phase as number;
      const heroAhead = beam.userData.heroAhead as number | undefined;
      const heroSide = beam.userData.heroSide as number | undefined;
      let anchorX: number;
      let anchorZ: number;
      if (heroAhead !== undefined && heroSide !== undefined) {
        // 先指定光束在相机深度处穿过的位置，再反推它与水面的交点。
        // 这样主光会稳定进入构图，而不会随下潜深度滑出视野。
        anchorX =
          this.shaftForward.x * heroAhead +
          this.shaftForward.z * heroSide +
          SUN_DIR.x * depth / SUN_DIR.y;
        anchorZ =
          this.shaftForward.z * heroAhead -
          this.shaftForward.x * heroSide +
          SUN_DIR.z * depth / SUN_DIR.y;
      } else {
        anchorX = beam.userData.offsetX as number;
        anchorZ = beam.userData.offsetZ as number;
      }
      beam.position.set(
        anchorX - SUN_DIR.x * length * 0.5,
        1 - SUN_DIR.y * length * 0.5,
        anchorZ - SUN_DIR.z * length * 0.5,
      );
      const plane = beam.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      (plane.material.uniforms.uOpacity as THREE.IUniform<number>).value =
        this.shaftStrength * underwaterBlend * shaftDepthFade * (heroAhead !== undefined ? 0.54 : 0.24) *
        (0.9 + 0.1 * Math.sin(time * 0.36 + phase));
    }

    // 海床、岩石与珊瑚始终参与渲染；远景只由深度雾和真实遮挡自然消失。
    this.reef.update(time);

    // 流线环绕相机包裹；低速时呈现缓慢洋流，高速时沿游动方向拉长。
    const swimSpeed = Math.hypot(swimVx, swimVy, swimVz);
    const speedT = THREE.MathUtils.clamp((swimSpeed - 0.25) / 4.5, 0, 1);
    const C = OceanView.CUBE;
    const anchors = this.moteAnchors;
    const p = this.motePositions;
    const invSpeed = swimSpeed > 1e-4 ? 1 / swimSpeed : 0;
    const currentX = Math.cos(time * 0.075) * 0.42;
    const currentY = 0.08 + Math.sin(time * 0.11) * 0.035;
    const currentZ = Math.sin(time * 0.061) * 0.42;
    const dirX = THREE.MathUtils.lerp(currentX, swimVx * invSpeed, speedT);
    const dirY = THREE.MathUtils.lerp(currentY, swimVy * invSpeed, speedT);
    const dirZ = THREE.MathUtils.lerp(currentZ, swimVz * invSpeed, speedT);
    const dirLen = Math.hypot(dirX, dirY, dirZ) || 1;
    const flowX = dirX / dirLen;
    const flowY = dirY / dirLen;
    const flowZ = dirZ / dirLen;
    const baseLength = 0.34 + speedT * 2.25;
    this.moteMaterial.opacity = (0.032 + speedT * 0.19) * underwaterBlend;
    for (let i = 0; i < this.moteCount; i++) {
      const ai = i * 3;
      const pi = i * 6;
      anchors[ai]! += (currentX + Math.sin(time * 0.11 + i) * 0.12) * dt - swimVx * dt * 0.08;
      anchors[ai + 1]! += currentY * dt - swimVy * dt * 0.08;
      anchors[ai + 2]! += (currentZ + Math.cos(time * 0.09 + i * 1.3) * 0.12) * dt - swimVz * dt * 0.08;
      anchors[ai] = camPos.x + ((((anchors[ai]! - camPos.x) % C) + C * 1.5) % C) - C / 2;
      anchors[ai + 1] = camPos.y + ((((anchors[ai + 1]! - camPos.y) % C) + C * 1.5) % C) - C / 2;
      anchors[ai + 2] = camPos.z + ((((anchors[ai + 2]! - camPos.z) % C) + C * 1.5) % C) - C / 2;
      const length = baseLength * this.moteLengths[i]!;
      p[pi] = anchors[ai]!;
      p[pi + 1] = anchors[ai + 1]!;
      p[pi + 2] = anchors[ai + 2]!;
      p[pi + 3] = anchors[ai]! - flowX * length;
      p[pi + 4] = anchors[ai + 1]! - flowY * length;
      p[pi + 5] = anchors[ai + 2]! - flowZ * length;
    }
    (this.motes.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // 远景鲸影缓慢巡游
    for (const w of this.distantWhales) w.update(dt, time);
  }
}

/** 远景鲸影：低模剪影，不参与模拟 */
class DistantWhale {
  readonly group = new THREE.Group();
  orbitRadius = 200;
  orbitAngle = 0;
  orbitSpeed = 0.01;
  baseY = -16;
  revealed = false;
  revealT = 0;
  /** true 时停留在指定方位（回应鲸），不再绕场巡游 */
  stationed = false;
  private readonly mats: THREE.MeshLambertMaterial[] = [];

  constructor(scaleF: number) {
    const mat = new THREE.MeshLambertMaterial({ color: 0x22404f, transparent: true, opacity: 0.5 });
    this.mats.push(mat);
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), mat);
    body.scale.set(4.8, 1.22, 1.38);
    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), mat);
    head.position.set(4.0, -0.04, 0);
    head.scale.set(1.75, 1.02, 1.2);

    const tailstock = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.62, 2.7, 8), mat);
    tailstock.rotation.z = Math.PI / 2;
    tailstock.position.set(-5.0, 0, 0);
    const flukeL = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.13, 1.8), mat);
    flukeL.position.set(-6.15, 0, 0.82);
    flukeL.rotation.y = -0.22;
    const flukeR = flukeL.clone();
    flukeR.position.z = -0.82;
    flukeR.rotation.y = 0.22;

    const pectoralL = new THREE.Mesh(new THREE.ConeGeometry(0.42, 4.2, 7), mat);
    pectoralL.position.set(1.1, -0.58, 2.0);
    pectoralL.rotation.x = -Math.PI / 2;
    pectoralL.rotation.z = 0.18;
    pectoralL.scale.set(0.75, 1, 0.45);
    const pectoralR = pectoralL.clone();
    pectoralR.position.z = -2.0;
    pectoralR.rotation.x = Math.PI / 2;
    pectoralR.rotation.z = -0.18;

    const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.9, 5), mat);
    dorsal.position.set(-1.8, 1.05, 0);
    dorsal.rotation.z = -0.14;
    this.group.add(body, head, tailstock, flukeL, flukeR, pectoralL, pectoralR, dorsal);
    this.group.scale.setScalar(scaleF);
  }

  setOpacity(o: number): void {
    for (const m of this.mats) m.opacity = o;
  }

  setColor(color: number): void {
    for (const m of this.mats) m.color.setHex(color);
  }

  update(dt: number, time: number): void {
    if (this.revealed) {
      this.revealT += dt;
      const o = Math.min(0.8, 0.12 + this.revealT * 0.12);
      this.setOpacity(o);
      // 缓慢靠近一些，让剪影可辨
      this.baseY += (-13 - this.baseY) * Math.min(1, dt * 0.05);
    }
    const g = this.group;
    if (this.stationed) {
      // 回应鲸：驻守方位，轻微起伏与缓慢平移
      g.position.y = this.baseY + Math.sin(time * 0.12) * 1.2;
      g.position.x += Math.sin(time * 0.05) * dt * 0.4;
      g.position.z += Math.cos(time * 0.04) * dt * 0.4;
      return;
    }
    this.orbitAngle += this.orbitSpeed * dt;
    const x = Math.sin(this.orbitAngle) * this.orbitRadius;
    const z = Math.cos(this.orbitAngle) * this.orbitRadius;
    const y = this.baseY + Math.sin(time * 0.1 + this.orbitAngle * 3) * 1.5;
    // 朝向运动切线
    g.rotation.y = Math.atan2(Math.cos(this.orbitAngle), -Math.sin(this.orbitAngle)) + (this.orbitSpeed > 0 ? 0 : Math.PI);
    g.position.set(x, y, z);
  }
}
