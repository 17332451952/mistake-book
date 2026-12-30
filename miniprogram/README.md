# 错题本 · 微信小程序版

和网页版（PWA）同一套功能与数据模型的最小化移植：**拍照录入错题 → 错题列表（学科/状态/错因/关键词筛选）→ 今日复习（1/3/7/14 间隔，连对 2 次掌握）→ 导出错题卷（预览 / 复制文字 / 导出 A4 图片到相册）→ 统计 → 孩子信息**。

- 零依赖：只用微信小程序原生框架（WXML/WXSS/JS），没有云开发、没有后端、没有 npm 包
- 数据只存手机：`wx.setStorageSync('mbook_v1')` 存错题/复习/错因等；题目照片用 `wx.getFileSystemManager().saveFile` 存成本地文件（`wxfile://` 路径）
- 错因可在「录入页 → ＋ 管理错因」里自行加减；错题列表可按错因筛选（历史题用过的错因即使删了也能筛到）
- 核心算法复用 `utils/core.js`（与网页版同一个文件）

## 目录结构

```
错题本小程序/
├─ project.config.json      # 开发者工具项目配置（appid 默认 touristappid 占位）
├─ app.json / app.js / app.wxss / sitemap.json
├─ utils/
│  ├─ core.js               # 纯函数：日期、间隔复习算法、筛选、统计、错题卷（与 PWA 版相同）
│  └─ store.js              # wx storage 读写、图片保存/删除、错因选项、复习记录
├─ pages/
│  ├─ home/     # 首页：今日待复习、快捷入口、掌握率、最近录入
│  ├─ add/      # 录入/编辑：拍照/相册、表单、管理错因弹层
│  ├─ list/     # 错题列表：搜索 + 学科/状态/错因 chips 筛选
│  ├─ detail/   # 错题详情：做对/做错、标记掌握、编辑、删除、复习记录
│  ├─ review/   # 今日复习：看题 → 看答案 → 做对/做错 → 完成页
│  ├─ paper/    # 错题卷：筛选、预览、复制文字、canvas 导出 A4 图片到相册
│  ├─ stats/    # 统计：总数/掌握率/学科/错因/知识点分布
│  └─ child/    # 孩子信息（姓名、年级）
├─ images/      # tabBar 图标（tab-*.png，普通灰 / 选中橙）
├─ tools/gen_tab_icons.cjs  # 图标生成脚本（纯 Node）
└─ test/smoke.cjs           # 逻辑冒烟测试（wx/Page stub，42 项）
```

## 怎么运行 / 发布（需要一台电脑 + 微信开发者工具）

> 小程序**不能**像网页一样直接部署：必须用「微信开发者工具」上传，并在微信公众平台提交审核。本机（手机）无法代替这一步，下面的代码已经可以直接导入。

1. **拿到代码**：从 GitHub 下载（仓库 `17332451952/mistake-book` 的 `miniprogram/` 目录，Code → Download ZIP 后解压出 `miniprogram`），或把本目录拷到电脑。
2. **注册小程序**（如还没有）：打开 https://mp.weixin.qq.com → 立即注册 → 小程序 → 个人主体即可（免费）。记下 AppID。
3. **安装微信开发者工具**（Windows / macOS）：https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html
4. **导入项目**：开发者工具 → 导入 → 目录选 `miniprogram`（或 `错题本小程序`）→ AppID 填你自己的（或直接点“测试号”先体验）→ 导入。
   - 若 AppID 用了占位 `touristappid`：在开发者工具右上角「详情 → 基本信息 → AppID」改成自己的，或改 `project.config.json` 的 `"appid"`。
5. **真机预览**：工具栏点「预览」，微信扫码即可在手机上使用；确认拍照上传、复习、导出错题卷正常。
6. **上传并发布**：
   - 开发者工具点「上传」，填版本号（如 `1.0.0`）和备注；
   - 登录 https://mp.weixin.qq.com → 版本管理 → 找到刚上传的开发版本 → 「提交审核」；
   - 审核前先在「设置 → 服务内容声明 → 用户隐私保护指引」里勾选：**选中的照片或视频信息、摄像头、相册（仅写入）**——对应 `wx.chooseMedia` 与 `wx.saveImageToPhotosAlbum`；
   - 审核通过后点「发布」，即可在微信里搜索到自己的小程序（个人主体未发布前可用「体验版」给自己/家人扫码用，无需审核）。

## 测试

```sh
# 有 node 的电脑
node test/smoke.cjs

# 这台手机（用 App 自带 libnode）
NODELIB=$(su -c "ls /data/app/*/io.codebuddy.mobile-*/lib/arm64/libnode.so" | head -1)
/system/bin/linker64 "$NODELIB" test/smoke.cjs
```

## 与网页版（PWA）的差异

| 项目 | PWA 版 | 小程序版 |
|---|---|---|
| 打开方式 | 浏览器 / 添加到桌面 | 微信内打开 |
| 存储 | localStorage + IndexedDB | wx storage + 本地文件（`saveFile`） |
| 错题卷 | `window.print()` 直接 A4 打印 / 存 PDF | 预览 + 复制文字 + canvas 导出 A4 比例图片（1240×1754）到相册，再去打印店/相册打印 |
| 图片 | 页面内 `<input type=file capture>` | `wx.chooseMedia`（相机/相册，compressed） |
| 错因管理 | 录入页「＋ 管理错因」弹层 | 同一入口（弹层在本页内） |

## 审核/隐私注意

- 不采集学校、身份证、手机号等任何信息；无网络请求。
- 用到 `wx.chooseMedia`（相机/相册）与 `wx.saveImageToPhotosAlbum`（相册写入），需在公众平台填写用户隐私保护指引。
- 个人主体小程序可正常发布；类目选「教育 → 教育信息服务」或「工具 → 效率」即可。
