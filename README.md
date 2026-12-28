<div align="center">

<img src="web/src/station-logo.svg" width="112" height="112" alt="星塔旅人配队一览">

# 星塔旅人配队一览

**旅人图鉴 · 秘纹图鉴 · 配队方案 · 预设码 · DPS 估算 · 更新日志**

[![在线访问](https://img.shields.io/badge/在线访问-stellasora--team--cn.pages.dev-4b5082?style=for-the-badge&logo=cloudflare&logoColor=white)](https://stellasora-team-cn.pages.dev)
[![数据来源](https://img.shields.io/badge/数据来源-stelladb-52C878?style=for-the-badge)](https://github.com/AutumnVN/stelladb)
[![开源仓库](https://img.shields.io/badge/GitHub-stellasora--team--cn-181717?style=for-the-badge&logo=github)](https://github.com/yizhishan-zzz/stellasora-team-cn)

**在线地址：[https://stellasora-team-cn.pages.dev](https://stellasora-team-cn.pages.dev)**

</div>

---

## 功能

### 旅人图鉴
- 按属性、职业、星级筛选，提供角色基础数值、潜能、技能加点与纹章配置。
- 等级 1–90 滑条实时查看面板；突破加值自动合并到对应等级及之后。
- 手机与桌面自适应，旅人卡片在移动端每行 3 列。

### 秘纹图鉴
- 按音符、品质、属性与功能筛选，展示主效果与两套协奏效果。
- 可切换等级查看数值、触发条件与音符需求。
- 管理员可维护新增秘纹的协奏信息。

### 配队方案
- 三名上场旅人（主控 + 两名援护）、三张主位秘纹、三张辅位秘纹及备选。
- 支持属性、强度、流派、适用场合标签与搜索。
- 管理员可以在线编辑、新建、删除、批量导入配队；**保存后写入云端数据库，不会产生 GitHub 提交**，其他访客刷新即可看到。

### 双预设码
- **无秘纹预设码**：沿用游戏原有的旅人 + 潜能编码，旧代码与用法保持不变。
- **有秘纹预设码**：在原有 27 字节后加入六张秘纹与官方音符目标段，采用正常标准 Base64。
- 六个目标协奏等级按「主位1一层、主位2一层、主位3一层、主位1二层、主位2二层、主位3二层」排列，默认目标 `333222`。
- 官方码保存的是音符目标数量；本站在生成时换算为能达到目标等级的最小值，再由官方规则反算验证。目标组合无法同时达到时会明确提示。
- 配队卡片与详情页均提供两种码的独立复制按钮。

### DPS 估算
- 支持配队估算与训练木桩，可调旅人等级、技能、天赋、潜能、纹章、秘纹与主位协奏。
- 主旋律与主位协奏默认全队效益，并按效果的属性、职业、站位、自身或敌方对象分别结算。
- 普通潜能 1–9 档；核心潜能固定 1 档，技能成长型核心由对应主控/援护技能等级驱动。
- 收起状态与展开状态共用同一套实时计算；调整仅保存在当前浏览器。
- 提供伤害明细、DPS 总览与伤害来源图表；大型图表和完整计算器按需加载。

### 更新日志
- 支持带图正文、图注和点击图片在当前页面放大查看。
- 大图支持关闭按钮、`Esc`、点击遮罩退出；打开时锁定背景滚动，关闭后焦点回到原图。
- 管理员可在站内编辑并上传截图，公开页面即时读取。

### 其他
- 独立维护人员致谢页、站内编辑台、访问统计与 CSV 导出。
- 简体中文、English、日本語；日文使用游戏术语「巡遊者」「編成」。
- 浅色 / 深色主题，默认淡蓝浅色；动效尊重减少动态效果设置。
- 首页旅人速览按北京时间凌晨 3 点切日，每天固定展示 7 位，包含异格角色。

## 数据来源

| 来源 | 内容 |
|---|---|
| [AutumnVN/stelladb](https://github.com/AutumnVN/stelladb) · [ss-data](https://github.com/AutumnVN/ss-data) | 旅人、秘纹、潜能、技能、音符与协奏文本、数值和需求 |
| [AutumnVN/ssassets](https://github.com/AutumnVN/ssassets) | 头像、立绘、潜能/秘纹图标与效果图等素材 |
| 社区整理 | 属性、星级、音符等补充图标，随站点打包 |

本站是非官方玩家资料站，与游戏开发商、发行商无关；游戏素材版权归其各自权利人所有，仅供资料展示，不提供素材下载。

## 技术栈

| 项 | 说明 |
|---|---|
| 前端 | React 19、React Router 8、TypeScript、Tailwind CSS 4、Vite 8 |
| 托管 | Cloudflare Pages；构建结果位于仓库根，Pages Functions 位于 `functions/api` |
| 动态数据 | Cloudflare D1 保存配队、站内编辑内容与上传图片 |
| 数据统计 | 云 KV 聚合访问与点击，管理员可查看排行并导出 CSV |
| 预设码 | 官方位布局与标准 Base64；`333222` 由音符目标反算验证 |
| 多语言 | 中文 / English / 日本語 运行时切换，界面与游戏名词分开维护 |
| 加载优化 | 路由拆包、首屏内联骨架、静态资源长缓存、客户端先显缓存再后台更新 |

## 本地运行

```powershell
# 方式一：直接双击
tools\启动服务器.bat

# 方式二：手动启动开发服务器
cd web
npm install
npm run dev
```

打开 **http://127.0.0.1:8080/**。本地预览使用独立的本地数据库与数据覆盖层，不会影响线上内容。

### 常用测试

```powershell
cd web
npm test                 # DPS、每日速览、预设码编解码、Pages Functions/D1
npm run build            # 类型检查与生产构建
npm run release:check    # 发布前静态检查
```

## 资源更新与发布

保留了原来的 BAT 工作流，双击即可：

| 入口 | 作用 |
|---|---|
| `tools\更新数据.bat` | 从数据源下载角色、秘纹与图片，重建 JSON、增强 DPS 数据并重新打包前端 |
| `tools\推送到线上.bat` | 构建并检查通过后提交、推送，Cloudflare Pages 自动部署；线上数据库内容不会被改动 |
| `tools\一键更新并发布.bat` | 更新资源后直接发布 |
| `tools\启动服务器.bat` | 启动本地 React 预览服务器 |
| `tools\压缩更新图片.bat` | 拖入更新日志截图进行压缩 |

线上管理员保存配队、日志、致谢或图片时，内容只更新云端数据库，不会向 GitHub 提交；只有发布程序或静态资源时才由维护者运行发布 BAT。

## 项目结构

```text
stella_sora_network/
├─ index.html / static/          已构建的前端入口与带哈希资源
├─ assets/                       数据、图片、字体与多语言资源
├─ functions/api/                Cloudflare Pages Functions
├─ migrations/                   云端数据库结构迁移
├─ tools/                        资源下载、构建、发布和本地启动 BAT / Node 脚本
└─ web/
   ├─ src/                       React 页面、组件、DPS 引擎与多语言
   ├─ functions/ + migrations/   后端与数据库源码
   ├─ scripts/                   本地模拟、增强数据生成、检查与发布脚本
   ├─ tests/                     单元测试与后端集成测试
   └─ package.json              开发、构建、测试命令
```

## 致谢

感谢 [AutumnVN/stelladb](https://github.com/AutumnVN/stelladb) 提供的数据与工具，感谢 [Sakurashiyo](https://github.com/Sakurashiyo) 对 React 重构、界面、多语言和 DPS 的贡献，以及所有帮助测试、反馈和整理资料的玩家。
