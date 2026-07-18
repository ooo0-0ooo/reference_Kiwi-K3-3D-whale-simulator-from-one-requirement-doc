# 技术架构与工程约束

## 1. 技术栈

| 层 | 选择 | 责任 |
|---|---|---|
| 语言/构建 | TypeScript strict + Vite | 模块、构建、开发服务器 |
| 游戏引擎 | Three.js | 场景图、GLTF、动画、PBR、实例渲染、水体和后处理 |
| 物理 | Rapier 3D | 鲸体、船、岩体、可撞物、接触事件与冲量 |
| AI | `yuka` | 鱼群、鲸群路径、避障与编队；通过项目适配层隔离 |
| 音频 | Web Audio API | 空间声、滤波、延迟、混音 |
| 单测 | Vitest | 状态机、数学、鱼群和章节逻辑 |
| E2E | Playwright | 真实输入、流程、截图、控制台与资源检查 |

Three.js/Rapier 是默认且继续扩展的 3D 运行时。Babylon.js/Havok 模块仅保留为实验对照，不作为默认功能落点。UI 继续使用原生 HTML/CSS，3D 主循环不依赖 UI 框架渲染。

### 1.1 运行时边界

```text
可复用纯逻辑                     Three.js/Rapier 适配层
WhaleMotor                  ->  WhaleRig + Rapier collider
OceanSurface height source  ->  OceanView + camera medium
FishSchool / BubbleNet      ->  instanced meshes + simplified contacts
InputMapper                 ->  WhaleCameraRig + motor intent
AudioSystem                 ->  scene events, no render dependency
```

默认 URL 使用 Three.js/Rapier；`?engine=babylon` 仅用于实验 A/B 对照。新功能默认只进入 Three.js 主线，避免长期维护两套平行实现。

## 2. 建议目录

```text
src/
├── main.ts
├── engine/
│   ├── BabylonGame.ts
│   ├── BabylonWorld.ts
│   ├── BabylonWhale.ts
│   └── BabylonCameraRig.ts
├── app/
│   ├── Game.ts
│   ├── GameConfig.ts
│   ├── GameState.ts
│   └── ChapterDirector.ts
├── whale/
│   ├── PlayerWhale.ts
│   ├── WhaleMotor.ts
│   ├── WhaleAnimation.ts
│   ├── BreathSystem.ts
│   ├── VocalSystem.ts
│   └── FeedingSystem.ts
├── ocean/
│   ├── OceanSurface.ts
│   ├── UnderwaterRenderer.ts
│   ├── Caustics.ts
│   ├── CurrentField.ts
│   └── BiomeController.ts
├── wildlife/
│   ├── FishSchool.ts
│   ├── FishSteering.ts
│   ├── AIWhale.ts
│   ├── PodController.ts
│   └── BubbleNet.ts
├── camera/
│   └── WhaleCameraRig.ts
├── audio/
│   ├── AudioSystem.ts
│   ├── UnderwaterMix.ts
│   ├── WhaleSongGraph.ts
│   └── SpatialEmitter.ts
├── assets/
│   ├── AssetManifest.ts
│   ├── AssetLoader.ts
│   └── Fallbacks.ts
├── ui/
│   ├── HUD.ts
│   ├── Settings.ts
│   └── Accessibility.ts
├── telemetry/
│   ├── PerformanceMonitor.ts
│   └── DebugOverlay.ts
└── utils/
    ├── FixedStep.ts
    ├── SeededRandom.ts
    └── MathPool.ts
tests/
├── unit/
└── e2e/
```

## 3. 更新循环

### 核心数据流

```text
真实输入
   │
   ▼
InputMapper ────────► WhaleMotor ────────► Fixed-step simulation
                          │                         │
                          │                         ├──► Rapier collision
OceanSurface ─────────────┼──► Breath / breach     ├──► Fish + BubbleNet AI
   │                      │                         └──► Chapter conditions
   ├──► Camera water state│
   ├──► Render shader     ▼
   └──► Splash events  Interpolated world state
                              │
                ┌─────────────┼─────────────┐
                ▼             ▼             ▼
            Animation       Camera        Audio
                └─────────────┼─────────────┘
                              ▼
                        Three.js render
                              │
                              ▼
                    Screenshot / metrics / tests
```

`OceanSurface`、`WhaleMotor` 和章节状态是共享真源；动画、相机和音频只消费状态，不反向偷偷修改模拟结果。

### 固定时间步

- 模拟使用固定步长，建议 `1/60s`；低帧率时限制最大补步次数，避免死亡螺旋。
- 渲染使用插值后的变换。
- 物理、鲸体运动、鱼群和章节状态不得依赖帧率。
- 每帧避免新建大型数组、Vector3、Quaternion 和临时材质。

### 更新频率分层

| 系统 | 更新频率 |
|---|---|
| 玩家鲸、相机、水面交互 | 每个模拟步 |
| 近距离鱼群 | 30–60 Hz |
| 中距离鱼群 | 10–20 Hz |
| 远距离鲸和装饰生物 | 2–10 Hz + 插值 |
| 环境与章节评估 | 5–10 Hz |
| 性能统计 | 1 Hz |

## 4. 鲸体运动模型

`WhaleMotor` 应是可测试的纯逻辑层，输出期望位姿和推进状态，不直接创建 Three.js 对象。

### 输入

```ts
type WhaleInput = {
  stroke: number;
  brake: number;
  yaw: number;
  pitch: number;
  powerStroke: boolean;
  vocalize: boolean;
  bubble: boolean;
  lungeFeed: boolean;
};
```

### 状态

- 位置、旋转、线速度、角速度
- 尾拍相位、尾拍强度
- 巡航 / 强拍 / 滑翔 / 跃水 / 落水 / 张口 / 滤水状态
- 肺部空气、呼吸冷却
- 爆发力与恢复
- 水面上下状态及迟滞
- 正常 / 低空气 / 紧急上浮辅助状态

### 关键规则

- 推进脉冲与尾拍相位相关，不直接把输入映射为速度。
- 转向率随速度变化；极低速度不能快速原地掉头。
- 胸鳍姿态领先于航向变化。
- 释放输入后速度按水阻曲线衰减，不立即归零。
- 跃水只在接近水面、上升速度和前进速度满足阈值时进入。
- 张口摄食增加拖曳系数并限制转向。
- 临界空气状态逐步降低下潜输入权重并增加上浮趋势，但不接管偏航；成功呼吸后平滑退出辅助。

## 5. 水面统一真源

`OceanSurface.sampleHeightAndNormal(x, z, time)` 是水面高度和法线的唯一真源，供以下系统共用：

- 水面 Shader；
- 呼吸孔是否出水；
- 相机水上/水下状态；
- 鲸体破水与入水事件；
- 水花和泡沫生成；
- AI 鲸上浮行为。

禁止在各系统分别写 `y > 0` 等简化判断。

使用进入/离开两个不同阈值形成迟滞，避免水面附近每帧抖动切换。

## 6. 动画

- 使用 `AnimationMixer` 管理骨骼基础动画。
- 游动参数通过尾拍相位驱动动画速度，不使用固定播放速度。
- 转向、胸鳍、呼吸、张口和喉腹扩张使用 additive clip、骨骼覆盖或 morph target。
- 动画与物理分离：根运动由 `WhaleMotor` 控制，骨骼动画不直接平移世界位置。
- AI 鲸与玩家共享运动和动画基础模块，不复制两套逻辑。

## 7. 鱼群

### 数据与渲染

- 至少支持 100 条鱼；目标 300 条中画质可运行。
- 使用 InstancedMesh 或合批渲染。
- 每条鱼使用轻量位置、速度、朝向和状态数据，不创建重型刚体。
- 鱼群随机使用固定 seed，E2E 可复现。

### steering

- cohesion、alignment、separation
- 鲸体避让
- 海床/地形避障
- 气泡边界排斥
- 饵球中心吸引
- 突进逃逸

### 气泡网验证接口

暴露只读调试数据：

```ts
type BubbleNetDebug = {
  active: boolean;
  center: { x: number; y: number; z: number };
  radius: number;
  enclosedFishCount: number;
  meanFishDistanceToCenter: number;
};
```

这用于自动验收气泡确实影响鱼群，生产 UI 不显示。

## 8. 鲸歌图

音频层必须区分：

```ts
type SongUnit = { id: string; clip: AudioBuffer; duration: number };
type SongPhrase = { id: string; units: string[]; gapPattern: number[] };
type SongTheme = { id: string; phrases: string[]; repeatRange: [number, number] };
type WhaleSong = { populationId: string; themes: string[]; variation: number };
```

- `variation` 只能对局部顺序、重复或音色做有界变化，不能每次生成完全无关的声音。
- 播放节点连接空间 Panner、距离衰减、延迟、深度滤波和混响。
- 玩家回应是模式模仿，不是语义翻译。

## 9. 章节状态机

```text
BOOT
→ ASSET_READY
→ WARM_WATER_TUTORIAL
→ DUSK_SONG
→ MIGRATION
→ FEEDING_GROUND
→ EPILOGUE
→ FREE_SWIM
```

- 每个章节定义进入条件、退出条件、可重试点、环境配置、鲸群配置和音频配置。
- 重开必须销毁当前章节实体、停止音轨、清理事件监听并重置 seed。
- 自动测试可通过开发参数跳转章节，但玩家正式流程不能依赖隐藏跳转。

## 10. 资产加载与降级

- `AssetManifest` 声明路径、许可证、必须/可选、fallback 和预期尺寸。
- 核心鲸鱼模型加载失败：显示明确错误并阻止宣布完成；程序化模型只供开发灰盒。
- 次要鱼类、颗粒、岩石失败：使用程序化 fallback，游戏继续运行。
- 音频失败：降级为程序化合成反馈，但记录警告。
- 所有失败必须进入 `RUN_LOG.md` 和控制台结构化日志。
- 生产构建不能从第三方 CDN 拉取核心资源。

## 11. 画质档

| 能力 | High | Medium | Low |
|---|---|---|---|
| DPR | max 2 | max 1.5 | 1 |
| 阴影 | 主鲸 + 地标，高分辨率 | 主鲸，中分辨率 | 关闭动态阴影 |
| 体积光 | 完整 | 降采样 | 简化光束 |
| 鱼群 | 300 | 150 | 60 |
| 水面细节 | 4 频波 + 高级反射 | 3 频波 | 2 频波 + 简化反射 |
| 后处理 | 色调映射 + 轻 Bloom/雾 | 色调映射 + 雾 | 色调映射 |

- 连续 3 秒低于 45 FPS 时，只自动降一级，不自动升回。
- 自动降级要显示一次克制提示，并记录日志。

## 12. 调试接口

开发构建暴露：

```ts
window.__WHALE_SIM__ = {
  game,
  player,
  ocean,
  chapter,
  fish,
  audio,
  metrics,
};
```

用于自动测试和现场诊断，不得包含密钥或个人信息。生产构建可保留只读子集。

支持 URL 参数：

- `?seed=123`
- `?chapter=feeding`（仅开发模式）
- `?quality=low|medium|high`
- `?debug=1`（仅开发模式）
- `?reducedMotion=1`

## 13. 安全与质量

- 不收集用户身份和行为数据。
- 不需要后端、登录、数据库和第三方分析。
- 禁止动态执行模型生成代码。
- 所有外链仅存在于 README/CREDITS，不在游戏运行时请求。
- TypeScript 禁止无理由 `any`；关键状态使用判别联合。
- 事件监听、AnimationMixer、AudioNode、材质和几何必须在章节退出或重开时释放。

## 14. 失败处理

- 核心鲸鱼资产失败：停止进入游戏，显示资产名称、失败原因和“重试加载”；不得呈现空海洋。
- 次要资产失败：启用声明的 fallback，记录结构化 warning，继续游戏。
- Pointer Lock 被拒：保留开始界面，显示一次简短重试提示；不得让鲸鱼在无控制状态下开始章节。
- AudioContext 未解锁：视觉流程继续停在可交互开始状态，下一次用户手势重试；不得静默无声开局。
- WebGL 不可用：显示明确兼容性说明；不得留下黑色画布。
- WebGL context lost：暂停模拟和声音，尝试恢复；恢复失败则提供安全重载入口。
- 鱼群出现 NaN/越界：隔离并重置异常个体，不允许污染整个实例缓冲。
- 章节关键事件超时：记录失败状态，提供原地重试该段，不自动跳过 Must Have。
