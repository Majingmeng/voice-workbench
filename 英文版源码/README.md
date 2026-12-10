# 英文版配音工作台 · 双语版源码

2026-12-10 定版。对应线上：

| 环境 | 首页 | 另一语言入口 | cookie |
|---|---|---|---|
| 8767 测试服 | `/` = 英文 `Voice Studio`（LANG=en） | `/assets/index-zh.html` = 中文 `配音工作台` | `wb_lang` |
| 8766 正式服 | `/` = 中文 `配音工作台`（LANG=zh，现有用户无感） | `/assets/index-en.html` = 英文 `Voice Studio` | `wb_lang_8766` |

两套 server.py 相同，静态白名单只放行 `/`、`/index.html`、`/assets/*`、`/assets-cut/*`，
所以另一语言入口放在 `assets/` 下，无需改后端。两环境同主机不同端口、浏览器 cookie
不区分端口，故各自用独立 cookie 名，互不影响。

## 目录内容

- `src/` — 英文版 React 源码（12 个文件）。核心改动：
  - `App.tsx` — 全量英文文案 + 顶栏 `Feature Tour` 下拉菜单（两项）
  - `Onboarding.tsx` — 说话人识别 5 步演示 + 界面语言切换 1 步指引
  - `onbShots.ts` — 内嵌 6 张 1400x900 webp 演示图（全英文界面重截）
  - `SpeakerRecognitionModal.tsx` — 英文弹窗
- `preview_lang.js` — **语言切换与中文态增强的注入脚本**（不进打包产物，由生成脚本内联进 HTML）：
  Figma 五态语言按钮、登录页浮动入口、中文态「新功能演示」下拉、中文态界面语言切换指引图。
  中文 bundle 本身一个字节都不改。
- 构建配置：`index.html` / `package.json` / `package-lock.json` / `pnpm-lock.yaml` /
  `tsconfig.json` / `vite.config.ts`
- 英文化链：`英文预览-准备.py` → `英文预览-替换.py`（+ 3 个补充映射 txt）→ `英文预览-微调.py`
- 演示图链：`shot-onb-en.mjs` / `shot-onb-lang.mjs` / `shot-onb-lang-zh.mjs` 截图 →
  `英文版预览-生成onbShots.py` / `生成中文语言指引图.py` 生成内嵌 webp
- 本地验证：`验证-下拉与英文演示.mjs` / `验证-中文态下拉与指引.mjs` /
  `验证-8766本地.mjs` / `诊断-中文态.mjs` / `本地验证8767.py`
- 产物生成：`生成8767部署产物.py`（把 `preview_lang.js` 内联进两态 HTML，动态读 bundle 名）

## 构建顺序

```
npm install
npm run build            # 产出 dist/（英文）与 dist-zh/（中文，沿用线上原样）
python 生成8767部署产物.py
```

演示图如需重截，先跑 3 个 `shot-*.mjs`，再跑两个生成 py，最后重新 build。
截图脚本务必 `await page.evaluate(() => document.fonts.ready)`，否则 webfont
`font-display:block` 期间文字会全空白。

## 明确不纳入本仓库的文件（含凭据 / 服务器信息，只留本机）

按仓库 `.gitignore` 白名单安全约束，下列文件**不在**版本管理内，请勿从别处复制进仓库：

- `_deploy_8767_figma334.py` — 含 SSH 明文口令、公网 IP、服务器路径
- `部署到8767.py` / `部署到8766.py` / `备份-8767-部署前.py` / `备份-8766-部署前.py` /
  `回滚8767.py` — 含 SSH 客户端依赖、服务器路径等「服务器特征」
- `生成8766部署产物.py` — 注释中含公网 IP
- `验证-真实8767.mjs` / `验证-真实8766.mjs` — 硬编码公网 IP
- `preview_server.py` — 本地预览 mock 数据含 api_key 样式占位串（会命中内容扫描）
- `dist/` / `dist-zh/` 构建产物、截图 png、引导底图、备份目录、云端验收资料、`exe构建/`

线上产物与回滚点另见项目工作区 `部署-8767/` / `部署-8766/` 与
`备份-8767-部署前-*/` / `备份-8766-部署前-*/`。

## 硬规矩

- 「新功能演示 / Feature Tour」下拉**只放真正有指引的入口**，目前两项：
  说话人识别（5 步）、界面语言切换（1 步）。没有指引的功能一律不进菜单。
- 视觉只认 Figma；Figma 稿里的功能列表是视觉示意，不等于真实功能范围。
- 中文态下拉/指引靠 `preview_lang.js` 注入 DOM，复用中文 bundle 自带 `.onb-stage` 样式，
  **不改中文 bundle、不改 index.css、不改管理页**（管理页保持中文）。
- 后续任何改动从这套定版基线出发，必须重新走「预览 → 确认 → 备份 → dry run → 部署」。
