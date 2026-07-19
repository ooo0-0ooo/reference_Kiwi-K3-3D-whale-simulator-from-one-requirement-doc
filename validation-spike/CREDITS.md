# CREDITS — 资产与许可登记

## 核心座头鲸模型

当前玩家鲸使用项目所有者于 2026-07-19 提供的 `whale(2).glb`：

- 生成器元数据：Tripo3D；GLB 未嵌入作者或版权字段；
- 原始资产：40.2 MiB、约 147 万三角面、3 张 JPEG 贴图；
- 浏览器版本：`public/assets/models/humpback-whale.glb`，经 glTF-Transform 简化、量化与 WebP 贴图压缩后约 4.1 MiB、17.7 万三角面；
- 模型无骨骼和动画，运行时由项目自研 Shader 提供尾拍、胸鳍、张口和喉腹近似变形；
- 使用与再分发权由项目所有者提供并负责确认，不将该资产声明为 CC0 或项目原创。

程序化座头鲸继续作为加载失败时的本地兜底，并供不同配色的 AI 鲸使用。

历史资产调研中，免登录渠道未找到许可与解剖双合格的写实 GLB，三个候选淘汰证据见 `asset-candidates.md`：

- ir-engine 写实座头鲸：解剖唯一合格（8272v/15108t、喉腹褶贴图、尾鳍花纹），但仓库声称 CC 却无任何许可/作者文件 → 淘汰；
- Quaternius Whale（CC0）：许可合格但卡通造型、非座头鲸解剖 → 淘汰；
- Icosa Gallery《Humpback whale》（CC BY 3.0）：Tilt Brush 笔带非实体网格 → 淘汰。

写实路线的后续备选：

1. 项目所有者用自有 Sketchfab 账号下载 nolanfa《Humpback Whale - animated》（CC-BY 4.0，14 组动画）；
2. 或 Titanicalmodeler《Humpback Whale (rigged)》（CC-BY，带骨架）；
3. 或联系 ir-engine 维护者补齐 `assets/ocean/` 许可与作者信息后重新评估。

上述 Sketchfab/ir-engine 路径仍可作为未来写实路线备选。

## 程序化生成内容（无外部版权）

- 程序化鲸体骨骼与几何（本项目自研代码，CC0 / 项目自有）
- 尾鳍腹面花纹、伤疤贴图（Canvas 程序化生成）
- 海洋水面、雾、焦散、光束、颗粒（shader 程序化）
- 小鱼、气泡、水花粒子（程序化）
- 全部声音（Web Audio 程序化合成，无采样）

## 依赖库

| 库 | 版本 | 许可证 |
|---|---|---|
| three | 0.185.1 | MIT |
| @dimforge/rapier3d-compat | 0.19.3 | Apache-2.0 |
| yuka | 0.7.8 | MIT |
| vite / typescript / vitest / playwright / pngjs | 见 package.json | MIT / Apache-2.0 |

## 科学参考来源（不进游戏，仅开发核对）

见 `../docs/whale-science.md` 第 6 节（NOAA、Videsen 2017、Friedlaender 2011、Garland 2021、Zeh 2024、Arnon 2025、Bejder 2019）。
