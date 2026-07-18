# 座头鲸 3D 资产候选评估 — 资产与许可门

- 调查日期：2026-07-17
- 门槛依据：`assets/README.md`（许可明确、本地可下载、座头鲸解剖特征、UV+皮肤贴图、骨骼动画或可重新绑定、真实 GLB < 50MB）
- 解剖工具：`validation-spike/tmp/dissect-glb.mjs`（Node 脚本，直接解析 GLB JSON chunk，无第三方依赖）

## 最终结论：BLOCKED

**没有找到同时通过「许可门」和「解剖/技术门」的座头鲸 GLB。** 按任务要求，未向 `public/assets/models/` 放入任何资产（不放许可不明或解剖不合格的资产充数），该目录保持为空。

唯一解剖结构合格的模型（ir-engine 仓库里的写实座头鲸）许可链条断裂、无法证明可用；所有许可干净的模型（CC0/CC-BY）解剖结构都不是座头鲸。解除阻塞的建议见文末。

## 候选评估表（3 个最强候选）

| # | 资产 | 作者 / 来源 | 许可证（页面证据） | 商业使用条件 | 骨骼 / 动画 | 贴图 / UV | 下载稳定性 | 解剖结构检查 | 结论 |
|---|------|------------|-------------------|-------------|------------|----------|-----------|-------------|------|
| 1 | `humpback-whale.glb`（写实座头鲸，15.4MB） | 作者不明。镜像于 GitHub `ir-engine/ir-engine-assets-basic` 的 `assets/ocean/`（含 4 份同一模型的 GLB） | **不明 → 淘汰**。仓库 README 声称 "All assets are creative commons. Licence and authorship located in sub folders"，但 `assets/ocean/` 目录下**只有 .glb 文件，没有任何许可/作者文件**（已枚举整个目录验证）；GLB 内无 copyright 元数据；仓库根 LICENSE 是 CPAL-1.0（仅覆盖引擎代码） | 无法确定 — 无作者无法署名，无许可条款可依据 | 无骨骼、无动画（但拓扑适合重新绑定） | 4 张 PNG 贴图（含底色/法线类），有 UV，贴图清晰画出喉腹褶与头部瘤状突 | 免登录直链可下（Git LFS media URL，HTTP 200） | **唯一解剖合格的模型**：写实体型、长胸鳍、喉腹褶、尾鳍、双呼吸孔区域齐全（见下方解剖数据与贴图证据） | **淘汰**：许可不明，违反资产门第一条；已查明同源镜像均无许可 |
| 2 | `Whale.glb`（Low Poly Animals 包） | Quaternius / poly.pizza | **CC0（Public Domain）**。poly.pizza 模型页原文："Public Domain (CC0)"（页面 https://poly.pizza/m/JGFwp6xWgk ，2026-07-17 访问） | 无限制，可商用可再分发，无需署名 | 13 根骨骼（Root, Spine1-4, Tail, TopFlipper/MidFlipper/BottomFlipper.L/R, Head）+ 1 个游泳动画 `Armature|Swim` | **无贴图**（0 images，仅 2 个纯色材质），无皮肤细节 | 免登录直链 GLB，HTTP 200，69KB | **不是座头鲸**：卡通低模（922v/447t），胸鳍短小，无喉腹褶、无呼吸孔、无下颌结构；包围盒 0.1m 需重缩放 | **淘汰**：解剖结构不合格（硬要求：长胸鳍约体长 1/3、喉腹褶、双呼吸孔、皮肤贴图） |
| 3 | `Humpback whale` ×2（Icosa Gallery，Google Poly 存档） | Ellen Thompson / icosa.gallery | **CC BY 3.0**。模型页原文："CC BY Attribution 3.0 International"（https://icosa.gallery/view/5V09_70K1VX 与 /view/4YuR6zMR-ih ，2026-07-17 访问） | 可商用需署名 Ellen Thompson | 无（非实体网格） | 无皮肤贴图 | 免登录直链（Backblaze B2 上的 sketch.gltf+bin，HTTP 200） | **Tilt Brush 笔触几何**（glTF asset.generator = "Tilt Brush 19.0.4"），是绘画笔带不是实体鲸体，无封闭网格/下颌/喉腹褶 | **淘汰**：技术形态不可用（非实体网格，无法蒙皮绑定） |

## 已搜索并淘汰的来源（证据）

| 来源 | 结果 | 证据 |
|------|------|------|
| poly.pizza 搜索 "humpback whale" / "whale" | 无座头鲸。17 个结果为低模/卡通鲸（Poly by Google "Whale"、"Finback whale"（长须鲸，CC-BY 但非座头鲸）、Quaternius 卡通鲸、"Whale tail" 等）。预览图逐一目检，胸鳍比例与座头鲸特征均不符 | https://poly.pizza/search/humpback%20whale （内嵌 JSON 已解析）；模型页如 /m/30S2g01Q8pn 标注 "Creative Commons Attribution" 但为长须鲸低模 |
| Icosa Gallery（Google Poly 存档，CC 聚合） | 2 个座头鲸均为 Tilt Brush（候选 3）；其余约 40 个 whale 条目与 poly.pizza 同源或为艺术场景（Space Whale、Whale Watching 等），无写实座头鲸 | https://icosa.gallery/search?s=whale ；sketch.gltf 的 asset.generator 字段 |
| GitHub（gh 认证搜索 code/repo） | `joshi-p/marine-ai-content` 有 `humpback-whale.glb`，**仓库无任何 LICENSE** → 淘汰；`webgpu/webgpu-samples` 的 `whale.glb` 解剖后 mesh 名为 **orca（虎鲸）**，非座头鲸 → 淘汰；`decentraland-scenes/Genesis-Plaza` 有 whale.glb（Apache-2.0 仓库），为通用蓝鲸造型且非座头鲸 → 淘汰；未发现 nolanfa 座头鲸的 GitHub 镜像（搜 "nolanfa"、模型 UUID、"skfb.ly" 均无） | `gh search code` / `gh api repos/.../license` 输出；解剖数据见下 |
| Sketchfab | 有多个 CC-BY 合格模型：nolanfa《Humpback Whale - animated》（CC-BY，含 swim/jump/breathe 等 14 组动画）、Connlan_Immure《Humpback Whale (Swimming)》（CC-BY，带绑定）、Titanicalmodeler《Humpback Whale (rigged)》（CC-BY，17.6k 三角面带骨架）| **下载需要登录态，无免登录直链镜像 → 按任务规则淘汰** | 模型页 license 区块 "CC Attribution"（2026-07-17 搜索结果页）；GitHub 镜像搜索无果 |
| Smithsonian 3D (3d.si.edu) | 站点被 Cloudflare 拦截（HTTP 403，FetchURL 与 curl 均失败），无法核实模型与许可；其馆藏多为骨骼/标本扫描，无带皮肤贴图的活体座头鲸 | curl 返回 403 + cf_chl 挑战 |
| opengameart.org | 搜 "humpback whale" 无相关 3D 结果 | 搜索页返回无匹配条目 |
| HuggingFace | 搜 "whale" 全部为 ML 模型权重，无 3D 资产 | huggingface.co/api/models?search=whale |
| Quaternius 官网 / Kenney / KayKit | 海洋动物只有候选 2 的卡通鲸 | poly.pizza 收录页交叉确认 |
| africandiveadventures.com | 演示用 `HumpBack-whale.glb` 可直下，但**全站无资产许可声明** → 淘汰（且疑似候选 1 的同源 Microsoft 导出模型） | 页面源码仅列 GLB URL，无 license 信息 |

## GLB 解剖数据（Node 脚本实测，magic bytes 均已验证为 `glTF` v2）

### 候选 1：ir-engine `humpback-whale.glb`（已淘汰，仅存档数据）
- 15.38 MB；generator `Microsoft GLTF Exporter 2.4.2.17`（Paint 3D / Remix 3D 系导出器，许可风险来源之一）
- mesh ×1（`mesh_id421`）：8,272 顶点 / 15,108 三角面
- 包围盒：159.5 × 102.4 × 345.6（单位应为 cm，即约 1.6 × 1.0 × 3.5 m 的个体；缩放到 14m 成年体即可）
- 骨骼 0、动画 0；贴图 4 张 PNG（image/png），材质 1
- 底色贴图目检：可见**喉腹褶（ventral pleats）条纹、头部瘤状突（tubercles）、背黑腹白、尾鳍腹面花纹**——典型座头鲸特征，是本轮唯一解剖合格的模型
- 同仓库 `Humpback-Whale_converted.glb`（6.96MB，glTF-Transform v3.9.0 重打包，3 张贴图）几何完全相同（同顶点/三角数/包围盒），4 个 GLB 实为同一资产

### 候选 2：Quaternius `Whale.glb`（CC0，已淘汰）
- 0.07 MB；generator `FBX2glTF v0.9.7`
- mesh ×1（`Whale`）：922 顶点 / 447 三角面
- 包围盒 0.04 × 0.10 × 0.03 m（需重缩放）
- 骨骼 13 根：Root, Spine1-4, Tail, TopFlipper/MidFlipper/BottomFlipper.L/R, Head；动画 ×1：`Armature|Swim`
- 贴图 0（纯色材质）；卡通造型，无喉腹褶/呼吸孔/下颌

### 候选 3：Icosa《Humpback whale》（CC BY 3.0，已淘汰）
- glTF JSON 31KB（+ sketch.bin 约 7.9MB）；asset.generator = `Tilt Brush 19.0.4adc9bb30`，copyright 字段 "Unknown."
- Tilt Brush 笔带几何，无实体皮肤网格，不适用

### 附：webgpu-samples `whale.glb`（非座头鲸，仅记录）
- 143KB；mesh 名 `orca`（虎鲸）；2,047v / 3,998t；6 骨；动画 `ATTACK`、`swim`；0 贴图；仓库 BSD-3-Clause 但无该资产的单独归属说明

## 解除阻塞的建议（按可行性排序）

1. **用项目所有者自己的 Sketchfab 账号下载 nolanfa《Humpback Whale - animated》**（https://sketchfab.com/3d-models/humpback-whale-animated-marine-mammals-219ed629c9394d869bbf19d443188423 ，CC-BY 4.0，14 组动画含 swim/breach/breathe，低模但特征齐全）——人工登录一步即可解除阻塞，许可完全合格；署名 "nolanfa"。
2. 同法可下 Titanicalmodeler《Humpback Whale (rigged)》（CC-BY，17.6k 面、带骨架、写实比例）作为高保真备选。
3. 若必须全自动免登录：考虑从 Sketchfab 官方 API + 项目自有 token 下载，或改用「候选 2 Quaternius CC0 鲸」做灰盒（assets/README 允许程序化/低模灰盒过渡），但最终核心鲸仍需合格资产。
4. 候选 1 的写实座头鲸若能联系到 ir-engine 维护者补齐 ocean/ 目录的许可与作者信息，可重新评估（其 README 承诺 "Licence and authorship located in sub folders"，当前缺失）。

> 注：所有被淘汰资产均未复制进项目目录；评估期下载的文件在系统 /tmp（irwhale/、quaternius_whale.glb、webgpu_whale.glb、icosa2.gltf），重启即失，来源 URL 已记录在上表可复取。解剖脚本保留在 `validation-spike/tmp/dissect-glb.mjs`。
