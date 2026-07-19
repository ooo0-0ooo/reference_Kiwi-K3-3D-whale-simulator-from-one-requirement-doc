import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { assertHealthyImage, bootGame, pixelStats, waitSim } from './helpers.js';

/**
 * 固定验收截图（KIMI-FEASIBILITY-PROMPT 第六节）。
 * 固定 seed=7，条件驱动（状态满足才截），输出到 screenshots/final/。
 * 无头 SwiftShader 下画质参数与真实 GPU 一致，仅渲染速度慢。
 */

const OUT = 'screenshots/final';
mkdirSync(OUT, { recursive: true });

test.describe('固定验收截图', () => {
  test.setTimeout(300_000);

  test('01-underwater-cruise：水下巡航，三层尺度', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    // 出生在水面，先下潜再进入水下巡航
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -6`, 30_000);
    await page.keyboard.up('Control');
    await waitSim(page, `(s) => s.player.speed() > 1.5 && s.player.contact === 'submerged'`);
    await page.waitForTimeout(800); // 尾拍中段
    const shot = await page.screenshot({ path: `${OUT}/01-underwater-cruise.png` });
    await page.keyboard.up('w');
    assertHealthyImage(pixelStats(shot), '01-cruise');
  });

  test('09-camera-modes：英雄、追尾、鲸首视角均保持可读画面', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -7 && s.player.speed() > 1.5`, 30_000);
    await page.keyboard.up('Control');
    await page.waitForTimeout(700);
    const hero = await page.screenshot({ path: `${OUT}/09-camera-hero.png` });
    assertHealthyImage(pixelStats(hero), '09-camera-hero');

    await page.keyboard.press('v');
    await waitSim(page, `(s) => s.cameraMode === 'chase'`, 5_000);
    await page.waitForTimeout(1800);
    const chase = await page.screenshot({ path: `${OUT}/10-camera-chase.png` });
    assertHealthyImage(pixelStats(chase), '10-camera-chase');

    await page.keyboard.press('v');
    await waitSim(page, `(s) => s.cameraMode === 'whale'`, 5_000);
    await page.waitForTimeout(1800);
    const whale = await page.screenshot({ path: `${OUT}/11-camera-whale.png` });
    assertHealthyImage(pixelStats(whale), '11-camera-whale');
    await page.keyboard.up('w');
  });

  test('02-double-blow：双呼吸孔越出水面换气', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await page.waitForTimeout(2500);
    await page.keyboard.up('Control');
    await page.keyboard.up('w');
    await page.keyboard.down(' ');
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'exhale')`, 60_000);
    await waitSim(
      page,
      `(s) => s.camera.position.y > s.ocean.sampleHeight(s.camera.position.x, s.camera.position.z, s.game.simTime) + 0.28`,
      45_000,
    );
    const shot = await page.screenshot({ path: `${OUT}/02-double-blow.png` });
    await page.keyboard.up(' ');
    assertHealthyImage(pixelStats(shot), '02-blow');
  });

  test('03-breach：至少 40% 鲸体离水', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -10`, 60_000);
    await page.keyboard.up('Control');
    await page.keyboard.down('Shift');
    await page.keyboard.down(' ');
    // 先越水面；随后松开 Space，让幻想升力结束并进入正常抛物线。
    await page.waitForFunction(
      () => {
        const s = (window as never as {
          __WHALE_SIM__: { player: { contact: string; vy: number; y: number; x: number; z: number }; ocean: { sampleHeight(x: number, z: number, t: number): number }; game: { simTime: number } };
        }).__WHALE_SIM__;
        if (s.player.contact !== 'air') return false;
        const clearance = s.player.y - s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime);
        return clearance > 1.0;
      },
      undefined,
      { timeout: 90_000, polling: 40 },
    );
    await page.keyboard.up(' ');
    await page.waitForFunction(
      () => {
        const s = (window as never as {
          __WHALE_SIM__: { player: { contact: string; x: number; y: number; z: number; vy: number }; ocean: { sampleHeight(x: number, z: number, t: number): number }; game: { simTime: number } };
        }).__WHALE_SIM__;
        const clearance = s.player.y - s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime);
        return s.player.contact === 'air' && clearance > 2 && s.player.vy < 1.5;
      },
      undefined,
      { timeout: 30_000, polling: 40 },
    );
    const shot = await page.screenshot({ path: `${OUT}/03-breach.png` });
    assertHealthyImage(pixelStats(shot), '03-breach');
  });

  test('12-surface-scale：小船与人物衬托跃水鲸体尺度', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    const boats = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { surfaceLife: { count: number } };
    }).__WHALE_SIM__.surfaceLife.count);
    expect(boats).toBe(4);
    await page.keyboard.down('w');
    await page.keyboard.down('Shift');
    await page.keyboard.down(' ');
    await waitSim(
      page,
      `(s) => s.player.contact === 'air' && s.player.y - s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime) > 2`,
      45_000,
    );
    await page.keyboard.up(' ');
    await page.waitForTimeout(350);
    const shot = await page.screenshot({ path: `${OUT}/12-surface-scale.png` });
    await page.keyboard.up('Shift');
    await page.keyboard.up('w');
    assertHealthyImage(pixelStats(shot), '12-surface-scale');
  });

  test('04-deep-call：深水发声，回应有方向与延迟', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    // 下潜到深水
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -24`, 60_000);
    await page.keyboard.up('Control');
    await page.keyboard.up('w');
    await page.keyboard.press('e');
    await waitSim(page, `(s) => s.audio.replySchedule !== null`, 15_000);
    await page.waitForTimeout(400);
    const shot = await page.screenshot({ path: `${OUT}/04-deep-call.png` });
    assertHealthyImage(pixelStats(shot), '04-deep-call');
    // 深水可读性：不能死黑
    const stats = pixelStats(shot);
    expect(stats.darkRatio).toBeLessThan(0.75);
  });

  test('07-near-seafloor：近海床保持暮蓝层次，不死黑也不变成亮蓝平面', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          player: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
          ocean: unknown;
        };
      }).__WHALE_SIM__;
      const floor = (window as never as { __WHALE_SIM__: { game: { env: { floorHeight(x: number, z: number): number } } } }).__WHALE_SIM__.game.env.floorHeight;
      s.player.y = floor(s.player.x, s.player.z) + 18;
      s.player.vx = 0;
      s.player.vy = 0;
      s.player.vz = 0.8;
    });
    await page.waitForTimeout(2500);
    const shot = await page.screenshot({ path: `${OUT}/07-near-seafloor.png` });
    const stats = pixelStats(shot);
    assertHealthyImage(stats, '07-near-seafloor');
    expect(stats.mean).toBeGreaterThan(24);
    expect(stats.mean).toBeLessThan(65);
    expect(stats.darkRatio).toBeLessThan(0.45);
  });

  test('08-answer-warmth：变奏回应后远鲸出现，环境克制回暖', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -24`, 60_000);
    await page.keyboard.up('Control');
    await page.keyboard.up('w');
    await page.keyboard.press('e');
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'reply-visible')`, 30_000);
    await waitSim(page, `(s) => s.game.connectionLevel > 0.5`, 15_000);
    const direction = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { events: Array<{ type: string; azimuthDeg?: number }>; player: { yaw: number } };
      }).__WHALE_SIM__;
      const azimuth = s.events.find((event) => event.type === 'reply-audible')?.azimuthDeg ?? 0;
      return { azimuth, yaw: s.player.yaw };
    });
    const desiredYaw = (direction.azimuth * Math.PI) / 180;
    let delta = desiredYaw - direction.yaw;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const turnKey = delta > 0 ? 'a' : 'd';
    const framingYaw = desiredYaw - Math.sign(delta || 1) * 0.16;
    await page.keyboard.down('w');
    await page.keyboard.down(turnKey);
    await page.waitForFunction(
      (target) => {
        const yaw = (window as never as { __WHALE_SIM__: { player: { yaw: number } } }).__WHALE_SIM__.player.yaw;
        let error = target - yaw;
        while (error > Math.PI) error -= Math.PI * 2;
        while (error < -Math.PI) error += Math.PI * 2;
        return Math.abs(error) < 0.12;
      },
      framingYaw,
      { timeout: 15_000, polling: 50 },
    );
    await page.keyboard.up(turnKey);
    await page.keyboard.up('w');
    await page.waitForTimeout(700);
    const shot = await page.screenshot({ path: `${OUT}/08-answer-warmth.png` });
    const stats = pixelStats(shot);
    assertHealthyImage(stats, '08-answer-warmth');
    expect(stats.darkRatio).toBeLessThan(0.75);
  });

  test('05-bubble-net：气泡围网与协作鲸', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&chapter=feeding&maxsteps=30');
    await waitSim(page, `(s) => s.bubbleNet.bubbles.length > 60`, 150_000);
    await waitSim(page, `(s) => s.fish.debugMetrics(s.bubbleNet).enclosedFishCount > 15`, 120_000);
    await page.keyboard.down('q');
    await page.waitForTimeout(500);
    const shot = await page.screenshot({ path: `${OUT}/05-bubble-net.png` });
    await page.keyboard.up('q');
    assertHealthyImage(pixelStats(shot), '05-bubble-net');
  });

  test('06-lunge-feed：张口、喉腹扩张、集中鱼群', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=medium&chapter=feeding&maxsteps=30');
    // 突进需要动量：先加速到 ≥1.5 m/s（须鲸吞水靠突进动量）
    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 1.5`, 30_000);
    await waitSim(page, `(s) => s.game.canLunge === true`, 180_000);
    await page.keyboard.press('f');
    await waitSim(page, `(s) => s.player.state === 'lunge' && s.player.mouthOpen > 0.8`, 15_000);
    const shot = await page.screenshot({ path: `${OUT}/06-lunge-feed.png` });
    await page.keyboard.up('w').catch(() => undefined);
    assertHealthyImage(pixelStats(shot), '06-lunge');
  });

  test('07-low-quality：低画质完整可读', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 1.5`);
    const shot = await page.screenshot({ path: `${OUT}/07-low-quality.png` });
    await page.keyboard.up('w');
    assertHealthyImage(pixelStats(shot), '07-low-quality');
  });
});
