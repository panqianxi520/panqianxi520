# 游戏百科

纯静态站点（HTML + CSS + JS），零依赖、无需构建，部署在 GitHub Pages。

- 线上地址：<https://qixuesuwangui.dpdns.org/>（GitHub Pages）
- 仓库：`panqianxi520/panqianxi520`，分支 `main`，根目录直接发布；改完推送到 `main`，约 1 分钟后生效
- 账号 / 投稿 / 审核依赖 **WorkBuddy 云服务**（`wbapp_uL47VLdzdxPnIZ15SZ18q3`）：
  - WorkBuddy 托管副本：<https://game-wiki-51349.app.workbuddy.host/?sharecode=G76B3RLCWD>（发布管理在 WorkBuddy 的「设置—数据管理—应用」）
  - 该副本同时承载 `cloud-bridge.html`，供自定义域名跨域调用云数据库函数（见下文「跨域通信桥」）

## 目录结构

```
.
├── index.html                 首页（首页 / mod与修改器 / 社区 / 修改器工具 / 词条 / 栏目 / 联系）
├── mods.html                  MOD 站点集合页（18 个站点 + 搜索 + 分类筛选 + 登录/投稿/审核弹窗）
├── trainers.html              修改器工具集合页（7 个修改器/训练器/CE 脚本站，复用同一套投稿审核流程）
├── community.html             社区页（登录用户可发帖；作者或站长可从帖子右上角 ⋯ 删除）
├── cloud-bridge.html          云服务通信桥（自包含：内联 SDK 与公开配置，只响应白名单来源）
├── 404.html                   404 页（样式内联，任意路径都正常显示）
├── CNAME                      GitHub Pages 自定义域名：qixuesuwangui.dpdns.org
├── _headers                   响应头（Cloudflare Pages 用；GitHub Pages 忽略）
├── robots.txt                 抓取规则 + sitemap 地址
├── sitemap.xml                站点地图（首页 / mods.html / trainers.html / community.html）
├── favicon.svg                站点图标
├── README.md                  本文件
└── assets
    ├── css
    │   ├── style.css          全站样式，配色变量在文件顶部 :root
    │   └── mods.css           mods.html 与 community.html 的专用样式（搜索、卡片、账号与弹窗、社区帖子）
    ├── js
    │   ├── main.js            公共交互（进度条 / 菜单 / reveal / 回顶 / 年份）
    │   ├── sites.js           mods.html 搜索 + 分类筛选；refresh() 供动态卡片重建索引
    │   ├── cloud-config.js    云服务公开配置（endpoint / publishableKey / bridgeSharecode）
    │   ├── auth.js            跨页账号核心：登录/注册、个人资料、红底角标、投稿/审核/申诉（mods.html 与 trainers.html）
    │   ├── community.js       community.html 帖子列表 / 发帖配图 / ⋯ 删除
    │   └── stats.js           首页实时统计（50ms 刷新数字与炫彩循环，后端低频同步）
    ├── vendor
    │   └── workbuddy-cloud-sdk.global.js   官方云服务 SDK（IIFE 构建的本地副本）
    ├── img/sites/             各 MOD 站点原版图标（本地化，文件名 = 卡片 slug）
    └── img/trainers/          各修改器工具站点原版图标（本地化，文件名 = 卡片 slug）
```

## mods.html 搜索与筛选

- 搜索框实时过滤：空格分词（AND），匹配站点名、域名、简介、标签、`data-keywords` 和分类名。
- 分类按钮：全部 / 综合站 / 我的世界 / 单游戏专区 / 工具与整合 / 中文站 / 成人向。
- 地址栏可带参数分享结果：`mods.html?q=我的世界&cat=mc`。
- 无结果时显示空状态与「清空搜索与筛选」按钮；按 Esc 也可清空搜索。

## 账号、投稿与审核（云服务）

### 规则

- 任何访客都能看站点列表；**注册 / 登录后**即可点击列表末尾的「收录更多」卡片提交新的 MOD 站点。
- 新提交状态为 `pending`（待审核）：不会公开显示，也不会被搜索到。
- 站长管理员登录后，页头出现「**审核**」按钮（有**红底白描数字角标**：待审核 + 待复审数量，每 30 秒自动刷新，新投稿/申诉会及时亮起）：弹窗里逐条「通过 / 不通过」。
  - 通过 → `approved`，立即作为「社区收录」卡片出现在列表里（可被搜索、按分类筛选）。
  - 不通过 → `rejected`，不显示。
  - 审核弹窗顶部可切换 **待审核 / 申诉复审 / 已通过 / 未通过** 四个标签；每条投稿都带「删除」（点一次变「确认删除」，4 秒内再点一次才真正删除，防误触）。删除后公开列表同步移除，同域名可重新提交。
  - 投稿弹窗填好站点网址后，**自动获取原站图标**并预览（预览方块 56px，像桌面图标一样大小）；也可点「上传自己的图标」选本地 PNG / JPG / WebP / ICO（≤2MB，自动裁成 128px 方图存库，可点「恢复自动获取」换回）。审核卡片、公开卡片优先显示上传的图标。
  - 被「未通过」的投稿：作者点页头「我的投稿」，在未通过的卡片里写申诉理由（5–200 字）提交 → 状态变为 `appealed`（申诉中）；站长在「申诉复审」标签里点「通过」→ `approved` 并公开显示，点「不通过」→ 回到 `rejected`。每条投稿最多申诉 3 次（服务端限制）。

### 个人资料与社区

- 点击页头的头像/昵称区打开「个人资料」：上传头像后进入**裁剪弹窗**（圆形预览可拖动调整位置、滑块 1–3× 缩放、输出尺寸可选 96 / 128 / 160 / 256，保存时自动压缩为 PNG/WebP，≤150000 字符），头像显示在页头与社区帖子中，也可「恢复默认」；可修改昵称，但**只能包含中文、字母、数字（1–16 位，不含特殊符号与空格），15 天内只能修改一次**（冷却时间存服务端，弹窗显示下次可修改时间并禁用输入）。
- 「社区」栏目位于导航「mod与修改器」之后（`community.html`）：登录用户可发帖（标题 2–60 字，正文 5–2000 字，每人每天最多 30 帖），**可附带一张图片**（PNG / JPG / WebP ≤5MB，前端自动缩至最长边 1200px 并压缩为 WebP/JPEG，≤430000 字符；帖子里点图片可看大图）；帖子右上角「⋯」里有「删除帖子」（点一次变「确认删除」防误触），作者可删自己的帖子，站长可删任意帖子。
- 「修改器工具」栏目位于导航「社区」之后（`trainers.html`）：收录 7 个修改器、训练器与 CE 脚本站（Game-Cheats-Manager、FLiNG Trainer、小幸修改器、The Cheat Script、Wand、Cheat Evolution、FearLess Cheat Engine），**整套搜索、分类筛选、原站图标、自动获取/上传图标、登录投稿、站长审核/删除/申诉复审机制与 MOD 集合页完全共用**，通过 `site_submissions.board`（`mods` / `trainers`）区分两个板块；审核弹窗与「我的投稿」会显示板块标签，红底角标统计两个板块的待审与待复审总数。

### 首页实时统计

- 首页大 G 卡片右侧显示 **当前在线人数 / 历史累计访问次数 / 历史累计访问人数**，字体颜色整体炫彩循环（HSL 色相每 50ms 递进），数字与颜色**每 0.05 秒刷新一次**。
- 为避免高频请求打爆后端，真实数据由云端每 2–5 秒同步一次（首次访问上报 + 每 5 秒在线心跳 + 每 2 秒拉取统计），50ms 定时器负责平滑逼近真实数值与炫彩渐变。
- 访客用本地随机持久 ID（`localStorage.gw_visitor_id`）区分：30 秒内有心跳的独立访客计入“当前在线”；每次页面加载计 1 次访问；同 ID 只计 1 位累计访客。

### 数据结构（WorkBuddy 云数据库 · PostgreSQL）

| 对象 | 说明 |
|---|---|
| `app_users` | 用户：`username`（唯一，忽略大小写）、`display_name`（中文/字母/数字 1–16）、`password_hash`（pgcrypto bcrypt）、`avatar_data`（头像 data URL，可空）、`display_name_updated_at`（昵称上次修改时间，15 天冷却）、`role`（`user` / `admin`） |
| `app_sessions` | 会话：`token_hash`（只存 SHA-256）、`user_id`、`expires_at`（30 天） |
| `site_submissions` | 投稿：`board`（`mods` / `trainers`）、`name`、`url`、`domain`（去 www、小写，pending/approved/appealed 期间唯一）、`description`、`category`、`tags[]`、`icon_data`（上传的自定义图标 data URL，可空）、`status`（pending/approved/rejected/appealed）、`appeal_reason`、`appeal_count`、`appealed_at`、`submitted_by`、`reviewed_by`、`reviewed_at` |
| `community_posts` | 社区帖子：`user_id`、`title`、`content`、`image_data`（可选配图 data URL）、`created_at` |
| `site_stats` | 站点累计统计（单行 id=1）：`total_views`、`total_visitors`、`updated_at` |
| `site_visitors` | 独立访客去重：`visitor_id`、`first_seen`、`last_seen` |
| `site_online` | 在线心跳：`visitor_id`、`last_seen`（30 秒内算在线） |
| RPC | `api_register` `api_login` `api_logout` `api_me` `api_update_profile` `api_update_avatar` `api_get_stats` `api_track_visit` `api_heartbeat` `api_list_sites`（mods） `api_list_sites_board`（按板块） `api_submit_site`（8 参数带 `p_icon` 与 `p_board`；旧 7 / 6 参数重载保留兼容） `api_my_submissions` `api_appeal_submit` `api_admin_list`（支持 `appealed` / `all`，含 `board`） `api_admin_review`（待审核与申诉中都可审） `api_admin_delete` `api_list_posts` `api_create_post`（4 参数带 `p_image`；旧 3 参数重载保留兼容） `api_delete_post` |

- 七张表全部开启 RLS，且**不向 `anon` / `authenticated` 授予任何表权限**；浏览器无法直接读写表，只能调用受控的 `SECURITY DEFINER` 函数。
- 审核权限在服务端校验：`api_admin_*` 内部校验会话对应的 `role = 'admin'`，普通用户调用返回 `forbidden`。
- 密码只在数据库内做 bcrypt 校验；浏览器只保存登录后签发的 64 位随机会话令牌（localStorage）。
- 站长账号初始化方式：在云数据库执行 `INSERT INTO app_users(username, display_name, password_hash, role) VALUES ('你的站长用户名', '站长昵称', crypt('你的密码', gen_salt('bf', 10)), 'admin')`。站长账号与密码由站长本人保管，不要写进仓库或公开页面。

### 前端

- `assets/js/auth.js`：跨 `mods.html`、`trainers.html` 与 `community.html` 共用的账号核心 —— 页头账号区（含头像/昵称入口、红底白描待审角标）、登录/注册弹窗、个人资料弹窗；在站点页还包含投稿弹窗（图标预览/上传）、审核弹窗、我的投稿与申诉弹窗，按 `<body data-board="mods|trainers">` 自动加载对应板块的已通过站点并给新投稿打板块标签。对外暴露 `window.GameWikiAuth`（`rpc` / `getUser` / `onChange` / `toast` / `openAuth`）供社区页复用；社区收录卡片加入网格后调用 `window.GameWikiSites.refresh()`，让搜索与分类把新卡片一起算进去。
- `assets/js/community.js`：社区帖子列表、发帖弹窗（含可选配图上传/压缩/预览）、图片点击大图 `#imageLightbox`、右上角「⋯」菜单与二次确认删除；作者与站长可删，其它用户不显示「⋯」。
- 头像上传与个人资料：上传文件后进入 `#cropModal`（canvas 拖动 + 缩放 + 96/128/160/256 输出尺寸），产出 PNG/WebP data URL 存 `avatar_data`；昵称改动写 `display_name_updated_at`，服务端拒绝 15 天内再次修改（`name_cooldown` 并返回 `next_change_at`），前端展示下次可修改时间并禁用输入。
- 站点图标共用 `createLogoTile(name, domain, icon)`：有上传的 `icon_data` 直接显示；否则先请求 `https://<域名>/favicon.ico`（原站原图），失败改用 `favicon.im`，都失败回退到首字母色块。投稿弹窗里的自动预览走同一顺序。
- 投稿图标上传：前端用 canvas 居中裁成 128×128 PNG（超过约 130KB 依次降级 WebP / 96 / 64），以 `data:image/*;base64` 存入 `icon_data`（服务端校验类型白名单与长度上限 160000）；公开卡片的 56px 图标块直接显示它。
- `assets/js/stats.js`：首页统计面板；复用云桥传输，首次上报 `api_track_visit`、每 5 秒 `api_heartbeat`、每 2 秒 `api_get_stats`，`setInterval(..., 50)` 刷新数字与炫彩 HSL 颜色。
- 列表请求带递增序号（`sitesLoadSeq` / `reviewLoadSeq` / `mySubsLoadSeq` / `pendingSeq`），快速切标签或连续操作时旧响应不会覆盖新列表。
- 静态列表（18 个站点）不变；社区投稿动态追加在列表末尾、「收录更多」卡片之前。

### 跨域通信桥（为什么需要）

WorkBuddy 云服务只允许 **已发布域名** 和 `localhost` 作为请求来源（`Origin`），`qixuesuwangui.dpdns.org` 直接请求会被 403 拒绝。因此：

- 在 `localhost` 本地调试：`auth.js` 直接用 SDK 调云数据库（允许）。
- 在 `qixuesuwangui.dpdns.org`：页面嵌入一个不可见的 iframe，加载 `https://game-wiki-51349.app.workbuddy.host/cloud-bridge.html?sharecode=...`，由它（Origin 为已发布域名）代替调 RPC，结果经 `postMessage` 返回；`cloud-bridge.html` 只响应白名单里的 `qixuesuwangui.dpdns.org` 来源。
- `cloud-bridge.html` 是自包含的（内联 SDK + 公开配置），不依赖任何额外资源，也不在 iframe 里使用 Cookie。

> 重新发布 WorkBuddy 副本后，如果分享链接里的 `sharecode` 变了，要同步更新 `assets/js/cloud-config.js` 的 `bridgeSharecode` 并推送到 GitHub。
> 改动 `cloud-config.js` 后，需要重新生成 `cloud-bridge.html`（保持两处配置一致）并重新发布 WorkBuddy 副本。

## 新增一个 MOD 站点（照着做即可）

**1. 取原站图标，存成本地 PNG**

- 顺序：优先站点 HTML 里声明的 `icon` / `apple-touch-icon`，其次 `/favicon.ico`，最后用 `favicon.im` 镜像。
- 统一存成 `assets/img/sites/<slug>.png`（透明底，边长 ≤ 128，脚本会自动缩放）。
- 如果原站只给 16px 图标：在卡片的 `.site-logo` 上加 `is-small` 类（56px 方框里正好按 2 倍整数放大，不发虚）。
- 快捷脚本（工作区里，不会上传到网站）：

  ```powershell
  python H:\mod\tools\fetch_site_icon.py <域名> <slug>
  # 例：python H:\mod\tools\fetch_site_icon.py www.example.com example
  ```

**2. 在 `mods.html` 的 `#siteGrid` 里复制一张站点卡片**

```html
<article class="site-card reveal" data-cats="mc" data-keywords="关键词 空格分隔 含英文名和游戏名">
  <div class="site-head">
    <span class="site-logo" aria-hidden="true">
      <img src="assets/img/sites/<slug>.png" alt="" width="56" height="56" loading="lazy" decoding="async"
           onerror="this.closest('.site-logo').classList.add('is-fail')">
      <span class="site-logo-fallback">首字母</span>
    </span>
    <div class="site-title">
      <h3>站点名 <span class="site-alias">别名 / 定位</span></h3>
      <p class="site-url">www.example.com</p>
    </div>
    <span class="site-no" aria-hidden="true">19</span>
  </div>
  <p class="site-desc">一两句话说明它擅长什么、怎么用、要注意什么。</p>
  <ul class="site-tags" aria-label="站点特点">
    <li>标签一</li>
    <li>标签二</li>
  </ul>
  <div class="site-foot">
    <a class="btn" href="https://www.example.com/" target="_blank" rel="noopener noreferrer">访问 XXX ↗</a>
    <span class="site-note">国外站点 · 首次打开可能偏慢</span>
  </div>
</article>
```

**3. 同步三个数字**

- 卡片序号 `site-no`（`01`…`19`）。
- 页首简介里的「已收录 18 个站点」。
- 搜索框旁默认计数 `共 18 个站点`（`#siteCount` 的初始文本）。

**4. 自检**

- 搜站点中文名 / 英文名 / 游戏名各一次，确认能搜到。
- 点对应分类能出现，点「全部」能回来。
- 输入乱码出现空状态，点「清空搜索与筛选」恢复。
- 图标能正常加载（断网时显示首字母兜底，不出现裂图）。

### 分类代码（`data-cats`，多个用空格分隔）

| 代码 | 分类按钮 |
|---|---|
| `general` | 综合站 |
| `mc` | 我的世界 |
| `game` | 单游戏专区 |
| `tool` | 工具与整合 |
| `cn` | 中文站 |
| `adult` | 成人向 |

### 写作约定

- 每个站点都写清：**它是什么 / 适合谁 / 注意什么**（注册、前置工具、版本、分级、封号风险等）。
- 国内站点 `site-note` 写「国内站点 · 访问较快」；国外站点写「国外站点 · 首次打开可能偏慢」。
- 成人向站点在标题别名、标签、note 里都标明 `18+`，简介里写清需注册与年龄分级。

## 图标来源说明

`assets/img/sites/` 下均为各站点公开的 favicon / touch icon 原图，仅作导航识别用途；站点名称与图标归各自所有者所有。抓取时统一转成 PNG 存在本地，页面运行时不请求任何第三方图标服务，也不依赖外网字体或 CDN。
