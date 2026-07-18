/**
 * motion-strip.mjs — 运动轮证据：按尾拍相位八分点捕获一个完整尾拍周期。
 *
 * 用法：npm run build && node scripts/motion-strip.mjs [outDir]
 * 输出：outDir（默认 screenshots/round1/before）下 f1..f8.png
 * 判定（人工看图）：后身背腹行波可见、头部稳定、尾鳍 pitch 振荡明显、无白缝/破面。
 */

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4174;
const OUT_DIR = process.argv[2] ?? 'screenshots/round1/before';
mkdirSync(OUT_DIR, { recursive: true });

function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) return resolve();
      } catch { /* retry */ }
      if (Date.now() - start > timeoutMs) return reject(new Error('server timeout'));
      setTimeout(tick, 300);
    };
    void tick();
  });
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let exitCode = 0;
let browser;

try {
  await waitForServer(`http://localhost:${PORT}/`);
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('pageerror', (err) => console.error('pageerror:', err.message));

  await page.goto(`http://localhost:${PORT}/?seed=7&debug=1&quality=low`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15_000 });

  // 水下巡航：先下潜再松开到 -5~-8m 稳定巡航
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -6, undefined, { timeout: 30_000, polling: 200 });
  await page.keyboard.up('Control');
  // 等姿态趋于水平（pitch 绝对值小）
  await page
    .waitForFunction(() => Math.abs(window.__WHALE_SIM__.player.pitch) < 0.25 && window.__WHALE_SIM__.player.speed() > 1.5, undefined, { timeout: 30_000, polling: 200 })
    .catch(() => console.warn('姿态未完全放平，按当前状态捕获'));

  // 八分点逐帧：等 tailPhase 依次越过每个八分边界
  for (let k = 0; k < 8; k++) {
    const target = (k * Math.PI) / 4;
    await page.waitForFunction(
      (t) => {
        const ph = window.__WHALE_SIM__.player.tailPhase % (Math.PI * 2);
        // 相位在 [t, t+π/8) 窗口内即捕获
        return ph >= t && ph < t + Math.PI / 8;
      },
      target,
      { timeout: 30_000, polling: 30 },
    );
    await page.screenshot({ path: `${OUT_DIR}/f${k + 1}.png` });
  }
  const telemetry = await page.evaluate(() => window.__WHALE_SIM__.rigTelemetry);
  console.log('rigTelemetry:', JSON.stringify(telemetry));
  console.log(`STRIP OK -> ${OUT_DIR}/f1..f8.png`);
} catch (err) {
  console.error('motion-strip 失败:', err);
  exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
process.exit(exitCode);
