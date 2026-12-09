# TapeFly 3D 远征 · 视觉翻新交接（Pass 2）

日期：2026-11-21
接手任务：**把 /run 的战斗画面从"太糟糕"做到能上线的水准**。玩法流程、数值、引导已经修好（见下），唯独画面观感被否决。

## 0. 项目地址与运行方式

```text
项目根目录   /Users/yanqing/Documents/fashion-trending-services/vendor/tapefly-claims-visible
git 分支      main（本地独立仓库，remote origin = github.com/tapefly/tapefly 已接通但未推送）
最新提交     见 git log -1；工作区应当是干净的
```

```bash
cd /Users/yanqing/Documents/fashion-trending-services/vendor/tapefly-claims-visible
npm run typecheck        # 必须零错误
npm test                 # 198 个测试必须全绿（tests/expedition3d.test.ts 是 3D 引擎的）
npm run build            # 然后：
npx next start -p 3311   # 打开 http://localhost:3311/run
```

依赖已装好（含 three@0.187）。不要动 `node_modules`。

## 1. 当前状态（已完成的部分，不要重做）

- **玩法流程全部打通并实测**：开始闸门（控制说明）→ 每波 2.2s 简报 → 战斗 → 工坊改装/商店 → 下一波 → 第 5 波 Boss MATRIARCH-08 → 胜利/失败结算（TapeOut 弹窗）。AI 托管可跑完整局。
- **引导重做完成**（上一轮）：开局闸门、波次简报、第 1 波分步教学提示、战斗 HUD 只在战斗中显示、常驻角落 [E]/音效按钮。
- **数值第一轮已调**（上一轮）：第 1 波压力减半、碰撞伤害 -25%、弹速 34、加速度 22、击杀顿帧 0.055。
- **战斗反馈已有**：伤害跳字（对象池 Sprite，暴击金色）、琥珀准星、冲刺 FOV 拉伸、粒子火花、顿帧、镜头 trauma。
- **确定性已修复**：引擎所有随机数走 `ExpeditionState.rngState`（mulberry32 步进），`tests/expedition3d.test.ts` 有逐刻重放测试兜底。**改引擎时绝不能再引入 Math.random / Date.now / performance.now 进仿真状态**。

## 2. 本次任务：战斗画面翻新（唯一被否决的点）

业主原话（两轮反馈）："画面太糙" → 修了一轮反馈层后仍是"战斗画面太糟糕"。
判定标准：**截图能直接当商店宣传图用**。当前做不到。

### 已排查的病灶线索（按优先级，接手先验证这几条）

1. **六个 .glb 模型全部 404**（控制台可见）：`fly_chassis / enemy_mite / enemy_charger / enemy_scarab / enemy_spitter / boss_matriarch`。
   `app/run/engine3d/assetLoader.ts` 有混合缓存 + 程序化兜底，所以游戏能跑，但兜底是 `models.ts` 里的拼装几何体（盒子/球/圆柱拼的）——这是"糙"的第一嫌疑。
   **路线 A**：按 `docs/3D-ASSET-SPEC.md`（Blender 导出规范 + socket 命名）真做模型，放 `public/models/`。
   **路线 B**：把 `models.ts` 的程序化造型整体重写到"手工高级感"：多段肢体 + 关节动画（腿不是装饰，要摆动）、生物弧面（LatheGeometry / SphereGeometry 变形而非 BoxGeometry）、清晰剪影。二选一，业主预算说了算，但至少要 B。

2. **EffectComposer 之下 MSAA 失效**：`Renderer3D.ts` 构造器开了 `antialias: true`，但走 `EffectComposer` 后处理管线时 renderer 的 MSAA 不生效 → **全画面锯齿**。这是 3D 感"廉价"的经典元凶。
   修法（three r187）：给 composer 传 `new THREE.WebGLRenderTarget(w, h, { samples: 4 })`，或加 SMAA/FXAA pass。验证方式：截图中敌人/立柱边缘是否有阶梯。

3. **暗部叠加过多，画面发闷**：
   - 背景 `#06191E` + `FogExp2(#06191E, 0.015)`
   - ACES tone mapping，曝光 1.12
   - `MicroscopeOpticsShader`（shaders.ts 末尾）边缘 vignette 乘到 0.68
   - `UnrealBloomPass(0.55, 0.35, 0.78)`
   四层压在一起大概率"又暗又糊"。建议逐层做 A/B：先关 vignette 和 bloom 各截一张对比。培养皿中心应明显亮于四周（有"载玻片被灯照着"的层次）。

4. **战斗相机又高又远**：`render()` 里 `desiredPos = (p.x*0.65+lead, 25.5, p.z*0.65+15.5+lead)`，fov 42 → 果蝇在画面里很小、大片空的暗底。动作肉鸽（Hades/Brotato 参照）应该近得多。建议 y≈14-16、fov 46-52，镜头跟手（lead 系数加大）。

5. **光照**：看构造器里的灯光设置（本文档写作时未逐行核对）——确认主光方向/强度、rim light、环境光是否够。敌人要有可读的明暗分面，不能是平的。

6. **敌人可读性**：四兵种 + Boss 需要一眼区分（剪影 + 主题色 + 动态）。盾甲虫的正面盾要肉眼可见（现在有 shieldMesh，检查视角下是否挡得住视线判断）。Boss 八条腿 + 过热腹部排气口要有戏剧感。

### 验证流程（每轮改动后必跑）

```bash
npm run typecheck && npm test && npm run build
npx next start -p 3311   # 浏览器开 http://localhost:3311/run
```
进游戏点"开始远征"，打第 1 波（或按 E 让 AI 托管代打）截图对比；控制台不得新增报错。
业主评审方式就是看截图 + 亲手玩，**每轮改完要给截图**。

## 3. 文件地图（只列本次相关的）

```text
app/run/
  ExpeditionClient.tsx        # 客户端宿主：闸门/简报/教学/HUD 门控，60Hz 步进循环
  run.css                     # 全部 /run 样式（含闸门、简报、教学、角落按钮）
  engine3d/
    Renderer3D.ts             # 渲染主循环：instanced 池、相机、后处理、准星、伤害跳字、FOV
    models.ts                 # 程序化模型（重点翻新对象）
    shaders.ts                # 培养皿地面 / 能量盾 / MicroscopeOpticsShader（重点排查）
    assetLoader.ts            # .glb 混合加载 + 程序化兜底
    audio.ts                  # 程序化 WebAudio
  components/
    OscilloscopeHUD.tsx       # 战斗 HUD（示波器、血条、超频）
    WorkshopOverlay.tsx       # 工坊 5×5 + 商店
    TapeOutModal.tsx          # 结算
sim/expedition/
  engine.ts                   # 60Hz 战斗核心（rngState 确定性；数值大多在这调）
  catalog.ts                  # 零件/芯片/波次表
  compiler.ts                 # 7 字节 NAND 网表 + BEM 计价
  types.ts                    # 域类型 + rngStep
tests/expedition3d.test.ts    # 10 个无头测试（改引擎后必须仍全绿）
docs/3D-ASSET-SPEC.md         # .glb 导出规范（做真模型时看）
```

## 4. 硬约束（违反任何一条都算失败）

- 引擎确定性：仿真状态里禁 `Math.random`/时间源（渲染层的粒子随机不受限）。
- 免钱包、免登录、免外部请求（本阶段全部离线本地）。
- 设计语言遵守 `docs/DESIGN.md` / tokens：`#06191E` 台面、`#F2B64B` 琼脂、`#A3E36A` 翡翠糖/酸、`#F0454F` 危险、`#86A7D6` 纳米盾，无 emoji。
- `npm run typecheck`、`npm test`（198 个）、`npm run build` 必须全绿；用 git 小步提交（本仓库提交者配 `yanqing <dev@tapefly.xyz>`），坏了可回滚。
- 不要重构玩法/引擎架构——这次只动视觉层。数值若要微调（为配合镜头拉近带来的难度变化）可以在 engine.ts 小改并跑测试。

## 5. 交接包之外的东西

- 2D 版远征（前一个方案）在 git 历史里：`29d00b7`（可回滚查看，勿删）。
- 本地领先 GitHub origin/main 若干提交（含 ERC-721、CrazyGames 上线材料、2D 远征、3D 集成）。**推送需业主明确确认后执行 `git push origin HEAD:main`**。
- CrazyGames Basic Launch 已提交待审（Game ID 176864），与本任务无关，别动。
