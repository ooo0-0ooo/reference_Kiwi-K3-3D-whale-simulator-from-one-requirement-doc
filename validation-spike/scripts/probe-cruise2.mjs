/** probe-cruise2.mjs — 严格复刻 01 spec 的每一步 */
import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';
const PORT = 4176;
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') console.error('console.error:', m.text()); });
  page.on('pageerror', (e) => console.error('pageerror:', e.message));
  await page.goto(`http://localhost:${PORT}/?seed=7&quality=medium&maxsteps=30`);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
  await page.click('#start-button');
  await page.waitForFunction(() => {
    const el = document.querySelector('#start-overlay');
    return el?.classList.contains('hidden') || getComputedStyle(el).opacity === '0';
  }, undefined, { timeout: 15000 });
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  // 与 spec 相同的 waitSim（轮询 250ms）
  await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -6, undefined, { timeout: 30000, polling: 250 });
  console.log('dive ok');
  await page.keyboard.up('Control');
  try {
    await page.waitForFunction(() => {
      const s = window.__WHALE_SIM__;
      return s.player.speed() > 1.5 && s.player.contact === 'submerged';
    }, undefined, { timeout: 90000, polling: 250 });
    console.log('PREDICATE OK');
  } catch {
    const s = await page.evaluate(() => {
      const g = window.__WHALE_SIM__;
      return { simT: g.game.simTime, y: g.player.y, spd: g.player.speed(), contact: g.player.contact, state: g.player.state, fps: g.metrics.fps };
    });
    console.log('PREDICATE TIMEOUT, state:', JSON.stringify(s));
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
