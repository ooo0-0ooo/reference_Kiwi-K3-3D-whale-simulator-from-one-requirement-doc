/**
 * BreathSystem — 主动呼吸纯逻辑（SCI-03/04）。
 *
 * 两个呼吸孔都明确高于动态水面（含迟滞）才允许换气；
 * 换气先呼气后吸气；水下绝不补气。
 */

import type { WhaleMotor } from './WhaleMotor.js';
import type { MotorEnvironment } from './WhaleMotor.js';

export type BreathPhase = 'holding' | 'exhale' | 'inhale' | 'cooldown';

export interface BreathEvent {
  type: 'exhale' | 'inhale';
  /** 两个呼吸孔的世界坐标（用于双股水汽粒子与音效） */
  holes: ReadonlyArray<{ x: number; y: number; z: number }>;
}

export interface BreathParams {
  /** 肺容量：满气可潜秒数 */
  capacitySeconds: number;
  /** 呼吸孔出水判定余量（米），含迟滞 */
  clearance: number;
  exhaleSeconds: number;
  inhaleSeconds: number;
  /** 低空气阈值：进入渐进提示 */
  lowThreshold: number;
  /** 临界阈值：启用上浮辅助 */
  criticalThreshold: number;
}

export function defaultBreathParams(): BreathParams {
  return {
    capacitySeconds: 120,
    clearance: 0.12,
    exhaleSeconds: 0.45,
    inhaleSeconds: 0.6,
    lowThreshold: 0.35,
    criticalThreshold: 0.15,
  };
}

export class BreathSystem {
  readonly params: BreathParams;
  air = 1;
  phase: BreathPhase = 'holding';
  /** 0..1 低空气渐进强度（镜头/声音/身体提示用） */
  warningLevel = 0;
  /** 本步换气是否可用于补气（双孔均出水） */
  canVent = false;
  private phaseTimer = 0;
  private pendingEvents: BreathEvent[] = [];
  private readonly motor: WhaleMotor;
  private readonly env: MotorEnvironment;

  constructor(motor: WhaleMotor, env: MotorEnvironment, params = defaultBreathParams()) {
    this.motor = motor;
    this.env = env;
    this.params = params;
  }

  update(dt: number): BreathEvent[] {
    const p = this.params;
    const m = this.motor;

    // 双呼吸孔世界高度 vs 动态水面
    const waterH = this.env.waterHeight(m.x, m.z, m.time);
    const h0 = m.blowholeWorldHeight(0);
    const h1 = m.blowholeWorldHeight(1);
    this.canVent = h0 > waterH + p.clearance && h1 > waterH + p.clearance;

    // 消耗
    if (!this.canVent && this.phase === 'holding') {
      this.air = Math.max(0, this.air - dt / p.capacitySeconds);
    }

    // 换气流程：呼气 → 吸气
    if (this.canVent && this.air < 1 && this.phase === 'holding') {
      this.phase = 'exhale';
      this.phaseTimer = 0;
      this.pendingEvents.push({ type: 'exhale', holes: this.holePositions() });
    }

    switch (this.phase) {
      case 'exhale':
        this.phaseTimer += dt;
        if (this.phaseTimer >= p.exhaleSeconds) {
          this.phase = 'inhale';
          this.phaseTimer = 0;
          this.pendingEvents.push({ type: 'inhale', holes: this.holePositions() });
        }
        break;
      case 'inhale':
        this.phaseTimer += dt;
        this.air = Math.min(1, this.air + dt / p.inhaleSeconds);
        if (this.air >= 1 || !this.canVent) {
          this.phase = this.canVent ? 'cooldown' : 'holding';
          this.phaseTimer = 0;
          if (this.canVent) this.air = 1;
        }
        break;
      case 'cooldown':
        this.phaseTimer += dt;
        if (this.phaseTimer > 1.2 || !this.canVent) this.phase = 'holding';
        break;
      case 'holding':
        break;
    }

    // 出水但换气中被打断（重新下潜）→ 回到 holding
    if (!this.canVent && (this.phase === 'exhale' || this.phase === 'inhale')) {
      this.phase = 'holding';
    }

    // 渐进提示
    if (this.air <= p.criticalThreshold) this.warningLevel = 1;
    else if (this.air <= p.lowThreshold) {
      this.warningLevel = 1 - (this.air - p.criticalThreshold) / (p.lowThreshold - p.criticalThreshold);
    } else this.warningLevel = 0;

    const out = this.pendingEvents;
    this.pendingEvents = [];
    return out;
  }

  private holePositions(): BreathEvent['holes'] {
    const m = this.motor;
    const cp = Math.cos(m.pitch), sp = Math.sin(m.pitch);
    const cy = Math.cos(m.yaw), sy = Math.sin(m.yaw);
    return m.blowholeOffsets().map(([fx, uy, rz]) => {
      const lx = fx * cp - uy * sp;
      const ly = fx * sp + uy * cp;
      return {
        x: m.x + lx * sy + rz * cy,
        y: m.y + ly,
        z: m.z + lx * cy - rz * sy,
      };
    });
  }
}
