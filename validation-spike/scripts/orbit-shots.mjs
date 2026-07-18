/**
 * orbit-shots.mjs — 暂停模拟后从多个固定机位检查鲸体 3D 形态。
 * 用法：node scripts/orbit-shots.mjs [outDir]
 */

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4175;
const OUT_DIR = process.argv[2] ?? 'screenshots/round1/orbit';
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

const VIEWS = [
  // [名字, 相对鲸体偏移(x 前 y 上 z 右), 注视点偏移]
  ['front-left', [16, 3, -12], [2, 0, 0]],
  ['side-left', [0, 1, -18], [0, 0, 0]],
  ['top', [0, 12, -2], [0, 0, 0]],
  ['rear-quarter', [-14, 4, -10], [0, 0, 0]],
];

const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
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
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=low`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15_000 });
  // 下潜到水下，暂停模拟（暂停后相机 rig 不再接管）
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -14, undefined, { timeout: 45_000, polling: 200 });
  await page.keyboard.up('Control');
  await page.keyboard.up('w');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__WHALE_SIM__.game.pause(true));
  await page.waitForTimeout(300);

  for (const [name, off, look] of VIEWS) {
    await page.evaluate(
      ([o, l]) => {
        const g = window.__WHALE_SIM__.game;
        const p = window.__WHALE_SIM__.player;
        const cam = g.cameraRig.camera;
        cam.position.set(p.x + o[0], p.y + o[1], p.z + o[2]);
        cam.lookAt(p.x + l[0], p.y + l[1], p.z + l[2]);
      },
      [off, look],
    );
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${OUT_DIR}/${name}.png` });
  }
  console.log(`ORBIT OK -> ${OUT_DIR}/ (${VIEWS.map((v) => v[0]).join(', ')})`);
} catch (err) {
  console.error('orbit-shots 失败:', err);
  exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
process.exit(exitCode);
