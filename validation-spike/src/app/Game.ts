/**
 * Game — 组装层：固定时间步模拟 + 渲染 + 音频 + 输入 + AI + 调试接口。
 *
 * 分层（architecture.md §3）：
 *   InputMapper → WhaleMotor（FixedStep 1/60）→ 插值姿态 → WhaleRig / WhaleCameraRig
 *   OceanSurface 为水面唯一真源；Rapier 负责海床 heightfield 与岩石碰撞；
 *   渲染/音频只消费模拟状态，不反向修改。
 */

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

import { FixedStep } from '../core/FixedStep.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { OceanSurface } from '../ocean/OceanSurface.js';
import { floorHeight, rockSpecs, WORLD_RADIUS } from '../ocean/Seafloor.js';
import { WhaleMotor, NEUTRAL_INPUT, type WhaleInput, type MotorEnvironment, type SwimState } from '../whale/WhaleMotor.js';
import { BreathSystem } from '../whale/BreathSystem.js';
import { BubbleNet } from '../fish/BubbleNet.js';
import { FishSchool, defaultFishSchoolParams } from '../fish/FishSchool.js';
import { WhaleRig } from '../render/WhaleRig.js';
import { OceanView, SUN_DIR } from '../render/OceanView.js';
import { FishView } from '../render/FishView.js';
import { BubbleView } from '../render/BubbleView.js';
import { ParticleSystem } from '../render/ParticleSystem.js';
import { SurfaceLifeView } from '../render/SurfaceLifeView.js';
import { WhaleCameraRig } from '../camera/WhaleCameraRig.js';
import { InputMapper } from '../input/InputMapper.js';
import { AudioSystem, GAME_SOUND_SPEED } from '../audio/AudioSystem.js';
import { AIWhale } from '../ai/AIWhale.js';
import { parseGameConfig, qualitySpec, QUALITY_ORDER, type GameConfig, type QualityTier } from './GameConfig.js';

/** 调试事件（E2E 断言用），t 为 simTime */
export interface SimEvent {
  t: number;
  type: string;
  holes?: ReadonlyArray<{ x: number; y: number; z: number }>;
  [key: string]: unknown;
}

interface PoseSnapshot {
  x: number; y: number; z: number;
  yaw: number; pitch: number; roll: number;
}

function snap(m: WhaleMotor): PoseSnapshot {
  return { x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, roll: m.roll };
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  const TWO_PI = Math.PI * 2;
  while (d > Math.PI) d -= TWO_PI;
  while (d < -Math.PI) d += TWO_PI;
  return a + d * t;
}

function lerpPose(a: PoseSnapshot, b: PoseSnapshot, t: number, out: PoseSnapshot): void {
  out.x = a.x + (b.x - a.x) * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.yaw = lerpAngle(a.yaw, b.yaw, t);
  out.pitch = lerpAngle(a.pitch, b.pitch, t);
  out.roll = lerpAngle(a.roll, b.roll, t);
}

/** 鲸尾骨骼遥测（E2E：背腹摆幅 12–25°，左右摆动为微小扰动） */
class RigTelemetry {
  tailPitchAmplitudeDeg = 0;
  tailYawAmplitudeDeg = 0;
  private readonly pitchSamples: number[] = [];
  private readonly yawSamples: number[] = [];

  sample(rig: WhaleRig): void {
    const bones = rig.bones;
    const find = (name: string): THREE.Bone => bones.find((b) => b.name === name)!;
    // 尾鳍背腹角 = 后段骨骼局部 Z 旋转之和（绕 Z = 背腹，见 WhaleRig）
    const pitch = find('spine_05').rotation.z + find('tailstock').rotation.z + find('fluke_l').rotation.z;
    const yaw = find('spine_05').rotation.y + find('tailstock').rotation.y + find('fluke_l').rotation.y;
    this.pitchSamples.push(pitch);
    this.yawSamples.push(yaw);
    if (this.pitchSamples.length > 240) {
      this.pitchSamples.shift();
      this.yawSamples.shift();
    }
    this.tailPitchAmplitudeDeg = (this.amp(this.pitchSamples) * 180) / Math.PI;
    this.tailYawAmplitudeDeg = (this.amp(this.yawSamples) * 180) / Math.PI;
  }

  private amp(s: number[]): number {
    if (s.length < 10) return 0;
    let lo = Infinity, hi = -Infinity;
    for (const v of s) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    return (hi - lo) / 2;
  }
}

/** 性能指标：每秒一个 FPS 样本；E2E 性能断言读取中位数与 1% low */
export class Metrics {
  fps = 0;
  private readonly arr: number[] = [];

  pushSample(fps: number): void {
    this.fps = fps;
    this.arr.push(fps);
    if (this.arr.length > 600) this.arr.shift();
  }

  reset(): void {
    this.arr.length = 0;
    this.fps = 0;
  }

  medianFps(): number {
    if (this.arr.length === 0) return 0;
    const s = [...this.arr].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
  }

  /** 1% low：最慢 1% 秒样本的均值（不足 100 个样本时取最慢 1 个） */
  p1LowFps(): number {
    if (this.arr.length === 0) return 0;
    const s = [...this.arr].sort((a, b) => a - b);
    const n = Math.max(1, Math.floor(s.length * 0.01));
    let sum = 0;
    for (let i = 0; i < n; i++) sum += s[i]!;
    return sum / n;
  }

  samples(): readonly number[] {
    return this.arr;
  }
}

export class Game {
  readonly config: GameConfig;
  quality: QualityTier;

  private readonly canvas: HTMLCanvasElement;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private cameraRig!: WhaleCameraRig;
  private ocean!: OceanSurface;
  private oceanView!: OceanView;
  private player!: WhaleMotor;
  private playerRig!: WhaleRig;
  private breath!: BreathSystem;
  private bubbleNet!: BubbleNet;
  private fish!: FishSchool;
  private fishView!: FishView;
  private bubbleView!: BubbleView;
  private particles!: ParticleSystem;
  private surfaceLife!: SurfaceLifeView;
  private input!: InputMapper;
  readonly audio = new AudioSystem();
  private aiWhales: AIWhale[] = [];
  private aiRigs: WhaleRig[] = [];

  private rng!: SeededRandom;
  private env!: MotorEnvironment;
  private fixed!: FixedStep;
  private running = false;
  private paused = false;
  private rafId = 0;
  private lastFrameT = 0;
  private fishAcc = 0;
  private fishImpactSeen = 0;
  private fishImpactCooldown = 0;
  private surfaceImpactSeen = 0;
  private visualPlayerRoll = 0;

  /** 模拟内时间（= 玩家 motor.time，水面采样时间基准） */
  get simTime(): number {
    return this.player?.time ?? 0;
  }

  /** 玩家突进条件：气泡网活跃 + 圈住足够鱼 + 玩家位于网附近下方（带 4s 粘滞，不逐帧抖动） */
  private canLungeLatchUntil = -Infinity;

  get canLunge(): boolean {
    if (!this.bubbleNet || !this.fish) return false;
    const net = this.fish.debugMetrics(this.bubbleNet);
    const dx = this.player.x - net.center.x;
    const dz = this.player.z - net.center.z;
    const hd = Math.hypot(dx, dz);
    const raw = net.active && net.enclosedFishCount >= 12 && hd < net.radius + 18 && this.player.y < net.center.y + 6;
    if (raw) this.canLungeLatchUntil = this.simTime + 4;
    return raw || this.simTime < this.canLungeLatchUntil;
  }

  // —— 调试接口状态 ——
  readonly events: SimEvent[] = [];
  readonly rigTelemetry = new RigTelemetry();
  readonly metrics = new Metrics();
  private fpsFrames = 0;
  private fpsAccumT = 0;
  private lowFpsSeconds = 0;
  private reply: {
    azimuthDeg: number;
    distanceMeters: number;
    dueAt: number;
    visibleAt: number;
    audibleFired: boolean;
    kind: 'social' | 'theme';
  } | null = null;
  private connectionWarmth = 0;
  private connectionWarmthTarget = 0;
  private playerBubbleAt = -Infinity;
  private bubbleEmitCooldown = 0;
  private wakeBubbleCooldown = 0;
  private surfaceWakeCooldown = 0;
  private playerInput: WhaleInput = { ...NEUTRAL_INPUT };
  private hintTimer = 0;
  private hintStage = 2;
  private cameraHintUntil = 0;

  get connectionLevel(): number {
    return this.connectionWarmth;
  }

  // 插值快照
  private prevPoses: PoseSnapshot[] = [];
  private curPoses: PoseSnapshot[] = [];

  // Rapier（诚实集成：海床 heightfield + 岩石碰撞；motor 仍负责浮力/推进）
  private rapierWorld: RAPIER.World | null = null;
  private whaleBody: RAPIER.RigidBody | null = null;
  private whaleCollider: RAPIER.Collider | null = null;
  private rockColliders: RAPIER.Collider[] = [];

  // 复用临时对象
  private readonly tmpV3 = new THREE.Vector3();
  private sun!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private rim!: THREE.DirectionalLight;

  constructor(canvas: HTMLCanvasElement, search: string) {
    this.canvas = canvas;
    this.config = parseGameConfig(search);
    this.quality = this.config.quality;
    this.fixed = new FixedStep(1 / 60, this.config.maxSubSteps);
  }

  logEvent(type: string, extra?: Record<string, unknown>): void {
    this.events.push({ t: this.simTime, type, ...extra });
    if (this.events.length > 600) this.events.shift();
  }

  async init(): Promise<void> {
    const cfg = this.config;
    const spec = qualitySpec(this.quality);
    this.rng = new SeededRandom(cfg.seed);

    // ---------- 渲染器 ----------
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(spec.dpr, window.devicePixelRatio || 1));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = spec.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x2e7d8c, 0.012);

    // ---------- 光照（暖水繁殖海域：柔金高角度日光 + 深水轮廓光） ----------
    const sun = new THREE.DirectionalLight(0xffe8c2, 2.5);
    sun.position.copy(SUN_DIR).multiplyScalar(180);
    sun.castShadow = spec.shadows;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 420;
    const sbs = 42;
    sun.shadow.camera.left = -sbs;
    sun.shadow.camera.right = sbs;
    sun.shadow.camera.top = sbs;
    sun.shadow.camera.bottom = -sbs;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight(0xd8f4f2, 0x245568, 1.12);
    this.hemi = hemi;
    this.scene.add(hemi);
    // 深水轮廓光（visual-audio §5：深海不用纯黑，鲸体保留一侧轮廓）
    const rim = new THREE.DirectionalLight(0x6fc4dd, 0.85);
    this.rim = rim;
    rim.position.set(-90, -30, -60);
    this.scene.add(rim);

    // ---------- 共享真源 ----------
    // CPU/GPU 始终同 3 分量（D-01 单一真源：画质降档不再裁波分量，
    // 第 4 分量 5.5m 波长在网格上锯齿明显，所有档统一 3 分量）
    this.ocean = new OceanSurface(3);
    this.env = {
      waterHeight: (x, z, t) => this.ocean.sampleHeight(x, z, t),
      floorHeight,
    };
    this.oceanView = new OceanView(this.scene, this.renderer, this.ocean, cfg.seed, {
      waveComponents: spec.waveComponents,
      lightShafts: spec.lightShafts,
      particleCount: spec.particleCount,
    });

    // ---------- 玩家鲸 ----------
    this.player = new WhaleMotor(this.env, {
      onBreachExit: (speed) => {
        this.logEvent('breach-exit', { speed });
        const surfaceY = this.ocean.sampleHeight(this.player.x, this.player.z, this.simTime);
        this.particles.spawnSplash(this.player.x, surfaceY, this.player.z, speed * 0.6, () => this.rng.next());
        this.oceanView.addSurfaceDisturbance(this.player.x, this.player.z, 3.2, Math.min(0.85, speed * 0.09));
      },
      onWaterEntry: (impact) => {
        this.logEvent('water-entry', { impact });
        const wH = this.ocean.sampleHeight(this.player.x, this.player.z, this.simTime);
        this.particles.spawnSplash(this.player.x, wH, this.player.z, impact, () => this.rng.next());
        this.oceanView.addSurfaceDisturbance(this.player.x, this.player.z, 4.6, -Math.min(1.25, impact * 0.13));
        this.audio.playSplash(impact);
      },
      onStrokeCycle: (intensity) => this.audio.playStrokeWhoosh(intensity),
      onLungeStart: () => this.logEvent('lunge'),
      onFilterStart: () => {
        this.logEvent('filter');
        this.setHint('闭口滤水：海水从鲸须间排出，鱼留在口中吞下');
        this.audio.playFilterRush();
        const m = this.player;
        this.particles.spawnUnderwaterBubbles(
          m.x + m.forwardX() * 4.7,
          m.y + m.forwardY() * 4.7 - 0.35,
          m.z + m.forwardZ() * 4.7,
          24,
          () => this.rng.next(),
        );
      },
      onFilterEnd: () => this.logEvent('filter-end'),
    });
    this.playerRig = new WhaleRig({ seed: cfg.seed * 3 + 1, scale: 1 });
    this.scene.add(this.playerRig.group);
    if (await this.playerRig.loadExternalWhale('./assets/models/humpback-whale.glb')) {
      this.player.bodyRadius = 3.65;
      this.player.bodyHalfLength = 6.75;
      this.player.blowholeForward = 3.6;
      this.player.blowholeHeight = 3.45;
      this.player.blowholeHalfSpacing = 0.55;
    }
    this.breath = new BreathSystem(this.player, this.env);

    // ---------- 出生点 ----------
    if (cfg.chapterFeeding) {
      this.player.x = 14;
      this.player.y = -13;
      this.player.z = 8;
      // 面向饵球出生（yaw=0 朝 +Z，会背对鱼群）
      this.player.yaw = Math.atan2(-this.player.x, -this.player.z);
    } else {
      this.player.y = -18;
      this.player.vz = 0.35;
    }

    // ---------- AI 鲸（同一套 WhaleMotor，脚本化输入） ----------
    const aiDefs = [
      { startAngle: 0.4, dirSign: 1 as const, startX: 82, startY: -30, startZ: 68, scale: 0.97, tint: 0x91c0ae, accent: 0x345f61 },
      { startAngle: 2.6, dirSign: 1 as const, startX: -92, startY: -38, startZ: -74, scale: 1.05, tint: 0xc197b0, accent: 0x66516f },
    ];
    for (const [i, def] of aiDefs.entries()) {
      const ai = new AIWhale(this.env, {}, def);
      this.aiWhales.push(ai);
      const rig = new WhaleRig({
        seed: cfg.seed * 3 + 1 + (i + 1) * 97,
        scale: def.scale,
        tint: def.tint,
        accent: def.accent,
      });
      this.aiRigs.push(rig);
      this.scene.add(rig.group);
    }

    // ---------- 鱼群与气泡 ----------
    this.bubbleNet = new BubbleNet(undefined, () => this.rng.next());
    this.fish = new FishSchool(defaultFishSchoolParams(spec.fishCount, true), this.bubbleNet, this.rng);
    this.fish.bounds.floorHeight = floorHeight;
    this.fish.bounds.waterHeight = (x, z, t) => this.ocean.sampleHeight(x, z, t);
    this.fishView = new FishView(this.scene, spec.fishCount);
    this.bubbleView = new BubbleView(this.scene);
    this.particles = new ParticleSystem(this.scene);
    this.surfaceLife = new SurfaceLifeView(this.scene, this.ocean);

    // ---------- 相机 / 输入 / 音频 ----------
    this.cameraRig = new WhaleCameraRig(this.ocean, window.innerWidth / window.innerHeight, cfg.reducedMotion);
    this.input = new InputMapper();

    // ---------- Rapier（WASM 初始化；海床 heightfield + 岩石 + 鲸体 kinematic） ----------
    await RAPIER.init();
    this.rapierWorld = new RAPIER.World({ x: 0, y: 0, z: 0 }); // 重力由 WhaleMotor 管理
    const N = 48;
    const EXT = 900;
    const heights = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = -EXT / 2 + (i / N) * EXT;
        const z = -EXT / 2 + (j / N) * EXT;
        // column-major：i 行（x）+ j 列（z）
        heights[i + j * (N + 1)] = floorHeight(x, z);
      }
    }
    const floorDesc = RAPIER.ColliderDesc.heightfield(N, N, heights, { x: EXT, y: 1, z: EXT });
    this.rapierWorld.createCollider(floorDesc);
    for (const spec2 of rockSpecs()) {
      const rockDesc = RAPIER.ColliderDesc.ball(spec2.r * 0.9).setTranslation(
        spec2.x,
        floorHeight(spec2.x, spec2.z) + spec2.r * 0.25,
        spec2.z,
      );
      this.rockColliders.push(this.rapierWorld.createCollider(rockDesc));
    }
    this.whaleBody = this.rapierWorld.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.whaleCollider = this.rapierWorld.createCollider(RAPIER.ColliderDesc.ball(this.player.bodyRadius * 0.9), this.whaleBody);

    // ---------- 窗口事件 ----------
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);
    this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);

    // ---------- HUD ----------
    if (this.config.debug) document.getElementById('debug-overlay')?.classList.add('visible');
    if (this.config.breathHud) document.getElementById('breath-assist')?.classList.add('visible');
    this.setHint('');

    this.exposeDebugInterface();
  }

  /** 开始游戏（开始按钮点击后调用）：Pointer Lock + 解锁音频 */
  async start(): Promise<void> {
    this.input.attach();
    // Pointer Lock 不 await：被拒/无头环境不阻塞进入（UI 给提示，点击画面可重试）
    const lockResult = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
    if (lockResult && typeof lockResult.catch === 'function') {
      lockResult.catch(() => {
        this.setHint('鼠标锁定不可用 — 键盘仍可完整游玩，点击画面可重试锁定');
      });
    }
    // 音频解锁不阻塞开局（architecture.md §14：未解锁时视觉流程继续，下一次用户手势重试）。
    // ctx.resume() 在无头/自动播放受限环境可能长期 pending，await 它会冻结启动。
    this.running = true;
    document.getElementById('meal-counter')?.classList.add('visible');
    this.paused = false;
    this.lastFrameT = performance.now();
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.frame);
    void this.audio.unlock();
    const retryUnlock = (): void => {
      void this.audio.unlock();
      if (this.audio.contextState === 'running') {
        window.removeEventListener('keydown', retryUnlock);
        window.removeEventListener('pointerdown', retryUnlock);
      }
    };
    window.addEventListener('keydown', retryUnlock);
    window.addEventListener('pointerdown', retryUnlock);
  }

  /** 画布点击：运行中且未锁定时重试 Pointer Lock */
  retryPointerLock(): void {
    if (this.running && !document.pointerLockElement) {
      this.canvas.requestPointerLock().catch(() => undefined);
    }
  }

  pause(v: boolean): void {
    if (!this.running) return;
    this.paused = v;
    if (v) {
      this.audio.suspend();
      this.setHint('已暂停 — 按 Esc 或点击画面继续');
    } else {
      void this.audio.unlock();
      this.lastFrameT = performance.now();
      this.setHint('');
    }
  }

  // ================= 主循环 =================

  private readonly frame = (now: number): void => {
    this.rafId = requestAnimationFrame(this.frame);
    // realDt：真实帧间隔（性能统计/相机用，不封顶）；
    // simDt：喂给固定步进的上限值（maxSubSteps=10，低帧率环境模拟仍跟得上真实时间，
    // 见 DECISIONS D-10；超过上限才丢时间，防死亡螺旋）
    const realDt = Math.max(0, (now - this.lastFrameT) / 1000);
    const simDt = Math.min(this.fixed.dt * this.fixed.maxSubSteps, realDt);
    this.lastFrameT = now;

    // Esc：暂停/恢复（Pointer Lock 下浏览器保留 Esc，走 pointerlockchange 路径）
    if (this.input.pauseQueued) {
      this.input.pauseQueued = false;
      if (this.paused) this.handleEscResume();
      else this.pause(true);
    }

    if (this.paused) {
      this.renderer.render(this.scene, this.cameraRig.camera);
      return;
    }

    // 快照 → 固定步 → 插值
    this.takeSnapshots(this.prevPoses);
    const alpha = this.fixed.advance(simDt, (dt) => this.simStep(dt));
    this.takeSnapshots(this.curPoses);

    this.render(Math.min(0.25, realDt), alpha);
    this.updateMetrics(realDt);
  };

  private takeSnapshots(dst: PoseSnapshot[]): void {
    const motors = [this.player, ...this.aiWhales.map((a) => a.motor)];
    for (let i = 0; i < motors.length; i++) {
      const s = snap(motors[i]!);
      if (dst[i]) Object.assign(dst[i]!, s);
      else dst.push(s);
    }
  }

  /** 单个固定模拟步 */
  private simStep(dt: number): void {
    // ---------- 玩家输入 → motor ----------
    const inp = this.playerInput;
    Object.assign(inp, this.input.input);
    inp.vocalize = this.input.vocalizeQueued;
    this.input.vocalizeQueued = false;
    if (this.input.cameraQueued) {
      this.input.cameraQueued = false;
      const view = this.cameraRig.cycleMode();
      this.setHint(`视角：${view.label}`);
      this.cameraHintUntil = this.simTime + 1.5;
      this.logEvent('camera-mode', { mode: view.mode });
    }
    if (this.input.lungeQueued) {
      this.input.lungeQueued = false;
      this.player.requestLunge();
      this.setHint(
        this.player.speed() < 0.7
          ? '已经张嘴：按住 W 游进鱼群才能吞到鱼'
          : '张口突进：对准鱼群，保持前进',
      );
    }
    // 吐泡：按住 Q + 有空气 + 在水下（SCI-04：空气是有限资源）
    this.bubbleEmitCooldown -= dt;
    if (inp.bubble && this.breath.air > 0.02 && this.player.contact !== 'air' && this.bubbleEmitCooldown <= 0) {
      this.bubbleEmitCooldown = 0.16;
      const m = this.player;
      const hx = m.x + m.forwardX() * 4;
      const hz = m.z + m.forwardZ() * 4;
      this.bubbleNet.emit(hx, m.y + 0.6, hz, 7, 1.3);
      this.breath.air = Math.max(0, this.breath.air - 0.01);
      this.playerBubbleAt = this.simTime;
      this.audio.playBubbles();
      this.logEvent('bubble-emit');
    }
    this.player.lowAirAssist = this.breath.warningLevel > 0.6 ? this.breath.warningLevel : 0;
    this.player.update(dt, inp);
    if (this.player.state === 'lunge') {
      const eaten = this.fish.captureNearMouth(this.player, this.player.mouthOpen, this.simTime);
      if (eaten > 0) {
        this.audio.playFeedingGulp(eaten);
        this.setHint(`吞入 ${eaten} 条鱼 · 接下来闭嘴用鲸须滤水`);
        this.logEvent('fish-eaten', { count: eaten, total: this.fish.eatenCount });
      }
    }

    // `threejs-water` 风格的局部高度场：浅层巡航时，尾柄按拍动节奏推动水面。
    this.surfaceWakeCooldown -= dt;
    const playerSurface = this.ocean.sampleHeight(this.player.x, this.player.z, this.simTime);
    const surfaceDepth = playerSurface - this.player.y;
    const surfaceSpeed = this.player.speed();
    if (
      surfaceDepth > -0.8 &&
      surfaceDepth < 3.4 &&
      surfaceSpeed > 1.1 &&
      this.player.strokeIntensity > 0.2 &&
      this.surfaceWakeCooldown <= 0
    ) {
      const wakeT = THREE.MathUtils.clamp((surfaceSpeed - 1.1) / 4.5, 0, 1);
      this.surfaceWakeCooldown = THREE.MathUtils.lerp(0.3, 0.13, wakeT);
      const tailX = this.player.x - this.player.forwardX() * 5.5;
      const tailZ = this.player.z - this.player.forwardZ() * 5.5;
      const strokeSign = Math.sin(this.player.tailPhase) >= 0 ? 1 : -1;
      this.oceanView.addSurfaceDisturbance(
        tailX,
        tailZ,
        1.25 + wakeT * 0.75,
        strokeSign * (0.055 + wakeT * 0.11),
      );
    }

    // 尾拍巡航会从尾柄卷下少量气泡；速度越高，释放越频繁。
    this.wakeBubbleCooldown -= dt;
    const wakeSpeed = this.player.speed();
    if (
      this.player.contact === 'submerged' &&
      this.player.strokeIntensity > 0.28 &&
      wakeSpeed > 1.15 &&
      this.wakeBubbleCooldown <= 0
    ) {
      const wakeT = THREE.MathUtils.clamp((wakeSpeed - 1.15) / 4.5, 0, 1);
      this.wakeBubbleCooldown = THREE.MathUtils.lerp(0.48, 0.2, wakeT);
      const tailX = this.player.x - this.player.forwardX() * 5.4;
      const tailY = this.player.y - this.player.forwardY() * 5.4;
      const tailZ = this.player.z - this.player.forwardZ() * 5.4;
      this.particles.spawnWakeBubbles(tailX, tailY, tailZ, 2 + Math.round(wakeT * 3), () => this.rng.next());
    }

    // 玩家发声 → 调度远方回应（延迟 = 距离 / 游戏化声速）
    if (this.player.vocalizeRequested) {
      this.player.vocalizeRequested = false;
      const waterH = this.ocean.sampleHeight(this.player.x, this.player.z, this.simTime);
      const callDepth = waterH - this.player.y;
      const kind = callDepth >= 22 ? 'theme' : 'social';
      if (kind === 'theme') this.audio.playPlayerTheme();
      else this.audio.playPlayerCall();
      this.connectionWarmthTarget = 0;
      const headingDeg = (this.player.yaw * 180) / Math.PI;
      const replySide = this.rng.next() < 0.5 ? -1 : 1;
      let azimuthDeg = headingDeg + replySide * this.rng.range(18, 32);
      if (azimuthDeg > 180) azimuthDeg -= 360;
      if (azimuthDeg < -180) azimuthDeg += 360;
      const distanceMeters = this.rng.range(300, 500);
      const delay = distanceMeters / GAME_SOUND_SPEED;
      const dueAt = this.simTime + delay;
      this.audio.setReplySchedule(azimuthDeg, distanceMeters, dueAt);
      this.reply = { azimuthDeg, distanceMeters, dueAt, visibleAt: Infinity, audibleFired: false, kind };
      this.oceanView.placeReplyWhale(azimuthDeg, distanceMeters, this.player.x, this.player.z);
      this.logEvent('vocalize', { azimuthDeg, distanceMeters, kind, callDepth });
      this.logEvent('reply-scheduled', { azimuthDeg, distanceMeters, delaySeconds: delay, kind });
    }

    // 远方回应：先听见
    if (this.reply && !this.reply.audibleFired && this.simTime >= this.reply.dueAt) {
      this.reply.audibleFired = true;
      this.reply.visibleAt = this.simTime + 3.5;
      if (this.reply.kind === 'theme') this.audio.playDistantTheme(this.reply.azimuthDeg, this.reply.distanceMeters, 28);
      else this.audio.playDistantCall(this.reply.azimuthDeg, this.reply.distanceMeters, 17);
      this.connectionWarmthTarget = 0.62;
      this.logEvent('reply-audible', {
        azimuthDeg: this.reply.azimuthDeg,
        distanceMeters: this.reply.distanceMeters,
        kind: this.reply.kind,
        variant: this.reply.kind === 'theme' ? 'answerVariation' : 'social',
      });
    }
    // 数秒后远方鲸影才浮现
    if (this.reply && this.reply.audibleFired && this.simTime >= this.reply.visibleAt) {
      this.reply.visibleAt = Infinity;
      this.oceanView.revealReplyWhale();
      this.connectionWarmthTarget = 1;
      this.logEvent('reply-visible', { azimuthDeg: this.reply.azimuthDeg });
    }

    // ---------- 呼吸 ----------
    const breathEvents = this.breath.update(dt);
    for (const ev of breathEvents) {
      this.logEvent(ev.type, { holes: ev.holes });
      if (ev.type === 'exhale') {
        this.audio.playExhale();
        // 双股：每孔水汽沿「孔相对中线」方向外散（SCI-03 两个独立相邻发射点）
        const h0 = ev.holes[0]!;
        const h1 = ev.holes[1] ?? ev.holes[0]!;
        const midX = (h0.x + h1.x) / 2;
        const midZ = (h0.z + h1.z) / 2;
        for (const h of ev.holes) {
          let sx = h.x - midX;
          let sz = h.z - midZ;
          const len = Math.hypot(sx, sz);
          if (len > 1e-4) { sx /= len; sz /= len; } else { sx = 0; sz = 0; }
          this.particles.spawnBlow(h.x, h.y, h.z, sx, sz, () => this.rng.next());
        }
      } else {
        this.audio.playInhale();
      }
    }

    // ---------- AI 鲸 ----------
    for (const ai of this.aiWhales) {
      ai.update(dt, {
        baitX: this.fish.baitBall.center.x,
        baitY: this.fish.baitBall.center.y,
        baitZ: this.fish.baitBall.center.z,
        bubbleNet: this.bubbleNet,
        playerBubbleAt: this.playerBubbleAt,
        simTime: this.simTime,
        rng: () => this.rng.next(),
      });
    }

    // ---------- 气泡与鱼群（鱼群 30Hz） ----------
    this.fishImpactCooldown -= dt;
    const surfaceY = this.ocean.sampleHeight(0, 0, this.simTime);
    this.bubbleNet.update(dt, surfaceY);
    this.fishAcc += dt;
    if (this.fishAcc >= 1 / 30) {
      const fdt = this.fishAcc;
      this.fishAcc = 0;
      this.fish.setTime(this.simTime);
      const whales = [this.player, ...this.aiWhales.map((a) => a.motor)];
      const lunging = whales.filter((w) => w.state === 'lunge' || w.state === 'filter');
      this.fish.setWhales(whales, lunging);
      this.fish.update(fdt);
      if (this.fish.impactCount > this.fishImpactSeen && this.fishImpactCooldown <= 0) {
        this.fishImpactCooldown = 0.12;
        this.audio.playFishImpact(this.fish.lastImpactStrength, this.fish.lastImpactScale);
        this.logEvent('fish-impact', {
          strength: this.fish.lastImpactStrength,
          scale: this.fish.lastImpactScale,
          count: this.fish.impactCount - this.fishImpactSeen,
        });
      }
      this.fishImpactSeen = this.fish.impactCount;
    }

    // ---------- Rapier rocks ----------
    this.physicsStep(dt);
  }

  private physicsStep(_dt: number): void {
    if (!this.rapierWorld || !this.whaleBody || !this.whaleCollider) return;
    const m = this.player;
    this.whaleBody.setNextKinematicTranslation({ x: m.x, y: m.y, z: m.z });
    this.rapierWorld.step();
    // Rapier intersection is authoritative; motor receives a soft positional/velocity response.
    for (const rock of this.rockColliders) {
      if (!this.rapierWorld.intersectionPair(this.whaleCollider, rock)) continue;
      const rp = rock.translation();
      const dx = m.x - rp.x;
      const dz = m.z - rp.z;
      const hd = Math.hypot(dx, dz) || 1e-4;
      const push = 4.5 / hd;
      m.x += dx * push * 0.2;
      m.z += dz * push * 0.2;
      if (m.vx * dx + m.vz * dz < 0) {
        m.vx *= 0.4;
        m.vz *= 0.4;
      }
    }
    // 世界软边界：超出半径后柔和推回（雾隐藏边界，不做硬墙）
    const d = Math.hypot(m.x, m.z);
    if (d > WORLD_RADIUS) {
      const k = (d - WORLD_RADIUS) / d;
      m.x -= m.x * k * 0.5;
      m.z -= m.z * k * 0.5;
    }
  }

  // ================= 渲染 =================

  private readonly interpPose: PoseSnapshot = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  /** 玩家插值姿态（相机专用；interpPose 在循环中会被复用覆盖） */
  private readonly playerPose: PoseSnapshot = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private readonly camSrc = {
    x: 0, y: 0, z: 0,
    fx: 0, fy: 0, fz: 0,
    headX: 0, headY: 0, headZ: 0,
    headLookX: 0, headLookY: 0, headLookZ: 0,
    speed: 0, roll: 0, turnInput: 0, state: 'idle' as SwimState,
  };
  private readonly cameraHeadPos = new THREE.Vector3();
  private readonly cameraHeadLook = new THREE.Vector3();
  private readonly fishPositions: Float32Array = new Float32Array(600 * 3);
  private readonly mouseDelta = { dx: 0, dy: 0 };
  private debugTimer = 0;

  private render(frameDt: number, alpha: number): void {
    // ---------- 插值姿态 → 骨骼 ----------
    const rigs = [this.playerRig, ...this.aiRigs];
    const motors = [this.player, ...this.aiWhales.map((a) => a.motor)];
    for (let i = 0; i < rigs.length; i++) {
      const prev = this.prevPoses[i];
      const cur = this.curPoses[i];
      if (!prev || !cur) continue;
      lerpPose(prev, cur, alpha, this.interpPose);
      const renderRoll = i === 0 && Math.abs(this.playerInput.pitch) > 0.05 ? 0 : this.interpPose.roll;
      if (i === 0) this.visualPlayerRoll = renderRoll;
      rigs[i]!.setPose(this.interpPose.x, this.interpPose.y, this.interpPose.z, this.interpPose.yaw, this.interpPose.pitch, renderRoll);
      rigs[i]!.animate(motors[i]!);
    }
    this.rigTelemetry.sample(this.playerRig);

    // ---------- 相机（玩家插值姿态单独算，不能用循环里被覆盖的 interpPose） ----------
    {
      const prev = this.prevPoses[0];
      const cur = this.curPoses[0];
      if (prev && cur) lerpPose(prev, cur, alpha, this.playerPose);
    }
    this.input.consumeMouseDelta(this.mouseDelta);
    if (this.mouseDelta.dx !== 0 || this.mouseDelta.dy !== 0) {
      this.cameraRig.onMouseDelta(this.mouseDelta.dx, this.mouseDelta.dy);
    }
    const pm = this.player;
    const cp = Math.cos(this.playerPose.pitch);
    this.camSrc.x = this.playerPose.x;
    this.camSrc.y = this.playerPose.y;
    this.camSrc.z = this.playerPose.z;
    this.camSrc.fx = Math.sin(this.playerPose.yaw) * cp;
    this.camSrc.fy = Math.sin(this.playerPose.pitch);
    this.camSrc.fz = Math.cos(this.playerPose.yaw) * cp;
    this.playerRig.group.updateMatrixWorld(true);
    this.playerRig.cameraAnchor.getWorldPosition(this.cameraHeadPos);
    this.playerRig.cameraLookAnchor.getWorldPosition(this.cameraHeadLook);
    this.camSrc.headX = this.cameraHeadPos.x;
    this.camSrc.headY = this.cameraHeadPos.y;
    this.camSrc.headZ = this.cameraHeadPos.z;
    this.camSrc.headLookX = this.cameraHeadLook.x;
    this.camSrc.headLookY = this.cameraHeadLook.y;
    this.camSrc.headLookZ = this.cameraHeadLook.z;
    this.camSrc.speed = pm.speed();
    this.camSrc.roll = Math.abs(this.playerInput.pitch) > 0.05 ? 0 : this.playerPose.roll;
    this.camSrc.turnInput = this.playerInput.yaw;
    this.camSrc.state = pm.state;
    this.cameraRig.update(frameDt, this.camSrc, this.simTime);

    // ---------- 环境状态：雾 / 天空 / 音频水上水下 ----------
    const cam = this.cameraRig.camera;
    const under = this.cameraRig.waterState === 'under';
    const warmthRate = this.connectionWarmthTarget > this.connectionWarmth ? 0.2 : 0.35;
    this.connectionWarmth += (this.connectionWarmthTarget - this.connectionWarmth) * Math.min(1, frameDt * warmthRate);
    this.oceanView.setConnectionWarmth(this.connectionWarmth);
    this.audio.setUnderwater(under);
    this.applyAtmosphere(cam.position.y, under);

    // ---------- 视图同步 ----------
    this.oceanView.update(frameDt, this.simTime, cam, under, pm.vx, pm.vy, pm.vz);
    this.fish.writePositions(this.fishPositions);
    this.fishView.sync(this.fish, this.fishPositions);
    this.bubbleView.sync(this.bubbleNet);
    this.particles.update(frameDt);
    this.surfaceLife.update(frameDt, this.simTime, this.player);
    if (this.surfaceLife.impactCount > this.surfaceImpactSeen) {
      this.surfaceImpactSeen = this.surfaceLife.impactCount;
      this.audio.playBoatImpact(this.surfaceLife.lastImpactStrength);
      this.setHint('撞到小船：船体被排水推开');
      this.logEvent('boat-impact', { strength: this.surfaceLife.lastImpactStrength });
    }

    // 阳光跟随玩家（阴影范围有限）
    this.sun.position.copy(this.tmpV3.copy(SUN_DIR).multiplyScalar(180).add(cam.position));
    this.sun.target.position.copy(cam.position);

    // ---------- 音频听者 ----------
    const fwd = this.tmpV3.set(0, 0, -1).applyQuaternion(cam.quaternion);
    this.audio.updateListener(cam.position.x, cam.position.y, cam.position.z, fwd.x, fwd.y, fwd.z);

    // ---------- HUD ----------
    this.updateHud(frameDt);

    this.renderer.render(this.scene, cam);
  }

  private applyAtmosphere(camY: number, _under: boolean): void {
    const fog = this.scene.fog as THREE.FogExp2;
    const depth = Math.max(0, -camY);
    // Deep water is a calm twilight-blue space, not a near-black visibility penalty.
    // The longer depth ramp keeps color and landmarks readable on the way to the trench.
    const t = Math.min(1, depth / 150);
    const colorT = Math.sqrt(t);
    const underwaterBlend = 1 - THREE.MathUtils.smoothstep(camY, -0.8, 0.8);
    const underR = 0.07 * (1 - colorT) + 0.03 * colorT + this.connectionWarmth * 0.014 * (1 - t * 0.35);
    const underG = 0.39 * (1 - colorT) + 0.095 * colorT + this.connectionWarmth * 0.012 * (1 - t * 0.25);
    const underB = 0.45 * (1 - colorT) + 0.19 * colorT;
    fog.color.setRGB(
      THREE.MathUtils.lerp(0.749, underR, underwaterBlend),
      THREE.MathUtils.lerp(0.878, underG, underwaterBlend),
      THREE.MathUtils.lerp(0.886, underB, underwaterBlend),
    );
    fog.density = THREE.MathUtils.lerp(0.0026, 0.0044 + t * 0.0082, underwaterBlend);
    this.sun.intensity = THREE.MathUtils.lerp(2.35, 2.9 * (1 - t) + 0.34 * t, underwaterBlend);
    this.hemi.intensity = THREE.MathUtils.lerp(0.9, 1.12 * (1 - t) + 0.58 * t, underwaterBlend);
    this.rim.intensity = THREE.MathUtils.lerp(0.35, 0.58 * (1 - t) + 0.78 * t, underwaterBlend);
    this.rim.color.setRGB(
      0.435 + this.connectionWarmth * 0.15 * underwaterBlend,
      0.769 + this.connectionWarmth * 0.055 * underwaterBlend,
      0.867 - this.connectionWarmth * 0.045 * underwaterBlend,
    );
    this.renderer.setClearColor(fog.color);
  }

  private updateHud(frameDt: number): void {
    const mealCounter = document.getElementById('meal-counter');
    if (mealCounter) mealCounter.textContent = `已滤食 ${this.fish.eatenCount} 条`;
    if (this.cameraHintUntil > 0 && this.simTime >= this.cameraHintUntil) {
      this.cameraHintUntil = 0;
      this.setHint('');
    }
    // 教学提示渐隐
    this.hintTimer += frameDt;
    if (this.hintStage === 0 && this.hintTimer > 9) {
      this.hintStage = 1;
      this.setHint('Space 高跃滑翔 · Ctrl 直潜海底 · F 张嘴吃鱼 · V 切换视角');
    } else if (this.hintStage === 1 && this.hintTimer > 20) {
      this.hintStage = 2;
      this.setHint('');
    }
    // 呼吸辅助条（?breathHud=1）
    if (this.config.breathHud) {
      const fill = document.getElementById('breath-assist-fill');
      if (fill) fill.style.width = `${Math.round(this.breath.air * 100)}%`;
    }
    // debug overlay 5Hz
    this.debugTimer -= frameDt;
    if (this.config.debug && this.debugTimer <= 0) {
      this.debugTimer = 0.2;
      const el = document.getElementById('debug-overlay');
      if (el) {
        const net = this.fish.debugMetrics(this.bubbleNet);
        const r = this.audio.replySchedule;
        el.textContent = [
          `FPS ${this.metrics.fps.toFixed(0)}  quality ${this.quality}  seed ${this.config.seed}`,
          `state ${this.player.state}  contact ${this.player.contact}  speed ${this.player.speed().toFixed(2)}`,
          `pos ${this.player.x.toFixed(1)}, ${this.player.y.toFixed(1)}, ${this.player.z.toFixed(1)}  air ${(this.breath.air * 100).toFixed(0)}%  breath ${this.breath.phase}`,
          `fish ${this.fish.vehicles.length}  bubbles ${this.bubbleNet.bubbles.length}  enclosed ${net.enclosedFishCount}  meanDist ${net.meanFishDistanceToCenter.toFixed(1)}`,
          `canLunge ${this.canLunge}  tailPitch ${this.rigTelemetry.tailPitchAmplitudeDeg.toFixed(1)}°  tailYaw ${this.rigTelemetry.tailYawAmplitudeDeg.toFixed(2)}°`,
          r ? `reply ${r.azimuthDeg.toFixed(0)}° ${r.distanceMeters.toFixed(0)}m delay ${r.delaySeconds.toFixed(1)}s` : 'reply -',
          `ai ${this.aiWhales.map((a) => a.state).join(', ')}  simTime ${this.simTime.toFixed(1)}`,
        ].join('\n');
      }
    }
  }

  private setHint(text: string): void {
    const el = document.getElementById('hint');
    if (el) el.textContent = text;
  }

  // ================= 画质 =================

  private updateMetrics(realDt: number): void {
    this.fpsFrames++;
    this.fpsAccumT += realDt;
    if (this.fpsAccumT >= 1) {
      this.metrics.pushSample(this.fpsFrames / this.fpsAccumT);
      // 连续 3 秒 <45FPS 自动降一档（只降不升）
      if (this.metrics.fps < 45) {
        this.lowFpsSeconds++;
        if (this.lowFpsSeconds >= 3) {
          this.lowFpsSeconds = 0;
          this.degradeQuality();
        }
      } else {
        this.lowFpsSeconds = 0;
      }
      this.fpsFrames = 0;
      this.fpsAccumT = 0;
    }
  }

  private degradeQuality(): void {
    const idx = QUALITY_ORDER.indexOf(this.quality);
    if (idx <= 0) return;
    const next = QUALITY_ORDER[idx - 1]!;
    console.warn(`[whale-sim] 连续 3 秒 FPS<45（${this.metrics.fps.toFixed(0)}），画质自动降级 ${this.quality} → ${next}`);
    this.applyQuality(next);
    this.logEvent('quality-degrade', { to: next });
  }

  applyQuality(tier: QualityTier): void {
    this.quality = tier;
    const spec = qualitySpec(tier);
    this.renderer.setPixelRatio(Math.min(spec.dpr, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = spec.shadows;
    this.sun.castShadow = spec.shadows;
    this.oceanView.setWaveComponents(spec.waveComponents);
    this.oceanView.setShaftsVisible(spec.lightShafts);
    // 鱼群数量：重建学校并保留前 N 条位置，保持连续性
    if (this.fish.vehicles.length !== spec.fishCount) {
      const old = this.fish.vehicles;
      const next2 = new FishSchool(defaultFishSchoolParams(spec.fishCount, true), this.bubbleNet, this.rng);
      next2.bounds.floorHeight = floorHeight;
      next2.bounds.waterHeight = (x, z, t) => this.ocean.sampleHeight(x, z, t);
      next2.baitBall.center = { ...this.fish.baitBall.center };
      next2.eatenCount = this.fish.eatenCount;
      const n = Math.min(old.length, next2.vehicles.length);
      for (let i = 0; i < n; i++) {
        next2.vehicles[i]!.position.copy(old[i]!.position);
        next2.vehicles[i]!.velocity.copy(old[i]!.velocity);
      }
      this.fish = next2;
    }
  }

  // ================= 窗口与生命周期事件 =================

  private readonly onResize = (): void => {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.cameraRig.camera.aspect = window.innerWidth / window.innerHeight;
    this.cameraRig.camera.updateProjectionMatrix();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) this.audio.suspend();
    else if (this.running && !this.paused) this.audio.resume();
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.paused = true;
    this.audio.suspend();
    const overlay = document.getElementById('error-overlay');
    const msg = document.getElementById('error-message');
    const detail = document.getElementById('error-detail');
    if (overlay && msg && detail) {
      msg.textContent = '图形上下文丢失（WebGL context lost）';
      detail.textContent = '模拟与音频已暂停，正在尝试自动恢复；若长时间未恢复请点击重试重新加载。';
      overlay.classList.add('visible');
    }
  };

  private readonly onContextRestored = (): void => {
    document.getElementById('error-overlay')?.classList.remove('visible');
    this.paused = false;
    void this.audio.unlock();
    this.lastFrameT = performance.now();
  };

  /** 曾经持有过 Pointer Lock 才在丢失时自动暂停；从未锁定成功（被拒/无头）不暂停 */
  private hadLock = false;

  private readonly onPointerLockChange = (): void => {
    if (document.pointerLockElement) {
      this.hadLock = true;
      return;
    }
    // Esc 退出 Pointer Lock → 暂停（浏览器行为，无法阻止）
    if (this.running && this.hadLock && !this.paused) {
      this.pause(true);
    }
  };

  handleEscResume(): void {
    if (this.paused) {
      this.pause(false);
      this.retryPointerLock();
    }
  }

  // ================= 调试接口 =================

  private exposeDebugInterface(): void {
    const self = this;
    (window as unknown as { __WHALE_SIM__: unknown }).__WHALE_SIM__ = {
      ready: false,
      engine: 'three-rapier',
      physics: 'Rapier 3D',
      game: self,
      player: this.player,
      camera: this.cameraRig.camera,
      get cameraMode() {
        return self.cameraRig.mode;
      },
      get cameraFollowYaw() {
        return self.cameraRig.followYaw;
      },
      get cameraViewYaw() {
        return self.cameraRig.viewYaw;
      },
      get visualPlayerRoll() {
        return self.visualPlayerRoll;
      },
      get playerModel() {
        return self.playerRig.usesExternalModel ? 'external-glb' : 'procedural-fallback';
      },
      breath: this.breath,
      ocean: this.ocean,
      get fish() {
        return self.fish;
      },
      bubbleNet: this.bubbleNet,
      surfaceLife: this.surfaceLife,
      audio: this.audio,
      rigTelemetry: this.rigTelemetry,
      metrics: this.metrics,
      events: this.events,
      get quality() {
        return self.quality;
      },
      get localWaterActive() {
        return self.oceanView.localWavesActive;
      },
    };
  }

  markReady(): void {
    this.takeSnapshots(this.prevPoses);
    this.takeSnapshots(this.curPoses);
    this.render(0, 1);
    const sim = (window as unknown as { __WHALE_SIM__: { ready: boolean } }).__WHALE_SIM__;
    sim.ready = true;
  }
}
