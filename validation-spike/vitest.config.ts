import { defineConfig } from 'vitest/config';

// 单元测试只收 tests/unit；tests/e2e 与 tests/perf 属于 Playwright，不经 vitest 运行
export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
});
