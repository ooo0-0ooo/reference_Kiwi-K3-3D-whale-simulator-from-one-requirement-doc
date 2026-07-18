import { spawn } from 'node:child_process';
import { chromium } from '@playwright/test';

const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((r) => setTimeout(r, 2500));
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto('http://localhost:4173/?seed=7&quality=low');
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.__WHALE_SIM__.player.y = -1.1; });
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(1000);
    const d = await page.evaluate(() => {
      const s = window.__WHALE_SIM__;
      const g = s.game;
      const rig = g.cameraRig;
      return {
        playerY: s.player.y.toFixed(2),
        camSrcY: g.camSrc?.y?.toFixed(2),
        interpY: g.interpPose?.y?.toFixed(2),
        prevY: g.prevPoses?.[0]?.y?.toFixed(2),
        curY: g.curPoses?.[0]?.y?.toFixed(2),
        camY: rig.camera.position.y.toFixed(2),
        waterState: rig.waterState,
        running: g.running,
        paused: g.paused,
        simTime: g.simTime.toFixed(1),
        smoothTargetY: rig.smoothTarget?.y?.toFixed(2),
      };
    });
    console.log(JSON.stringify(d));
  }
} finally {
  await browser.close();
  server.kill('SIGTERM');
}
