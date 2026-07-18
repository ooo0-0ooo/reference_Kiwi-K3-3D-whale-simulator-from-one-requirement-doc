import { defineConfig } from '@playwright/test';

/**
 * 性能测量：headed Chromium（真实 GPU），1440×900 中画质。
 * 结果写入 TEST_REPORT.md；无头 SwiftShader 的帧率不代表目标平台，只用于功能 E2E。
 */
export default defineConfig({
  testDir: './tests/perf',
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    headless: false,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: ['--autoplay-policy=no-user-gesture-required'],
    },
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
  },
  outputDir: './test-results-perf',
});
