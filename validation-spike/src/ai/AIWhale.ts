/**
 * AIWhale — AI 座头鲸：复用 WhaleMotor（同一套运动逻辑，脚本化输入），
 * 状态机演示协作气泡网摄食（SCI-10）：
 *   demo_circle  绕鱼群螺旋吐泡，半径渐缩
 *   wait_player  等待玩家吐泡参与，超时继续
 *   lunge        从下方上穿鱼群张口突进（触发鱼群逃逸）
 *   regroup      失败后散开重组再来
 */

import { NEUTRAL_INPUT, WhaleMotor, type MotorEnvironment, type MotorEvents, type WhaleInput } from '../whale/WhaleMotor.js';
import type { BubbleNet } from '../fish/BubbleNet.js';

export type AIWhaleState = 'demo_circle' | 'wait_player' | 'lunge' | 'regroup';

export interface AIWhaleContext {
  /** 饵球中心 */
  baitX: number;
  baitY: number;
  baitZ: number;
  bubbleNet: BubbleNet;
  /** 玩家最近一次吐泡的 simTime（无则 -Infinity） */
  playerBubbleAt: number;
  simTime: number;
  rng: () => number;
}

const TWO_PI = Math.PI * 2;

function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r > Math.PI) r -= TWO_PI;
  if (r < -Math.PI) r += TWO_PI;
  return r;
}

export class AIWhale {
  readonly motor: WhaleMotor;
  state: AIWhaleState = 'demo_circle';
  private stateT = 0;
  private circleAngle: number;
  private circleRadius = 17;
  // 先留出一段纯巡游时间，让开场保持安静，再逐渐出现围网行为。
  private bubbleCooldown = 11;
  private readonly dirSign: 1 | -1;
  /** lunge 目标点（鱼群下方） */
  private lungeX = 0;
  private lungeY = -16;
  private lungeZ = 0;
  private lungePhase: 'approach' | 'strike' = 'approach';
  private readonly input: WhaleInput = { ...NEUTRAL_INPUT };

  constructor(env: MotorEnvironment, events: MotorEvents, opts: { startAngle: number; dirSign: 1 | -1; startX: number; startY: number; startZ: number; bodyScale?: number }) {
    this.motor = new WhaleMotor(env, events);
    this.circleAngle = opts.startAngle;
    this.dirSign = opts.dirSign;
    this.motor.x = opts.startX;
    this.motor.y = opts.startY;
    this.motor.z = opts.startZ;
    void opts.bodyScale;
  }

  /** 是否处于突进相关状态（供鱼群逃逸列表） */
  isLunging(): boolean {
    return this.motor.state === 'lunge' || this.motor.state === 'filter';
  }

  /** 计算朝目标的转向/俯仰/推进输入 */
  private steer(tx: number, ty: number, tz: number, stroke: number): void {
    const m = this.motor;
    const desiredYaw = Math.atan2(tx - m.x, tz - m.z);
    const err = wrapAngle(desiredYaw - m.yaw);
    // 偏航输入与世界航向同号：err>0 时直接请求正向偏航。
    this.input.yaw = Math.max(-1, Math.min(1, err * 1.6));
    const dx = tx - m.x;
    const dz = tz - m.z;
    const hd = Math.hypot(dx, dz);
    const dy = ty - m.y;
    this.input.pitch = Math.max(-1, Math.min(1, (dy / Math.max(3, hd)) * 2.2));
    this.input.stroke = stroke;
  }

  update(dt: number, ctx: AIWhaleContext): void {
    this.stateT += dt;
    this.bubbleCooldown -= dt;
    const m = this.motor;
    this.input.powerStroke = false;
    this.input.brake = 0;

    switch (this.state) {
      case 'demo_circle': {
        // 螺旋围网：半径渐缩 17→9，绕饵球吐泡
        this.circleRadius = Math.max(9, this.circleRadius - dt * 0.35);
        this.circleAngle += this.dirSign * dt * (m.speed() > 1 ? 0.32 : 0.18);
        const tx = ctx.baitX + Math.sin(this.circleAngle) * this.circleRadius;
        const tz = ctx.baitZ + Math.cos(this.circleAngle) * this.circleRadius;
        const ty = ctx.baitY - 2.5;
        this.steer(tx, ty, tz, 0.55);
        if (this.bubbleCooldown <= 0) {
          this.bubbleCooldown = 0.8;
          // 稀疏但连续的气泡串形成围网壁，避免把海洋铺满白色粒子。
          const hx = m.x + m.forwardX() * 3.5;
          const hz = m.z + m.forwardZ() * 3.5;
          ctx.bubbleNet.emit(hx, m.y + 0.5, hz, 7 + Math.floor(ctx.rng() * 4), 1.15);
        }
        if (this.stateT > 24) this.transition('wait_player');
        break;
      }
      case 'wait_player': {
        // 慢速绕圈等待玩家参与；吐泡变稀
        this.circleAngle += this.dirSign * dt * 0.2;
        const tx = ctx.baitX + Math.sin(this.circleAngle) * 12;
        const tz = ctx.baitZ + Math.cos(this.circleAngle) * 12;
        this.steer(tx, ctx.baitY - 2, tz, 0.35);
        if (this.bubbleCooldown <= 0) {
          this.bubbleCooldown = 1.4;
          const hx = m.x + m.forwardX() * 3.5;
          const hz = m.z + m.forwardZ() * 3.5;
          ctx.bubbleNet.emit(hx, m.y + 0.5, hz, 4, 1.0);
        }
        const playerJoined = ctx.simTime - ctx.playerBubbleAt < 9;
        if (playerJoined || this.stateT > 18) {
          // 选定鱼群下方突进点
          this.lungeX = ctx.baitX + (ctx.rng() - 0.5) * 4;
          this.lungeY = ctx.baitY - 9;
          this.lungeZ = ctx.baitZ + (ctx.rng() - 0.5) * 4;
          this.lungePhase = 'approach';
          this.transition('lunge');
        }
        break;
      }
      case 'lunge': {
        if (this.lungePhase === 'approach') {
          this.steer(this.lungeX, this.lungeY, this.lungeZ, 0.7);
          const d = Math.hypot(m.x - this.lungeX, m.y - this.lungeY, m.z - this.lungeZ);
          if (d < 4.5 || this.stateT > 14) {
            this.lungePhase = 'strike';
            this.stateT = 0;
          }
        } else {
          // 上穿鱼群：俯仰向上、强拍、到达正下方时张口突进
          this.steer(ctx.baitX, ctx.baitY + 2, ctx.baitZ, 0.9);
          this.input.pitch = 1;
          this.input.powerStroke = true;
          const under = Math.hypot(m.x - ctx.baitX, m.z - ctx.baitZ) < 7 && m.y < ctx.baitY - 2;
          if ((under && m.state !== 'lunge' && m.state !== 'filter') || (this.stateT > 1.2 && m.state !== 'lunge' && m.state !== 'filter')) {
            m.requestLunge();
          }
          if (m.state === 'glide' || m.state === 'cruise' || m.state === 'idle') {
            if (this.stateT > 4) this.transition('regroup');
          }
          if (this.stateT > 16) this.transition('regroup');
        }
        break;
      }
      case 'regroup': {
        // 散开重组：远离饵球，准备下一轮
        const away = Math.atan2(m.x - ctx.baitX, m.z - ctx.baitZ);
        const tx = ctx.baitX + Math.sin(away) * 34;
        const tz = ctx.baitZ + Math.cos(away) * 34;
        this.steer(tx, ctx.baitY - 4, tz, 0.6);
        if (this.stateT > 9) {
          this.circleRadius = 17;
          this.circleAngle = Math.atan2(m.x - ctx.baitX, m.z - ctx.baitZ);
          this.transition('demo_circle');
        }
        break;
      }
    }

    m.update(dt, this.input);
  }

  private transition(next: AIWhaleState): void {
    this.state = next;
    this.stateT = 0;
  }
}
