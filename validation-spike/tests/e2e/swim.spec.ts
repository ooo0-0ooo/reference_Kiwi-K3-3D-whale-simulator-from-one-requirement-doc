import { expect, test } from '@playwright/test';
import { bootGame, waitSim, watchPageIssues } from './helpers.js';

test.describe('GATE-1 游泳（真实键鼠输入）', () => {
  test('INPUT-001/MOVE-002：W 推进、松开滑行、不瞬停', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    const experimentalRequests: string[] = [];
    page.on('request', (request) => {
      if (/BabylonGame|HavokPhysics/i.test(request.url())) experimentalRequests.push(request.url());
    });
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const runtime = await page.evaluate(() => {
      const sim = (window as never as { __WHALE_SIM__: { engine: string; physics: string } }).__WHALE_SIM__;
      return { engine: sim.engine, physics: sim.physics };
    });
    expect(runtime).toEqual({ engine: 'three-rapier', physics: 'Rapier 3D' });
    expect(experimentalRequests).toEqual([]);

    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 1.5`);
    await page.keyboard.up('w');

    const v0 = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { speed(): number } } }).__WHALE_SIM__.player.speed());
    await page.waitForTimeout(1000);
    const v1 = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { speed(): number } } }).__WHALE_SIM__.player.speed());

    expect(v1).toBeGreaterThan(v0 * 0.4); // 滑行，没有瞬停
    expect(v1).toBeLessThan(v0);
    expect(issues.filter((i) => !i.includes('favicon'))).toEqual([]);
  });

  test('MOVE-003：低速即可灵敏转向，高速转向弧更大', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    // 静止状态打满转向 2 秒
    await page.keyboard.down('a');
    await page.waitForTimeout(2000);
    await page.keyboard.up('a');
    const slowYaw = await page.evaluate(() => Math.abs((window as never as { __WHALE_SIM__: { player: { yaw: number } } }).__WHALE_SIM__.player.yaw));

    // 加速后同样输入（强拍拉到高速段）
    await page.keyboard.down('w');
    await page.keyboard.down('Shift');
    await waitSim(page, `(s) => s.player.speed() > 3.0`);
    const yaw0 = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { yaw: number } } }).__WHALE_SIM__.player.yaw);
    await page.keyboard.down('a');
    await page.waitForTimeout(2000);
    await page.keyboard.up('a');
    await page.keyboard.up('Shift');
    await page.keyboard.up('w');
    const fastYaw = await page.evaluate(
      (y0) => Math.abs((window as never as { __WHALE_SIM__: { player: { yaw: number } } }).__WHALE_SIM__.player.yaw - y0),
      yaw0,
    );

    expect(slowYaw).toBeGreaterThan(0.65);
    expect(slowYaw).toBeLessThan(1.2);
    expect(fastYaw).toBeGreaterThan(slowYaw * 1.5);
  });

  test('A/D 只直接操控鲸鱼，英雄镜头以柔性滞后追随', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const before = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { yaw: number }; cameraViewYaw: number };
      }).__WHALE_SIM__;
      return { whale: s.player.yaw, camera: s.cameraViewYaw };
    });
    await page.keyboard.down('a');
    await page.waitForTimeout(650);
    await page.keyboard.up('a');
    const during = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { yaw: number }; cameraViewYaw: number };
      }).__WHALE_SIM__;
      return { whale: s.player.yaw, camera: s.cameraViewYaw };
    });
    const whaleTurn = Math.abs(during.whale - before.whale);
    const cameraTurn = Math.abs(during.camera - before.camera);
    expect(whaleTurn).toBeGreaterThan(0.18);
    expect(cameraTurn).toBeLessThan(0.025);
  });

  test('W+A 会让鲸鱼实际游出转弯弧线', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 1.5`, 20_000);
    const x0 = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { player: { x: number } };
    }).__WHALE_SIM__.player.x);
    await page.keyboard.down('a');
    await page.waitForTimeout(1200);
    await page.keyboard.up('a');
    await page.keyboard.up('w');
    const turn = await page.evaluate((startX) => {
      const p = (window as never as {
        __WHALE_SIM__: { player: { x: number; yaw: number; vx: number; vz: number } };
      }).__WHALE_SIM__.player;
      return { lateral: p.x - startX, yaw: p.yaw, vx: p.vx, vz: p.vz };
    }, x0);
    expect(turn.lateral).toBeGreaterThan(0.45);
    expect(Math.abs(turn.yaw)).toBeGreaterThan(0.45);
    expect(Math.abs(turn.vx)).toBeGreaterThan(0.35);
  });

  test('MOVE-001：尾鳍以背腹运动为主（pitch 振幅远大于 yaw 扰动）', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 2.0 && s.rigTelemetry.tailPitchAmplitudeDeg > 5`);

    const t = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { rigTelemetry: { tailPitchAmplitudeDeg: number; tailYawAmplitudeDeg: number } };
    }).__WHALE_SIM__.rigTelemetry);
    // 数值建议 12–25°；左右摆动只能是小扰动
    expect(t.tailPitchAmplitudeDeg).toBeGreaterThanOrEqual(10);
    expect(t.tailPitchAmplitudeDeg).toBeLessThanOrEqual(30);
    expect(t.tailYawAmplitudeDeg).toBeLessThan(t.tailPitchAmplitudeDeg * 0.35);
    await page.keyboard.up('w');
  });

  test('Space/Ctrl 俯仰：带速度时上浮与下潜改变深度', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const y0 = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y);

    // 下潜：W+Ctrl（座头鲸靠游动下潜，静止时正浮力不沉——见 DECISIONS D-11）
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await page.waitForFunction(
      (yTarget) => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y < yTarget,
      y0 - 1.5,
      { timeout: 30_000, polling: 200 },
    );
    const yDive = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y);

    // 上浮：W+Space
    await page.keyboard.up('Control');
    await page.keyboard.down(' ');
    await page.waitForFunction(
      (yTarget) => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y > yTarget,
      yDive + 1.5,
      { timeout: 30_000, polling: 200 },
    );
    await page.keyboard.up(' ');
    await page.keyboard.up('w');
  });

  test('Ctrl 单独下潜：静止时也有清晰的垂直响应', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const y0 = await page.evaluate(() => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y);
    await page.keyboard.down('Control');
    await page.waitForFunction(
      (startY) => (window as never as { __WHALE_SIM__: { player: { y: number } } }).__WHALE_SIM__.player.y < startY - 0.5,
      y0,
      { timeout: 10_000, polling: 100 },
    );
    await page.keyboard.up('Control');
  });

  test('Space 主动上浮：相机会越过水面，不被锁在水下', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down(' ');
    await page.waitForFunction(
      () => {
        const s = (window as never as {
          __WHALE_SIM__: {
            camera: { position: { x: number; y: number; z: number } };
            ocean: { sampleHeight(x: number, z: number, t: number): number };
            game: { simTime: number };
          };
        }).__WHALE_SIM__;
        const p = s.camera.position;
        return p.y > s.ocean.sampleHeight(p.x, p.z, s.game.simTime) + 0.28;
      },
      undefined,
      { timeout: 45_000, polling: 100 },
    );
    await page.keyboard.up(' ');
  });

  test('高跃后进入无动力滑翔，并最终重新落水', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down('Shift');
    await page.keyboard.down('Control');
    await waitSim(page, `(s) => s.player.y < -8 && s.player.speed() > 2`, 30_000);
    await page.keyboard.up('Control');
    await page.keyboard.down(' ');
    await waitSim(
      page,
      `(s) => s.player.contact === 'air' && s.player.y - s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime) > 1`,
      45_000,
    );
    const breach = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { x: number; y: number; z: number }; game: { simTime: number } };
      }).__WHALE_SIM__;
      return { x: s.player.x, y: s.player.y, z: s.player.z, t: s.game.simTime };
    });
    await page.keyboard.up(' ');
    await page.keyboard.up('Shift');
    await page.keyboard.up('w');
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'water-entry' && e.t > ${breach.t})`, 20_000);
    const landing = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { x: number; z: number }; events: Array<{ type: string; t: number }> };
      }).__WHALE_SIM__;
      const entry = [...s.events].reverse().find((e) => e.type === 'water-entry');
      return { x: s.player.x, z: s.player.z, t: entry?.t ?? 0 };
    });
    expect(landing.t - breach.t).toBeGreaterThan(2.2);
    expect(Math.hypot(landing.x - breach.x, landing.z - breach.z)).toBeGreaterThan(3);
  });

  test('上浮或下潜输入会在下一帧取消可见侧滚', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await waitSim(page, `(s) => s.player.speed() > 1.5`, 20_000);
    await page.keyboard.down('a');
    await waitSim(page, `(s) => Math.abs(s.visualPlayerRoll) > 0.12`, 10_000);
    await page.keyboard.up('a');
    await page.keyboard.down(' ');
    await waitSim(page, `(s) => s.visualPlayerRoll === 0`, 2_000);
    await page.keyboard.up(' ');
    await page.keyboard.up('w');
  });

  test('鲸体接触小船后会把船撞开并触发反馈', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          player: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
          surfaceLife: { positionOf(index: number): { x: number; z: number } };
        };
      }).__WHALE_SIM__;
      const boat = s.surfaceLife.positionOf(0);
      s.player.x = boat.x - 2.8;
      s.player.y = -1;
      s.player.z = boat.z;
      s.player.vx = 5;
      s.player.vy = 0;
      s.player.vz = 0;
    });
    await waitSim(page, `(s) => s.events.some((e) => e.type === 'boat-impact')`, 5_000);
    const impacts = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { surfaceLife: { impactCount: number; lastImpactStrength: number } };
    }).__WHALE_SIM__.surfaceLife);
    expect(impacts.impactCount).toBeGreaterThan(0);
    expect(impacts.lastImpactStrength).toBeGreaterThan(2);
  });

  test('Ctrl 单独持续下潜可到达最深海床', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('Control');
    await waitSim(
      page,
      `(s) => {
        const floor = s.game.env.floorHeight(s.player.x, s.player.z);
        return s.player.y - floor < 2.35;
      }`,
      50_000,
    );
    await page.keyboard.up('Control');
    const clearance = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          player: { x: number; y: number; z: number };
          game: { env: { floorHeight(x: number, z: number): number } };
        };
      }).__WHALE_SIM__;
      return s.player.y - s.game.env.floorHeight(s.player.x, s.player.z);
    });
    expect(clearance).toBeGreaterThanOrEqual(2.19);
    expect(clearance).toBeLessThan(2.4);
  });

  test('浅层摆尾会触发 GPU 局部水波', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    await page.keyboard.down('w');
    await page.keyboard.down(' ');
    await waitSim(
      page,
      `(s) => {
        const waterY = s.ocean.sampleHeight(s.player.x, s.player.z, s.game.simTime);
        return waterY - s.player.y < 2.5 && s.player.speed() > 1.1;
      }`,
      45_000,
    );
    await page.keyboard.up(' ');
    await waitSim(page, `(s) => s.localWaterActive === true`, 15_000);
    await page.keyboard.up('w');

    const active = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { localWaterActive: boolean };
    }).__WHALE_SIM__.localWaterActive);
    expect(active).toBe(true);
  });

  test('V 循环切换英雄、追尾、鲸首三种视角', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');
    const mode = async (): Promise<string> => page.evaluate(() => (window as never as {
      __WHALE_SIM__: { cameraMode: string };
    }).__WHALE_SIM__.cameraMode);
    expect(await mode()).toBe('hero');
    await page.keyboard.press('v');
    await expect.poll(mode).toBe('chase');
    await page.keyboard.press('v');
    await expect.poll(mode).toBe('whale');
    await page.keyboard.press('v');
    await expect.poll(mode).toBe('hero');
  });
});
