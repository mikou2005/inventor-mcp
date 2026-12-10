# 发布清单（可复用）

> 本清单记录 v1.3.0 完整走通一遍的真实流程（2026-12-08 → 12-09），包含全部踩坑。
> 环境实测：Windows PowerShell、node v26.14.0、npm 11.21.3。

## 0. 前提检查

- [ ] Windows + PowerShell（npm 的 2FA 浏览器认证需要真终端，见 2.1）
- [ ] npm 账号已开启 2FA，模式 **auth-and-writes**（通行密钥 / Security Key，不支持 Authenticator App）
- [ ] GitHub 仓库公开，带 `dsh-plugin` topic，`package.json` 里有 `dsh.bundle`
- [ ] 仓库创建已满 24 小时（市场 CI 会检查 fork/仓库年龄）
- [ ] 发布只走 `https://registry.npmjs.org`；镜像源（npmmirror 等）可读不可写

## 1. 构建与自测

```powershell
python tests\smoke.py        # 66 工具握手 + 包结构（不需要 Inventor）
node scripts\doctor.mjs      # 本机 Python 探测顺序 + venv 路径
npm pack                     # 在仓库根目录打包，产物 dsh-inventor-mcp-<ver>.tgz
```

打出来后核对：**43 个文件 / 1,011,183 字节 / tgz 630,475 字节**（v1.3.0 实测值，用来对齐后续）。

## 2. npm 发布（最大的坑区）

### 2.1 必须在“真终端”里跑

npm 的 web 2FA 只在**真 TTY** 下才会弹浏览器；以下写法都会直接失败：

- 被管道接住：`npm publish ... | Tee-Object ...`
- 在 agent / CI 的伪终端里执行（`process.stdin.isTTY` 为 false）

正确做法：**独立 PowerShell 窗口**里跑裸命令（不要重定向、不要管道）：

```powershell
cd dsh-inventor-mcp
npm publish .\dsh-inventor-mcp-1.3.0.tgz --registry=https://registry.npmjs.org
```

成功标志：窗口出现 `+ dsh-inventor-mcp@1.3.0`，registry 的 `dist-tags.latest` 指向 1.3.0。

### 2.2 2FA 与“暂存发布”的 0.0.0-stage 占位

npm 11.21 起，发布时的 2FA 会被**延后到浏览器确认**：

1. `npm publish` 先注册一个占位版本 **`0.0.0-stage`**
   （其 description 是 `Temporary package placeholder for staged publishing`）；
2. 浏览器弹出认证页 → 用通行密钥 / Windows Hello / 手机 passkey 确认；
3. 真实版本 1.3.0 才进入 registry，`dist-tags.latest` 更新为 1.3.0。

此时 `npm view dsh-inventor-mcp version` 可能短暂只返回 `0.0.0-stage`，**属正常**，等几秒刷新即可。
`npm stage list` 显示 `No staged packages found` 也正常（占位与正式版本是同一次流程的两步）。
`0.0.0-stage` 会永久留在 versions 列表里，无需也无法删除，不影响安装。

### 2.3 发布后验证

```powershell
# 1) 版本与完整性
npm view dsh-inventor-mcp dist-tags --json --registry=https://registry.npmjs.org
npm view dsh-inventor-mcp@1.3.0 dist --json --registry=https://registry.npmjs.org
#    v1.3.0 实测：fileCount 43，unpackedSize 1011183，
#    integrity sha512-aQKCStdRT5gXejjx/3v3v/JAPdSGu0UeWVzxdH4daGDtyE9Ml47CU9TvBbsMEkkt+uoYs13of24W/WRAFfjN9g==

# 2) 干净目录安装
$tmp = Join-Path $env:TEMP ('npmtest-' + (Get-Random))
New-Item -ItemType Directory $tmp | Out-Null
cd $tmp
Set-Content package.json '{ "name": "t", "private": true }' -Encoding UTF8
npm install dsh-inventor-mcp@1.3.0 --registry=https://registry.npmjs.org

# 3) 国内镜像同步（给国内用户）
npm install dsh-inventor-mcp@1.3.0 --registry=https://registry.npmmirror.com
```

### 2.4 后续版本

改 `package.json` 的 `version` → `npm pack` → 真终端 `npm publish`。
**市场条目会随 npm 版本号自动同步**（plugins.json 读取 `npm`/`version` 字段），不需要再提市场 PR。

## 3. GitHub Release

```powershell
git tag v1.3.0
git push origin main --tags
```

在 GitHub 建 Release `v1.3.0`，上传 `dsh-inventor-mcp-1.3.0.tgz` 作为附件。
（可选）市场条目若配置了 `tarball:` 字段，可指向该 Release 资产；不配也能从 npm 安装。

## 4. 首次收录进 dsh-market（只做一次）

市场**没有上传按钮**，收录 = 给 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提 PR 加一个条目文件。

### 4.1 条目文件

路径：`data/plugins/mikou2005__inventor-mcp.yml`（**一个插件一个文件**，单个 PR 最多 3 个插件）。

```yaml
url: https://github.com/mikou2005/inventor-mcp
name: mikou2005/inventor-mcp
category: tools
description:
  en: 'Connects a local Autodesk Inventor installation to DSH agents: 66 MCP tools for parametric parts, sketches and constraints, patterns, sheet metal with flat-pattern DXF, assemblies, drawings and STEP export, plus execute_python for custom COM automation. Zero-config: finds a Python 3.12+, builds its own venv and mounts on first start. Requires Windows and an installed, activated Inventor (2019 or later; 2024 and 2025 verified).'
  zh: '把本机已安装并激活的 Autodesk Inventor 接入 DSH：66 个 MCP 工具覆盖参数化零件、草图与约束、阵列、钣金展开 DXF、装配、工程图与 STEP 导出，并可用 execute_python 执行自定义 COM 脚本。零配置：首次启动自动寻找 Python 3.12+、创建私有 venv 并挂载。需要 Windows 与 Inventor（2019 及以上，实测 2024/2025）。'
icon: https://raw.githubusercontent.com/mikou2005/inventor-mcp/main/icon.png
```

规则要点：`url` 与仓库地址完全一致；文件名必须 `<owner>__<repo>.yml` 且正好在 `data/plugins/` 下一级；`category` 取固定清单一（本例 `tools`）；`icon` 用 GitHub 托管的位图（PNG，不接受 SVG）；`en` 描述必须单行。

### 4.2 两种提交方式

**A. 网页（最简单）**

1. fork 上游仓库 → 在 fork 的 `data/plugins/` 里 Add file → Create new file；
2. 粘贴条目，Commit changes 到 fork 的 `main`；
3. 上游仓库会提示 **Compare & pull request** → 填标题正文 → Create pull request。

**B. 命令行（推荐，适合仓库很大时）**

上游仓库约 **687 MB、1.5 万个条目文件**，全量 clone 很慢，用稀疏无 blob 克隆：

```powershell
git clone --filter=blob:none --sparse --depth 1 https://github.com/<你的账号>/awesome-dsh-plugin.git
cd awesome-dsh-plugin
git sparse-checkout set data/plugins
# 写入 data/plugins/mikou2005__inventor-mcp.yml
git config user.name  "mikou2005"
git config user.email "<github-id>+mikou2005@users.noreply.github.com"
git add data/plugins/mikou2005__inventor-mcp.yml
git commit -m "Add mikou2005/inventor-mcp"
git push origin main
```

然后在网页打开
`https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/compare/main...<你的账号>:main?expand=1`
→ Create pull request。

### 4.3 CI 与合并节奏（v1.3.0 实测）

| 时间（北京时间） | 事件 |
|---|---|
| 12-08 14:44 | PR #21767 创建，CI 立刻进入 queued |
| 12-08 15:32 | 维护者 Approve 后真正开始跑 |
| 12-08 16:14 | `PR check` success（约 40 分钟） |
| 12-08 16:15 | `Submission gate` success |
| 12-09 00:25 | 合并，0 评论 0 修改，一次通过 |

注意：

- 首次贡献者的 fork PR，`PR check` 默认要维护者点 **Approve and run** 才会开跑，队列里挂 1 小时属正常；
- CI 检查项：stale-fork 防护、条目路径/文件名、README 生成行是否配套、`awesome-lint`、build-site；
- 合并后站点详情页 `https://awesome-dsh-plugin.com/p/<owner>/<repo>/` 才会出现。

## 5. 发布后核验

- [ ] 市场详情页 HTTP 200，显示工具数量、安装按钮
- [ ] `plugins.json` 里有条目：`name` / `owner` / `category` / `npm` / `version` / `downloads`
  `https://awesome-dsh-plugin.com/plugins.json`
- [ ] 官方源与国内镜像都能 `npm install`（文件数与字节数一致）
- [ ] DSH 市场搜索 owner 或插件名能找到

## 6. 踩坑速查表

| 现象 | 原因 | 处理 |
|---|---|---|
| `E403 Two-factor authentication ... required` | 账号未开 2FA，或 granular token 无 bypass | 开 2FA（通行密钥）；改用真终端发布 |
| `EOTP ... requires a one-time password` 且无浏览器 | 非 TTY（管道 / agent shell） | 独立 PowerShell 窗口裸命令 |
| npm 2FA 页只给 “安全密钥”，扫码 App 卡在“正在连接其他设备” | npm 不支持 Authenticator App | 用手机浏览器扫码 / Windows Hello 的 passkey |
| `npm view` 只显示 `0.0.0-stage` | 暂存发布占位，正式版还没批 | 确认浏览器认证已完成，几秒后重查 |
| 发布后立刻 404 | 名称刚被占位，传播延迟 | 等 20 秒再查 |
| 市场 PR CI 长时间 queued | 首次贡献者等待 Approve + 上游队列拥堵 | 等维护者放行，不要重开 PR |
| 网页创建文件提示无权限 | 还没 fork | 先 fork 再新建文件 |
| 全量 clone 市场仓库太大 | 687 MB | `--filter=blob:none --sparse` |
