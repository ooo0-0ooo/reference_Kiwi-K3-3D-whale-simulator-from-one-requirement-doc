import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4173;
const OUT = 'screenshots/round0';
mkdirSync(OUT, { recursive: true });

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => setTimeout(r, 2500));

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.type(), m.text().slice(0, 300)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(`http://localhost:${PORT}/?seed=7&debug=1&quality=medium`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForTimeout(1000);

  // 探针 1：把玩家扔到深水，相机应在水下，看水面从下方的样子
  await page.evaluate(() => {
    const s = window.__WHALE_SIM__;
    s.player.y = -14;
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/probe-deep.png` });
  const info = await page.evaluate(() => {
    const s = window.__WHALE_SIM__;
    const cam = s.game.cameraRig.camera;
    return { camY: cam.position.y, waterState: s.game.cameraRig.waterState, playerY: s.player.y };
  });
  console.log('probe-deep', JSON.stringify(info));
  await page.keyboard.up('w');

  // 探针 2：玩家浮到水面，相机在水上，看水面从上方的样子
  await page.evaluate(() => {
    const s = window.__WHALE_SIM__;
    s.player.y = -1.1;
    s.player.vx = 0; s.player.vy = 0; s.player.vz = 0;
  });
  // 等相机追踪（无头低帧率下多等一些）
  for (let i = 0; i < 12; i++) {
    await page.waitForTimeout(1000);
    const camY = await page.evaluate(() => window.__WHALE_SIM__.game.cameraRig.camera.position.y);
    if (camY > 1.5) break;
  }
  await page.screenshot({ path: `${OUT}/probe-above.png` });
  const info2 = await page.evaluate(() => {
    const s = window.__WHALE_SIM__;
    const cam = s.game.cameraRig.camera;
    return { camY: cam.position.y, waterState: s.game.cameraRig.waterState, playerY: s.player.y };
  });
  console.log('probe-above', JSON.stringify(info2));
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
