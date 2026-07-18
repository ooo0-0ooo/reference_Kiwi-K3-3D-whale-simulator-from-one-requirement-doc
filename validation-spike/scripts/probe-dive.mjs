import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const PORT = 4179;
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=low&maxsteps=40`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
  await page.click('#start-button');
  await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15000 });
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(3000);
    const s = await page.evaluate(() => {
      const g = window.__WHALE_SIM__;
      return { simT: g.game.simTime, x: g.player.x, y: g.player.y, z: g.player.z, vy: g.player.vy, spd: g.player.speed(), pitch: g.player.pitch, fps: g.metrics.fps, floor: undefined };
    });
    console.log(`t=${((i+1)*3)}s sim=${s.simT.toFixed(0)} pos=(${s.x.toFixed(0)},${s.y.toFixed(1)},${s.z.toFixed(0)}) vy=${s.vy.toFixed(2)} spd=${s.spd.toFixed(2)} pitch=${s.pitch.toFixed(2)} fps=${s.fps.toFixed(1)}`);
    if (s.y < -60) { console.log('DEEP OK'); break; }
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
