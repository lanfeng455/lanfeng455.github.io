# 朋友们的回忆 · 私密回忆录

相册式回忆录，包含：

- 暖白美术馆墙面 + 克莱因蓝 + 画框铭牌。
- 左侧美术馆式画框网格，右侧紧凑时间轴。
- 每件作品下方有说明铭牌：描述（2 行省略）+ 日期；没有描述时只显示日期。
- 点击图片/视频打开详情弹窗。
- 朋友通过 Cloudflare Access 邮箱验证进入。
- 网页内投稿图片/短视频 + 可选介绍。
- 站长审核后才会出现在相册里。
- 媒体存放在私有 R2，只通过受 Access 保护的接口输出。

> 当前仓库里是**完整前端 + Cloudflare Workers / Pages Functions 代码**，但后端资源需要按下面步骤在 Cloudflare 创建并绑定后才会生效。  
> 记得先 `commit` 并 `push` 到 GitHub，Cloudflare 才能拉到最新代码。
>
> **完全零基础、需要照着点？请看 [部署指南.md](./部署指南.md)。**  
> 下面的第 3 节是速查版，详细解释和报错排查都在部署指南里。
>
> **如果 Create application 菜单没有 Pages**，请看部署指南的 **4.5 Workers 路线**。  
> 项目已经包含 `memories/worker.js` 和 `memories/wrangler.jsonc`，可以直接用 Workers Static Assets 部署。
>
> **Workers 的 Access 快速弹窗只有 Cloudflare account / Email domain**，不能直接填单个邮箱。  
> 先选 **Cloudflare account** 完成创建，然后去 **Zero Trust → Access → Applications → Policies** 添加 `Allow + Emails` 策略，详见部署指南 4.7。

---

## 1. 预览

### 静态演示（不需要 Cloudflare）

直接双击：

```text
memories/index.html
```

或本地起静态服务器：

```bash
python -m http.server 8000
```

访问：

```text
http://localhost:8000/memories/?demo=1
```

> `file://`、`*.github.io`、或带 `?demo=1` 时使用 `DEMO_MEMORIES` 假数据，不会调用后端。

### 真实接口（需要先部署 Cloudflare）

在 `memories/` 目录下：

```bash
npx wrangler pages dev .
```

按提示打开 `http://localhost:8788`。本地开发需要 `.dev.vars` 和 D1/R2 绑定，见第 4 节。

---

## 2. 目录结构

```text
memories/
├─ index.html                 # 回忆录页面
├─ style.css                  # 页面样式
├─ app.js                     # 相册、时间轴、详情、投稿
├─ admin.html                 # 站长审核页
├─ admin.css
├─ admin.js
├─ worker.js                  # Workers Static Assets 入口
├─ wrangler.jsonc             # Workers 部署配置
├─ schema.sql                 # D1 表结构
├─ 部署指南.md                # 零基础部署步骤
├─ wrangler.example.toml      # Pages / D1 / R2 配置示例
├─ _headers                   # 静态资源安全头
├─ .dev.vars.example          # 本地开发环境变量示例
├─ .assetsignore              # 尽量排除非静态文件
├─ functions/
│  └─ api/
│     ├─ _utils.js            # Access 身份、校验、哈希等
│     ├─ memories.js          # GET 已通过审核的回忆
│     ├─ submit.js            # POST 投稿
│     ├─ whoami.js            # GET 当前 Access 邮箱 / 管理员诊断
│     ├─ media/[key].js       # GET 私有媒体（支持 Range）
│     └─ admin/
│        ├─ list.js           # GET 审核列表
│        └─ moderate.js       # POST 通过 / 拒绝 / 删除
├─ fonts/                     # Cormorant Garamond
└─ assets/                    # 示例图片、示例视频、favicon
```

---

## 3. 部署到 Cloudflare（速查版）

> **第一次部署、完全没接触过 Cloudflare？先看 [部署指南.md](./部署指南.md)。**  
> 下面是给已经理解流程的人看的速查版。
>
> **Cloudflare 新 UI 可能没有 Pages 入口**：这时用部署指南的 **4.5 Workers 路线**。  
> Workers 路线不需要 Pages 的 `wrangler.example.toml`，而是使用 `memories/wrangler.jsonc` + `memories/worker.js`。

### 3.1 创建 R2 和 D1

1. 登录 Cloudflare Dashboard。
2. **R2** → 创建 bucket：`memories-media`。
   - **不要开启公开访问**，不要使用 `r2.dev` 链接。
   - 媒体只通过 `/api/media/:key` 输出。
3. **D1** → 创建数据库：`memories-db`。
4. 在 D1 的 SQL 控制台执行 `schema.sql`。

### 3.2 创建 Pages 项目

> 用 Dashboard 的 GitHub 集成部署时**不需要** `wrangler.toml`，绑定直接在 Dashboard 里配置即可。

推荐用 Cloudflare 的 GitHub 集成：

1. **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
2. 选择仓库 `lanfeng455/lanfeng455.github.io`。
3. 项目根目录填 `memories`。
4. 构建命令填 `exit 0`（不做实际构建，但让 Pages 处理 Functions）。
5. 构建输出目录填 `.`。
6. 部署。

部署后绑定资源：

- **Settings → Bindings**：
  - D1 database：变量名 `DB`，选择 `memories-db`。
  - R2 bucket：变量名 `MEDIA`，选择 `memories-media`。
- **Settings → Variables and Secrets**：
  - `ADMIN_EMAIL`：你的邮箱，例如 `you@example.com`（加密 secret）。
    - 支持多个管理员，用逗号分隔，例如 `owner@163.com,backup@qq.com`。
  - `ENVIRONMENT`：`production`（普通变量）。
- **添加绑定或变量后，必须重新部署**（Deployments → Retry deployment），否则不生效。

### 3.3 配置 Cloudflare Access

1. **Zero Trust → Integrations → Identity providers**：
   - 添加 **One-time PIN** 登录方式。
2. **Access → Applications** → 创建 self-hosted 应用：
   - 域名：你的 Pages 域名（`xxx.pages.dev`）或自定义域名。
   - 策略：`Allow`，Include → Emails，填入朋友们的邮箱。
   - 这样朋友输入邮箱、收一次性 PIN，就能进入。
3. **可选：再加一条管理员策略**：
   - 同一个应用或新建应用，路径：
     - `/admin*`
     - `/api/admin/*`
   - 策略只允许 `ADMIN_EMAIL` 对应的邮箱。
   - `pages.dev` 的路径级 Access 比较绕，**不做也可以**：`admin` API 会检查 `ADMIN_EMAIL`，朋友只能看到“没有管理权限”。

> `pages.dev` 上启用 Access 需要按 Cloudflare 官方 Known issues 做一次额外配置（把 preview 通配符改成具体域名）。如果嫌麻烦，绑定一个自定义域名会更干净。
>
> **重要**：整个 Pages 站点（包括预览 URL）都应放在 Access 后面。Functions 信任 Access 注入的身份头；如果某个预览 URL 绕过了 Access，就可能被伪造身份。

### 3.4 首次测试

1. 打开私密站，用朋友邮箱登录。
2. 投稿一张图片 / 一段短视频。
3. 打开 `/admin.html`，用站长邮箱登录。
4. 在「待审核」里点「通过」。
5. 回到相册，刷新，应该能看到这条回忆。
6. 再测试「下架」和「删除」。

---

## 4. 本地开发

复制配置和环境变量：

```bash
cp wrangler.example.toml wrangler.toml
cp .dev.vars.example .dev.vars
```

Windows PowerShell：

```powershell
Copy-Item wrangler.example.toml wrangler.toml
Copy-Item .dev.vars.example .dev.vars
```

`wrangler.toml` 里的 `database_id` 换成真实 D1 ID；`wrangler.toml` 已加入 `.gitignore`，不会提交。

`.dev.vars` 填写：

```text
ENVIRONMENT=development
DEV_EMAIL=you@example.com
ADMIN_EMAIL=you@example.com
```

`ENVIRONMENT=development` 时，Functions 在没有 Access 的本地环境会用 `DEV_EMAIL` 作为登录身份。**不要在生产环境设置这个值。**

初始化本地 D1：

```bash
npx wrangler d1 execute memories-db --local --file=schema.sql
```

本地运行（Pages 路线）：

```bash
npx wrangler pages dev .
```

Workers 路线本地运行：

```bash
npx wrangler dev
```

Workers 本地开发需要在 `wrangler.jsonc` 里补 D1/R2 绑定，或通过 Wrangler 参数传入。  
本地数据默认保存在 `.wrangler/state`。

---

## 5. API

| 方法 | 路径 | 说明 |
|---|---|---|
| `GET` | `/api/memories` | 已通过审核的回忆 |
| `POST` | `/api/submit` | 投稿：multipart（author/date/message/file/poster） |
| `GET` | `/api/media/:key` | 私有媒体，支持 Range |
| `GET` | `/api/admin/list?status=` | 审核列表（仅站长） |
| `POST` | `/api/admin/moderate` | `{ id, action: "approve" \| "reject" \| "delete" }`（仅站长） |

### 上传限制

- 图片：JPG / PNG / WebP / GIF，≤ 15 MB。
- 视频：MP4 / WebM / MOV，≤ 50 MB。
- 视频可附带一张自动截取的封面图。
- 图片会在浏览器端压缩成 WebP（最长边 2000 px），并去除 EXIF。
- iPhone 的 HEIC 照片：浏览器支持时会在上传前自动转成 WebP；如果转换失败，请导出为 JPG 再上传。
- 每位朋友每天最多 10 次投稿；管理员不受次数限制（文件大小限制仍然生效）。

> 50 MB 是考虑到 Workers 免费版内存与请求体限制。视频更大时，后续可以改成 R2 预签名直传，或让朋友发 B 站链接。

---

## 6. 安全与隐私

- R2 bucket 必须保持**私有**，不要用公开 `r2.dev` 链接。
- 整个 Pages 站点（含 preview URL）必须放在 Cloudflare Access 后面。
- `ADMIN_EMAIL` 只放在 Pages secret 里，不写进前端。
- `.dev.vars` 已在 `.gitignore` 中，不要提交。
- 媒体接口会检查 Access 身份，未登录返回 401。
- 管理接口除 Access 外，还会检查 `ADMIN_EMAIL`。
- 公共 GitHub Pages 首页暂时没有加入口链接；等私密站部署验证后再加。

---

## 7. 已知限制

- 视频不做转码；浏览器兼容性取决于源文件编码，推荐 H.264 MP4。
- 单视频 ≤ 50 MB；更长的视频建议外链。
- 免费 R2 10 GB，视频多了要压缩或清理。
- `pages.dev` 上 Access 需要按 Known issues 额外配置。
- 国内访问 Cloudflare 的稳定性需要实测。

---

## 8. 下一步

- 部署 Cloudflare 资源并测试真实投稿。
- 在公开 GitHub Pages 首页加入「回忆录」入口卡片。
- 可选：绑定自定义域名、加访问统计、D1/R2 备份。
