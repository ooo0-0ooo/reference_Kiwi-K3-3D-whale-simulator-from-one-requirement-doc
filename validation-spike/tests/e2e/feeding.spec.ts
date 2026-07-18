import { expect, test } from '@playwright/test';
import { bootGame, waitSim, watchPageIssues } from './helpers.js';

test.describe('GATE-4 鱼群、气泡网与滤食', () => {
  test('大中小鱼高密度共存；能撞鱼，也能张嘴实际吞食', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&chapter=feeding&maxsteps=30');
    const population = await page.evaluate(() => {
      const fish = (window as never as {
        __WHALE_SIM__: { fish: { vehicles: unknown[]; scaleOf(i: number): number } };
      }).__WHALE_SIM__.fish;
      return {
        count: fish.vehicles.length,
        scales: [fish.scaleOf(0), fish.scaleOf(1), fish.scaleOf(4)],
      };
    });
    expect(population.count).toBe(140);
    expect(population.scales[0]).toBeGreaterThan(population.scales[1]!);
    expect(population.scales[1]).toBeGreaterThan(population.scales[2]!);

    await page.keyboard.down('w');
    await page.keyboard.down('Shift');
    await waitSim(page, `(s) => s.fish.impactCount > 0`, 45_000);
    await waitSim(page, `(s) => Math.hypot(s.player.x, s.player.z) < 8 && s.player.speed() > 1`, 20_000);
    await page.keyboard.up('Shift');
    const impacts = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { fish: { impactCount: number; lastImpactStrength: number } };
    }).__WHALE_SIM__.fish);
    expect(impacts.impactCount).toBeGreaterThan(0);
    expect(impacts.lastImpactStrength).toBeGreaterThan(0);

    await page.keyboard.press('f');
    await waitSim(page, `(s) => s.player.mouthOpen > 0.5`, 5_000);
    await waitSim(page, `(s) => s.fish.eatenCount > 0`, 8_000);
    await page.keyboard.up('w');
    const feeding = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          fish: { eatenCount: number };
          events: Array<{ type: string }>;
        };
      }).__WHALE_SIM__;
      return { eaten: s.fish.eatenCount, ateEvent: s.events.some((e) => e.type === 'fish-eaten') };
    });
    expect(feeding.eaten).toBeGreaterThan(0);
    expect(feeding.ateEvent).toBe(true);
    const counter = await page.locator('#meal-counter').innerText();
    expect(counter).toBe(`已滤食 ${feeding.eaten} 条`);
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'filter')`, 10_000);
  });

  test('Q 吐泡，鼠标右键不触发游戏动作', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(350);
    await page.mouse.up({ button: 'right' });
    const afterRightClick = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { bubbleNet: { bubbles: unknown[] } };
    }).__WHALE_SIM__.bubbleNet.bubbles.length);
    expect(afterRightClick).toBe(0);

    await page.keyboard.down('q');
    await waitSim(page, `(s) => s.bubbleNet.bubbles.length > 0`, 10_000);
    await page.keyboard.up('q');
  });

  test('BUBBLE-002/003：气泡真实约束鱼群且消耗空气；FEED-001/002：张口突进减速滤水', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    test.setTimeout(240_000);
    await bootGame(page, 'seed=7&quality=low&chapter=feeding&maxsteps=30');

    // 等 AI 鲸开始围网（气泡出现）
    await waitSim(page, `(s) => s.bubbleNet.bubbles.length > 30`, 120_000);

    // 玩家参与吐泡：记录空气消耗
    const airBefore = await page.evaluate(() => (window as never as { __WHALE_SIM__: { breath: { air: number } } }).__WHALE_SIM__.breath.air);
    await page.keyboard.down('q');
    await page.waitForTimeout(700);
    await page.keyboard.up('q');
    const airAfter = await page.evaluate(() => (window as never as { __WHALE_SIM__: { breath: { air: number } } }).__WHALE_SIM__.breath.air);
    expect(airAfter).toBeLessThan(airBefore);

    // 气泡约束鱼群：围网收缩期前后对比平均中心距离（每秒采样，最多 40 秒）
    const dist0 = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { fish: { debugMetrics(n: unknown): { meanFishDistanceToCenter: number } }; bubbleNet: unknown };
    }).__WHALE_SIM__.fish.debugMetrics((window as never as { __WHALE_SIM__: { bubbleNet: unknown } }).__WHALE_SIM__.bubbleNet).meanFishDistanceToCenter);

    let dist1 = dist0;
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(1000);
      dist1 = await page.evaluate(() => (window as never as {
        __WHALE_SIM__: { fish: { debugMetrics(n: unknown): { meanFishDistanceToCenter: number } }; bubbleNet: unknown };
      }).__WHALE_SIM__.fish.debugMetrics((window as never as { __WHALE_SIM__: { bubbleNet: unknown } }).__WHALE_SIM__.bubbleNet).meanFishDistanceToCenter);
      const enclosed = await page.evaluate(() => (window as never as {
        __WHALE_SIM__: { fish: { debugMetrics(n: unknown): { enclosedFishCount: number } }; bubbleNet: unknown };
      }).__WHALE_SIM__.fish.debugMetrics((window as never as { __WHALE_SIM__: { bubbleNet: unknown } }).__WHALE_SIM__.bubbleNet).enclosedFishCount);
      if (dist1 < dist0 * 0.8 || enclosed > 30) break;
    }
    const finalMetrics = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { fish: { debugMetrics(n: unknown): { meanFishDistanceToCenter: number; enclosedFishCount: number } }; bubbleNet: unknown };
    }).__WHALE_SIM__.fish.debugMetrics((window as never as { __WHALE_SIM__: { bubbleNet: unknown } }).__WHALE_SIM__.bubbleNet));
    expect(
      finalMetrics.meanFishDistanceToCenter < dist0 * 0.85 || finalMetrics.enclosedFishCount > 30,
      `鱼群未被约束：before=${dist0.toFixed(2)} after=${finalMetrics.meanFishDistanceToCenter.toFixed(2)} enclosed=${finalMetrics.enclosedFishCount}`,
    ).toBe(true);

    // 张口突进：须鲸突进需要动量——先 W 保持速度 ≥1.5，条件满足时按 F；
    // 连续采样取突进前峰值（FEED-002 的减速基准）
    await page.keyboard.down('w');
    let lunged = false;
    let peak = 0;
    let lungeT0 = -1;
    let minAfter = Infinity;
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const s = await page.evaluate(() => {
        const sim = (window as never as {
          __WHALE_SIM__: { player: { speed(): number; state: string }; game: { simTime: number; canLunge: boolean } };
        }).__WHALE_SIM__;
        return { v: sim.player.speed(), state: sim.player.state, t: sim.game.simTime, can: sim.game.canLunge };
      });
      if (!lunged) {
        if (s.state === 'lunge') {
          lunged = true;
          lungeT0 = s.t;
          peak = Math.max(peak, s.v);
          await page.keyboard.up('w');
        } else {
          peak = Math.max(peak, s.v);
          if (s.v >= 1.5 && s.can) await page.keyboard.press('f');
          await page.waitForTimeout(150);
        }
      } else {
        if (s.t - lungeT0 <= 1.0) minAfter = Math.min(minAfter, s.v);
        if (s.t - lungeT0 > 1.2) break;
        await page.waitForTimeout(100);
      }
    }
    await page.keyboard.up('w').catch(() => undefined);
    expect(lunged, '按 F 未进入突进').toBe(true);
    // FEED-002：1 秒内速度相对突进峰值下降 ≥30%
    expect(minAfter).toBeLessThanOrEqual(peak * 0.7);

    // 喉腹扩张与滤水
    const mouth = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { mouthOpen: number; throatInflate: number } } }).__WHALE_SIM__.player);
    expect(Math.max(mouth.mouthOpen, mouth.throatInflate)).toBeGreaterThan(0.4);
    await waitSim(page, `(s) => s.player.state === 'filter' || s.events.some((e) => e.type === 'filter')`, 20_000);
    await waitSim(page, `(s) => s.player.mouthOpen === 0`, 30_000);

    expect(issues.filter((i) => !i.includes('favicon'))).toEqual([]);
  });
});
