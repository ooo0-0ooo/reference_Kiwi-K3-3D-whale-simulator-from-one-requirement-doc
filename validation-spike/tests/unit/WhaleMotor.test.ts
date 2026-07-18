import { describe, expect, it } from 'vitest';
import { NEUTRAL_INPUT, WhaleMotor } from '../../src/whale/WhaleMotor.js';
import type { WhaleInput } from '../../src/whale/WhaleMotor.js';

const flatEnv = {
  waterHeight: () => 0,
  floorHeight: () => -80,
};

function inputOf(partial: Partial<WhaleInput>): WhaleInput {
  return { ...NEUTRAL_INPUT, ...partial };
}

function run(motor: WhaleMotor, seconds: number, input: WhaleInput): void {
  const dt = 1 / 60;
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) motor.update(dt, input);
}

describe('WhaleMotor', () => {
  it('推进与尾拍相位耦合：尾拍中推力随相位脉动，不是恒速平移', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -8;
    const samples: number[] = [];
    const dt = 1 / 240; // 细粒度采样推力波形
    for (let i = 0; i < 240 * 2; i++) {
      m.update(dt, inputOf({ stroke: 1 }));
      samples.push(m.thrustNow);
    }
    const max = Math.max(...samples);
    const min = Math.min(...samples.slice(60)); // 跳过起拍到稳态
    expect(max).toBeGreaterThan(1.0);
    expect(min).toBeLessThan(max * 0.6); // 有明确脉动谷值
  });

  it('松开推进后滑行：2 秒内不停止，速度逐渐衰减', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -8;
    run(m, 6, inputOf({ stroke: 1 }));
    const cruiseSpeed = m.speed();
    expect(cruiseSpeed).toBeGreaterThan(1.5);
    run(m, 2, NEUTRAL_INPUT);
    const after2s = m.speed();
    expect(after2s).toBeGreaterThan(cruiseSpeed * 0.3); // 没瞬停
    expect(after2s).toBeLessThan(cruiseSpeed * 0.95); // 在衰减
    run(m, 6, NEUTRAL_INPUT);
    expect(m.speed()).toBeLessThan(after2s); // 继续衰减
  });

  it('低速也能灵敏转向；高速仍保留更大的转向弧', () => {
    const slow = new WhaleMotor(flatEnv);
    slow.y = -8;
    run(slow, 3, inputOf({ yaw: 1 }));
    const slowTurn = Math.abs(slow.yaw);

    const fast = new WhaleMotor(flatEnv);
    fast.y = -8;
    run(fast, 5, inputOf({ stroke: 1 }));
    const yaw0 = fast.yaw;
    run(fast, 3, inputOf({ stroke: 1, yaw: 1 }));
    const fastTurn = Math.abs(fast.yaw - yaw0);

    expect(slowTurn).toBeGreaterThan(1.1);
    expect(slowTurn).toBeLessThan(1.7);
    expect(fastTurn).toBeGreaterThan(slowTurn * 1.8);
  });

  it('巡航中按下转向键后 0.4 秒内产生清晰航向变化', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -8;
    run(m, 5, inputOf({ stroke: 1 }));
    const yaw0 = m.yaw;
    run(m, 0.4, inputOf({ stroke: 1, yaw: 1 }));
    expect(Math.abs(m.yaw - yaw0)).toBeGreaterThan(0.08);
    expect(Math.abs(m.yawRate)).toBeGreaterThan(0.3);
  });

  it('转向会拉动实际速度方向形成弧线，不只旋转模型', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -8;
    run(m, 5, inputOf({ stroke: 1 }));
    const x0 = m.x;
    run(m, 1.2, inputOf({ stroke: 1, yaw: 1 }));
    expect(m.x - x0).toBeGreaterThan(0.45);
    const speed = Math.max(1e-6, m.horizontalSpeed());
    const velocityAlongForward = (m.vx * m.forwardX() + m.vz * m.forwardZ()) / speed;
    expect(velocityAlongForward).toBeGreaterThan(0.82);
  });

  it('转向后上浮或下潜会主动回正，不带着侧倾斜着升降', () => {
    for (const pitch of [-1, 1]) {
      const m = new WhaleMotor(flatEnv);
      m.y = -20;
      run(m, 5, inputOf({ stroke: 1 }));
      run(m, 1, inputOf({ stroke: 1, yaw: 1 }));
      const bankedRoll = Math.abs(m.roll);
      expect(bankedRoll).toBeGreaterThan(0.2);

      m.update(1 / 60, inputOf({ stroke: 1, pitch }));
      expect(m.roll).toBe(0);
    }
  });

  it('静止时单独按下潜键也会平滑下降', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -18;
    run(m, 2, inputOf({ pitch: -1 }));
    expect(m.y).toBeLessThan(-18.5);
    expect(m.vy).toBeLessThan(-4);
    expect(m.vy).toBeGreaterThan(-7);
  });

  it('刹车减速但不倒游', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -8;
    run(m, 5, inputOf({ stroke: 1 }));
    run(m, 8, inputOf({ brake: 1 }));
    expect(m.speed()).toBeLessThan(0.4);
    // 速度方向没有反向（与航向点积非负）
    const dot = m.vx * m.forwardX() + m.vz * m.forwardZ();
    expect(dot).toBeGreaterThanOrEqual(-1e-6);
  });

  it('跃水：蓄力冲出水面 → 空中只受重力 → 落水减速', () => {
    const entries: number[] = [];
    let exits = 0;
    const m = new WhaleMotor(flatEnv, {
      onBreachExit: () => { exits++; },
      onWaterEntry: (v) => { entries.push(v); },
    });
    m.y = -12;
    // 蓄力：强拍 + 大角度上浮
    run(m, 4, inputOf({ stroke: 1, powerStroke: true, pitch: 1 }));
    expect(exits).toBeGreaterThanOrEqual(1);
    // 空中没有持续推进，只保留离水时已有的水平动量。
    const dt = 1 / 60;
    let sawAirborne = false;
    let maxY = -Infinity;
    for (let i = 0; i < 60 * 8; i++) {
      m.update(dt, inputOf({ stroke: 1 }));
      if (m.contact === 'air') {
        sawAirborne = true;
        maxY = Math.max(maxY, m.y);
        expect(m.thrustNow).toBe(0);
      }
      if (entries.length > 0) break;
    }
    expect(sawAirborne).toBe(true);
    expect(maxY).toBeGreaterThan(0.5); // 确实离水
    expect(entries.length).toBe(1); // 落水冲击事件
    expect(entries[0]!).toBeGreaterThan(1);
  });

  it('张口突进：1 秒内速度相对峰值下降 ≥30%，随后进入滤水再恢复', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -12;
    run(m, 3, inputOf({ stroke: 1, powerStroke: true }));
    const peak = m.speed();
    expect(peak).toBeGreaterThan(3);
    m.requestLunge();
    const dt = 1 / 60;
    m.update(dt, NEUTRAL_INPUT);
    expect(m.state).toBe('lunge');
    let maxMouth = 0;
    let maxThroat = 0;
    for (let i = 0; i < 59; i++) {
      m.update(dt, NEUTRAL_INPUT); // 合计 1 秒
      maxMouth = Math.max(maxMouth, m.mouthOpen);
      maxThroat = Math.max(maxThroat, m.throatInflate);
    }
    expect(m.speed()).toBeLessThanOrEqual(peak * 0.7);
    expect(maxMouth).toBeGreaterThan(0.9);
    expect(maxThroat).toBeGreaterThan(0.5);
    // 滤水 → 闭口 → 恢复
    let sawFilter = false;
    for (let i = 0; i < 60 * 6; i++) {
      m.update(dt, NEUTRAL_INPUT);
      if (m.state === 'filter') sawFilter = true;
      if (sawFilter && m.state !== 'filter' && m.state !== 'lunge') break;
    }
    expect(sawFilter).toBe(true);
    expect(m.mouthOpen).toBe(0);
  });

  it('突进中不能尾拍推进（滤食优先）', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -12;
    run(m, 3, inputOf({ stroke: 1, powerStroke: true }));
    m.requestLunge();
    m.update(1 / 60, inputOf({ stroke: 1 }));
    expect(m.thrustNow).toBe(0);
  });

  it('Space 产生高跃与无动力滑翔；Ctrl 可直达海床且不穿透', () => {
    let entered = false;
    const m = new WhaleMotor(flatEnv, { onWaterEntry: () => { entered = true; } });
    m.y = -10;
    run(m, 3, inputOf({ stroke: 1, powerStroke: true }));
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 8 && m.contact !== 'air'; i++) {
      m.update(dt, inputOf({ stroke: 1, powerStroke: true, pitch: 1 }));
    }
    expect(m.contact).toBe('air');
    const breachX = m.x;
    const breachZ = m.z;
    let maxY = m.y;
    let airSteps = 0;
    for (let i = 0; i < 60 * 8 && !entered; i++) {
      m.update(dt, NEUTRAL_INPUT);
      if (m.contact === 'air') {
        airSteps++;
        maxY = Math.max(maxY, m.y);
      }
    }
    expect(entered).toBe(true);
    expect(maxY).toBeGreaterThan(4.5);
    expect(airSteps * dt).toBeGreaterThan(2.2);
    expect(Math.hypot(m.x - breachX, m.z - breachZ)).toBeGreaterThan(3);
    run(m, 30, inputOf({ pitch: -1 }));
    expect(m.y).toBeGreaterThanOrEqual(-80 + 2.2 - 1e-6);
    expect(m.y).toBeLessThan(-76);
  });
});
