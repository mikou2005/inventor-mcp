# Changelog

## 1.3.0

一键安装版：不再有安装脚本，也没有写死的解释器路径。

- **零配置启动**：`index.js` 现在是真正的 Cordis 插件——自己找 Python 3.12+（DSH 自带运行时 → `~/.dsh/dsh-runtimes` → `C:\Python312…314` → `py -3`/PATH），自建/复用 venv，自动装 `mcp[cli]` + `pywin32`（PyPI 不通时回退清华、阿里镜像）
- **自带服务端源码**：`runtime/ext/inventor_mcp_server` 随包发布（MIT，保留上游 LICENSE），通过 `PYTHONPATH` 启动，不再依赖 PyPI 上的 `inventor-mcp-server` 包，也不再需要 `install.ps1` 重写配置
- **复用 DSH 自带 MCP 客户端**：运行时 import 安装目录里的 `@deepseek-ai/dsh-mcp-client`，工具命名、重连、`capture_view` 截图投影与内置 server 完全一致
- **新增 `inventor_mcp_status` 诊断工具**：显示找到的 Python、venv 位置、失败原因与修复提示；`{"retry": true}` 重跑环境准备
- **Inventor 2024 实测**：164/166 项冒烟测试通过；修复中文版钣金 `MiterGap` 参数名本地化（`GapSize` 读回 "厚度"）导致 `E_INVALIDARG` 的问题
- `cordis.patch.yml` 只保留一行插件挂载；`install.ps1` 移除；`run_inventor_mcp.py` 保留给其他 MCP 客户端使用
- `tests/smoke.py` 与 `scripts/doctor.mjs` 适配新结构

## 1.2.0

开源准备版。

- `cordis.patch.yml` 默认改为 `python -m inventor_mcp_server.server`（pip 安装即可用），不再写死本机绝对路径
- 新增 `install.ps1`：自动检测 Python 3.12+、安装 `inventor-mcp-server` / `pywin32`、把配置里的解释器改成绝对路径
- 新增 `README.md`、`LICENSE`（MIT）、`.gitignore`、`docs/TOOLS.md`
- `docs/DETAIL.md` 去掉个人路径，改为通用环境要求说明
- `runtime/`（pylibs + 第三方源码 + 日志）不再进版本控制，作为可选离线模式

## 1.1.0

- `run_inventor_mcp.py` 改为从自身位置推导所有路径，无硬编码
- 启动日志同时写 `runtime/logs/server.log` 与 stderr，日志目录不可写时静默降级
- `cordis.patch.yml` 用 PATH 里的 `python` 替代写死解释器路径

## 1.0.0

- 首个可用版本：DSH bundle + stdio 桥接 inventor-mcp-server 1.2.1
- 验证：参数化 V 带轮（16 个用户参数、3 个全约束草图、体积/包围盒端到端可复现）
