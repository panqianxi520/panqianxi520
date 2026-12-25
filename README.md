# 游戏百科

纯静态站点（HTML + CSS + JS），零依赖、无需构建，部署在 GitHub Pages。

- 线上地址：<https://qixuesuwangui.dpdns.org/>
- 仓库：`panqianxi520/panqianxi520`，分支 `main`，根目录直接发布
- 改完推送到 `main`，约 1 分钟后自动生效

## 目录结构

```
.
├── index.html                 首页（首页 / mod与修改器 / 词条 / 栏目 / 联系）
├── mods.html                  MOD 站点集合页（18 个站点 + 搜索 + 分类筛选）
├── 404.html                   404 页（样式内联，任意路径都正常显示）
├── CNAME                      GitHub Pages 自定义域名：qixuesuwangui.dpdns.org
├── _headers                   响应头（Cloudflare Pages 用；GitHub Pages 忽略）
├── robots.txt                 抓取规则 + sitemap 地址
├── sitemap.xml                站点地图（首页 + mods.html）
├── favicon.svg                站点图标
├── README.md                  本文件
└── assets
    ├── css
    │   ├── style.css          全站样式，配色变量在文件顶部 :root
    │   └── mods.css           mods.html 专用样式（搜索、筛选、站点卡片）
    ├── js
    │   ├── main.js            公共交互（进度条 / 菜单 / reveal / 回顶 / 年份）
    │   └── sites.js           mods.html 搜索 + 分类筛选
    └── img/sites/             各站点原版图标（本地化，文件名 = 卡片 slug）
```

## mods.html 搜索与筛选

- 搜索框实时过滤：空格分词（AND），匹配站点名、域名、简介、标签、`data-keywords` 和分类名。
- 分类按钮：全部 / 综合站 / 我的世界 / 单游戏专区 / 工具与整合 / 中文站 / 成人向。
- 地址栏可带参数分享结果：`mods.html?q=我的世界&cat=mc`。
- 无结果时显示空状态与「清空搜索与筛选」按钮；按 Esc 也可清空搜索。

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
