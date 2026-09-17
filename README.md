# Deep Blue: Whale Simulator

一款以成年雄性座头鲸为主角的治愈型 3D 物理生态模拟器。玩家可以自由上浮、深潜、跃水、滑翔、滤食，并用巨大的身体扰动鱼群、珊瑚、水体和船只。

在线试玩：[jiangjiax.github.io/whale-simulator](https://jiangjiax.github.io/whale-simulator/)

## 核心方向

- Three.js + Rapier 3D 默认运行时
- 灵敏但有重量的座头鲸身体操控
- 英雄、追尾和鲸首三种视角
- 四处珊瑚台地、十二类植物和分区鱼群
- 连续水上/水下环境、丁达尔光与无网格水面
- 张口滤食、气泡、撞鱼、撞船和可恢复生态反馈

## 操作

| 输入 | 动作 |
|---|---|
| `W` | 尾拍推进 |
| `S` | 水阻减速 |
| `A / D` | 身体左转 / 右转 |
| `Space` | 上浮、跃水与滑翔 |
| `Ctrl` | 持续下潜到海床 |
| `Shift` | 强力尾拍 |
| `F` | 张口突进滤食 |
| `Q` | 释放气泡 |
| `E` | 发出鲸声 |
| `V` | 切换视角 |
| 鼠标 | 环绕观察 |
| `Esc` | 暂停 |

## 本地运行

```bash
cd validation-spike
npm install
npm run dev
```

默认打开 `http://localhost:5173`。高画质摄食场景可使用：

```text
http://localhost:5173/?quality=high&chapter=feeding
```

## 验证

```bash
cd validation-spike
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

## 文档

| 文件 | 责任 |
|---|---|
| [GDD.md](GDD.md) | 体验目标、核心循环、操控、世界、生态与视听方向 |
| [SPEC.md](SPEC.md) | 产品范围、技术合同、数值、测试与完成条件 |
| [docs/whale-science.md](docs/whale-science.md) | 座头鲸科学事实与红线 |
| [docs/architecture.md](docs/architecture.md) | 模块、数据流与运行时架构 |
| [docs/acceptance-tests.md](docs/acceptance-tests.md) | 自动、人工、截图与性能验收 |
| [validation-spike/CREDITS.md](validation-spike/CREDITS.md) | 资产、参考实现与许可 |

## 运行时说明

默认入口使用 Three.js + Rapier。`?engine=babylon` 仅保留为 Babylon.js + Havok 实验对照，不是正式功能主线。

GitHub Pages 由 [deploy-pages.yml](.github/workflows/deploy-pages.yml) 在每次推送 `main` 后自动构建和发布。


## 支持 / Sponsor

如果这个项目对你有帮助，欢迎[通过加密货币支持我的工作](https://github.com/ooo0-0ooo/ooo0-0ooo/blob/main/SUPPORT.md)。赞赏完全自愿；转账前请核对页面标注的币种、网络和地址。
