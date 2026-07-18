# CREDITS — 资产与许可登记

## 核心座头鲸模型

状态：**BLOCKED（2026-07-17 资产门）**。免登录渠道未找到许可与解剖双合格的 GLB，三个最强候选淘汰证据见 `asset-candidates.md`：

- ir-engine 写实座头鲸：解剖唯一合格（8272v/15108t、喉腹褶贴图、尾鳍花纹），但仓库声称 CC 却无任何许可/作者文件 → 淘汰；
- Quaternius Whale（CC0）：许可合格但卡通造型、非座头鲸解剖 → 淘汰；
- Icosa Gallery《Humpback whale》（CC BY 3.0）：Tilt Brush 笔带非实体网格 → 淘汰。

`public/assets/models/` 刻意保持为空，未使用许可不明资产。解除阻塞路径（完整游戏启动前必须解决其一）：

1. 项目所有者用自有 Sketchfab 账号下载 nolanfa《Humpback Whale - animated》（CC-BY 4.0，14 组动画）；
2. 或 Titanicalmodeler《Humpback Whale (rigged)》（CC-BY，带骨架）；
3. 或联系 ir-engine 维护者补齐 `assets/ocean/` 许可与作者信息后重新评估。

本轮核心鲸为**项目自研程序化鲸**（用户 2026-07-17 决定，风格化路线但解剖结构完整），无第三方许可风险。完整游戏启动前需在「程序化深化」与「购入/下载许可写实资产」之间做正式决定，上述 Sketchfab/ir-engine 路径仍可作为写实路线备选。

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
