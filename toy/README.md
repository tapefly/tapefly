# TapeFly 工坊 · Bilibili Toy 发布包

> 对外口径：**网页游戏 / 互动玩法**，不使用「Web3」标签；包内无钱包、无链上、无外链。

## 文件

- `dist/` — 上传用的静态站点（根目录含 `index.html`），基于 `itch/dist` 改造
- `tapefly-toy.zip` — 打包好的上传件（530 KB，14 个文件，根含 `index.html`）
- `assets/cover.png` — 封面，1200×900（4:3）
- `assets/icon.png` — 图标，256×256

## 相对 itch 构建的改动

1. `index.html`：`lang="zh-CN"`、中文标题与描述。
2. `index.html` 注入一小段脚本：首次访问默认中文（`localStorage["tapefly.lang"]="zh"`），游戏内「EN / 中文」切换仍可用且会记住选择。
3. `game.js`：移除「导入存档」按钮及其 `<input type="file">`（Toy 平台把用户上传内容列为安全红线）；保留「导出存档」。
4. 外链检查：无 `<a href>` 站外链接、无 `window.open`；`game.js` 中的 `https://…` 都是 viem/abitype 打包进来的报错文案，不是可点链接。

## 预检结果

官方 `toy_doctor.py`：`ok: true`，无 ERROR。

唯一 WARN：JS/CSS 产物文件名不带内容指纹（contenthash）——不影响发布，只是以后每次更新访客要重新下载全部资源。可忽略。

## 发布步骤（未执行，等确认）

```bash
npx skills add bilibili/toy      # 安装官方 skill / toy CLI
toy --help-json                  # 用实际输出确认参数，别凭记忆写
python3 <skill-dir>/scripts/toy_doctor.py toy/dist --poster toy/assets/cover.png --slug tapefly-workshop --json
toy create toy/dist --slug tapefly-workshop --category 游戏 --poster toy/assets/cover.png --icon toy/assets/icon.png --json
# ↑ 不带 --yes：只预览，拿 preview_url
# 用户浏览器检查预览 → 明确说「提交」→ 同参数加 --yes 提交审核
```

- 建议 slug：`tapefly-workshop`（发布后不可改）
- 可见性：先用「链接访问」真机自测，再更新为「所有人可见」
- 分享完整链接：`https://www.bilibili.com/toy/tapefly-workshop/index.html`
- 发布后绑定自己的视频并申请推流（1–2 天私信通知）

## 可选增强（未做）

- 接 Toy SDK 云存档替换 `localStorage`（跨设备续关）；只在过关/结算写，别每次点击写。
- 接 Toy SDK 排行榜（关卡数、通关用时）。注意共享额度，别轮询。

## 备注

- 手机端沉浸模式顶部有安全区，游戏顶部按钮应避开；如被遮挡可调 CSS。
- 上线前在 B站 App（安卓 + iOS）真机各测一遍。
