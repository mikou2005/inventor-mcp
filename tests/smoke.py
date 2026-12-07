# -*- coding: utf-8 -*-
"""冒烟测试：不需要 Inventor 也能跑，验证这个包是否完整可选。

    python tests/smoke.py

检查：Python 版本、随包服务端能否导入、MCP stdio 握手是否返回 66 个工具、
package.json / cordis.patch.yml / index.js 结构、以及是否残留个人绝对路径。
依赖（mcp、pywin32）装在当前解释器或插件 venv 里即可，服务端源码用本包的 runtime/ext。
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, "runtime", "ext")
PY = sys.executable
fails = []


def check(name, ok, detail=""):
    print(("  OK   " if ok else "  FAIL ") + name + ((" — " + detail) if detail else ""))
    if not ok:
        fails.append(name)


print("== Python ==")
v = sys.version_info
check("Python >= 3.12", (v.major, v.minor) >= (3, 12), "%d.%d.%d" % v[:3])

print("== 随包服务端 ==")
server_py = os.path.join(EXT, "inventor_mcp_server", "server.py")
check("runtime/ext 有 server.py", os.path.isfile(server_py))
sys.path.insert(0, EXT)
try:
    import inventor_mcp_server.server as srv  # noqa: F401
    check("import inventor_mcp_server.server", True, os.path.dirname(srv.__file__))
except Exception as e:
    check("import inventor_mcp_server.server", False, repr(e)[:160])

print("== MCP stdio 握手 ==")
proc = None
try:
    env = dict(os.environ)
    env["PYTHONPATH"] = EXT + os.pathsep + env.get("PYTHONPATH", "")
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUNBUFFERED"] = "1"
    env["INVENTOR_MCP_PRELOAD"] = ""
    proc = subprocess.Popen(
        [PY, "-u", "-m", "inventor_mcp_server.server"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env,
    )
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2024-11-05", "capabilities": {},
                       "clientInfo": {"name": "smoke", "version": "1.0"}}}
    proc.stdin.write((json.dumps(init) + "\n").encode())
    proc.stdin.flush()
    resp = json.loads(proc.stdout.readline().decode("utf-8", "replace"))
    check("initialize 有 result", "result" in resp)

    proc.stdin.write((json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized",
                                  "params": {}}) + "\n").encode())
    proc.stdin.flush()
    proc.stdin.write((json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/list",
                                  "params": {}}) + "\n").encode())
    proc.stdin.flush()
    tools = json.loads(proc.stdout.readline().decode("utf-8", "replace"))
    names = [t["name"] for t in tools.get("result", {}).get("tools", [])]
    check("tools/list 恰好 66 个工具", len(names) == 66, "%d 个" % len(names))
    for must in ("connect", "create_document", "create_sketch", "extrude", "capture_view",
                 "add_flange", "create_drawing", "execute_python"):
        check("工具存在: " + must, must in names)
except Exception as e:
    check("MCP stdio 握手", False, repr(e)[:160])
finally:
    if proc is not None:
        proc.kill()

print("== 包结构 ==")
for name in ("package.json", "cordis.patch.yml", "index.js", "README.md", "LICENSE",
             "NOTICE", "icon.png", "locale/en.json", "locale/zh-CN.json",
             "docs/DETAIL.md", "docs/TOOLS.md", "scripts/doctor.mjs",
             "market-entry.yml", "run_inventor_mcp.py"):
    check("存在 " + name, os.path.isfile(os.path.join(ROOT, name)))

try:
    pkg = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))
    check("package.json license=MIT", pkg.get("license") == "MIT")
    check("package.json 有 dsh.bundle.patch", bool(pkg.get("dsh", {}).get("bundle", {}).get("patch")))
    check("package.json main 指向 index.js", pkg.get("main") == "index.js" and pkg.get("type") == "module")
    check("package.json 导出插件入口", pkg.get("exports", {}).get(".") == "./index.js")
    check("files 含 runtime/ext（随包服务端）", "runtime/ext" in pkg.get("files", []))
except Exception as e:
    check("package.json 解析", False, repr(e)[:160])

try:
    yml = open(os.path.join(ROOT, "cordis.patch.yml"), encoding="utf-8").read()
    body = [ln for ln in yml.splitlines() if not ln.strip().startswith("#")]
    body_text = "\n".join(body)
    check("插入插件 id inventor-mcp", "id: inventor-mcp" in body_text)
    check("加载包名 dsh-inventor-mcp", "name: dsh-inventor-mcp" in body_text)
    check("配置移到插件 JS（YAML 无 command/serverName）",
          "command:" not in body_text and "serverName:" not in body_text)
    bad = [ln for ln in body if re.search(r"[A-Z]:\\\\?(?:Users|SHU Files|GU temp)", ln)]
    check("cordis.patch.yml 无个人绝对路径", not bad, "; ".join(bad)[:80])
except Exception as e:
    check("cordis.patch.yml 读取", False, repr(e)[:160])

try:
    src = open(os.path.join(ROOT, "index.js"), encoding="utf-8").read()
    check("index.js 启动 inventor_mcp_server.server", "inventor_mcp_server.server" in src)
    check("index.js 复用 DSH mcp-client", "@deepseek-ai/dsh-mcp-client" in src)
    # 只禁止个人路径；C:\Python312…314 是自动探测用的标准安装位置
    check("index.js 无个人绝对路径",
          not re.search(r"[A-Z]:\\\\?(?:Users|SHU Files|GU temp)", src))
    check("index.js 用 LOCALAPPDATA 作数据目录", "LOCALAPPDATA" in src)
except Exception as e:
    check("index.js 读取", False, repr(e)[:160])

try:
    entry = open(os.path.join(ROOT, "market-entry.yml"), encoding="utf-8").read()
    check("市场条目 icon 是位图", re.search(r"icon:\s*https://\S+\.png\s*$", entry, re.M) is not None)
    check("市场条目 url 指向本仓库", "https://github.com/mikou2005/inventor-mcp" in entry)
except Exception as e:
    check("market-entry.yml 读取", False, repr(e)[:160])

try:
    src = open(os.path.join(ROOT, "run_inventor_mcp.py"), encoding="utf-8").read()
    check("run_inventor_mcp.py 无硬编码盘符路径", not re.search(r"['\"][A-Z]:\\\\", src))
except Exception as e:
    check("run_inventor_mcp.py 读取", False, repr(e)[:160])

print()
if fails:
    print("失败 %d 项：" % len(fails))
    for f in fails:
        print("  - " + f)
    sys.exit(1)
print("全部通过。下一步：重启 DSH，connect()")
