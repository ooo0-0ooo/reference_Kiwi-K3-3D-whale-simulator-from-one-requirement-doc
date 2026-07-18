import {
  Color3,
  DefaultRenderingPipeline,
  Engine,
  PhysicsAggregate,
  PhysicsMotionType,
  PhysicsShapeType,
  Scene,
  Vector3,
} from '@babylonjs/core';
import { HavokPlugin } from '@babylonjs/core/Physics/v2/Plugins/havokPlugin.js';
import HavokPhysics from '@babylonjs/havok';
import havokWasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';

import { AudioSystem } from '../audio/AudioSystem.js';
import { parseGameConfig, qualitySpec, type GameConfig, type QualityTier } from '../app/GameConfig.js';
import { FixedStep } from '../core/FixedStep.js';
import { SeededRandom } from '../core/SeededRandom.js';
import { BubbleNet } from '../fish/BubbleNet.js';
import { defaultFishSchoolParams, FishSchool } from '../fish/FishSchool.js';
import { InputMapper } from '../input/InputMapper.js';
import { OceanSurface } from '../ocean/OceanSurface.js';
import { floorHeight } from '../ocean/Seafloor.js';
import { BreathSystem } from '../whale/BreathSystem.js';
import { NEUTRAL_INPUT, WhaleMotor, type MotorEnvironment, type WhaleInput } from '../whale/WhaleMotor.js';
import { BabylonCameraRig } from './BabylonCameraRig.js';
import { BabylonWhale } from './BabylonWhale.js';
import { BabylonWorld } from './BabylonWorld.js';

export interface BabylonSimEvent {
  t: number;
  type: string;
  [key: string]: unknown;
}

export class BabylonGame {
  readonly config: GameConfig;
  readonly audio = new AudioSystem();
  readonly events: BabylonSimEvent[] = [];
  readonly metrics = { fps: 0 };
  readonly rigTelemetry = { tailPitchAmplitudeDeg: 0, tailYawAmplitudeDeg: 0 };
  quality: QualityTier;

  private readonly canvas: HTMLCanvasElement;
  private engine!: Engine;
  private scene!: Scene;
  private input!: InputMapper;
  private fixed!: FixedStep;
  private ocean!: OceanSurface;
  private player!: WhaleMotor;
  private breath!: BreathSystem;
  private whale!: BabylonWhale;
  private whalePhysics!: PhysicsAggregate;
  private cameraRig!: BabylonCameraRig;
  private bubbleNet!: BubbleNet;
  private fish!: FishSchool;
  private world!: BabylonWorld;
  private running = false;
  private paused = false;
  private fishAccumulator = 0;
  private bubbleCooldown = 0;
  private contactSoundCooldown = 0;
  private lastFishImpactCount = 0;
  private readonly frameInput: WhaleInput = { ...NEUTRAL_INPUT };
  private readonly mouseDelta = { dx: 0, dy: 0 };

  get simTime(): number {
    return this.player?.time ?? 0;
  }

  constructor(canvas: HTMLCanvasElement, search: string) {
    this.canvas = canvas;
    this.config = parseGameConfig(search);
    this.quality = this.config.quality;
  }

  async init(): Promise<void> {
    const spec = qualitySpec(this.quality);
    this.engine = new Engine(this.canvas, true, {
      antialias: true,
      preserveDrawingBuffer: this.config.debug,
      stencil: true,
      powerPreference: 'high-performance',
    });
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, spec.dpr));
    this.scene = new Scene(this.engine);

    const havok = await HavokPhysics({ locateFile: () => havokWasmUrl });
    const physics = new HavokPlugin(true, havok);
    this.scene.enablePhysics(new Vector3(0, -9.81, 0), physics);
    this.scene.getPhysicsEngine()?.setTimeStep(1 / 60);

    const pipeline = new DefaultRenderingPipeline('deep-blue-pipeline', true, this.scene);
    pipeline.fxaaEnabled = true;
    pipeline.bloomEnabled = true;
    pipeline.bloomThreshold = 0.78;
    pipeline.bloomWeight = 0.14;
    pipeline.bloomKernel = 48;
    pipeline.imageProcessingEnabled = true;
    pipeline.imageProcessing.contrast = 1.12;
    pipeline.imageProcessing.exposure = 1.03;
    pipeline.imageProcessing.toneMappingEnabled = true;
    pipeline.imageProcessing.vignetteEnabled = true;
    pipeline.imageProcessing.vignetteWeight = 1.25;
    pipeline.imageProcessing.vignetteColor = new Color3(0.01, 0.025, 0.03).toColor4(1);

    this.input = new InputMapper();
    this.fixed = new FixedStep(1 / 60, this.config.maxSubSteps);
    this.ocean = new OceanSurface(spec.waveComponents);
    const env: MotorEnvironment = {
      waterHeight: (x, z, t) => this.ocean.sampleHeight(x, z, t),
      floorHeight,
    };
    this.player = new WhaleMotor(env, {
      onStrokeCycle: (intensity) => this.audio.playStrokeWhoosh(intensity),
      onBreachExit: (speed) => this.logEvent('breach-exit', { speed }),
      onWaterEntry: (impact) => {
        this.audio.playSplash(impact);
        this.logEvent('water-entry', { impact });
      },
      onLungeStart: () => this.logEvent('lunge-start'),
      onFilterStart: () => {
        this.audio.playFilterRush();
        this.logEvent('filter-start');
      },
    });
    this.player.z = this.config.chapterFeeding ? -14 : -10;
    this.player.y = this.config.chapterFeeding ? -12 : -8;
    this.player.vz = 0.4;
    this.breath = new BreathSystem(this.player, env);

    const rng = new SeededRandom(this.config.seed);
    this.bubbleNet = new BubbleNet(undefined, () => rng.next());
    this.fish = new FishSchool(defaultFishSchoolParams(spec.fishCount, true), this.bubbleNet, rng);
    this.fish.bounds.floorHeight = floorHeight;
    this.fish.bounds.waterHeight = (x, z, t) => this.ocean.sampleHeight(x, z, t);
    this.fish.setWhales([this.player], []);

    this.whale = new BabylonWhale(this.scene);
    this.whale.update(this.player, 0);
    this.whalePhysics = new PhysicsAggregate(this.whale.collisionProxy, PhysicsShapeType.CAPSULE, {
      mass: 0,
      radius: 2.2,
      pointA: new Vector3(0, 0, -4.7),
      pointB: new Vector3(0, 0, 4.7),
      friction: 0.32,
      restitution: 0.18,
    }, this.scene);
    this.whalePhysics.body.setMotionType(PhysicsMotionType.ANIMATED);

    this.cameraRig = new BabylonCameraRig(this.scene, this.config.reducedMotion);
    this.cameraRig.followYaw = this.player.yaw;
    this.world = new BabylonWorld(this.scene, this.ocean, this.fish, rng, spec.lightShafts, (strength) => {
      this.audio.playBoatImpact(strength);
      this.logEvent('boat-impact', { strength });
    });

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.scene.onDisposeObservable.add(() => {
      window.removeEventListener('resize', this.onResize);
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    });

    if (this.config.debug) document.getElementById('debug-overlay')?.classList.add('visible');
    if (this.config.breathHud) document.getElementById('breath-assist')?.classList.add('visible');
    this.exposeDebugInterface();
    this.engine.runRenderLoop(this.frame);
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.input.attach();
    document.getElementById('meal-counter')?.classList.add('visible');
    this.retryPointerLock();
    void this.audio.unlock();
  }

  markReady(): void {
    this.renderFrame(1);
    const debug = (window as unknown as { __WHALE_SIM__: { ready: boolean } }).__WHALE_SIM__;
    debug.ready = true;
  }

  retryPointerLock(): void {
    if (this.running && document.pointerLockElement !== this.canvas) {
      const result = this.canvas.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => undefined);
    }
  }

  pause(value: boolean): void {
    if (!this.running) return;
    this.paused = value;
    if (value) {
      this.audio.suspend();
      this.setHint('已暂停 · 点击画面继续');
    } else {
      this.setHint('');
      void this.audio.unlock();
    }
  }

  private readonly frame = (): void => {
    const dt = Math.min(0.2, this.engine.getDeltaTime() / 1000);
    if (!this.running) {
      this.renderFrame(dt);
      return;
    }
    if (this.input.pauseQueued) {
      this.input.pauseQueued = false;
      this.pause(!this.paused);
    }
    if (!this.paused) {
      this.fixed.advance(dt, this.simStep);
      this.renderFrame(dt);
    } else {
      this.scene.render();
    }
  };

  private readonly simStep = (dt: number): void => {
    Object.assign(this.frameInput, this.input.input);
    this.frameInput.vocalize = this.input.vocalizeQueued;
    this.input.vocalizeQueued = false;

    if (this.input.cameraQueued) {
      this.input.cameraQueued = false;
      const view = this.cameraRig.cycleMode();
      this.setHint(`视角：${view.label}`);
      this.logEvent('camera-mode', { mode: view.mode });
    }
    if (this.input.lungeQueued) {
      this.input.lungeQueued = false;
      this.player.requestLunge();
      this.setHint('张口滤食 · 对准鱼群继续前游');
    }

    this.player.lowAirAssist = this.breath.warningLevel > 0.6 ? this.breath.warningLevel : 0;
    this.player.update(dt, this.frameInput);
    this.player.roll = 0;

    if (this.player.state === 'lunge') {
      const eaten = this.fish.captureNearMouth(this.player, this.player.mouthOpen, this.simTime);
      if (eaten > 0) {
        this.audio.playFeedingGulp(eaten);
        this.setHint(`吞入 ${eaten} 条鱼 · 正在用鲸须滤水`);
        this.logEvent('fish-eaten', { count: eaten, total: this.fish.eatenCount });
      }
    }

    this.bubbleCooldown -= dt;
    if (this.frameInput.bubble && this.player.contact !== 'air' && this.bubbleCooldown <= 0) {
      this.bubbleCooldown = 0.13;
      this.bubbleNet.emit(
        this.player.x + this.player.forwardX() * 4.2,
        this.player.y + this.player.forwardY() * 4.2,
        this.player.z + this.player.forwardZ() * 4.2,
        7,
        1.35,
      );
      this.audio.playBubbles();
    }

    if (this.player.vocalizeRequested) {
      this.player.vocalizeRequested = false;
      this.audio.playPlayerCall();
      this.logEvent('vocalize');
    }

    for (const event of this.breath.update(dt)) {
      if (event.type === 'exhale') this.audio.playExhale();
      else this.audio.playInhale();
      this.logEvent(event.type, { holes: event.holes });
    }

    this.bubbleNet.update(dt, this.ocean.sampleHeight(0, 0, this.simTime));
    this.fishAccumulator += dt;
    if (this.fishAccumulator >= 1 / 30) {
      const fishDt = this.fishAccumulator;
      this.fishAccumulator = 0;
      this.fish.setTime(this.simTime);
      this.fish.setWhales([this.player], this.player.state === 'lunge' ? [this.player] : []);
      this.fish.update(fishDt);
      if (this.fish.impactCount > this.lastFishImpactCount && this.contactSoundCooldown <= 0) {
        this.audio.playFishImpact(this.fish.lastImpactStrength, this.fish.lastImpactScale);
        this.contactSoundCooldown = 0.11;
      }
      this.lastFishImpactCount = this.fish.impactCount;
    }
    this.contactSoundCooldown -= dt;

    this.whale.update(this.player, dt);
    this.whalePhysics.body.setTargetTransform(
      this.whale.collisionProxy.position,
      this.whale.collisionProxy.rotationQuaternion!,
    );
  };

  private renderFrame(dt: number): void {
    this.metrics.fps = this.engine.getFps();
    this.rigTelemetry.tailPitchAmplitudeDeg = this.player.strokeIntensity * 18;
    this.input.consumeMouseDelta(this.mouseDelta);
    this.cameraRig.addMouseDelta(this.mouseDelta.dx, this.mouseDelta.dy);
    this.cameraRig.update(this.player, this.input.input, dt);
    this.world.update(this.simTime, dt, this.fish, this.bubbleNet, this.player);
    const surface = this.ocean.sampleHeight(this.cameraRig.camera.position.x, this.cameraRig.camera.position.z, this.simTime);
    this.world.setCameraDepth(this.cameraRig.camera.position.y, surface);
    this.updateHud();
    this.scene.render();
  }

  private updateHud(): void {
    const meal = document.getElementById('meal-counter');
    if (meal) meal.textContent = `已滤食 ${this.fish.eatenCount} 条`;
    const breath = document.getElementById('breath-assist-fill');
    if (breath) breath.style.width = `${Math.round(this.breath.air * 100)}%`;
    if (this.config.debug) {
      const debug = document.getElementById('debug-overlay');
      if (debug) {
        debug.textContent = [
          'Engine  Babylon.js + Havok',
          `FPS     ${this.engine.getFps().toFixed(0)}`,
          `State   ${this.player.state}`,
          `Depth   ${Math.max(0, -this.player.y).toFixed(1)} m`,
          `Speed   ${this.player.speed().toFixed(2)} m/s`,
          `Fish    ${this.fish.vehicles.length - this.fish.eatenCount}/${this.fish.vehicles.length}`,
          `Roll    0.000 (world-up locked)`,
        ].join('\n');
      }
    }
  }

  private logEvent(type: string, data: Record<string, unknown> = {}): void {
    this.events.push({ t: this.simTime, type, ...data });
    if (this.events.length > 500) this.events.shift();
  }

  private setHint(text: string): void {
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = text;
  }

  private exposeDebugInterface(): void {
    const self = this;
    (window as unknown as { __WHALE_SIM__: unknown }).__WHALE_SIM__ = {
      ready: false,
      engine: 'babylon-havok',
      game: self,
      player: this.player,
      camera: this.cameraRig.camera,
      get cameraMode() { return self.cameraRig.mode; },
      get cameraFollowYaw() { return self.cameraRig.followYaw; },
      get cameraViewYaw() { return self.cameraRig.viewYaw; },
      get visualPlayerRoll() { return 0; },
      breath: this.breath,
      ocean: this.ocean,
      fish: this.fish,
      bubbleNet: this.bubbleNet,
      surfaceLife: this.world,
      audio: this.audio,
      events: this.events,
      metrics: this.metrics,
      rigTelemetry: this.rigTelemetry,
      physics: 'Havok V2',
      get quality() { return self.quality; },
    };
  }

  private readonly onResize = (): void => this.engine.resize();
  private readonly onVisibility = (): void => {
    if (document.hidden) this.pause(true);
  };
  private readonly onPointerLockChange = (): void => {
    if (this.running && !document.pointerLockElement && !this.paused) this.pause(true);
  };
}
