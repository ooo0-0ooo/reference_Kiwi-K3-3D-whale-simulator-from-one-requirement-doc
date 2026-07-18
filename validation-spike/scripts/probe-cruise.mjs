/** probe-cruise.mjs — 复现 01-cruise 步骤并打印遥测（诊断用） */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const PORT = 4176;
function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try { const res = await fetch(url); if (res.ok) return resolve(); } catch {}
      if (Date.now() - start > timeoutMs) return reject(new Error('server timeout'));
      setTimeout(tick, 300);
    };
    void tick();
  });
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
let browser;
try {
  await waitForServer(`http://localhost:${PORT}/`);
  browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=medium&maxsteps=30&debug=1`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15_000 });

  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(2000);
    const s = await page.evaluate(() => {
      const g = window.__WHALE_SIM__;
      return {
        wallT: performance.now() / 1000, simT: g.game.simTime,
        y: g.player.y, spd: g.player.speed(), pitch: g.player.pitch,
        contact: g.player.contact, state: g.player.state, fps: g.metrics.fps,
      };
    });
    console.log(`t=${(i + 1) * 2}s sim=${s.simT.toFixed(1)} y=${s.y.toFixed(2)} spd=${s.spd.toFixed(2)} pitch=${s.pitch.toFixed(2)} ${s.contact} ${s.state} fps=${s.fps.toFixed(1)}`);
    if (s.y < -6) break;
  }
  await page.keyboard.up('Control');
  for (let i = 0; i < 15; i++) {
    await page.waitForTimeout(2000);
    const s = await page.evaluate(() => {
      const g = window.__WHALE_SIM__;
      return { simT: g.game.simTime, y: g.player.y, spd: g.player.speed(), pitch: g.player.pitch, contact: g.player.contact, state: g.player.state, fps: g.metrics.fps };
    });
    console.log(`巡航 t=${(i + 1) * 2}s sim=${s.simT.toFixed(1)} y=${s.y.toFixed(2)} spd=${s.spd.toFixed(2)} pitch=${s.pitch.toFixed(2)} ${s.contact} ${s.state} fps=${s.fps.toFixed(1)}`);
    if (s.spd > 1.5 && s.contact === 'submerged') { console.log('REACHED'); break; }
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
