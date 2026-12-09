# 交接入口 · TapeFly 3D 远征主线重构

接手者：**先读 `docs/GAMEPLAY-DESIGN-V2.md`（方案定稿，含全部规格、文件范围、验收标准）**。

## 一句话任务

把主线 `/run` 3D 远征改成"照抄 Brotato 骨架 + TapeFly 换皮"的强游戏性版本：清场制、Combo、波中三选一、AI 降级、芯片门数与 TapeOut 流片成本挂钩。

## 项目

```text
/Users/yanqing/Documents/fashion-trending-services/vendor/tapefly-claims-visible
```

```bash
export PATH="/usr/local/Cellar/node@22/22.22.0/bin:$PATH"
npm run typecheck && npm test && npm run build
# 本地预览（不是部署）：npx next start -p 3311
```

## 规则

- 只改 `docs/GAMEPLAY-DESIGN-V2.md` 第 8 节列出的文件；工作区里其他会话的改动不要碰。
- 引擎确定性：随机只走 `ExpeditionState.rngState`，禁 `Math.random`/时间源。
- 不部署、不 push；小步 git 提交，坏了可回滚。

## 相关文档

- `docs/GAMEPLAY-DESIGN-V2.md` — **本任务完整方案（必读）**
- `HANDOFF-3D-VISUALS.md` — 视觉线索（已部分实现，接手者可与玩法改动配合）
- `docs/3D-ASSET-SPEC.md` — .glb 模型规范（美术资产用）
