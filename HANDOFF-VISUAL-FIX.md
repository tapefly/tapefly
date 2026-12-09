# TapeFly /run 视觉现状交接（2026-11-22）

## 这一轮已修的真 bug
1. **黑帧（阻断级）**：后处理器用 4× MSAA HalfFloat render target，
   在 ANGLE-Metal（无头 Chrome + Apple GPU）上会间歇性 resolve 失败，约 2/3 帧整屏纯黑。
   已改为单采样 target + 线性空间 `SMAAPass` 做抗锯齿（在 `OutputPass` 之前）。
   验证：连续 8 帧 toDataURL 全部非黑。文件：`app/run/engine3d/Renderer3D.ts`。
2. `preserveDrawingBuffer: true`，保证截图/分享不会抓空 buffer。

## 已知仍不满意 / 待改的点（用户评价："这游戏太垃圾了"）
- 程序化角色审美一般：六套 rig 都是基本几何拼接，腿/翅膀/复眼细节不够"高级"。
- 场景是暗色培养皿 + 半透明护盾 + 大量发光，容易发灰、层次平。
- 敌人造型变体少，波次画面容易"空场"（截图时刻可能没敌人）。
- Boss 画面主要靠 HUD 血条撑场，3D 演出（残骸/爆炸/环绕）缺。
- HUD 与战斗焦点区争空间。

## 技术约束（务必遵守）
- 仿真层 `sim/` 禁止新增 `Math.random` / `Date.now` / `performance.now`，必须确定性。
  渲染层随机不受限。基准测试 `tests/expedition3d.test.ts` 确定性回放必须通过（共 198）。
- 配色：`#06191E` 底 / `#F2B64B` 琥珀 / `#A3E36A` 翡翠 / `#F0454F` 红 / `#86A7D6` 蓝。
- 无钱包/登录/外部资产请求。模型路线：程序化（路线 B）为准，GLB 缺失不影响运行。
- `npm run typecheck && npm test && npm run build` 必须全绿。
- 提交身份 `yanqing <dev@tapefly.xyz>`，不要 push。

## 运行
```
npm install            # 包内未含 node_modules
npm run dev            # 或 npm run build && npx next start -p 3311
# 打开 http://localhost:3311/run
```

## 关键文件
- 渲染/灯光/相机/后处理：`app/run/engine3d/Renderer3D.ts`
- 角色程序化建模与动画：`app/run/engine3d/models.ts`
- 培养皿/后处理 shader：`app/run/engine3d/shaders.ts`
- HUD：`app/run/ExpeditionClient.tsx`、`app/run/OscilloscopeHUD.tsx`、`app/run/run.css`
- 仿真：`sim/expedition/`
