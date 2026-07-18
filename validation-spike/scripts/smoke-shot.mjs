/**
 * smoke-shot.mjs — 冒烟验证：构建产物真实启动 + 真实键盘输入 + 截图健康检查。
 *
 * 用法：npm run build && node scripts/smoke-shot.mjs
 * 断言：无 console error、无 page error、无 HTTP ≥400、截图非纯色非全黑。
 * 输出：screenshots/round0/01-underwater-cruise.png、02-near-surface.png
 */

import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

const PORT = 4173;
const URL = `http://localhost:${PORT}/?seed=7&debug=1`;
const OUT_DIR = 'screenshots/round0';
mkdirSync(OUT_DIR, { recursive: true });

function waitForServer(url, timeoutMs = 30_000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(url);
        if (res.ok) return resolve();
      } catch {
        // 尚未就绪
      }
      if (Date.now() - start > timeoutMs) return reject(new Error(`服务器超时未就绪: ${url}`));
      setTimeout(tick, 300);
    };
    void tick();
  });
}

function pixelStats(buffer) {
  const png = PNG.sync.read(buffer);
  const { data, width, height } = png;
  const n = width * height;
  let sum = 0;
  let sumSq = 0;
  let dark = 0;
  const colors = new Set();
  const stride = Math.max(1, Math.floor(n / 20000));
  let counted = 0;
  for (let i = 0; i < n; i += stride) {
    const o = i * 4;
    const lum = 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
    sum += lum;
    sumSq += lum * lum;
    if (lum < 12) dark++;
    colors.add((data[o] << 16) | (data[o + 1] << 8) | data[o + 2]);
    counted++;
  }
  const mean = sum / counted;
  return { mean, variance: sumSq / counted - mean * mean, darkRatio: dark / counted, uniqueColors: colors.size };
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env },
});
let serverLog = '';
server.stdout.on('data', (d) => (serverLog += d));
server.stderr.on('data', (d) => (serverLog += d));

const issues = [];
let browser;
let exitCode = 0;

try {
  await waitForServer(`http://localhost:${PORT}/`);
  browser = await chromium.launch({
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => issues.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400) issues.push(`HTTP ${res.status()}: ${res.url()}`);
  });

  await page.goto(URL);
  await page.waitForFunction(() => window.__WHALE_SIM__?.ready === true, undefined, { timeout: 60_000 });
  await page.click('#start-button');
  await page.waitForFunction(() => {
    const el = document.querySelector('#start-overlay');
    return el?.classList.contains('hidden') || getComputedStyle(el).opacity === '0';
  }, undefined, { timeout: 15_000 });

  // 真实键盘输入：W+Ctrl 下潜巡航（保持按住，避免漂浮弹簧拉回水面；
  // 无头软渲染帧率低、模拟时间比真实慢，下潜给足时间让相机也入水）
  await page.keyboard.down('w');
  await page.keyboard.down('Control');
  await page
    .waitForFunction(
      () => window.__WHALE_SIM__.game.cameraRig.waterState === 'under' && window.__WHALE_SIM__.player.y < -6,
      undefined,
      { timeout: 30_000, polling: 300 },
    )
    .catch(() => console.warn('警告：相机未在预期时间内入水，按当前状态截图'));
  await page.waitForTimeout(600);
  const shot1 = await page.screenshot({ path: `${OUT_DIR}/01-underwater-cruise.png` });

  // 松开 Ctrl，Space 上浮到水面附近
  await page.keyboard.up('Control');
  await page.keyboard.down(' ');
  await page.waitForTimeout(3500);
  await page.keyboard.up(' ');
  await page.waitForTimeout(400);
  const shot2 = await page.screenshot({ path: `${OUT_DIR}/02-near-surface.png` });
  await page.keyboard.up('w');

  const state = await page.evaluate(() => ({
    speed: window.__WHALE_SIM__.player.speed(),
    y: window.__WHALE_SIM__.player.y,
    contact: window.__WHALE_SIM__.player.contact,
    fps: window.__WHALE_SIM__.metrics.fps,
    audioState: window.__WHALE_SIM__.audio.contextState,
    events: window.__WHALE_SIM__.events.map((e) => e.type),
  }));

  const s1 = pixelStats(shot1);
  const s2 = pixelStats(shot2);
  console.log('--- 冒烟状态 ---');
  console.log(`speed=${state.speed.toFixed(2)} y=${state.y.toFixed(2)} contact=${state.contact} fps=${state.fps.toFixed(1)} audio=${state.audioState}`);
  console.log(`events=${[...new Set(state.events)].join(',') || '(无)'}`);
  console.log(`shot1 mean=${s1.mean.toFixed(1)} var=${s1.variance.toFixed(1)} dark=${(s1.darkRatio * 100).toFixed(1)}% colors=${s1.uniqueColors}`);
  console.log(`shot2 mean=${s2.mean.toFixed(1)} var=${s2.variance.toFixed(1)} dark=${(s2.darkRatio * 100).toFixed(1)}% colors=${s2.uniqueColors}`);

  const bad = issues.filter((i) => !i.includes('favicon'));
  if (bad.length > 0) {
    console.error('页面问题:', bad.join('\n'));
    exitCode = 1;
  }
  for (const [label, s] of [['shot1', s1], ['shot2', s2]]) {
    if (s.mean <= 8 || s.variance <= 60 || s.darkRatio >= 0.85 || s.uniqueColors <= 64) {
      console.error(`${label} 不健康: ${JSON.stringify(s)}`);
      exitCode = 1;
    }
  }
  if (exitCode === 0) console.log('SMOKE OK');
} catch (err) {
  console.error('冒烟失败:', err);
  console.error('服务器日志尾部:', serverLog.slice(-800));
  exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
process.exit(exitCode);
