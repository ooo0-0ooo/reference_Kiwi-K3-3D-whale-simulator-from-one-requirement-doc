/**
 * AudioSystem — 全程序化 Web Audio（无任何外部音频文件）。
 *
 * 总线：Master → Environment / Whale / Fish-Bubbles / Music（各 GainNode 独立音量）。
 * 水上/水下：master 低通 + 混响量交叉淡化（visual-audio §7.2）。
 * 座头鲸是须鲸，不做声呐扫描（SCI-05）；玩家发声为短社会性叫声（程序化合成）。
 * 远方回应：延迟 = 距离 / 游戏化声速（60 m/s）；PannerNode(HRTF) 定方位，
 * 距离衰减 + 深度低通；调度信息暴露给 E2E 断言。
 */

import { scheduleConnectionTheme, type SongThemeVariant } from './WhaleSong.js';

export interface ReplySchedule {
  delaySeconds: number;
  azimuthDeg: number;
  distanceMeters: number;
  gain: number;
  /** 游戏内计划发声时刻（simTime 秒） */
  dueAt: number;
}

/** 游戏化声速（真实 1500 m/s 等待过久；60 m/s → 300–500m 延迟 5–8.3 秒） */
export const GAME_SOUND_SPEED = 60;

interface Buses {
  master: GainNode;
  env: GainNode;
  whale: GainNode;
  fishBubbles: GainNode;
  music: GainNode;
}

export class AudioSystem {
  private ctx: AudioContext | null = null;
  private buses: Buses | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private envUnderwaterGain: GainNode | null = null;
  private envSurfaceGain: GainNode | null = null;
  private underwater = false;
  private startedLoops = false;
  private musicStarted = false;
  private nextMusicAt = 0;
  private musicPhrase = 0;

  /** 回应调度信息（E2E 断言用），无调度时为 null */
  replySchedule: ReplySchedule | null = null;

  get contextState(): string {
    return this.ctx?.state ?? 'suspended';
  }

  get isUnlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  get isMusicPlaying(): boolean {
    return this.musicStarted && this.ctx?.state === 'running';
  }

  /** 首次用户手势调用：创建/恢复 AudioContext 并启动环境声 */
  async unlock(): Promise<void> {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.buildGraph();
    }
    if (this.ctx.state !== 'running') {
      await this.ctx.resume().catch(() => undefined);
    }
    if (!this.startedLoops && this.ctx.state === 'running') {
      this.startAmbientLoops();
      this.startedLoops = true;
    }
  }

  suspend(): void {
    void this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    void this.ctx?.resume().catch(() => undefined);
  }

  private buildGraph(): void {
    const ctx = this.ctx!;
    const master = ctx.createGain();
    master.gain.value = 0.9;

    this.masterFilter = ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 16000;
    this.masterFilter.Q.value = 0.4;

    // 简单混响：程序化脉冲响应（噪声指数衰减）
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulseResponse(1.6, 2.8);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.06;

    const mkBus = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(this.masterFilter!);
      // 混响发送
      const send = ctx.createGain();
      send.gain.value = 0.5;
      g.connect(send);
      send.connect(this.reverbGain!);
      return g;
    };
    const buses: Buses = {
      master,
      env: mkBus(0.5),
      whale: mkBus(0.9),
      fishBubbles: mkBus(0.6),
      music: mkBus(0.24),
    };
    this.buses = buses;

    this.masterFilter.connect(master);
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(master);
    master.connect(ctx.destination);
  }

  private makeImpulseResponse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  /** 循环噪声缓冲（首尾交叉淡化，无接缝爆音） */
  private makeNoiseBuffer(seconds: number, brown: boolean): AudioBuffer {
    const ctx = this.ctx!;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(1, len, rate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * white) / 1.02;
        d[i] = last * 3.5;
      } else {
        d[i] = white;
      }
    }
    // 首尾 200ms 交叉淡化保证循环无缝
    const fade = Math.floor(rate * 0.2);
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      const j = len - fade + i;
      const blended = d[j]! * (1 - t) + d[i]! * t;
      d[j] = blended;
      d[i] = blended;
    }
    return buf;
  }

  private startAmbientLoops(): void {
    const ctx = this.ctx!;
    // 水下环境：棕噪声 + 低通
    const uw = ctx.createBufferSource();
    uw.buffer = this.makeNoiseBuffer(4, true);
    uw.loop = true;
    const uwFilter = ctx.createBiquadFilter();
    uwFilter.type = 'lowpass';
    uwFilter.frequency.value = 320;
    this.envUnderwaterGain = ctx.createGain();
    this.envUnderwaterGain.gain.value = this.underwater ? 0.5 : 0.06;
    uw.connect(uwFilter);
    uwFilter.connect(this.envUnderwaterGain);
    this.envUnderwaterGain.connect(this.buses!.env);
    uw.start();

    // 水面波浪：白噪声带通 + 慢 LFO
    const sf = ctx.createBufferSource();
    sf.buffer = this.makeNoiseBuffer(3.3, false);
    sf.loop = true;
    const sfFilter = ctx.createBiquadFilter();
    sfFilter.type = 'bandpass';
    sfFilter.frequency.value = 700;
    sfFilter.Q.value = 0.6;
    this.envSurfaceGain = ctx.createGain();
    this.envSurfaceGain.gain.value = this.underwater ? 0.02 : 0.28;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.08;
    lfo.connect(lfoGain);
    lfoGain.connect(this.envSurfaceGain.gain);
    sf.connect(sfFilter);
    sfFilter.connect(this.envSurfaceGain);
    this.envSurfaceGain.connect(this.buses!.env);
    sf.start();
    lfo.start();
    this.startHealingMusic();
  }

  /** 低频泛音床 + 稀疏五声音阶，不抢鲸歌与水声的注意力。 */
  private startHealingMusic(): void {
    const ctx = this.ctx!;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 720;
    padFilter.Q.value = 0.45;
    padFilter.connect(this.buses!.music);
    const partials: ReadonlyArray<readonly [number, OscillatorType, number, number]> = [
      [73.42, 'sine', 0.12, 0.017],
      [110.0, 'sine', 0.075, 0.023],
      [146.83, 'triangle', 0.025, 0.013],
    ];
    for (const [frequency, type, level, driftHz] of partials) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = frequency;
      const gain = ctx.createGain();
      gain.gain.value = level;
      const drift = ctx.createOscillator();
      drift.frequency.value = driftHz;
      const driftGain = ctx.createGain();
      driftGain.gain.value = level * 0.28;
      drift.connect(driftGain);
      driftGain.connect(gain.gain);
      osc.connect(gain);
      gain.connect(padFilter);
      osc.start();
      drift.start();
    }
    this.musicStarted = true;
    this.nextMusicAt = ctx.currentTime + 0.8;
    this.scheduleMusicAhead();
  }

  private scheduleMusicAhead(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicStarted || ctx.state !== 'running') return;
    while (this.nextMusicAt < ctx.currentTime + 8) {
      this.scheduleHealingPhrase(this.nextMusicAt, this.musicPhrase++);
      this.nextMusicAt += 7.5;
    }
  }

  private scheduleHealingPhrase(start: number, phrase: number): void {
    const ctx = this.ctx!;
    const phrases: ReadonlyArray<ReadonlyArray<number>> = [
      [220.0, 293.66, 246.94, 329.63],
      [196.0, 246.94, 293.66, 220.0],
      [164.81, 220.0, 246.94, 293.66],
    ];
    const notes = phrases[phrase % phrases.length]!;
    for (let i = 0; i < notes.length; i++) {
      const t = start + i * 1.55;
      const duration = 2.7;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0.0001, t);
      envelope.gain.exponentialRampToValueAtTime(i === 0 ? 0.085 : 0.055, t + 0.42);
      envelope.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      filter.connect(envelope);
      envelope.connect(this.buses!.music);
      for (const [ratio, level] of [[1, 1], [2.005, 0.16]] as const) {
        const osc = ctx.createOscillator();
        osc.type = ratio === 1 ? 'sine' : 'triangle';
        osc.frequency.value = notes[i]! * ratio;
        const gain = ctx.createGain();
        gain.gain.value = level;
        osc.connect(gain);
        gain.connect(filter);
        osc.start(t);
        osc.stop(t + duration + 0.05);
      }
    }
  }

  /** 水上/水下切换：master 低通 + 混响量 + 环境层交叉淡化 */
  setUnderwater(under: boolean): void {
    if (!this.ctx || this.underwater === under) return;
    this.underwater = under;
    const t = this.ctx.currentTime;
    const ramp = (p: AudioParam, v: number, tc = 0.45): void => {
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(v, t + tc);
    };
    ramp(this.masterFilter!.frequency, under ? 750 : 16000, 0.5);
    ramp(this.reverbGain!.gain, under ? 0.32 : 0.06);
    if (this.envUnderwaterGain) ramp(this.envUnderwaterGain.gain, under ? 0.5 : 0.06);
    if (this.envSurfaceGain) ramp(this.envSurfaceGain.gain, under ? 0.02 : 0.28);
  }

  /** 每帧更新听者位姿（相机） */
  updateListener(px: number, py: number, pz: number, fx: number, fy: number, fz: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    if ('positionX' in l && l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(px, t, 0.05);
      l.positionY.setTargetAtTime(py, t, 0.05);
      l.positionZ.setTargetAtTime(pz, t, 0.05);
      l.forwardX.setTargetAtTime(fx, t, 0.05);
      l.forwardY.setTargetAtTime(fy, t, 0.05);
      l.forwardZ.setTargetAtTime(fz, t, 0.05);
      l.upX.setTargetAtTime(0, t, 0.05);
      l.upY.setTargetAtTime(1, t, 0.05);
      l.upZ.setTargetAtTime(0, t, 0.05);
    } else {
      l.setPosition(px, py, pz);
      l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
    this.scheduleMusicAhead();
  }

  /** 定向 panner：只承担方向（HRTF），距离衰减由增益/滤波手动控制 */
  private makeDirectionalPanner(azimuthDeg: number, radius: number): PannerNode {
    const ctx = this.ctx!;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'linear';
    p.refDistance = radius;
    p.maxDistance = 100000;
    p.rolloffFactor = 0;
    const a = (azimuthDeg * Math.PI) / 180;
    p.positionX.value = Math.sin(a) * radius;
    p.positionY.value = 0;
    p.positionZ.value = Math.cos(a) * radius;
    return p;
  }

  /** 尾拍 whoosh：噪声 + 带通扫频，随尾拍强度 */
  playStrokeWhoosh(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(180 + 300 * intensity, t);
    bp.frequency.exponentialRampToValueAtTime(90, t + 0.55);
    const g = ctx.createGain();
    const peak = 0.12 + 0.3 * intensity;
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.buses!.whale);
    src.start(t);
    src.stop(t + 0.7);
  }

  /** 呼气：双孔喷发声（白噪声突发，略高通）；holes 供定位（取中点即可，双孔相距 0.76m） */
  playExhale(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.buses!.whale);
    src.start(t);
    src.stop(t + 0.55);
  }

  /** 吸气：更短、更低沉 */
  playInhale(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 480;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.buses!.whale);
    src.start(t);
    src.stop(t + 0.6);
  }

  /** 入水冲击：低频 thump + 噪声 */
  playSplash(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const k = Math.min(1.5, Math.max(0.4, intensity / 7));
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2600, t);
    lp.frequency.exponentialRampToValueAtTime(320, t + 0.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.7 * k, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    src.connect(lp);
    lp.connect(g);
    g.connect(this.buses!.whale);
    src.start(t);
    src.stop(t + 1.0);
    // 低频冲击
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, t);
    og.gain.exponentialRampToValueAtTime(0.4 * k, t + 0.03);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    osc.connect(og);
    og.connect(this.buses!.whale);
    osc.start(t);
    osc.stop(t + 0.65);
  }

  /** 吐泡：一串短促气泡 blip */
  playBubbles(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    for (let i = 0; i < 7; i++) {
      const t = t0 + i * (0.05 + Math.random() * 0.05);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f0 = 500 + Math.random() * 700;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * (1.3 + Math.random() * 0.5), t + 0.06);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.connect(g);
      g.connect(this.buses!.fishBubbles);
      osc.start(t);
      osc.stop(t + 0.1);
    }
  }

  /** 鲸体撞开鱼时的短促水压声；体型越大，音高越低。 */
  playFishImpact(intensity: number, fishScale: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const strength = Math.min(1, Math.max(0.15, intensity / 7));
    const sizeT = Math.min(1, Math.max(0, (fishScale - 1) / 3.1));
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(1050 - sizeT * 680, t);
    bp.frequency.exponentialRampToValueAtTime(420 - sizeT * 170, t + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.06 + strength * 0.13, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.buses!.fishBubbles);
    src.start(t);
    src.stop(t + 0.34);
    if (sizeT > 0.35) {
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(115 - sizeT * 42, t);
      thump.frequency.exponentialRampToValueAtTime(58, t + 0.22);
      const thumpGain = ctx.createGain();
      thumpGain.gain.setValueAtTime(0.0001, t);
      thumpGain.gain.exponentialRampToValueAtTime(0.035 + strength * 0.06, t + 0.02);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      thump.connect(thumpGain);
      thumpGain.connect(this.buses!.fishBubbles);
      thump.start(t);
      thump.stop(t + 0.3);
    }
  }

  playBoatImpact(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const strength = Math.min(1, Math.max(0.25, intensity / 10));
    const knock = ctx.createOscillator();
    knock.type = 'triangle';
    knock.frequency.setValueAtTime(145, t);
    knock.frequency.exponentialRampToValueAtTime(62, t + 0.28);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.12 + strength * 0.16, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    knock.connect(gain);
    gain.connect(this.buses!.fishBubbles);
    knock.start(t);
    knock.stop(t + 0.36);
  }

  playFeedingGulp(count: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105 + Math.min(35, count * 3), t);
    osc.frequency.exponentialRampToValueAtTime(48, t + 0.42);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.min(0.22, 0.07 + count * 0.018), t + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);
    osc.connect(gain);
    gain.connect(this.buses!.whale);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  /** 闭口后海水从鲸须板间被挤出的宽带水流。 */
  playFilterRush(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    this.noiseBuffer ??= this.makeNoiseBuffer(1.5, false);
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.55;
    filter.frequency.setValueAtTime(760, t);
    filter.frequency.exponentialRampToValueAtTime(210, t + 1.1);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.2, t + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.18);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.buses!.whale);
    src.start(t);
    src.stop(t + 1.2);
  }

  /**
   * 座头鲸短社会性叫声（程序化合成，SCI-05 禁止声呐）：
   * 基频扫频 + 谐波 + 颤音 + 低通，时长 0.8–1.5s。
   */
  private synthCall(startTime: number, baseF0: number, duration: number, peakGain: number, destination: AudioNode, lpFreq: number): void {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = lpFreq;
    const g = ctx.createGain();
    const t = startTime;
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(peakGain, t + 0.1);
    g.gain.setValueAtTime(peakGain, t + duration - 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    lp.connect(g);
    g.connect(destination);

    // 基频轮廓：上扫 → 顶 → 下落（社会性叫声典型弧形）
    const partials: Array<[number, number]> = [
      [1, 1.0],
      [2.01, 0.28],
      [3.02, 0.1],
    ];
    for (const [mult, amp] of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f = (v: number): number => v * mult * (0.995 + Math.random() * 0.01);
      osc.frequency.setValueAtTime(f(baseF0), t);
      osc.frequency.exponentialRampToValueAtTime(f(baseF0 * 2.1), t + duration * 0.35);
      osc.frequency.exponentialRampToValueAtTime(f(baseF0 * 1.25), t + duration * 0.9);
      // 颤音
      const vib = ctx.createOscillator();
      vib.frequency.value = 5.2;
      const vibG = ctx.createGain();
      vibG.gain.value = baseF0 * mult * 0.03;
      vib.connect(vibG);
      vibG.connect(osc.frequency);
      const pg = ctx.createGain();
      pg.gain.value = amp;
      osc.connect(pg);
      pg.connect(lp);
      osc.start(t);
      osc.stop(t + duration + 0.05);
      vib.start(t);
      vib.stop(t + duration + 0.05);
    }
  }

  private playConnectionTheme(
    variant: SongThemeVariant,
    destination: AudioNode,
    frequencyScale: number,
    gainScale: number,
    lpFreq: number,
  ): void {
    const ctx = this.ctx!;
    const startedAt = ctx.currentTime;
    for (const event of scheduleConnectionTheme(variant)) {
      this.synthCall(
        startedAt + event.at,
        event.unit.baseHz * frequencyScale,
        event.unit.duration,
        event.unit.gain * gainScale,
        destination,
        lpFreq,
      );
    }
  }

  /** 玩家发声（E）：中短社会性叫声 */
  playPlayerCall(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.synthCall(ctx.currentTime, 150, 1.15, 0.5, this.buses!.whale, 1400);
  }

  /** 深水连接主题：共享明确轮廓，但不是语言翻译或声呐。 */
  playPlayerTheme(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.playConnectionTheme('player', this.buses!.whale, 1, 1, 1250);
  }

  /**
   * 远方回应：方位 + 距离衰减 + 深度低通。
   * @param depthMeters 发声鲸所在深度（越深低通越重）
   */
  playDistantCall(azimuthDeg: number, distanceMeters: number, depthMeters: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const panner = this.makeDirectionalPanner(azimuthDeg, 10);
    const g = ctx.createGain();
    g.gain.value = this.replyGainFor(distanceMeters);
    panner.connect(g);
    g.connect(this.buses!.whale);
    const lpFreq = 900 - Math.min(550, depthMeters * 14);
    this.synthCall(ctx.currentTime, 105, 1.45, 0.9, panner, lpFreq);
  }

  /** 远方鲸保留玩家主题的 anchor phrase，并在收尾处做有界变奏。 */
  playDistantTheme(azimuthDeg: number, distanceMeters: number, depthMeters: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const panner = this.makeDirectionalPanner(azimuthDeg, 10);
    const g = ctx.createGain();
    g.gain.value = this.replyGainFor(distanceMeters);
    panner.connect(g);
    g.connect(this.buses!.whale);
    const lpFreq = 880 - Math.min(520, depthMeters * 12);
    this.playConnectionTheme('reply', panner, 0.86, 0.9, lpFreq);
  }

  /** 距离衰减（保证 < 1） */
  replyGainFor(distanceMeters: number): number {
    return Math.min(0.85, 26 / Math.max(30, distanceMeters));
  }

  /** 登记回应调度（Game 计算延迟后调用；E2E 读取该字段断言） */
  setReplySchedule(azimuthDeg: number, distanceMeters: number, dueAt: number): ReplySchedule {
    this.replySchedule = {
      delaySeconds: distanceMeters / GAME_SOUND_SPEED,
      azimuthDeg,
      distanceMeters,
      gain: this.replyGainFor(distanceMeters),
      dueAt,
    };
    return this.replySchedule;
  }

  clearReplySchedule(): void {
    this.replySchedule = null;
  }
}
