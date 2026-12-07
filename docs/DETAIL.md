![Inventor MCP 桥接](preview.svg)

通过 [inventor-mcp-server](https://pypi.org/project/inventor-mcp-server/)（66 个工具）把 Autodesk Inventor 交给智能体：
`connect` → `create_document` → `create_sketch` → 画几何 → `extrude` / `revolve` → `save_document`。

## 它是怎么启动的

本插件是一个 Cordis 插件（`index.js`），不靠写死的解释器路径：

1. 找 Python 3.12+：DSH 自带运行时 → `%USERPROFILE%\.dsh\dsh-runtimes\*` → `C:\Python312…314` → `py -3` / PATH 上的 `python`
2. 在 `%LOCALAPPDATA%\dsh-inventor-mcp\venv` 建私有 venv，装 `mcp[cli]` 与 `pywin32`（失败自动回退清华 / 阿里镜像）
3. 用 `python -u -m inventor_mcp_server.server` 起 MCP server，源码来自包内 `runtime/ext`（`PYTHONPATH`）
4. 用 DSH 自带的 `@deepseek-ai/dsh-mcp-client` 挂载，66 个工具以 `mcp__inventor__*` 出现，`capture_view` 的截图也能直接回给模型

首次启动需要联网装两个依赖（约 1 分钟），之后复用 venv，秒级启动。

## 环境要求

- Windows + 已激活的 Autodesk Inventor（2019+；已实测 **2024** 与 2025，中文 GB 毫米模板）
- 任一 Python 3.12+（推荐直接用 DSH 自带的，无需另装）
- DSH 0.2+

## 首次使用

1. 装好插件后重启 DSH（首次会在后台建 venv、装依赖）
2. 打开 Inventor（没有时 `connect` 也会尝试启动它）
3. 在会话里 `connect()`，然后正常建模
4. 工具没出现或启动失败：调 `inventor_mcp_status`（`{"retry": true}` 可重新跑一遍环境准备）

## 配置（全部可选）

在插件配置里（`cordis.patch.yml` 的 `config`，或 DSH 插件设置）可覆盖：

| 键 | 默认 | 说明 |
|---|---|---|
| `pythonPath` | 自动探测 | 指定 `python.exe` |
| `dataRoot` | `%LOCALAPPDATA%\dsh-inventor-mcp` | venv 与标记文件位置 |
| `venvPath` | 空 | 复用已有 venv 的 python.exe（高级） |
| `pipIndex` | 空 | pip 镜像，如公司内网源 |
| `toolCallTimeoutMs` | `180000` | 单次 MCP 调用超时 |
| `autoProvision` | `true` | 设 false 则不动 Python，只加载状态工具 |
| `preload` | 空 | server 里预导入的模块，`;` 分隔（默认不导 numpy 以免白等） |

## 已知限制

- MCP server 进程必须与 Inventor 处于**同一个 Windows 会话**才能 COM 连接。若 DSH 跑在隔离会话，`connect` 会返回 `0x80080005`（服务器运行失败）/ `0x800401E3`（ROT 中找不到 Inventor）；请在桌面会话里运行 DSH。
- 只支持 Windows。单位在 MCP 层统一是 **mm**，底层 COM 的厘米换算由包内完成。
- Inventor 未激活时会弹 FlexNet License Finder，MCP 侧会表现为 `CO_E_SERVER_EXEC_FAILURE`，先手动打开 Inventor 完成激活/登录。
- 中文版 Inventor 的参数名是本地化的（例如钣金 rule 的 `GapSize` 读回来是"厚度"），包内已兼容；写 `execute_python` 时也要按本地化名取参数。

## 验证与调试

- `python tests/smoke.py`：不需要 Inventor，检查 Python 版本、导入、MCP 握手 66 工具、包结构
- `node scripts/doctor.mjs`：在 DSH 之外打印 Python 探测结果与 venv 路径
- 中文 Windows 上用 `python -X utf8` 跑上游 smoke test 会因 `tasklist` 输出解码失败而崩，改用 `PYTHONIOENCODING=utf-8`
