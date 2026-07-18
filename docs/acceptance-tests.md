# 验收测试

## 1. 规则

- `Blocker`：失败则项目不可交付。
- `Critical`：失败则对应阶段不可通过。
- `Major`：必须修复，或在 `TEST_REPORT.md` 中说明明确限制与复现条件。
- 自动测试不能替代真实试玩；真实试玩不能替代自动测试。
- 所有截图使用固定 seed，并记录视口、画质、章节和时间点。

## 2. 基础命令

项目至少提供：

```json
{
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:e2e": "playwright test",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview"
  }
}
```

最终测试顺序：

```bash
npm install
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

## 3. GATE-0：工程与资产

| ID | 级别 | 验收 |
|---|---|---|
| `ENG-001` | Blocker | `npm install` 成功，锁文件存在 |
| `ENG-002` | Blocker | `npm run typecheck` 零错误 |
| `ENG-003` | Blocker | `npm run build` 零错误 |
| `ENG-004` | Blocker | 页面加载无控制台 error、未处理 rejection 和资源 404 |
| `ENG-005` | Blocker | 核心鲸鱼 GLB/GLTF 本地加载，许可证记录完整 |
| `ENG-006` | Critical | 外部网络断开后，生产构建仍可完整启动和游玩 |
| `ENG-007` | Critical | 视口 resize 后相机、渲染器、后处理和 HUD 正确更新 |
| `ENG-008` | Critical | 切后台自动暂停模拟/音频，恢复后不快进、不叠音 |
| `ENG-009` | Critical | Pointer Lock 被拒时留在可重试状态，不静默进入失控游戏 |
| `ENG-010` | Critical | AudioContext 首次解锁失败后可由下一次用户手势恢复 |
| `ENG-011` | Blocker | WebGL 不可用或 context 恢复失败时显示明确错误，不留下黑色画布 |
| `ENG-012` | Blocker | 默认入口初始化 Three.js + Rapier；`?engine=babylon` 仅作实验对照 |
| `ENG-013` | Blocker | Three.js 画布在桌面与移动视口始终覆盖 `#app`，不得退回浏览器默认 300×150 尺寸 |
| `PHYS-001` | Blocker | 鲸体使用 animated collider；船只使用 dynamic body，真实接触后位移和角速度发生变化 |

## 4. GATE-1：游泳、呼吸、镜头

| ID | 级别 | 验收 |
|---|---|---|
| `MOVE-001` | Blocker | 尾鳍主要做上下运动；直线巡航时左右摆动仅为次级自然扰动 |
| `MOVE-002` | Critical | 推进与尾拍相位相关；停止输入后鲸继续滑行而非瞬停 |
| `MOVE-003` | Critical | 低速无法原地快速旋转；高速转向半径大于低速转向半径下限 |
| `MOVE-004` | Critical | 胸鳍和身体侧倾先于或伴随航向变化 |
| `MOVE-005` | Blocker | 玩家不能常态倒游、穿海床、穿岩石或无限升空 |
| `BREATH-001` | Blocker | 两个呼吸孔均存在，且仅在呼吸孔高于动态水面时补气 |
| `BREATH-002` | Critical | 呼吸表现为先呼气后吸气；双股水汽可辨认 |
| `BREATH-003` | Critical | 默认无常驻氧气条，低空气状态有声音、身体和镜头提示 |
| `BREATH-004` | Critical | 进入临界空气状态后逐步启用上浮辅助，但玩家仍可控制方向；完成水面呼吸后完全恢复 |
| `CAM-001` | Blocker | 默认镜头不穿入鲸体；水面附近不闪烁切换 |
| `CAM-002` | Critical | 关闭镜头震动后，游泳仍有重量感 |
| `INPUT-001` | Blocker | Playwright 派发真实键鼠事件可完成巡航、转向、上浮、下潜和换气 |
| `POSE-001` | Blocker | Space/Ctrl 持续输入时，鲸体根姿态由 forward + world-up 构造，最终可见 roll 绝对值 ≤ 0.5° |

### 数值建议

- 直线巡航尾鳍局部 pitch 可视振幅约 12–25°，yaw 明显小于 pitch。
- 松开 `W` 后至少滑行 2 秒才接近低速，不要求完全停止。
- 呼吸孔出水迟滞建议 0.1–0.25 米，避免波面抖动。
- 默认相机中鲸体高度约占画面 20–45%，根据章节允许变化。

数值可根据模型调整，但修改必须写入 `DECISIONS.md` 并用视频/截图证明原因。

## 5. GATE-2：声音与鲸歌

| ID | 级别 | 验收 |
|---|---|---|
| `AUD-001` | Blocker | 座头鲸没有声呐扫描、轮廓透视或回声定位 UI |
| `AUD-002` | Critical | 短社会性叫声和雄性长歌使用不同音频行为与状态 |
| `AUD-003` | Critical | 长歌数据至少包含 unit、phrase、theme 三层结构 |
| `AUD-004` | Critical | 远方回应存在可感知延迟、方向和距离衰减，不与按键同步触发 |
| `AUD-005` | Critical | 后续鲸歌保留可辨认主题，同时至少有一个短句发生有界变化 |
| `AUD-006` | Major | 水上/水下切换具有平滑滤波变化，无爆音和硬切 |
| `AUD-007` | Major | 母幼鲸声音显著轻于雄性长歌，远离后自然不可闻 |
| `AUD-008` | Blocker | 没有把鲸歌翻译成人类句子或宣称已理解语义 |

## 6. GATE-3：海洋尺度与迁徙

| ID | 级别 | 验收 |
|---|---|---|
| `OCEAN-001` | Blocker | 出生默认镜头看不到地图边界、纯背景色或海床方形边缘 |
| `OCEAN-002` | Critical | 至少一个固定镜头同时存在近景颗粒、中景鱼群、远景鲸影/地形 |
| `OCEAN-003` | Critical | 暖水、暮海、迁徙、寒水区域至少有四项同步差异：水色、能见度、光、声音、颗粒、生物 |
| `OCEAN-004` | Critical | 深潜时鲸体仍有可读轮廓，不进入纯黑屏 |
| `OCEAN-005` | Major | 迁徙导航不依赖常驻箭头或小地图 |
| `OCEAN-006` | Blocker | 水面 Shader、呼吸、相机和跃水共用同一水面高度函数 |

## 7. GATE-4：鱼群、气泡网与滤食

| ID | 级别 | 验收 |
|---|---|---|
| `FISH-001` | Critical | 中画质至少 100 条鱼同时可见，能聚合、对齐、分离和避障 |
| `FISH-002` | Critical | 鱼群能避开接近的鲸体，并在突进时产生逃逸反应 |
| `BUBBLE-001` | Blocker | 气泡边界实际改变鱼群 steering，不是纯粒子特效 |
| `BUBBLE-002` | Critical | 固定 seed 下，气泡网形成后平均中心距离显著下降或封闭鱼数显著增加 |
| `BUBBLE-003` | Critical | 玩家释放气泡消耗肺部空气；无法在空气为零时无限释放 |
| `FEED-001` | Blocker | 完整闭环包含螺旋吐泡、鱼群收缩、向上突进、张口、扩喉、减速、闭口滤水 |
| `FEED-002` | Critical | 张口后 1 秒内前进速度相对突进峰值下降至少 30%，或有等价可验证阻力变化 |
| `FEED-003` | Critical | 喉腹褶有可见扩张，闭口滤水后恢复；不能只放大整头鲸 |
| `AIWHALE-001` | Critical | 两头 AI 鲸能示范、等待、重组并在玩家失败后再次尝试，不会永久卡死 |

## 8. GATE-5：完整流程与结尾

| ID | 级别 | 验收 |
|---|---|---|
| `FLOW-001` | Blocker | 新玩家可从开始连续完成五段体验，不依赖开发跳转 |
| `FLOW-002` | Critical | 章节过渡明确表达季节/地点变化，不误导为同一天 |
| `FLOW-003` | Critical | 暮色回应先听见、后看见；玩家在结尾仍保有控制权 |
| `FLOW-004` | Blocker | 结尾不显示胜利、分数、等级或知识总结 |
| `FLOW-005` | Blocker | “再游一次”彻底清理章节实体、音轨、事件、鱼群和旧状态 |
| `FLOW-006` | Critical | “继续游”进入稳定自由游泳状态，不再次强制播放结尾 |

## 9. 视觉截图矩阵

Playwright 或等价浏览器工具必须在 `screenshots/final/` 生成：

| 文件 | 视口 | 内容 |
|---|---|---|
| `01-first-breath-1440.png` | 1440×900 | 双呼吸孔逆光换气，鲸体不遮挡 |
| `02-song-depth-1440.png` | 1440×900 | 深海鲸歌，鲸体轮廓可读 |
| `03-migration-scale-1440.png` | 1440×900 | 近中远三层尺度 |
| `04-bubble-net-1440.png` | 1440×900 | 螺旋气泡、集中鱼群、协作鲸 |
| `05-breach-1440.png` | 1440×900 | 至少 40% 鲸体离水，水花尺度合理 |
| `06-epilogue-1440.png` | 1440×900 | 暮色鲸群同行，无 UI 遮挡 |
| `07-low-quality-1280.png` | 1280×720 | 低画质仍完整可读 |

每张截图执行像素检查：

- 画布非纯色/非全黑；
- 有足够像素方差；
- 主鲸在预期画面区域；
- HUD 不遮挡鲸体和章节标题；
- 无加载文案、错误浮层或资源占位。

## 10. 性能

| ID | 级别 | 验收 |
|---|---|---|
| `PERF-001` | Critical | 1440×900、中画质、预热 10 秒后，30 秒中位 FPS ≥ 55 |
| `PERF-002` | Major | 1% low 不低于 35 FPS，无持续 500ms 以上主线程冻结 |
| `PERF-003` | Critical | 连续 3 秒低于 45 FPS 自动降一级画质，且只降不升 |
| `PERF-004` | Major | DPR 上限 2；低画质 DPR 为 1 |
| `PERF-005` | Major | 重开三次后活动音频节点、鲸对象和鱼实例数量不持续增长 |
| `PERF-006` | Major | 每帧无明显大数组/几何/材质重复分配 |

记录测试设备、浏览器版本、GPU、视口、画质、鱼数量和 FPS。

## 11. 科学红线自动/人工检查

对应 `docs/whale-science.md`：

- 自动检查骨骼尾拍主轴或采样动画局部旋转。
- 人工观看巡航视频确认不像左右摆尾的鱼。
- 自动确认 blow emitter 数量为 2。
- 自动确认空气补充事件只在 `blowholeHeight > waterHeight + threshold` 发生。
- 搜索代码和 UI 文本，确保不存在 echolocation/sonar scan 实现。
- 检查 song graph 层级和回应变体。
- 检查气泡网调试指标和滤食状态机。
- 人工检查 AI 鲸个体尾鳍纹理不同。

## 12. 可访问性与舒适度

| ID | 级别 | 验收 |
|---|---|---|
| `A11Y-001` | Critical | 可降低镜头运动和关闭震动 |
| `A11Y-002` | Critical | 可开启呼吸辅助 HUD |
| `A11Y-003` | Major | 关键音频有不翻译语义的描述字幕 |
| `A11Y-004` | Major | 所有设置键盘可达，焦点可见 |
| `A11Y-005` | Critical | UI 文本在 1280×720 与 200% 缩放下不重叠 |

## 13. 最终报告模板

`TEST_REPORT.md` 必须包含：

```markdown
# Test Report

## Environment
- Commit:
- Date:
- OS / Browser / GPU:
- Viewport / Quality:

## Automated Commands
| Command | Result | Duration |

## Gate Results
| Gate | Passed | Failed | Evidence |

## Performance
| Scene | FPS median | 1% low | Fish count |

## Screenshots
| Requirement | Path | Notes |

## Known Limitations
- ...

## Final Verdict
PASS / FAIL
```

不得在存在 Blocker 或 Critical 失败时写 `PASS`。

## 14. 关键失败模式

| 路径 | 现实失败方式 | 测试 | 错误处理 | 玩家看到什么 |
|---|---|---|---|---|
| 启动 → 核心资产 | GLB 路径错误、贴图丢失、许可证资产未打包 | 拦截核心 GLB 请求 | 阻止开局并允许重试 | 明确资产加载失败，不是空海 |
| 开始 → Pointer Lock | 浏览器拒绝或用户按 Esc | E2E 模拟拒绝/退出 | 保留开始或暂停状态 | 一次简短重试提示 |
| 首次交互 → 音频 | AudioContext 仍 suspended | 检查上下文状态并再次点击 | 下次手势重试 | 不出现“已经开始但永久无声” |
| 水面跨越 → 呼吸 | 视觉水面与逻辑水面不同步 | 波峰/波谷固定种子测试 | 共用水面采样与迟滞 | 呼吸只在明确出水时发生 |
| 深潜 → 临界空气 | 输入被完全夺走或永远无法恢复 | 单测状态转换 + E2E 上浮 | 渐进辅助，呼吸后退出 | 仍能转向，提示更明显 |
| 气泡网 → 鱼群 | steering 产生 NaN 或鱼群逃出实例缓冲 | 注入异常个体 + 指标测试 | 隔离重置异常鱼 | 其余鱼群继续运行 |
| 捕食 → 状态机 | 张口后无法进入闭口/滤水 | 状态机单测与超时测试 | 回退到可重试前置状态 | 不会永久张嘴卡死 |
| 章节切换 → 资产/音频 | 上一章音轨、鲸群或监听器残留 | 连续跑完整流程两次 | 显式 dispose 和状态清理 | 不叠音、不出现重复鲸 |
| WebGL context lost | 切后台/GPU 导致上下文丢失 | 派发 context lost/restored | 暂停并尝试恢复 | 恢复提示或安全重载 |
| 性能降级 | 鱼群与体积光导致持续低帧率 | 强制高负载场景 | 只降一级画质并记录 | 一次克制的画质提示 |

任何一行若没有测试、没有错误处理且会静默失败，均视为 Critical gap。
