# 错题本（家长用 · 手机优先 PWA · MVP）

给一年级家长用的错题记录本：拍照录入 → 间隔复习 → 导出打印。**零依赖、零构建、零后端**，数据全存本机浏览器（localStorage + IndexedDB），不采集孩子任何敏感信息。

## 已实现的 5 个功能

| 功能 | 位置 |
|---|---|
| 拍照录入错题（拍照/相册、自动压缩、学科、知识点、错因、孩子答案、备注） | `#/add` |
| 错题列表（按学科 / 状态 / 错因 / 关键词筛选，点击进详情） | `#/mistakes` |
| 今日复习（到期队列、先做题再看答案、做对/做错） | `#/review` |
| 复习算法（1 天 → 对 3 天 → 连续对 2 次掌握；做错回 1 天） | `core.js` |
| 导出错题卷（A4 打印排版、题目在上留答题空白、答案在最后一页） | `#/print` |
| 附：统计（学科/错因/知识点分布、掌握率）、孩子信息、编辑/删除 | `#/stats`、`#/child` |

## 怎么打开

**方式 A：直接本地文件**（最快，不用服务器）
用手机 Chrome 地址栏打开 `file:///sdcard/Download/错题本/index.html`（或文件管理器里点 index.html → 选浏览器）。
注意：`file://` 下 Chrome 会禁用 IndexedDB，照片会自动回退到 localStorage（只能存约 15~25 张压缩图）；长期用请用方式 B/C。

**方式 B：本机起静态服务器**（推荐，支持 PWA 安装、离线缓存、IndexedDB 存图）
```sh
# 电脑上：node serve.cjs  → 浏览器打开 http://127.0.0.1:8899/
# 这台手机（无 node 命令时）：
NODELIB=$(su -c "ls /data/app/*/io.codebuddy.mobile-*/lib/arm64/libnode.so" | head -1)
/system/bin/linker64 "$NODELIB" serve.cjs 8899
```
然后手机浏览器打开 `http://127.0.0.1:8899/`，菜单里“添加到主屏幕”即可当 App 用（service worker 离线可用）。

**方式 C：部署到 Vercel / 任意静态托管**
把整个 `错题本/` 目录当静态站点上传即可（纯静态文件，无需构建命令、无需环境变量）。
- Vercel：新建项目 → 选这个目录 → Framework 选 Other → 直接部署。
- 或者 GitHub Pages / Cloudflare Pages / `npx serve`。

## 数据存在哪

- `错题本/mistakes/reviews/knowledge_points/child` → `localStorage["mbook_v1"]`（JSON）
- 压缩后的题目照片（JPEG，最长边 1200，约 150~300KB）→ IndexedDB `mbook_images`（不可用时回退 `localStorage["mbook_img_<id>"]`）
- 换手机/清浏览器数据前，先 `#/print` 导出一份 PDF 或手动备份。

## 复习规则（`core.js` 顶部可改）

```
新错题           → 1 天后复习（status = new）
做对 1 次        → 3 天后（status = review，streak = 1）
连续做对 2 次    → 已掌握，不再进今日队列（status = mastered，due_date = null）
做错             → streak 清零，1 天后重来
间隔序列 INTERVALS = [3, 7, 14]，MASTER_STREAK = 2
```
「手动标记已掌握 / 重新加入复习」在错题详情页。

## 目录结构

```
错题本/
├─ index.html          # 单页入口（顶栏 + 视图容器 + 底部导航）
├─ styles.css          # 全部样式（含 A4 打印 @media print）
├─ core.js             # 纯函数：日期、间隔复习算法、筛选、统计、错题卷（浏览器/Node 通用）
├─ app.js              # 视图渲染 + 事件委托 + 本地存储 + 图片压缩/IndexedDB
├─ manifest.json       # PWA manifest
├─ sw.js               # Service Worker（App Shell 缓存优先，离线可用）
├─ icons/              # icon.svg + 生成的 icon-192/512.png
├─ serve.cjs           # 零依赖本地静态服务器
├─ tools/gen_icons.cjs # 图标 PNG 生成脚本（纯 Node，含最小 PNG 编码器）
├─ test/core.test.cjs  # 核心逻辑单测（10 项）
├─ test/app.smoke.cjs  # UI 冒烟测试（DOM stub，35 项）
└─ supabase/schema.sql # 第二阶段云端化 schema（4 张表 + RLS + 私有 Storage bucket）+ 规则注释
```

## 运行测试（无浏览器也能跑）

```sh
# 有 node 的机器
node test/core.test.cjs && node test/app.smoke.cjs

# 这台手机（PATH 没有 node，用 App 自带的 libnode）
NODELIB=$(su -c "ls /data/app/*/io.codebuddy.mobile-*/lib/arm64/libnode.so" | head -1)
/system/bin/linker64 "$NODELIB" test/core.test.cjs
/system/bin/linker64 "$NODELIB" test/app.smoke.cjs
```

## 手动验收清单

1. 首页点「＋ 录入错题」→ 点「拍照」拍/选一张图 → 填学科、题目文字、正确答案、孩子答案 → 保存 → 出现在错题列表（带缩略图）。
2. 新录入的题当天不在「今日复习」里，第二天才到期。
3. 复习页：显示图和题目，默认不显示答案；点「看正确答案」出现答案；点「做对了」→ 下次 3 天后；再对一次 → 已掌握。
4. 做错 → 下次日期变回明天，连续答对清零。
5. 错题列表按学科/状态筛选、搜索知识点。
6. 导出错题卷：选学科/时间/题数 → 生成 → 「打印 / 存为 PDF」→ A4 排版正常、每题有答题空白、答案在最后一页。
7. 统计页：学科分布、错因分布、知识点 TOP、掌握率。
8. 刷新页面数据还在；部署到 https 后可从浏览器菜单「添加到主屏幕」并以离线模式打开。
9. 屏蔽词检查：不采集学校、身份证、手机号；无任何网络请求（纯本地）。

## 第二阶段（可选）

- 云端/多设备：按 `supabase/schema.sql` 建表，接入 Supabase Auth + Storage；前端把 `app.js` 里的 `saveDB/getImage` 换成 Supabase 调用即可，页面与算法不动。
- 内置 AI：OCR 识题文字（拍完自动填 `question_text`）、AI 建议知识点/错因、按错题生成同类练习卷——都作为 `#/add` 与 `#/print` 的增强入口加，不动核心数据流。
- 若迁 Next.js App Router：`core.js` 原样复用，`app.js` 拆成页面组件，`styles.css` 入全局样式。
