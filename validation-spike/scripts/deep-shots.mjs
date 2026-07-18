/** deep-shots.mjs — 轮 5 复检：深渊下潜 / 深处仰光 / 海沟底部 / 浅滩焦散 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const PORT = 4178;
const OUT = process.argv[2] ?? 'screenshots/round5';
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
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=medium&maxsteps=40`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15000 });

  // 浅滩巡航（鲸身焦散验证）
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -8, undefined, { timeout: 30000, polling: 250 });
  await page.keyboard.up('Control');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/shelf-cruise.png` });

  // 深潜到深渊（-55m+）
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -55, undefined, { timeout: 240000, polling: 300 });
  await page.keyboard.up('Control');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/abyss-cruise.png` });

  // 仰头看上方光（暂停后摆机位：从鲸下方向上拍）
  await page.evaluate(() => window.__WHALE_SIM__.game.pause(true));
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    const g = window.__WHALE_SIM__.game;
    const p = window.__WHALE_SIM__.player;
    const cam = g.cameraRig.camera;
    cam.position.set(p.x - 6, p.y - 8, p.z - 6);
    cam.lookAt(p.x, p.y + 30, p.z);
  });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/abyss-lookup.png` });

  // 继续到海沟底（-90m+）
  await page.evaluate(() => window.__WHALE_SIM__.game.pause(false));
  await page.keyboard.down('Control');
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -88, undefined, { timeout: 240000, polling: 300 });
  await page.keyboard.up('Control');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/trench-bottom.png` });
  await page.keyboard.up('w');

  const st = await page.evaluate(() => {
    const g = window.__WHALE_SIM__;
    return { y: g.player.y, air: g.breath.air, warn: g.breath.warningLevel };
  });
  console.log(`DEEP OK -> ${OUT}/  y=${st.y.toFixed(1)} air=${st.air.toFixed(2)} warn=${st.warn.toFixed(2)}`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
