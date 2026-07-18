/** probe-feeding-breach.mjs — 诊断 06/feeding 的 F 突进链路与 03 跃水链路 */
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

  // ============ 场景 A：F 突进链路 ============
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => console.error('pageerror:', e.message));
    await page.goto(`http://localhost:${PORT}/?seed=7&quality=low&chapter=feeding&maxsteps=30`);
    await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
    await page.click('#start-button');
    await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15000 });
    // 等 canLunge
    await page.waitForFunction(() => window.__WHALE_SIM__.game.canLunge === true, undefined, { timeout: 180000, polling: 300 });
    console.log('A: canLunge true');
    // 按 F 并跟踪 6 秒
    for (let i = 0; i < 20; i++) {
      const s = await page.evaluate(() => {
        const g = window.__WHALE_SIM__;
        return {
          t: g.game.simTime, state: g.player.state, contact: g.player.contact,
          canLunge: g.game.canLunge, mouth: g.player.mouthOpen,
          queued: g.game['input'] ? undefined : undefined,
        };
      });
      console.log(`A t=${s.t.toFixed(1)} state=${s.state} contact=${s.contact} canLunge=${s.canLunge} mouth=${s.mouth.toFixed(2)}`);
      if (s.state === 'lunge') { console.log('A: LUNGED'); break; }
      await page.keyboard.press('f');
      await page.waitForTimeout(300);
    }
    await page.close();
  }

  // ============ 场景 B：跃水链路 ============
  {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => console.error('pageerror:', e.message));
    await page.goto(`http://localhost:${PORT}/?seed=7&quality=low&maxsteps=30`);
    await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60000 });
    await page.click('#start-button');
    await page.waitForFunction(() => document.querySelector('#start-overlay')?.classList.contains('hidden'), undefined, { timeout: 15000 });
    await page.keyboard.down('w');
    await page.keyboard.down('Control');
    await page.waitForFunction(() => window.__WHALE_SIM__.player.y < -10, undefined, { timeout: 60000, polling: 250 });
    console.log('B: 到 -10m');
    await page.keyboard.up('Control');
    await page.keyboard.down('Shift');
    await page.keyboard.down(' ');
    for (let i = 0; i < 24; i++) {
      const s = await page.evaluate(() => {
        const g = window.__WHALE_SIM__;
        const wH = g.ocean.sampleHeight(g.player.x, g.player.z, g.game.simTime);
        return {
          t: g.game.simTime, y: g.player.y, vy: g.player.vy, spd: g.player.speed(),
          pitch: g.player.pitch, contact: g.player.contact, state: g.player.state,
          clearance: g.player.y - wH, energy: g.player.burstEnergy,
          events: g.events.filter((e) => e.type.includes('breach') || e.type.includes('water')).length,
        };
      });
      console.log(`B t=${s.t.toFixed(1)} y=${s.y.toFixed(2)} vy=${s.vy.toFixed(2)} spd=${s.spd.toFixed(2)} pitch=${s.pitch.toFixed(2)} ${s.contact} clear=${s.clearance.toFixed(2)} E=${s.energy.toFixed(2)} ev=${s.events}`);
      if (s.contact === 'air' && s.clearance > 1.0 && s.vy < 1.5) { console.log('B: BREACH SHOT CONDITION OK'); break; }
      if (s.events > 1) break;
      await page.waitForTimeout(400);
    }
    await page.close();
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
