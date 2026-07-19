/**
 * WhaleMotor — 鲸体运动纯逻辑层。
 *
 * 不 import three.js；输入是意图，输出是期望位姿与事件。
 * 关键规则（对应 SCI-01/15 与 MOVE-001~005）：
 *  - 推进脉冲与尾拍相位耦合，不做恒速平移；
 *  - 松开推进后按水阻滑行；
 *  - 转向率随速度缩放，低速不能原地快速旋转；
 *  - 张口突进显著增大阻力，1 秒内速度明显下降；
 *  - 跃水需要水下蓄力 + 破水角速度，出水后只受重力。
 */

export interface WhaleInput {
  /** 0..1 尾拍意图（W） */
  stroke: number;
  /** 0..1 减速意图（S） */
  brake: number;
  /** -1..1 偏航意图（A 左转为正 / D 右转为负） */
  yaw: number;
  /** -1..1 俯仰意图（Space 上浮为正，Ctrl 下潜为负） */
  pitch: number;
  /** Shift 强力尾拍 */
  powerStroke: boolean;
  vocalize: boolean;
  bubble: boolean;
  lungeFeed: boolean;
}

export const NEUTRAL_INPUT: WhaleInput = {
  stroke: 0,
  brake: 0,
  yaw: 0,
  pitch: 0,
  powerStroke: false,
  vocalize: false,
  bubble: false,
  lungeFeed: false,
};

export type SwimState =
  | 'idle'
  | 'cruise'
  | 'glide'
  | 'burst'
  | 'airborne'
  | 'lunge'
  | 'filter';

/** 水面接触状态（带迟滞，见 hysteresis） */
export type WaterContact = 'submerged' | 'surface' | 'air';

export interface MotorEnvironment {
  /** 水面统一采样（OceanSurface） */
  waterHeight(x: number, z: number, time: number): number;
  /** 海床高度（y 坐标，负值向下） */
  floorHeight(x: number, z: number): number;
}

export interface MotorEvents {
  /** 破水而出（进入空中） */
  onBreachExit?: (exitSpeed: number) => void;
  /** 重新入水，返回冲击速度 */
  onWaterEntry?: (impactSpeed: number) => void;
  /** 每次尾拍周期回绕（用于摆动音效/动画同步） */
  onStrokeCycle?: (intensity: number) => void;
  onLungeStart?: () => void;
  onFilterStart?: () => void;
  onFilterEnd?: () => void;
}

export interface WhaleMotorParams {
  /** 体长（米），成年雄性座头鲸 */
  bodyLength: number;
  /** 漂浮时中心在水线下的深度 */
  floatDraft: number;
  cruiseThrust: number;
  burstThrust: number;
  /** 线性/二次水阻系数 */
  dragLinear: number;
  dragQuadratic: number;
  /** 张口突进时的附加二次阻力（保证 1s 内速度掉 ≥30%） */
  lungeDragQuadratic: number;
  brakeDrag: number;
  cruiseStrokeHz: number;
  burstStrokeHz: number;
  maxYawRate: number;
  /** 转向参考速度：达到此速度才有满转向率 */
  turnRefSpeed: number;
  maxPitch: number;
  pitchRate: number;
  gravity: number;
  /** 跃水最小离水速度 */
  breachMinSpeed: number;
  burstCapacity: number;
  burstDrain: number;
  burstRegen: number;
}

export function defaultMotorParams(): WhaleMotorParams {
  return {
    bodyLength: 13.5,
    floatDraft: 1.1,
    cruiseThrust: 2.5,
    burstThrust: 10.5,
    dragLinear: 0.42,
    dragQuadratic: 0.035,
    lungeDragQuadratic: 0.55,
    brakeDrag: 1.4,
    cruiseStrokeHz: 0.55,
    burstStrokeHz: 1.0,
    maxYawRate: 1.18,
    turnRefSpeed: 1.35,
    maxPitch: 1.15,
    pitchRate: 2.25,
    gravity: 9.8,
    breachMinSpeed: 4.2,
    burstCapacity: 4.5,
    burstDrain: 1.0,
    burstRegen: 0.35,
  };
}

export class WhaleMotor {
  readonly params: WhaleMotorParams;
  private readonly env: MotorEnvironment;
  private readonly events: MotorEvents;

  // —— 模拟状态 ——
  x = 0; y = -6; z = 0;
  vx = 0; vy = 0; vz = 0;
  yaw = 0; pitch = 0; roll = 0;
  /** 视觉/生态交互体积；外观模型可在初始化后覆盖，运动方程不依赖它。 */
  bodyRadius = 2.25;
  bodyHalfLength = 7.2;
  blowholeForward = 3.1;
  blowholeHeight = 1.25;
  blowholeHalfSpacing = 0.38;
  yawRate = 0;
  verticalIntent = 0;
  tailPhase = 0;
  strokeIntensity = 0;
  /** 当前推进力（调试用） */
  thrustNow = 0;
  state: SwimState = 'idle';
  contact: WaterContact = 'submerged';
  burstEnergy: number;
  /** 低空气辅助权重 0..1，由 Game 根据 BreathSystem 设置 */
  lowAirAssist = 0;
  /** 张口/喉腹 0..1（驱动下颌骨与喉腹变形） */
  mouthOpen = 0;
  throatInflate = 0;
  /** 本步是否请求了气泡/发声（由 Game 消费一次后清除） */
  bubbleRequested = false;
  vocalizeRequested = false;
  /** 模拟内时间 */
  time = 0;

  private lungeTimer = 0;
  private filterTimer = 0;
  private prevContact: WaterContact = 'submerged';
  private readonly hysteresis = 0.18;

  constructor(env: MotorEnvironment, events: MotorEvents = {}, params = defaultMotorParams()) {
    this.env = env;
    this.events = events;
    this.params = params;
    this.burstEnergy = params.burstCapacity;
  }

  speed(): number {
    return Math.hypot(this.vx, this.vy, this.vz);
  }

  horizontalSpeed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  forwardX(): number { return Math.sin(this.yaw) * Math.cos(this.pitch); }
  forwardY(): number { return Math.sin(this.pitch); }
  forwardZ(): number { return Math.cos(this.yaw) * Math.cos(this.pitch); }

  /** 呼吸孔（两个，头顶左右各一）在世界坐标的高度采样点 */
  blowholeOffsets(): ReadonlyArray<readonly [number, number, number]> {
    // 体轴局部坐标：x 前 / y 上 / z 右
    return [
      [this.blowholeForward, this.blowholeHeight, -this.blowholeHalfSpacing],
      [this.blowholeForward, this.blowholeHeight, this.blowholeHalfSpacing],
    ];
  }

  blowholeWorldHeight(index: 0 | 1): number {
    const [fx, uy, rz] = this.blowholeOffsets()[index]!;
    // 刚体变换：yaw 绕 Y，pitch 绕局部 Z 轴近似（小幅 roll 忽略）
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const lx = fx * cp - uy * sp;
    const ly = fx * sp + uy * cp;
    const wx = lx * sy + rz * cy;
    const wz = lx * cy - rz * sy;
    return this.y + ly + 0 * wx + 0 * wz;
  }

  private lungeRequested = false;

  requestLunge(): void {
    this.lungeRequested = true;
  }

  update(dt: number, input: WhaleInput): void {
    const p = this.params;
    this.time += dt;

    // ---------- 状态机：跃水 / 突进 ----------
    const waterH = this.env.waterHeight(this.x, this.z, this.time);
    const depth = waterH - this.y; // 正值=在水下

    // 接触状态（迟滞）
    if (this.y > waterH + this.hysteresis) this.contact = 'air';
    else if (this.y < waterH - this.hysteresis) this.contact = 'submerged';
    else this.contact = 'surface';

    if (this.contact === 'air' && this.prevContact !== 'air') {
      // 高跃而非飞行：离水瞬间获得一次明确上冲，之后不再持续补充升力。
      if (input.pitch > 0.1) this.vy = Math.max(this.vy, 8.5);
      this.events.onBreachExit?.(this.speed());
    }
    if (this.contact !== 'air' && this.prevContact === 'air') {
      this.events.onWaterEntry?.(Math.abs(this.vy) + this.horizontalSpeed() * 0.3);
      // 入水能量损失
      this.vx *= 0.55; this.vy *= 0.25; this.vz *= 0.55;
    }
    this.prevContact = this.contact;

    // ---------- 突进/滤水状态 ----------
    if (this.lungeRequested && (this.state === 'cruise' || this.state === 'glide' || this.state === 'burst' || this.state === 'idle') && this.contact !== 'air') {
      this.state = 'lunge';
      this.lungeTimer = 0;
      // 吞入瞬间停止尾拍——真实须鲸突进时不再划水
      this.strokeIntensity = 0;
      this.events.onLungeStart?.();
    }
    this.lungeRequested = false;

    if (this.state === 'lunge') {
      this.lungeTimer += dt;
      this.mouthOpen = Math.min(1, this.mouthOpen + dt / 0.3);
      this.throatInflate = Math.min(1, this.throatInflate + dt / 0.8);
      // 吞水弧线按时间走完（张口→扩喉→减速），不因速度骤降提前闭口——
      // 否则 1.9m/s 入场时张口只到 0.5 就被迫滤水，吞水动作不可见
      if (this.lungeTimer > 1.1) {
        this.state = 'filter';
        this.filterTimer = 0;
        this.events.onFilterStart?.();
      }
    } else if (this.state === 'filter') {
      this.filterTimer += dt;
      this.mouthOpen = Math.max(0, this.mouthOpen - dt / 1.2);
      this.throatInflate = Math.max(0, this.throatInflate - dt / 1.6);
      if (this.mouthOpen <= 0) {
        this.state = 'glide';
        this.events.onFilterEnd?.();
      }
    } else {
      this.mouthOpen = Math.max(0, this.mouthOpen - dt / 0.5);
      this.throatInflate = Math.max(0, this.throatInflate - dt / 0.8);
    }

    const feeding = this.state === 'lunge' || this.state === 'filter';

    // ---------- 尾拍与推进 ----------
    const wantStroke = input.stroke > 0.05 && !feeding;
    this.strokeIntensity += ((wantStroke ? input.stroke : 0) - this.strokeIntensity) * Math.min(1, dt * 3.5);

    const bursting = wantStroke && input.powerStroke && this.burstEnergy > 0.05;
    const hz = bursting ? p.burstStrokeHz : p.cruiseStrokeHz;
    const prevPhase = this.tailPhase;
    this.tailPhase += Math.PI * 2 * hz * dt * (0.4 + 0.6 * this.strokeIntensity);
    if (this.tailPhase >= Math.PI * 2) {
      this.tailPhase -= Math.PI * 2;
      if (this.strokeIntensity > 0.1) this.events.onStrokeCycle?.(this.strokeIntensity);
    }
    void prevPhase;

    if (bursting) this.burstEnergy = Math.max(0, this.burstEnergy - p.burstDrain * dt);
    else this.burstEnergy = Math.min(p.burstCapacity, this.burstEnergy + p.burstRegen * dt);

    // 推进脉冲：与尾拍相位耦合，下拍（sin 正半周）为主
    const strokeWave = Math.max(0, Math.sin(this.tailPhase));
    const pulse = 0.25 + 0.75 * strokeWave * strokeWave;
    const baseThrust = bursting ? p.burstThrust : p.cruiseThrust;
    let thrust = baseThrust * this.strokeIntensity * pulse;
    if (this.contact === 'air') thrust = 0;
    this.thrustNow = thrust;

    // ---------- 转向 ----------
    const spd = this.speed();
    const speedFactor = Math.min(1, spd / p.turnRefSpeed);
    const feedingYawMul = feeding ? 0.35 : 1;
    // 静止时仍允许缓慢调整朝向；速度起来后才获得完整转向权威。
    // 低速仍保留巨物惯性，但巡航段改为线性增益：按下 A/D 后更早获得可感知转向，
    // 不再等到接近最高速度才突然变灵敏。
    const steeringAuthority = 0.38 + 0.62 * speedFactor;
    const targetYawRate = input.yaw * p.maxYawRate * steeringAuthority * feedingYawMul;
    this.yawRate += (targetYawRate - this.yawRate) * Math.min(1, dt * 10.5);
    this.yaw += this.yawRate * dt;
    // 鲸体已经转向时，胸鳍和身体侧向水动力会把旧速度方向拉向新朝向。
    // 只改方向、不凭空增加速度，避免出现“身体转了但仍沿旧直线滑行”。
    if (this.contact !== 'air' && Math.abs(input.yaw) > 0.05) {
      const horizontalSpeed = Math.hypot(this.vx, this.vz);
      if (horizontalSpeed > 0.12) {
        let dirX = Math.sin(this.yaw) * Math.cos(this.pitch);
        let dirZ = Math.cos(this.yaw) * Math.cos(this.pitch);
        const dirLength = Math.hypot(dirX, dirZ) || 1;
        dirX /= dirLength;
        dirZ /= dirLength;
        const curveResponse = (2.8 + speedFactor * 2.4) * Math.min(1, Math.abs(input.yaw));
        const curveBlend = 1 - Math.exp(-curveResponse * dt);
        this.vx += (dirX * horizontalSpeed - this.vx) * curveBlend;
        this.vz += (dirZ * horizontalSpeed - this.vz) * curveBlend;
      }
    }

    // 低速补偿俯仰权重（低空气辅助：逐步削弱下潜输入、增强上浮趋势，但不接管偏航）
    let pitchInput = input.pitch;
    if (pitchInput < 0) pitchInput *= 1 - this.lowAirAssist * 0.85;
    const targetPitch = pitchInput * p.maxPitch;
    const pr = p.pitchRate * (0.65 + 0.35 * speedFactor);
    const dp = targetPitch - this.pitch;
    this.pitch += Math.max(-pr * dt, Math.min(pr * dt, dp));
    if (this.contact === 'air') {
      // 空中逐渐展平，形成鲸体保持水平动量的滑翔姿态。
      this.pitch += (0.02 - this.pitch) * Math.min(1, dt * 0.95);
    }
    // 侧倾只服务于水平转向。上浮/下潜时主动扶正，否则转向残留会让鲸
    // 看起来像只有半边身体在抬升，尤其在第三人称侧后方视角下很明显。
    this.verticalIntent = Math.min(1, Math.abs(pitchInput));
    const horizontalBank = Math.pow(1 - this.verticalIntent, 3);
    const rollTarget = this.yawRate * 0.9 * speedFactor * horizontalBank;
    if (this.verticalIntent > 0.05) this.roll = 0;
    else this.roll += (rollTarget - this.roll) * Math.min(1, dt * 3.2);

    // ---------- 受力积分 ----------
    const fx = this.forwardX(), fy = this.forwardY(), fz = this.forwardZ();
    let ax = fx * thrust, ay = fy * thrust, az = fz * thrust;

    if (this.contact === 'air') {
      // 跃水后的展体滑翔：降低有效下坠、保留水平速度，但没有持续飞行升力。
      ay -= p.gravity * 0.58;
      ax -= this.vx * 0.055;
      ay -= this.vy * 0.075;
      az -= this.vz * 0.055;
    } else {
      // 水阻：线性 + 二次；刹车附加；突进附加
      const v = Math.max(spd, 1e-6);
      let dragCoef = p.dragLinear + p.dragQuadratic * v;
      if (input.brake > 0.05) dragCoef += p.brakeDrag * input.brake;
      if (this.state === 'lunge') dragCoef += p.lungeDragQuadratic * v;
      if (this.state === 'filter') dragCoef += p.lungeDragQuadratic * v * 0.4;
      const drag = dragCoef * v;
      ax -= (this.vx / v) * drag;
      ay -= (this.vy / v) * drag;
      az -= (this.vz / v) * drag;

      // Space / Ctrl 同时是姿态和垂直游动意图。直接给温和加速度，确保静止时
      // 也能立即感到上浮/下潜；速度越高，主要运动仍来自鲸头朝向和尾拍推力。
      const verticalAuthority = 5.8 - speedFactor * 1.15;
      ay += pitchInput * verticalAuthority;

      // 海面漂浮弹簧：只在接近水面的带状区域内生效；主动下潜时松开
      if (depth > -p.floatDraft && depth < p.floatDraft * 2.2 && this.vy <= p.breachMinSpeed && Math.abs(pitchInput) < 0.15) {
        const floatY = waterH - p.floatDraft;
        const spring = (floatY - this.y) * 2.2;
        ay += spring;
        // 近水面阻尼垂直速度，避免抖动
        ay -= this.vy * 1.4;
      }
      // 微弱正浮力（座头鲸接近中性浮力）
      ay += 0.06;
    }

    this.vx += ax * dt; this.vy += ay * dt; this.vz += az * dt;
    this.vy = Math.max(-11.5, Math.min(10.5, this.vy));
    this.x += this.vx * dt; this.y += this.vy * dt; this.z += this.vz * dt;

    // ---------- 海床与边界 ----------
    const floor = this.env.floorHeight(this.x, this.z);
    if (this.y < floor + 2.2) {
      this.y = floor + 2.2;
      if (this.vy < 0) this.vy = 0;
    }

    // ---------- 状态归类 ----------
    if (!feeding) {
      if (this.contact === 'air') this.state = 'airborne';
      else if (bursting) this.state = 'burst';
      else if (this.strokeIntensity > 0.15) this.state = 'cruise';
      else if (spd > 0.6) this.state = 'glide';
      else this.state = 'idle';
    }

    // 一次性请求标志
    this.bubbleRequested = input.bubble;
    this.vocalizeRequested = input.vocalize;
  }
}
