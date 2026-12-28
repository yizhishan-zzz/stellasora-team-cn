<div align="center">

<img src="web/src/station-logo.svg" width="112" height="112" alt="星塔旅人配队一览">

# 星塔旅人配队一览 · React + D1 线上版

</div>

Cloudflare Pages 站点：React 前端静态文件在仓库根，动态 API 在 `functions/api`；线上编辑只写 Cloudflare D1 / KV，不再用 GitHub 当内容数据库。站点图标使用现行 SVG 标志。

## 项目结构

```
stella_sora_network/
├─ index.html                 生产入口（内联首屏骨架 + 带哈希的 /static 入口）
├─ static/                    Vite 构建结果：带哈希 JS/CSS/图标；长缓存 immutable
├─ release-manifest.json      本次发布的入口、文件清单与 SHA256，供发布后校验
├─ _headers / _redirects      Cloudflare Pages 缓存、安全与 SPA 路由规则
├─ assets/
│  ├─ data/                   静态初始数据 / 断网兜底（角色、秘纹、配队种子、增强 DPS 等）
│  ├─ i18n/                   语言源 en/ja.json + 构建生成的 4 个 names/texts 分片
│  ├─ fonts/                  MiSans 字体（长期缓存）
│  └─ img/                    头像、立绘、图标等 1144 个素材（按目录长缓存）
├─ functions/api/
│  ├─ teams.js                GET/POST/PUT/DELETE 配队；真实线上写入 D1 teams 表
│  ├─ data/[name].js          D1 site_documents：图鉴加点、纹章、更新日志、致谢、加强标记
│  ├─ image.js                D1 media：更新日志截图 / 头像，≤1.5 MiB，GET 年缓存
│  ├─ track.js                POST /api/track：沿用原线上 KV 聚合埋点
│  └─ stats.js                GET /api/stats：沿用原线上 KV 单 key 读取
├─ migrations/0001_init.sql   D1 schema：teams / site_documents / media / app_meta
├─ thanks/default-avatar.svg   致谢默认头像（页面图标为 web/src/station-logo.svg）
├─ tools/                     原资源更新工作流（仅数据/发布/本地工具，不参与线上渲染）
│  ├─ UPDATE-DATA.bat         下载 StellaDB 数据+图片 → 数据构建 → 增强计算 → React 构建
│  ├─ PUSH-TO-LIVE.bat        构建、检查，然后 git add/commit/push 发布静态站与函数
│  ├─ 启动服务器.bat          启动 http://127.0.0.1:8080/ React 本地预览（SQLite mock）
│  ├─ 更新数据.bat / 推送到线上.bat / 一键更新并发布.bat   熟悉的中文入口
│  ├─ 初始化线上D1.bat       一次性：Wrangler 登录、建库、建表、幂等种子、设置写令牌
│  └─ build-*.js / download-*.js / check-*.js  原资源抓取与构建实现
├─ web/                       React 生产源码（已纳入 Git；构建后发布到仓库根）
│  ├─ src/                    pages / components / lib；DPS 引擎、预设码、i18n、station-logo.svg
│  ├─ functions/ + migrations/ 后端与迁移的源；release:sync 同步到仓库根
│  ├─ scripts/                本地 Vite mock、增强数据生成、i18n、D1 seed、发布同步/验收
│  ├─ tests/                  单元与功能测试（含真实 SQLite 驱动的 Functions 测试）
│  ├─ seed/uploads/           本地 21 张真实截图：仅供初始化 D1 media，不是公网静态图路径
│  ├─ package.json            dev/build/test/release:sync/release:check/db:seed
│  └─ dist/, node_modules/, data/, .admin-auth.local   本机临时/依赖，Git 忽略
└─ .gitignore
```

`web/data` 本地开发数据（SQLite、管理员保存的 JSON、上传）永不提交；`web/seed/uploads` 仅用于 D1 初始播种。旧版根目录 `favicon.ico` 不再用于网站且不再提交，原文件仅作为纪念保留在本机（已加入忽略）。

## 数据放在哪里（重要）

| 行为 | 线上去向 | GitHub 是否变动 |
|---|---|---|
| 管理员改配队、新建、删除、导入 | Cloudflare D1 `teams` 表（`/api/teams`） | 否 |
| 改图鉴加点/纹章/加强、更新日志、致谢 | D1 `site_documents`（`/api/data/:name`） | 否 |
| 上传日志截图 / 致谢头像 | D1 `media`（`/api/image`，读接口长期缓存） | 否 |
| 用户访问 / 点击统计 | 原线上 KV `STATS` 的 `tot` key，经 `/api/track`、`/api/stats` | 否 |
| 改前端源码、资源构建脚本或游戏静态数据 | 用户点击 `推送到线上.bat` 后 git commit/push | 是，仅发布时 |

- 线上管理员登录仍读取原 `assets/data/auth.json`，该文件相对线上 `main` **未改动**。
- 统计仍用原 `STATS` KV 绑定和原 `STATS_KEY`，`functions/api/stats.js`、`track.js` 与原线上版本一致；不采用本地统计值/本地统计密钥。
- 新写接口要求 Pages Secret `ADMIN_API_TOKEN`，管理员在编辑台「管理 API 令牌」里只在本机浏览器保存同一令牌；未配置或错误时写接口拒绝。源码不含实际令牌或本地开发密码。
- 所有 Teams 编辑都在函数中执行 D1 SQL，无 GitHub API / PAT 依赖；旧原生站 `assets/js/github-store.js` 等已删除。

## 首次一次性云配置（若尚未配置 D1）

1. 双击 `tools\初始化线上D1.bat`。它通过 Wrangler 使用你的 Cloudflare 浏览器登录，不把密码写入仓库；按提示建 `stellasora-teams`，执行 schema 和幂等种子，设置 `ADMIN_API_TOKEN`。中间若提示数据库已存在可直接继续；种子用 `INSERT OR IGNORE`，不会覆盖线上已经编辑的数据。
2. 打开 Cloudflare Dashboard → Workers & Pages → `stellasora-team-cn` → Settings → Bindings：确认 Production D1 binding 名称为 **DB**，指向 `stellasora-teams`。若已有绑定可跳过。
3. 不要改原 KV 的 `STATS` 绑定或 `STATS_KEY`。
4. 以后线上登录用原来管理员密码；写数据前在编辑台填一次你刚设置的 `ADMIN_API_TOKEN`（只存该浏览器 localStorage）。

## 日常怎么用（BAT 均由你双击执行）

- **推送到线上**：双击 `tools\推送到线上.bat`。依次 `tsc --noEmit` → Vite 构建 → `release:sync` → `release:check` → git commit → push → 等待并检查 Pages 新版本。发布过程不读取、不覆盖 D1；也不会运行任何 GitHub 内容提交来改配队。`SS_DRY_RUN=1` 可只构建检查不提交不推送。
- **下载/更新游戏数据**：`tools\更新数据.bat`。从 StellaDB 下载到 `tools/ss-data`，重建角色/秘纹/图片，再运行增强计算（协奏、潜能受益对象、纹章规范化、DPS 总览），最后重建 React。只写本地；要上线再点推送。
- **一键更新并发布**：`tools\一键更新并发布.bat` = 更新数据 + 推送；`SS_SKIP_DATA=1` 可跳过下载。
- **本地服务器**：`tools\启动服务器.bat` → http://127.0.0.1:8080/ 。生产同款 React；本地写 `web/data/local-d1.sqlite` 与本地 JSON，不碰线上。登录读根目录原认证文件；本地临时密码可用 `npm run admin:password` 新建 `web/.admin-auth.local`（Git 忽略）。
- **压缩截图**：`tools\压缩更新图片.bat` 保留原用法，拖图片到 BAT 上。

Wrangler 的 `tools\初始化线上D1.bat` 是首次配置辅助脚本，助手未执行它，也未提交/推送/部署；最终发布由用户点击 BAT。

## 双端加载与缓存

- 构建产物只含 HTML/JS/CSS/i18n 约 3.3 MB；图片/字体/数据与根 `assets` 共用一份，不在 `dist` 重复复制 30+ MB。
- 站点图标来自 `web/src/station-logo.svg`，构建为 `/static/station-logo-*.svg` 并写入入口；不再引用根 `favicon.ico`。
- `/static/*` 内容带哈希，Cloudflare/Browser 一年 immutable；页面入口短校验，新发布立即取新入口。
- 首屏 HTML 内联 4.6 KB 主题骨架：PC 与手机在 JS/CSS 到达前即显示页头/卡片轮廓；React 挂载后替换，无白屏等待。
- 首页只直接打包首屏代码；图鉴、详情、配队、更新日志、统计等路由按需加载，DPS 图表/完整计算器继续独立懒加载。初始入口约 496 KB（gzip 约 182 KB），此前合并版入口约 578 KB。
- 中文默认不请求语言包；EN/JA 词典拆 names/texts，URL 带每次构建版本，命中原生长缓存；缓存前缀 `ss-data-v5`。
- `src/lib/data.ts`：内存缓存 + Cache Storage SWR，先呈现上次成功数据（包括 D1 配队名单），后台 `no-store` 校验 D1/站点文档；管理员保存后同步刷新内存/持久缓存和界面。静态 JSON 的 HTTP CDN 规则为 5 分钟 + `stale-while-revalidate=86400`，API 与认证仍 `no-store`。
- `/assets/fonts/*`、`/assets/img/hd/*` 等长缓存；更新日志动态上传图走 D1 `/api/image` immutable。

## 本地验收

```powershell
cd web
npm test                 # DPS 20 + 每日速览 2 + 双码 4 + Pages Functions/D1 4 = 30 项
npm run build            # tsc --noEmit + vite build
npm run release:check    # 检查入口、缓存头、SPA 路由、Functions 安全、无硬编码路径
```

已在本机验证：30 项生产源码/后端测试通过；112 项本地合并版交互回归此前通过（见桌面备份）；生产布局 EN 23/JA 24 运行时冒烟通过；真实 SQLite 驱动 D1 teams CRUD、文档、媒体与 KV 协议兼容测试通过。云端真实数据库绑定需按上文一次性在用户 Cloudflare 账户完成。
