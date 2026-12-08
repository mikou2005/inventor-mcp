# dsh-inventor-mcp

Connect **Autodesk Inventor** to [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) agents.
66 MCP tools for parametric parts, sketch constraints, sheet metal, assemblies, drawings and neutral-format
export — plus `capture_view`, so the model can look at what it just built.

> Maintained fork of [StarvastPact/inventor-mcp](https://github.com/StarvastPact/inventor-mcp),
> updated to 1.3.0 (zero-config install: no `install.ps1`, private venv built on first start).

![Parametric V-belt pulley — isometric](docs/screenshot-iso.png)
![Parametric V-belt pulley — front](docs/screenshot-front.png)

> Built by an agent through this bundle: 16 user parameters, 3 fully constrained sketches, and a volume that
> reproduces exactly at 110716.6 / 111850.9 / 163565.0 mm³ when `groove_angle` or `rim_od` changes.

## Zero-config start

1. Install the plugin: the DSH market listing, `plugin_manager install_bundle`,
   `dsh plugin --profile <profile> add dsh-inventor-mcp` (npm), or the tarball attached to the GitHub Release.
2. Restart DSH. On first start the plugin finds a Python 3.12+, keeps a private venv under
   `%LOCALAPPDATA%\dsh-inventor-mcp`, and installs `mcp[cli]` + `pywin32` (about a minute, one time).
3. Open Inventor (an already running instance is reused; `connect` can also start one).
4. Call `connect()`, then model.

If the `mcp__inventor__*` tools do not appear, call **`inventor_mcp_status`** — it says which Python was
found, whether the venv is ready and what failed. `{"retry": true}` runs provisioning again.

No `install.ps1`, no absolute path in the YAML: the bundle patch only loads the plugin, and the plugin
does the rest at runtime.

## What it can do

| Area | Examples |
|---|---|
| Parametric parts | user parameters, driven sketch dimensions, fully constrained sketches |
| Sketching | lines/arcs/circles/slots/polygons, closed profiles with rounded corners, projected edges |
| Features | extrude, revolve, fillet, chamfer, shell, loft, sweep, holes (drilled / tapped / counterbored) |
| Patterns & mirror | circular and rectangular patterns, body or feature mirror |
| Sheet metal | rules (e.g. T15-V10), first face, flanges with auto-miter, cuts, corner rounds, flat pattern DXF |
| Assemblies | place components, origin/face/edge constraints, interference, fastener alignment, rotation sweep |
| Drawings | base + projected + section + detail views, dimensions, parts list, balloons, bend notes → PDF |
| Data out | STEP / IGES / SAT / STL, BOM CSV, iProperties |
| Escape hatch | `execute_python` against the live COM session, with `inventor://notes/api` as a reference resource |

Full tool list: [docs/TOOLS.md](docs/TOOLS.md). How the plugin starts: [docs/DETAIL.md](docs/DETAIL.md).

## Requirements

- Windows (Inventor is Windows-only) and an installed, activated Autodesk Inventor **2019–2027**.
  Verified on **2024** (28.0, zh-CN GB mm) and 2025; 2026/2027 is what the upstream server was tested on.
- Any Python **3.12+** — DSH's own bundled runtime is used when present, so nothing extra to install.
- DSH 0.2 or newer.

## Configuration (all optional)

In the plugin config (the `config` block of this row, or DSH's plugin settings):

| key | default | meaning |
|---|---|---|
| `pythonPath` | auto | a specific `python.exe` (3.12+) |
| `dataRoot` | `%LOCALAPPDATA%\dsh-inventor-mcp` | venv + marker location |
| `venvPath` | empty | reuse an existing venv's `python.exe` |
| `pipIndex` | empty | pip mirror (`--index-url`) |
| `toolCallTimeoutMs` | `180000` | per MCP call timeout |
| `autoProvision` | `true` | `false` = never touch Python, only the status tool loads |
| `preload` | empty | modules to pre-import in the server, `;`-separated |

## Verify / debug

```powershell
python tests\smoke.py        # no Inventor needed: Python, imports, MCP handshake (66 tools), package layout
node scripts\doctor.mjs      # Python discovery + venv paths, outside DSH
```

Notes that cost an afternoon if you miss them:

- The MCP server process must share the **same Windows session** as Inventor. From an isolated shell,
  `Dispatch("Inventor.Application")` fails with `0x80080005` / `0x800401E3` — run DSH on the desktop.
- An unlicensed Inventor shows *FlexNet License Finder*; COM reports `CO_E_SERVER_EXEC_FAILURE` until
  Inventor has been activated once.
- On Chinese Windows do **not** run the upstream smoke test with `python -X utf8`: `tasklist` output is
  decoded as UTF-8 and the probe dies. Use `PYTHONIOENCODING=utf-8` instead.
- Inventor localizes parameter names (`GapSize` reads back as “厚度”); the vendored server already
  handles the sheet-metal rule, and `execute_python` code should use localized names too.

## 中文速览

把 **Autodesk Inventor** 接进 DSH 的 MCP 插件：66 个工具做参数化零件、钣金、装配、工程图和 STEP/DXF 导出，
模型还能自己截图看结果。**装好即用**——插件自己找 Python（优先用 DSH 自带的）、建 venv、装
`mcp[cli]` + `pywin32`，不再需要改配置里的绝对路径。已在 Inventor 2024 与 2025 实测。
工具没出现时调 `inventor_mcp_status`，`{"retry": true}` 重跑环境准备。

## Upstream and license

This repository is the DSH integration layer, not the modelling engine:

- Engine: [`inventor-mcp-server`](https://pypi.org/project/inventor-mcp-server/) by
  [cenitu/inventor-mcp-server](https://github.com/cenitu/inventor-mcp-server) (MIT). Its source is vendored
  under `runtime/ext/inventor_mcp_server` (with the zh-CN sheet-metal `GapSize` fix), so the plugin needs no
  extra install step and works offline after provisioning.
- This repo owns: `index.js` (Python discovery, venv provisioning, mounting DSH's MCP client),
  `cordis.patch.yml`, `package.json`, `run_inventor_mcp.py` (launcher for other MCP clients), `install.ps1`-
  free setup, docs and tests.

MIT — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
