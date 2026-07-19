import { expect, test } from '@playwright/test';
import { bootGame, watchPageIssues } from './helpers.js';

test.describe('GATE-0 工程与启动', () => {
  test('页面加载：无控制台错误、无 404、模拟就绪、画布有内容', async ({ page }) => {
    const { issues } = watchPageIssues(page);
    await bootGame(page, 'seed=7&quality=low&maxsteps=30');

    // 真实输入：W 推进 1.5 秒，模拟应在动
    await page.keyboard.down('w');
    await page.waitForTimeout(1500);
    await page.keyboard.up('w');

    const state = await page.evaluate(() => {
      const s = (window as never as {
        __WHALE_SIM__: { player: { speed(): number; x: number; z: number }; playerModel: string; metrics: { fps: number } };
      }).__WHALE_SIM__;
      return { speed: s.player.speed(), model: s.playerModel, fps: s.metrics.fps };
    });
    expect(state.speed).toBeGreaterThan(0.5);
    expect(state.model).toBe('external-glb');

    const canvas = await page.locator('canvas').screenshot();
    expect(canvas.length).toBeGreaterThan(10_000); // 非空白画布

    expect(issues.filter((i) => !i.includes('favicon'))).toEqual([]);
  });

  test('WebGL 失败时有明确错误状态而非黑画布', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        if (type.includes('webgl')) return null;
        return orig.call(this, type, ...args) as never;
      } as never;
    });
    await page.goto('/?seed=7');
    await expect(page.locator('#error-overlay')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('#error-message')).not.toBeEmpty();
  });
});
