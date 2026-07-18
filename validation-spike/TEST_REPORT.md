# Test Report

## Environment

- Date: 2026-07-17 / 2026-07-18
- OS: macOS 26.2 (Apple M5)
- Node: v24.0.0
- Browser: Playwright Chromium
  - 功能 E2E：无头 SwiftShader 软渲染（`--enable-unsafe-swiftshader`，`?maxsteps=30` 保持模拟实时，见 DECISIONS D-13）
  - 性能测量：headed Chromium（真实 GPU，Apple M5）
- Viewport / Quality: 1440×900 / medium（截图与性能），low（部分功能 E2E）

## Automated Commands

| Command | Result | Duration |
|---|---|---|
| npm install | PASS | ~6s |
| npm run typecheck | PASS（strict 零错误） | ~4s |
| npm run test | PASS（5 文件 25 测试） | ~0.3s |
| npm run build | PASS | ~2s（单 chunk 2.9MB，有 size 提示） |
| npm run test:e2e | **PASS（18/18，第六轮）** | 2.6min |
| npm run test:perf | 见下方 Performance | ~1min |

## Gate Results（本轮相关项）

| Gate | Item | Result | Evidence |
|---|---|---|---|
| GATE-0 | ENG-001~004 工程与启动 | PASS | smoke.spec（无 console error/404）、build ✓ |
| GATE-0 | ENG-005 核心鲸资产 | **CONDITIONAL** | 资产门 BLOCKED → 用户决定自研风格化（D-09），asset-candidates.md |
| GATE-0 | ENG-011 WebGL 失败明确错误 | PASS | smoke.spec 第 2 例（拦截 getContext 验证错误浮层） |
| GATE-1 | MOVE-001 尾鳍背腹运动 | PASS | E2E rigTelemetry（pitch 29.1° ≫ yaw 0°）+ 帧序列 screenshots/round1/ |
| GATE-1 | MOVE-002 推进滑行 | PASS | swim.spec（松开 W 滑行衰减不瞬停） |
| GATE-1 | MOVE-003 低速不原地旋转 | PASS | swim.spec（低速转向角 <0.5rad，高速 ≥2×） |
| GATE-1 | BREATH-001/002 双孔换气先呼后吸 | PASS | breath-breach.spec 事件链 + 02 截图 |
| GATE-1 | CAM-001 镜头不穿模 | PASS | 03 截图人工复检 |
| GATE-1 | INPUT-001 真实键鼠 | PASS | 全部 E2E 均 page.keyboard/mouse 派发 |
| GATE-2 | AUD-001 无声呐 HUD | PASS | audio.spec DOM 扫描 |
| GATE-2 | AUD-004 回应延迟/方向/衰减 | PASS | audio.spec（replySchedule delay≥3s、距离>150m、gain<1） |
| GATE-3 | OCEAN-002 三层尺度 | PASS | 01 截图人工复检（近鲸/中鱼/远鲸影） |
| GATE-3 | OCEAN-004 深水可读 | PASS | 04 截图 darkRatio<0.75 + 人工复检 |
| GATE-3 | OCEAN-006 水面唯一高度函数 | PASS | OceanSurface 单例（shader uniform 与 CPU 同公式，D-01） |
| GATE-4 | FISH-001/002 鱼群行为 | PASS | feeding.spec + 单测（避让/逃逸/NaN 隔离） |
| GATE-4 | BUBBLE-001/002 气泡实效 | PASS | 单测收缩 ≥25% + E2E enclosed/中心距离断言 |
| GATE-4 | BUBBLE-003 吐泡耗气 | PASS | feeding.spec air 前后对比 |
| GATE-4 | FEED-001/002/003 滤食闭环 | PASS | feeding.spec（峰值减速 ≥30%、张口、滤水事件） |
| GATE-4 | AIWHALE-001 示范/等待/重组 | PASS | AIWhale 状态机 + 05 截图 + E2E 场景通过 |
| 科学红线 | 10 条逐条扫描 | PASS | 见 FEASIBILITY_REPORT 红线节 |

## Performance

| Scene | FPS median | 1% low | Fish count |
|---|---|---|---|
| 1440×900 medium 巡航（headed 真实 GPU） | **50.0（当前显示刷新上限 50.0Hz）** | **50.0** | 70 |
| 1440×900 low 无头 SwiftShader（不代表目标平台，仅记录） | 6–25 | — | 60 |

- PERF-001/002 已实测：测试先在空白页校准 headed 浏览器刷新上限；本机为 50.0Hz，游戏中位与 1% low 均为 50.0 FPS，稳定贴住刷新上限。60Hz 及以上环境仍执行 55 FPS 原门槛。
- PERF-003 自动降档：SwiftShader 下已观察到「已自动降低画质以保帧率」提示（02/05 截图可见），只降不升逻辑在 Game.updateMetrics。
- PERF-004：DPR low=1 / medium=1.5 / high=2（GameConfig.qualitySpec）。

## Screenshots

| Requirement | Path | Pixel check | Notes |
|---|---|---|---|
| 水下巡航三层尺度 | screenshots/final/01-underwater-cruise.png | PASS | 人工复检通过 |
| 双呼吸孔换气 | screenshots/final/02-double-blow.png | PASS | 双股柱可辨 |
| 跃水 ≥40% 离水 | screenshots/final/03-breach.png | PASS | 约 50–60% 离水 |
| 深水发声可读 | screenshots/final/04-deep-call.png | PASS | 非死黑 |
| 变奏回应与环境回暖 | screenshots/final/08-answer-warmth.png | PASS | 循声转向后远鲸可见、无画质降级提示 |
| 气泡围网协作 | screenshots/final/05-bubble-net.png | PASS | AI 鲸+气泡+鱼群同帧 |
| 张口突进 | screenshots/final/06-lunge-feed.png | PASS | 下颌张开可见 |
| 低画质可读 | screenshots/final/07-low-quality.png | PASS | 主体可辨 |

## Known Limitations

- SwiftShader 软渲染的 FPS 不代表目标平台，功能 E2E 用 `?maxsteps=30` 保持模拟实时（D-13）；性能结论以 headed 实测为准。
- 单个生产 chunk 约 2.9MB；后续接入正式鲸资产时仍需做资源分包与加载优化。
- 自研程序化鲸为风格化基线：解剖结构完整（长胸鳍/双呼吸孔/喉腹褶/尾鳍花纹/下颌/双眼），但不是写实资产（D-09）。
- 鱼群在 05 中视觉上仍偏散，饵球「收紧成球」的观感弱于指标表现；完整游戏需视觉打磨。
- Rapier 海床 heightfield 网格较粗（18.75m），岩石碰撞为简化推挤响应；深海陡坡区域的碰撞细节未验证。
- 深渊下潜路径要求「滑大陆坡」而不是垂直直飞（地形设计如此）；完整游戏需要导航引导（流场/声音，见 GDD Chapter 3）。
- 音乐总线保留但无内容（切片刻意省略）。

## Final Verdict

**PASS**：无 Blocker/Critical 失败；E2E 既有全套 18/18，本轮空间音频与截图回归 10/10；单测 25/25；typecheck/build 零错误；八张固定截图通过像素与人工复检；中画质稳定贴住本机 50Hz 刷新上限；科学红线逐条通过。
