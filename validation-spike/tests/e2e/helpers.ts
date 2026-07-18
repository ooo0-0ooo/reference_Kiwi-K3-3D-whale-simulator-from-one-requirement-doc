import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { PNG } from 'pngjs';

/** 收集控制台错误、页面错误、404，供测试结束断言 */
export function watchPageIssues(page: Page): { issues: string[] } {
  const issues: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => issues.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) issues.push(`HTTP ${res.status()}: ${res.url()}`);
  });
  return { issues };
}

/** 启动游戏：导航 → 等模拟就绪 → 点击开始 */
export async function bootGame(page: Page, params: string): Promise<void> {
  await page.goto(`/?${params}`);
  await page.waitForFunction(() => (window as never as { __WHALE_SIM__?: { ready: boolean } }).__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  // 等待开始遮罩隐藏（Pointer Lock 在无头下可能不被授予，游戏应继续可玩或给出状态）
  await page.waitForFunction(() => {
    const el = document.querySelector('#start-overlay');
    return el?.classList.contains('hidden') || getComputedStyle(el as Element).opacity === '0';
  }, undefined, { timeout: 15_000 });
}

/** 读取 __WHALE_SIM__ 快照（只读字段） */
export async function sim<T>(page: Page, fn: (sim: never) => T): Promise<T> {
  return page.evaluate((f) => {
    const s = (window as never as { __WHALE_SIM__: unknown }).__WHALE_SIM__;
    return (new Function('sim', `return (${f})(sim)`) as (s: never) => T)(s as never);
  }, fn.toString());
}

export interface PixelStats {
  mean: number;
  variance: number;
  darkRatio: number;
  uniqueColors: number;
}

/** 画布像素检查：非空、非纯色、非全黑 */
export function pixelStats(buffer: Buffer): PixelStats {
  const png = PNG.sync.read(buffer);
  const { data, width, height } = png;
  const n = width * height;
  let sum = 0;
  let sumSq = 0;
  let dark = 0;
  const colors = new Set<number>();
  const stride = Math.max(1, Math.floor(n / 20000)); // 采样 ~2 万像素
  let counted = 0;
  for (let i = 0; i < n; i += stride) {
    const o = i * 4;
    const lum = 0.2126 * data[o]! + 0.7152 * data[o + 1]! + 0.0722 * data[o + 2]!;
    sum += lum;
    sumSq += lum * lum;
    if (lum < 12) dark++;
    colors.add((data[o]! << 16) | (data[o + 1]! << 8) | data[o + 2]!);
    counted++;
  }
  const mean = sum / counted;
  return {
    mean,
    variance: sumSq / counted - mean * mean,
    darkRatio: dark / counted,
    uniqueColors: colors.size,
  };
}

export function assertHealthyImage(stats: PixelStats, label: string): void {
  expect(stats.mean, `${label}: 全黑或接近全黑`).toBeGreaterThan(8);
  expect(stats.variance, `${label}: 纯色无内容`).toBeGreaterThan(60);
  expect(stats.darkRatio, `${label}: 大面积死黑`).toBeLessThan(0.6);
  expect(stats.uniqueColors, `${label}: 颜色数过少`).toBeGreaterThan(64);
}

/** 等待模拟中某条件成立（轮询 __WHALE_SIM__） */
export async function waitSim(page: Page, predicate: string, timeout = 90_000): Promise<void> {
  await page.waitForFunction(
    (src) => {
      const s = (window as never as { __WHALE_SIM__: unknown }).__WHALE_SIM__;
      return (new Function('sim', `return (${src})(sim)`) as (s: never) => boolean)(s as never);
    },
    predicate,
    { timeout, polling: 250 },
  );
}
