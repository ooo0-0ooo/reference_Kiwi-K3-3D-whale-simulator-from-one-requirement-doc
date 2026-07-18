# Deep Blue — 座头鲸模拟器 · 技术可行性验证切片

本目录是 Deep Blue 的可玩技术切片。默认入口使用 Three.js + Rapier；Babylon.js + Havok 分支仅保留为实验对照。

## 运行

```bash
npm install
npm run dev        # 开发服务器 http://localhost:5173
```

## 验证命令

```bash
npm run typecheck  # TypeScript strict 零错误
npm run test       # Vitest 单元测试（纯逻辑层）
npm run build      # 生产构建（含 typecheck）
npm run test:e2e   # Playwright：真实键鼠 + 控制台/资源检查 + 固定截图
npm run test:perf  # headed Chromium（真实 GPU）性能测量
```

## 操作

| 输入 | 动作 |
|---|---|
| W | 水下尾拍推进；松开后保持滑行惯性 |
| S | 水阻减速 |
| A / D | 灵敏转向；高速仍保留更大的转向弧 |
| Space | 上浮并高跃出水；离水后无动力滑翔 |
| Ctrl | 持续下潜，直到当前海床边界 |
| Shift | 强力尾拍（跃水蓄力） |
| E | 短社会性叫声（等待远方延迟回应） |
| Q（按住） | 释放气泡（消耗肺部空气） |
| F | 随时张嘴；按住 W 游进鱼群吞食并用鲸须滤水 |
| V | 切换英雄、追尾与鲸首视角 |
| Esc | 暂停 |

## URL 参数

- `?seed=<n>` 固定随机种子（默认 7）
- `?quality=low|medium|high` 画质档
- `?debug=1` 调试面板（含 enclosedFishCount / meanFishDistanceToCenter）
- `?chapter=feeding` 直接出生在摄食区（仅开发调试用）
- `?breathHud=1` 呼吸辅助条
- `?engine=babylon` 打开实验性的 Babylon.js + Havok 分支；默认不传即为 Three.js + Rapier

## 目录

- `src/core` 固定步长 / 确定性随机
- `src/ocean` 水面唯一高度真源 + 海洋渲染
- `src/whale` 鲸体运动纯逻辑（WhaleMotor）、呼吸（BreathSystem）、骨骼绑定与动画
- `src/fish` 鱼群（yuka 适配层）、气泡网力场
- `src/audio` 全程序化 Web Audio
- `src/app` 默认 Three.js + Rapier 游戏组装层
- `src/engine` 实验性的 Babylon.js 场景、鲸体、相机、海洋与 Havok 适配
- `tests/unit` 纯逻辑单测 · `tests/e2e` Playwright · `tests/perf` 性能
- `screenshots/` 固定验收截图
- `FEASIBILITY_REPORT.md` 可行性判定 · `TEST_REPORT.md` 测试报告 · `RUN_LOG.md` 迭代记录 · `DECISIONS.md` 取舍 · `CREDITS.md` 资产与许可

## 已知限制

见 `FEASIBILITY_REPORT.md` 与 `TEST_REPORT.md`。
