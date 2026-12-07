# 发布到 dsh-market —— 操作清单

本目录的产物：

| 文件 | 用途 |
|---|---|
| `dsh-inventor-mcp-1.3.0.tgz` | npm 包 / GitHub Release 资产 / `install_bundle` 的 tarball 规格 |
| `dsh-inventor-mcp-1.3.0-repo.zip` | 仓库源码（含 `.github/workflows/ci.yml`、随包 Python 源码 `runtime/ext`） |
| `market-entry.yml` | 投给 awesome-dsh-plugin 的目录条目（1.3.0 文案、图标已改 png） |

> 关键前提：DSH 插件市场（dshmarket）**没有上传按钮**。收录 = 在
> [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 提 PR 加一个
> `data/plugins/<owner>__<repo>.yml`；市场每次打开会重拉 `https://awesome-dsh-plugin.com/plugins.json`。
> 硬性条件：公开 GitHub 仓库、`package.json` 里有 `dsh.bundle`、仓库有 `dsh-plugin` topic、
> 仓库创建满 1 天、真实可用代码、category 取固定清单。

## 第 1 步：更新 GitHub 仓库（必须）

```bash
# 本地已有 clone 时
unzip dsh-inventor-mcp-1.3.0-repo.zip -d /tmp/rel     # 解压内容直接覆盖到仓库根
rsync -a --delete --exclude .git --exclude node_modules /tmp/rel/ ./
git add -A
git commit -m "v1.3.0: zero-config bundle (Python discovery + venv provisioning + DSH mcp-client)"
git tag v1.3.0
git push origin main --tags
```

然后在 GitHub 建 release `v1.3.0`，把 `dsh-inventor-mcp-1.3.0.tgz` 作为附件上传（市场的 tarball 来源会用它）。

发版前自检：

```powershell
python tests\smoke.py        # 66 工具握手 + 包结构（不需要 Inventor）
node scripts\doctor.mjs      # 打印本机 Python 探测顺序和 venv 路径
```

## 第 2 步：npm 发布（可选，但市场对 npm 有加成）

包名 `dsh-inventor-mcp` 目前**未被占用**（registry 返回 404），可以直接用。

```powershell
# 1. 登录官方 registry（公司 .npmrc 若指向镜像，必须显式覆盖）
npm login --registry=https://registry.npmjs.org

# 2. 发布 tgz（不需要 npm pack 重打）
npm publish .\dsh-inventor-mcp-1.3.0.tgz --registry=https://registry.npmjs.org
```

注意：

- 镜像源（npmmirror 等）**不能发布**，必须走 `registry.npmjs.org`。
- 开了 2FA 的账号需要一个 bypass-2FA 的 granular token（npm 网页 → Access Tokens），否则会卡在 6 位验证码。
- 首次发布后的约 20 分钟内，registry 上会先出现 `0.0.0-stage` 占位版本，属正常现象。
- `package.json` 的 `repository` 已指回 `mikou2005/inventor-mcp`，市场才能把 npm 包与仓库关联。

## 第 3 步：收录进市场（awesome-dsh-plugin）

1. fork `awesome-dsh-plugin/awesome-dsh-plugin`。
2. 把 `market-entry.yml` 复制成 `data/plugins/mikou2005__inventor-mcp.yml`（**一个插件一个文件**）。
3. 提 PR（一个 PR 最多 3 个插件）。

条目已按目录规则写好：`url` 与仓库地址完全一致、`name: mikou2005/inventor-mcp`、
`category: tools`、中英文描述、`icon` 指向 main 分支的 `icon.png`（位图，SVG 不被接受）。

## 第 4 步（可选）：自建索引，跳过审核

内网或想立刻生效时，可以用自定义索引（format 1），把自己的 `plugins.json` 挂到任意 https 地址：

```json
{
  "format": 1,
  "title": "内部插件",
  "metadata": { "categories": { "tools": "工具" } },
  "plugins": [
    {
      "name": "inventor-mcp",
      "title": { "en": "Inventor MCP bridge", "zh": "Inventor 建模桥接" },
      "description": {
        "en": "Connect Autodesk Inventor 2019-2027 to DSH agents: 66 modelling tools, zero-config.",
        "zh": "把 Autodesk Inventor 2019–2027 接入 DSH：66 个建模工具，装好即用。"
      },
      "author": "mikou2005",
      "homepage": "https://github.com/mikou2005/inventor-mcp",
      "repository": { "url": "https://github.com/mikou2005/inventor-mcp" },
      "metadata": { "category": "tools", "keywords": ["inventor", "cad", "mcp"] },
      "versions": [
        {
          "version": "1.3.0",
          "publishTimestamp": 1796390400,
          "source": {
            "type": "git",
            "url": "https://github.com/mikou2005/inventor-mcp",
            "commit": "<v1.3.0 的 40 位小写 commit SHA>"
          },
          "engines": { "dsh": ">=0.2.0" }
        }
      ]
    }
  ]
}
```

`source.type` 也可用 `npm`（可带 `registry`）。索引里的相对 icon 只能解析到索引同源或 https 地址。

## 安装后的自检（给用户 / 评审）

1. DSH 的插件列表里出现 **Inventor MCP bridge**；
2. 重启 DSH，等 1–2 分钟（首次建 venv、装 `mcp[cli]` + `pywin32`）；
3. 会话里应出现 66 个 `mcp__inventor__*` 工具；没有的话调 `inventor_mcp_status`；
4. 打开 Inventor → `connect()` → `create_document` → `create_sketch` → `extrude`；
5. venv 位置：`%LOCALAPPDATA%\dsh-inventor-mcp\venv`；可删掉让插件重建。
