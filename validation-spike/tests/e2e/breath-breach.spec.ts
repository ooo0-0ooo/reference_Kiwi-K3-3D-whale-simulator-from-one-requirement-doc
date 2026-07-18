import { expect, test } from '@playwright/test';
import { bootGame, waitSim, watchPageIssues } from './helpers.js';

test.describe('GATE-1 呼吸与跃水', () => {
  test('BREATH-001/002：双孔出水才补气，先呼气后吸气', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    // 先下潜消耗空气
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await page.waitForTimeout(3000);
    await page.keyboard.up('Control');
    const airBefore = await page.evaluate(() => (window as never as { __WHALE_SIM__: { breath: { air: number } } }).__WHALE_SIM__.breath.air);
    expect(airBefore).toBeLessThan(1);

    // 上浮换气
    await page.keyboard.up('w');
    await page.keyboard.down(' ');
    await waitSim(page, `(s) => s.breath.air >= 0.999`, 60_000);
    await page.keyboard.up(' ');

    const events = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { events: Array<{ type: string; holes?: unknown[] }> };
    }).__WHALE_SIM__.events);
    const exhaleIdx = events.findIndex((e) => e.type === 'exhale');
    const inhaleIdx = events.findIndex((e) => e.type === 'inhale');
    expect(exhaleIdx).toBeGreaterThanOrEqual(0);
    expect(inhaleIdx).toBeGreaterThan(exhaleIdx);
    // 呼气事件携带两个呼吸孔位置
    expect(events[exhaleIdx]!.holes?.length).toBe(2);
    expect(issues.filter((i) => !i.includes('favicon'))).toEqual([]);
  });

  test('跃水：水下蓄力 → 破水 → 空中 → 入水冲击事件链完整', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    // 深潜蓄力再上冲（与单测同一数值窗口：从 ≤-10m 爆发上浮）
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -10`, 60_000);
    await page.keyboard.up('Control');

    await page.keyboard.down('Shift');
    await page.keyboard.down(' ');
    let maxClearance = 0;
    const breached = await page
      .waitForFunction(
        () => {
          const s = (window as never as {
            __WHALE_SIM__: { player: { contact: string; x: number; y: number; z: number; vy: number }; ocean: { sampleHeight(x: number, z: number, t: number): number }; game: { simTime: number } };
          }).__WHALE_SIM__;
          if (s.player.contact === 'air') {
            const clearance = s.player.y - s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime);
            (window as never as { __MAX_CLEARANCE__?: number }).__MAX_CLEARANCE__ = Math.max(
              (window as never as { __MAX_CLEARANCE__?: number }).__MAX_CLEARANCE__ ?? 0,
              clearance,
            );
            return clearance > 1.0;
          }
          return false;
        },
        undefined,
        { timeout: 60_000, polling: 50 },
      )
      .then(() => true)
      .catch(() => false);
    maxClearance = await page.evaluate(() => (window as never as { __MAX_CLEARANCE__?: number }).__MAX_CLEARANCE__ ?? 0);
    await page.keyboard.up('Shift');
    await page.keyboard.up(' ');
    await page.keyboard.up('w');

    expect(breached, `未跃出水面（最大离水 ${maxClearance.toFixed(2)}m）`).toBe(true);

    const events = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { events: Array<{ type: string }> };
    }).__WHALE_SIM__.events.map((e) => e.type));
    expect(events).toContain('breach-exit');
    // 等待落水
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'water-entry')`, 30_000);
  });
});
