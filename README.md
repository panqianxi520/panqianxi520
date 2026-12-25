# 个人网站（Cloudflare Pages 可直接上传）

纯静态站点，零依赖、零构建，文件夹整个拖进 Cloudflare Pages 就能上线。

## 目录结构

```
site-demo/
├── index.html            # 首页（单页：Hero / 关于 / 作品 / 能力 / 联系）
├── 404.html              # 404 页面
├── favicon.svg           # 站点图标
├── _headers              # Cloudflare Pages 安全响应头 + 缓存
├── robots.txt            # 搜索引擎抓取规则
├── sitemap.xml           # 站点地图
└── assets/
    ├── css/style.css     # 全部样式，配色变量在文件顶部 :root
    └── js/main.js        # 导航菜单 / 滚动动画 / 进度条 / 回到顶部
```

## 部署（3 步）

1. 登录 `dash.cloudflare.com` → 左侧 **Workers & Pages** → **Create** → **Pages** → **Upload assets**。
2. 项目名填 `my-site`（会得到 `my-site.pages.dev`），把整个 `site-demo` 文件夹拖进去，点 **Deploy site**。
3. 项目内 **Custom domains** → **Set up a custom domain** → 输入你的域名 → **Activate domain**。

> 域名不在 Cloudflare 的，先按控制台提示把 NS 改到 Cloudflare，再回来绑定。

## 上线前替换清单

| 位置 | 原内容 | 换成 |
|---|---|---|
| `index.html` 标题 / 品牌 / 正文 | 你的名字、Y | 你的名字、姓氏首字母 |
| `index.html` 邮箱链接 | `hello@example.com` | 你的邮箱 |
| `index.html` GitHub 链接 | `https://github.com/` | 你的主页 |
| `favicon.svg` 第 3 行的 `Y` | `Y` | 首字母 |
| `robots.txt`、`sitemap.xml` | `example.com` | 你的域名 |

## 改配色

只改 `assets/css/style.css` 顶部：

```css
:root {
  --pink: #FFC0CB;        /* 主色 */
  --pink-deep: #F293A8;   /* 深一点的粉，用于进度条、焦点框 */
  --pink-soft: #FFF1F4;   /* 浅粉底，用于 hover、图标底 */
  ...
}
```

## 本地预览

直接双击 `index.html` 即可；或在该目录起一个本地服务：

```powershell
cd H:\mod\site-demo
npx serve .
```

## 二次修改后重新上线

- 网页手动上传：项目 → **Create deployment** → 重新拖文件夹。
- 命令行：`npx wrangler@latest pages deploy . --project-name=my-site`
