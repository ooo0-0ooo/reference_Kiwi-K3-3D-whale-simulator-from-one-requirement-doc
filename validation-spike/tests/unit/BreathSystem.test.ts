import { describe, expect, it } from 'vitest';
import { BreathSystem } from '../../src/whale/BreathSystem.js';
import { NEUTRAL_INPUT, WhaleMotor } from '../../src/whale/WhaleMotor.js';
import type { BreathEvent } from '../../src/whale/BreathSystem.js';

const flatEnv = {
  waterHeight: () => 0,
  floorHeight: () => -80,
};

function step(breath: BreathSystem, motor: WhaleMotor, seconds: number): BreathEvent[] {
  const dt = 1 / 60;
  const events: BreathEvent[] = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    motor.update(dt, NEUTRAL_INPUT);
    events.push(...breath.update(dt));
  }
  return events;
}

describe('BreathSystem（SCI-03/04）', () => {
  it('水下绝不补气', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -10;
    const b = new BreathSystem(m, flatEnv);
    b.air = 0.5;
    step(b, m, 5);
    expect(b.air).toBeLessThan(0.5);
  });

  it('两个呼吸孔均高于水面才换气，且先呼气后吸气', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -10;
    const b = new BreathSystem(m, flatEnv);
    b.air = 0.2;
    // 直接把鲸放到呼吸孔出水的位置
    m.y = -1.0;
    const events = step(b, m, 3);
    const kinds = events.map((e) => e.type);
    expect(kinds[0]).toBe('exhale');
    expect(kinds).toContain('inhale');
    expect(kinds.indexOf('exhale')).toBeLessThan(kinds.indexOf('inhale'));
    // 双孔事件带两个位置
    expect(events[0]!.holes.length).toBe(2);
    expect(b.air).toBe(1);
  });

  it('呼吸孔在水下（含余量）时不补气', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -10;
    const b = new BreathSystem(m, flatEnv);
    b.air = 0.3;
    // 主动下潜压在水下：呼吸孔约在水下 0.3m
    m.y = -1.6;
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) {
      m.update(dt, { ...NEUTRAL_INPUT, pitch: -1 });
      b.update(dt);
    }
    expect(b.air).toBeLessThan(0.3);
  });

  it('空气消耗 → 低空气渐进提示 → 临界', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -20;
    const b = new BreathSystem(m, flatEnv);
    b.air = 0.4;
    step(b, m, 8);
    expect(b.warningLevel).toBeGreaterThan(0);
    b.air = 0.1;
    step(b, m, 0.5);
    expect(b.warningLevel).toBe(1);
  });

  it('换气事件给出两个相邻但独立的呼吸孔位置', () => {
    const m = new WhaleMotor(flatEnv);
    m.y = -1.0;
    const b = new BreathSystem(m, flatEnv);
    b.air = 0.2;
    const events = step(b, m, 1);
    const exhale = events.find((e) => e.type === 'exhale')!;
    const [h0, h1] = exhale.holes;
    const d = Math.hypot(h0!.x - h1!.x, h0!.y - h1!.y, h0!.z - h1!.z);
    expect(d).toBeGreaterThan(0.3);
    expect(d).toBeLessThan(1.5);
  });
});
