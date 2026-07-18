import { expect, test } from '@playwright/test';
import { assertHealthyImage, bootGame, pixelStats, watchPageIssues } from './helpers.js';

test.describe('Babylon.js + Havok engine migration', () => {
  test('default runtime is full-screen, playable, steerable and world-up locked', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    await bootGame(page, 'seed=7&quality=low&chapter=feeding&maxsteps=30');

    const initial = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: {
          engine: string;
          physics: string;
          player: { x: number; y: number; z: number; yaw: number; speed(): number };
          cameraMode: string;
          visualPlayerRoll: number;
          fish: { vehicles: unknown[] };
        };
      }).__WHALE_SIM__;
      const rect = document.querySelector('canvas')!.getBoundingClientRect();
      return {
        engine: s.engine,
        physics: s.physics,
        x: s.player.x,
        y: s.player.y,
        z: s.player.z,
        yaw: s.player.yaw,
        speed: s.player.speed(),
        cameraMode: s.cameraMode,
        roll: s.visualPlayerRoll,
        fish: s.fish.vehicles.length,
        canvas: { width: rect.width, height: rect.height },
      };
    });
    expect(initial.engine).toBe('babylon-havok');
    expect(initial.physics).toBe('Havok V2');
    expect(initial.canvas).toEqual({ width: 1280, height: 720 });
    expect(initial.fish).toBe(140);

    await page.keyboard.down('w');
    await page.waitForFunction(() => {
      const p = (window as never as { __WHALE_SIM__: { player: { speed(): number } } }).__WHALE_SIM__.player;
      return p.speed() > 1.1;
    }, undefined, { timeout: 20_000, polling: 100 });

    const turnStart = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { yaw: number }; cameraViewYaw: number };
      }).__WHALE_SIM__;
      return { yaw: s.player.yaw, camera: s.cameraViewYaw };
    });
    await page.keyboard.down('a');
    await page.waitForTimeout(850);
    const turning = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { yaw: number; x: number }; cameraViewYaw: number };
      }).__WHALE_SIM__;
      return { yaw: s.player.yaw, x: s.player.x, camera: s.cameraViewYaw };
    });
    await page.keyboard.up('a');
    await page.keyboard.up('w');
    expect(Math.abs(turning.yaw - turnStart.yaw)).toBeGreaterThan(0.08);
    expect(Math.abs(turning.x - initial.x)).toBeGreaterThan(0.08);
    expect(Math.abs(turning.camera - turnStart.camera)).toBeLessThan(0.04);

    const diveStart = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { player: { y: number } };
    }).__WHALE_SIM__.player.y);
    await page.keyboard.down('Control');
    await page.waitForFunction((y) => (window as never as {
      __WHALE_SIM__: { player: { y: number } };
    }).__WHALE_SIM__.player.y < (y as number) - 0.45, diveStart, { timeout: 10_000, polling: 100 });
    const divePose = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { y: number }; visualPlayerRoll: number };
      }).__WHALE_SIM__;
      return { y: s.player.y, roll: s.visualPlayerRoll };
    });
    await page.keyboard.up('Control');
    expect(divePose.roll).toBe(0);

    await page.keyboard.down(' ');
    await page.waitForFunction((y) => (window as never as {
      __WHALE_SIM__: { player: { y: number } };
    }).__WHALE_SIM__.player.y > (y as number) + 0.45, divePose.y, { timeout: 10_000, polling: 100 });
    await page.keyboard.up(' ');
    const riseRoll = await page.evaluate(() => (window as never as {
      __WHALE_SIM__: { visualPlayerRoll: number };
    }).__WHALE_SIM__.visualPlayerRoll);
    expect(riseRoll).toBe(0);

    await page.keyboard.press('v');
    await expect.poll(async () => page.evaluate(() => (window as never as {
      __WHALE_SIM__: { cameraMode: string };
    }).__WHALE_SIM__.cameraMode)).not.toBe(initial.cameraMode);

    const canvas = await page.locator('canvas').screenshot();
    assertHealthyImage(pixelStats(canvas), 'Babylon runtime');
    expect(issues.filter((issue) => !issue.includes('favicon'))).toEqual([]);
  });

  test('lunge feeding opens the lower jaw downward and expands the throat', async ({ page }) => {
    await bootGame(page, 'seed=7&quality=low&chapter=feeding&maxsteps=30');
    await page.keyboard.down('w');
    await page.waitForFunction(() => (window as never as {
      __WHALE_SIM__: { player: { speed(): number } };
    }).__WHALE_SIM__.player.speed() > 1.5, undefined, { timeout: 20_000, polling: 100 });
    await page.keyboard.press('f');
    await page.waitForFunction(() => (window as never as {
      __WHALE_SIM__: { player: { mouthOpen: number } };
    }).__WHALE_SIM__.player.mouthOpen > 0.8, undefined, { timeout: 10_000, polling: 50 });

    const pose = await page.evaluate(() => {
      const game = (window as never as {
        __WHALE_SIM__: { game: { whale: { jaw: { rotation: { x: number } }; throat: { scaling: { y: number } } } } };
      }).__WHALE_SIM__.game;
      return {
        jawPitch: game.whale.jaw.rotation.x,
        throatScale: game.whale.throat.scaling.y,
      };
    });
    await page.keyboard.up('w');
    expect(pose.jawPitch).toBeGreaterThan(0.25);
    expect(pose.throatScale).toBeGreaterThan(1.15);
  });
});
