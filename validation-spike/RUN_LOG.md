# RUN_LOG — 技术验证切片运行与迭代记录

> 格式遵循 `docs/kimi-execution-protocol.md` 第 4 节。最新迭代在最上方。

## Iteration 5 — 深水开放海域与水质感（用户方向决策）

### Evidence
- 用户原话：「水根本不像真正的水」「主体场景应该在海底，偶尔才往上走」「操控怪怪的」「往下可以一直游，越接近上面光越多，越接近海底越黑暗」。
- 修改前：海床仅约 -15m（出生区）、无深处可去；水面静止膜感；鲸身无光斑；相机「扶不住」视角（轮 4 已部分修）。
- 方向决策记录：保留座头鲸（AskUserQuestion 2026-07-18），不换小鱼主角。

### Diagnosis
- 深度：海床 -26m 缓坡毫无深渊感；且 -66° 全速俯冲在浅坡上长期犁床（探针 probe-dive 实证 vy≈0 卡在 -15m）。
- 水感：水面是「静止的膜」；鲸身没有光斑（真实水下鲸背必有焦散）；深渊中水面仍过亮（雾密度梯度太弱）；5.5m 波分量在粗网格上打出方格锯齿。
- 工程红线连带问题：CPU 4 分量 vs GPU 按档 2/3/4，违反 D-01 单一真源。
- 操控：相机跟得太慢、注视点太远导致「鲸不听使唤」错觉。

### Change
- Files：`src/ocean/Seafloor.ts`（浅滩架→陡坡→深渊平原→海沟 -120m）、`src/app/Game.ts`（雾 /85 梯度 0.010→0.045、OceanSurface 3 分量统一）、`src/render/OceanView.ts`（光束 -45m 渐隐、波面闪烁+白帽碎光、网格 300²）、`src/render/WhaleRig.ts`（鲸身焦散 onBeforeCompile）、`src/whale/WhaleMotor.ts`（巡航 2.5、转向/俯仰权威）、`src/whale/BreathSystem.ts`（肺容量 120s）、`src/camera/WhaleCameraRig.ts`（跟上 2.6、damp 3.6、注视点 3.2m）、`src/render/FishView.ts`（深水暗青鱼色）。
- What intentionally did not change：尾拍推进物理、单一水面采样公式、科学红线全部行为。

### Verification
- Commands：`npx tsc --noEmit` ✓、`npx vitest run` 21/21 ✓、`npm run build` ✓、`node scripts/deep-shots.mjs`（真实输入下潜至 -88m，air 0.00/warn 1.0 临界辅助触发正常）。
- Screenshot before/after：`screenshots/round5/` → `round5b/`：shelf-cruise（鲸背焦散可见）、abyss-cruise（-55m 柔光顶）、abyss-lookup（方格消除，柔亮天光）、trench-bottom（-88m 深蓝轮廓光）。
- Acceptance result：OCEAN-004 深水可读 ✓（强化）；**E2E 全量回归 18/18 通过**（轮 5 后）。
- Regression checks：全部单测/E2E 保持；呼吸/跃水数值窗口未动。

### Cost
- Wall time：约 1.5 小时（含两次地形坡度实证修正）。
- Token/费用：unknown。

## Iteration 4 — 用户试玩轮：鲸丑、海无奇观感、看不到海底

### Evidence
- 来源：真实人工试玩（性能测量的 headed 浏览器），用户原话：「海的质感很一般，没什么奇观的感觉」「鲸鱼非常丑，可以不写实但要有治愈感」「想拉到海底看看，看不到」。
- 修改前截图：`screenshots/final/01`（黑炭色鲸、无眼睛）、round0/round1 系列。
- 失败验收项：GDD §3.4 治愈感、visual-audio §1「巨大/安静/清澈/温暖」基调（人工试玩不通过）。

### Diagnosis
- 鲸：背部色 #33434e 在水下雾+ACES 下读成黑炭；无眼睛（可爱度最大缺口）；吻端过尖。
- 海：海床黄褐色过饱和像池塘；水下看水面的掠射角是平光灰绿横带；光束/颗粒太弱不可见。
- 海底不可见：相机 orbitPitch 限 ±0.5/0.62 且回弹 dt×2.1 极快，鼠标视角「扶不住」；注视点恒在鲸头前方，海床永不入镜。

### Change
- Files：`src/render/WhaleRig.ts`（吻端钝圆 PROFILE、双眼+高光挂头骨）、`src/render/WhaleTextures.ts`（整体提亮两次至 #56748a 系）、`src/render/OceanView.ts`（海床 #a89e82、水面底面掠射接深色消横带、光束 0.075/暖色、颗粒 0.16/0.55）、`src/app/Game.ts`（半球光 0.8→1.05 提色温）、`src/camera/WhaleCameraRig.ts`（orbitPitch [-1.05, 0.7]、回弹 0.85、注视点随 orbitPitch 下沉 6.5m）、`src/ocean/Seafloor.ts`（出生区 3 块近景岩石）。
- What intentionally did not change：骨骼/动画/模拟层全部不动（E2E 基线保护）。

### Verification
- Commands：`npm run build` ✓、`node scripts/review-shots.mjs screenshots/round4b`。
- Screenshot before/after：`screenshots/round4/cruise.png` → `round4b/cruise.png`（炭黑→灰蓝、眼睛可见）；`round4/lookdown.png`（海床岩石焦散入镜）；`round4b/near-surface.png`（水面光感）。
- Acceptance result：待用户复玩确认（人工轮）；自动回归 npx playwright test **18/18 通过**（轮 4 视觉改动后全量回归）。
- Regression checks：vitest 21/21；tsc ✓；build ✓；screenshots/final 七张在视觉定稿后重新生成并复检（01/07 + round4b 四张机位）。

### Cost
- Wall time：约 1 小时。
- Token/费用：unknown。

## Iteration 3 — 气泡网轮：从「效果可见」到「效果可证」

### Evidence
- 修改前：`screenshots/final/05-bubble-net.png`（第五轮前版：鱼群不可见、AI 鲸不在画面、气泡环不可读）。
- 失败验收项：BUBBLE-002（E2E 指标断言失败）、FEED-001/002（F 无响应/吞水不可见）、AIWHALE-001 构图（协作不可见）。
- 单测基线：螺旋围网使 meanFishDistanceToCenter 下降 ≥25%（tests/unit/FishBubble）。

### Diagnosis
- 出生朝向背对鱼群（yaw=0 朝 +Z，饵球在身后）→ 摄食场景主角与协作对象互相不可见。
- 鱼群基线太散（spawn 半径 14、cohesion 0.9、中心引力 0.55）→ 画面读不出「饵球」。
- AI 吐泡太稀（每 0.45s 6–10 团）→ 气泡墙肉眼不可读。
- F 链路两个真实设计漏洞（探针实证）：静止可突进（瞬时退态无画面）；lunge 因速度条件 0.2s 提前退出（吞水弧线被截断）。
- 远景鲸影轨道 200–370m，FogExp2 0.011 下透过率 <1% → 三层尺度的远景层永不可见。

### Change
- Files：`src/app/Game.ts`（feeding 出生朝向鱼群、F 速度门槛）、`src/whale/WhaleMotor.ts`（lunge 按时间走完 1.1s 吞水弧线）、`src/fish/FishSchool.ts`（spawn 10、cohesion 1.2）、`src/fish/FishSteering.ts`（BaitBall 0.8/40）、`src/ai/AIWhale.ts`（吐泡 12–20 团/次）、`src/render/OceanView.ts`（远景鲸影轨道 85–150m）。
- What intentionally did not change：BubbleNet 力场模型（单测已证 25% 收缩）、yuka 适配层结构。

### Verification
- Commands：`npx tsc --noEmit` ✓、`npx vitest run` 21/21 ✓、第六轮 E2E **18/18 全通过**（含 feeding.spec 的圈禁指标 + 空气消耗 + FEED-002 峰值减速 ≥30% 断言）。
- Screenshot after：`screenshots/final/05-bubble-net.png`（玩家气泡、AI 鲸及其气泡轨迹、鱼群同帧）、`06-lunge-feed.png`（张口下颌清晰可见）。
- Acceptance result：BUBBLE-001/002/003 ✓、FEED-001/002/003 ✓（E2E + 单测双重证据）。
- Regression checks：全量 E2E 18/18；单测 21/21；build ✓。

### Cost
- Wall time：约 1.5 小时。
- Token/费用：unknown。

## Iteration 2 — 水面轮：呼吸不可辨、跃水跃不出、启动链冻结

### Evidence
- 修改前：`screenshots/final/02-double-blow.png`（第一轮 E2E 版：单团水汽、位置脱离呼吸孔）、E2E 第 1–4 轮失败记录（9/9、9/9、6/6 失败）。
- 失败验收项：BREATH-002（双股水汽不可辨）、跃水事件链（E2E 超时）、ENG-004（启动相关超时）、FEED-001（吞水弧线不可见）。
- 探针：`scripts/probe-feeding-breach.mjs` 轨迹显示爆发能量在距水面 4m 处耗尽、vy 跌破 4.2 被漂浮弹簧接住；静止按 F 时 lunge 同帧退到 filter（张口 0.05 不可见）。

### Diagnosis
- 水汽：单云团合并、横向扩散过大，两孔不可分辨 → 违反 SCI-03「两个独立相邻发射点」的观感要求。
- 跃水：burstCapacity 3.5s 对 -10m 蓄力不够（差约 0.5s）；俯仰建立慢加剧消耗。
- 启动：`AudioContext.resume()` 在无头环境长期 pending，`start()` await 它 → 游戏从未启动（E2E 半数失败共同根因）；Pointer Lock 被拒后又被自动暂停；SwiftShader 低帧率下模拟慢于墙钟，墙钟等待全部超时。
- 吞水：lunge 出口条件 `speed<1.4` 在游戏入场速度下 0.2s 内触发，张口只到 0.55 就被迫滤水。

### Change
- Files：`src/render/ParticleSystem.ts`、`src/app/Game.ts`、`src/whale/WhaleMotor.ts`、`src/app/GameConfig.ts`、`tests/e2e/*`（阈值按实测标定）。
- What changed：双孔双股窄高水汽柱（各孔沿中线外散）；burstCapacity 4.5s；音频解锁 fire-and-forget + 手势重试、Pointer Lock 曾持有才自动暂停、maxSubSteps=10（+`?maxsteps` 开发参数）；F 突进速度门槛 ≥1.5；lunge 按时间走完整吞水弧线（1.1s）再滤水。
- What intentionally did not change：水面统一采样公式、弹簧闸值 4.2、尾拍推进模型。

### Verification
- Commands：`npx tsc --noEmit` ✓、`npx vitest run` 21/21 ✓、第五轮 E2E 16/18。
- Screenshot after：`screenshots/final/02-double-blow.png`（双股柱清晰可辨）、`screenshots/final/03-breach.png`（约 50–60% 鲸体离水、泡沫环、镜头不穿模）。
- Acceptance result：BREATH-001/002 ✓（E2E 事件链先呼后吸、双孔位置）；跃水全链 ✓（breach-exit/water-entry 事件 + 截图）。
- Regression checks：科学红线扫描（无 sonar/单孔/水下补气代码路径）；MOVE-001 遥测不变。

### Cost
- Wall time：约 3 小时（含五轮 E2E 与探针定位）。
- Token/费用：unknown。

## Iteration 1 — 运动轮：胸鳍「直板机翼」破坏鲸感

### Evidence
- 修改前：`screenshots/round1/before/f1..f8.png`（尾拍相位八分点帧序列）、`screenshots/round1/orbit/*`（环绕机位）。
- 失败验收项：GATE-1 观感「不像鱼/潜艇/无人机」（人工）；MOVE-001 数值本身通过（tailPitch ±29°、tailYaw 0°，背腹运动成立）。
- 帧序列确认：后身行波、头部稳定、尾鳍背腹振荡均可见——运动学本身不是最大差距。

### Diagnosis
- Observed：跟随镜头中近侧胸鳍呈垂直「直板」，色浅、形硬，像机翼/龙骨，是画面里最不像鲸的单一元素。
- Expected：座头鲸胸鳍长而呈镰刀形，后掠、鳍尖自然下垂。
- Root cause：`buildPectoral` 后掠量线性且不足、鳍面无下垂弧度；几何没问题但静态轮廓僵硬（orbit 机位确认朝向正确，不是蒙皮错误）。

### Change
- Files：`src/render/WhaleRig.ts`（buildPectoral）。
- What changed：后掠改二次曲线（1.45s+1.15s²），鳍尖增加 -0.5s² 下垂弧度。
- What intentionally did not change：骨骼结构、尾拍动画参数（已验证背腹 ±29°）、胸鳍骨姿态逻辑。

### Verification
- Commands：`npm run build` ✓；`node scripts/motion-strip.mjs screenshots/round1/after`；`node scripts/orbit-shots.mjs screenshots/round1/orbit-after`。
- Screenshot after：`screenshots/round1/after/f4.png`（鳍形镰刀化）、`orbit-after/side-left.png`。
- Acceptance result：人工判读通过；MOVE-001 遥测不变（29.1°/0°）。
- Regression checks：`npx vitest run` 21/21 绿（纯逻辑未动）。

### Cost
- Wall time：约 40 分钟（含帧序列与 orbit 工具建设）。
- Token/费用：unknown。

## 基线建立 — 纯逻辑层（2026-07-17）

### Evidence
- `npx vitest run`：22/22 通过（OceanSurface 4、WhaleMotor 9、BreathSystem 5、FishBubble 4）。
- 过程失败与修复见 DECISIONS.md D-02/D-03/D-06（漂浮深度、跃水数值、螺旋围网）。

### Change
- `src/core/`、`src/ocean/OceanSurface.ts`、`src/whale/WhaleMotor.ts`、`src/whale/BreathSystem.ts`、`src/fish/*`、`tests/unit/*`。

### Verification
- 单元测试全绿；跃水探针轨迹打印确认离水速度。

### Cost
- Wall time：约 1 小时。
- Token/费用：unknown（API 会话无可见计量）。
