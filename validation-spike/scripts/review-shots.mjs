/** review-shots.mjs — 轮 4 视觉复检：面部特写 / 巡航 / 鼠标低头看海床 / 近水面 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4177;
const OUT = process.argv[2] ?? 'screenshots/round4';
mkdirSync(OUT, { recursive: true });
function waitForServer(url, t = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try { const r = await fetch(url); if (r.ok) return resolve(); } catch {}
      if (Date.now() - start > t) return reject(new Error('timeout'));
      setTimeout(tick, 300);
    }; void tick();
  });
}
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await waitForServer(`http://localhost:${PORT}/`);
  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=medium&maxsteps=30`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15000 });

  // 下潜巡航
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -7, undefined, { timeout: 40000, polling: 250 });
  await page.keyboard.up('Control');
  await page.waitForTimeout(1200);

  // 1) 巡航跟随视角（新 ocean/材质）
  await page.screenshot({ path: `${OUT}/cruise.png` });

  // 2) 鼠标低头看海床（真实相机路径：注入 orbit 增量）
  await page.evaluate(() => {
    const g = window.__WHALE_SIM__.game;
    g.cameraRig.onMouseDelta(0, -420); // 下拉 = orbitPitch 负 = 低头
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/lookdown.png` });
  // 回正
  await page.evaluate(() => {
    const g = window.__WHALE_SIM__.game;
    g.cameraRig.onMouseDelta(0, 420);
  });
  await page.waitForTimeout(500);

  // 3) 暂停 + 面部特写（眼/吻端形态）
  await page.evaluate(() => window.__WHALE_SIM__.game.pause(true));
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const g = window.__WHALE_SIM__.game;
    const p = window.__WHALE_SIM__.player;
    const cam = g.cameraRig.camera;
    const fx = p.forwardX(), fz = p.forwardZ();
    cam.position.set(p.x + fx * 9 - fz * -6, p.y + 1.2, p.z + fz * 9 + fx * -6);
    cam.lookAt(p.x + fx * 5, p.y + 0.4, p.z + fz * 5);
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/face.png` });
  await page.evaluate(() => window.__WHALE_SIM__.game.pause(false));
  await page.keyboard.up('w');

  // 4) 近水面（水下看水面 + 光感）
  await page.keyboard.down('w');
  await page.keyboard.down(' ');
  await page.waitForTimeout(2500);
  await page.keyboard.up(' ');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/near-surface.png` });
  await page.keyboard.up('w');
  console.log(`REVIEW OK -> ${OUT}/ (cruise, lookdown, face, near-surface)`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
