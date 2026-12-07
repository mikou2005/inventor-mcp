/**
 * dsh-inventor-mcp — a Cordis bundle for DeepSeek Harness.
 *
 * What it does, in order:
 *   1. finds a Python 3.12+ on this machine (DSH's own runtime first, then the
 *      usual install locations, then `py -3` / `python` from PATH);
 *   2. keeps a private venv under %LOCALAPPDATA%\dsh-inventor-mcp and makes
 *      sure the two runtime requirements are in it: mcp[cli] and pywin32;
 *   3. mounts DSH's own @deepseek-ai/dsh-mcp-client on top of
 *      `python -u -m inventor_mcp_server.server`, with the server source that
 *      ships next to this file (runtime/ext) on PYTHONPATH.
 *
 * Nothing here is hard-coded to one machine: no absolute paths in the bundle
 * patch, no "install.ps1 rewrites the YAML" step. The first DSH start after
 * installing the plugin provisions the venv (about a minute with network);
 * every later start reuses it.
 *
 * The Python side is inventor-mcp-server (MIT, cenitu/inventor-mcp-server),
 * vendored in runtime/ext so the plugin also works without PyPI access to the
 * package itself. It speaks MCP over stdio; DSH's mcp-client turns every one
 * of its 66 tools into `mcp__inventor__<tool>`, screenshots included.
 */

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const name = 'inventor-mcp'

// The tool set is imported through DSH's own mcp-client, which registers into
// the `tools` service; waiting for it keeps the mount from racing the service.
export const inject = ['tools']

const PKG_DIR = path.dirname(fileURLToPath(import.meta.url))
const EXT_DIR = path.join(PKG_DIR, 'runtime', 'ext')
const SERVER_MODULE = 'inventor_mcp_server.server'
const SERVER_TOOLS = 66

// Runtime requirements of inventor-mcp-server, and of the vendored copy.
const DEPS = ['mcp[cli]>=1.0.0', 'pywin32>=306']
const DEPS_TAG = createHash('sha256').update(DEPS.join('|')).digest('hex').slice(0, 10)

const MIN_PY = [3, 12]
const PROBE_TIMEOUT_MS = 20_000
const VENV_TIMEOUT_MS = 180_000
const PIP_TIMEOUT_MS = 600_000

const DEFAULT_CONFIG = {
  // Absolute path to a python.exe to use instead of auto-detection.
  pythonPath: '',
  // Where the venv and the provisioning marker live.
  dataRoot: '',
  // Reuse an existing venv (advanced: a venv you manage yourself).
  venvPath: '',
  // Extra pip index-url (e.g. a corporate mirror). Empty = PyPI, then the
  // Tsinghua and Aliyun mirrors if PyPI is unreachable.
  pipIndex: '',
  // Per-call timeout for the MCP tools (Inventor modelling can be slow).
  toolCallTimeoutMs: 180_000,
  // Set false to skip Python/venv setup entirely (status tool still works).
  autoProvision: true,
  // Modules to pre-import in the server process, ";"-separated. Empty on
  // purpose: numpy is not part of the venv and a failed import only costs time.
  preload: '',
}

const log = (...args) => console.log('[inventor-mcp]', ...args)

const state = {
  phase: 'idle', // idle | probing | installing | ready | failed
  python: null, // { cmd, prefix, version, source }
  venv: null, // { dir, python }
  toolsMounted: false,
  error: null,
  hint: null,
  lastOutput: '',
  startedAt: null,
  finishedAt: null,
  retryable: true,
}

let disposed = false
let provisionPromise = null

/* ------------------------------------------------------------------------ *
 * small process helpers
 * ------------------------------------------------------------------------ */

/** Run a command, capture its output, never throw. */
function run(cmd, args, options = {}) {
  const timeout = options.timeout ?? PROBE_TIMEOUT_MS
  const env = { ...process.env, ...(options.env || {}) }
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(cmd, args, {
        cwd: options.cwd,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error?.message || error), error })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { child.kill() } catch {}
      resolve(result)
    }
    const timer = setTimeout(() => {
      finish({ code: -1, stdout, stderr: `${stderr}\n[timed out after ${timeout} ms]`, timedOut: true })
    }, timeout)
    const cap = (text) => (text.length > 200_000 ? text.slice(-120_000) : text)
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk) => { stdout = cap(stdout + chunk) })
    child.stderr?.on('data', (chunk) => { stderr = cap(stderr + chunk) })
    child.on('error', (error) => {
      finish({ code: -1, stdout, stderr: `${stderr}\n${error.message}`, error })
    })
    child.on('close', (code) => finish({ code: code ?? -1, stdout, stderr }))
  })
}

const tail = (text, lines = 6) => String(text || '').trim().split(/\r?\n/).slice(-lines).join('\n')

function dataRootOf(config) {
  if (config.dataRoot) return path.resolve(config.dataRoot)
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  return path.join(base, 'dsh-inventor-mcp')
}

/** Where the plugin keeps its venv: one venv per data root. */
function venvDirOf(config) {
  if (config.venvPath) return path.dirname(path.dirname(path.resolve(config.venvPath)))
  return path.join(dataRootOf(config), 'venv')
}

function venvPythonOf(config) {
  if (config.venvPath) return path.resolve(config.venvPath)
  return path.join(venvDirOf(config), 'Scripts', 'python.exe')
}

const markerPath = (config) => path.join(dataRootOf(config), `runtime-${DEPS_TAG}.json`)

/* ------------------------------------------------------------------------ *
 * Python discovery
 * ------------------------------------------------------------------------ */

function pythonCandidates(config) {
  const candidates = []
  const seen = new Set()
  const add = (cmd, prefix, source) => {
    if (!cmd) return
    const key = `${cmd}|${prefix.join(' ')}`
    if (seen.has(key)) return
    seen.add(key)
    candidates.push({ cmd, prefix, source })
  }

  if (config.pythonPath) add(config.pythonPath, [], 'config.pythonPath')

  // 1. The Python that ships inside the DSH installation (Electron app).
  const resources = process.resourcesPath
  if (resources) {
    for (const arch of ['x64', 'arm64', 'x86']) {
      add(path.join(resources, 'runtime', arch, 'primary-runtime', 'dependencies', 'python', 'python.exe'), [], `DSH runtime (${arch})`)
    }
  }
  // Dev checkout / unpacked layout: only when the executable really sits next
  // to a `resources/runtime` tree (plain `node.exe` does not).
  try {
    const beside = path.join(path.dirname(process.execPath), 'resources')
    if (beside !== resources && fs.existsSync(path.join(beside, 'runtime'))) {
      add(path.join(beside, 'runtime', 'x64', 'primary-runtime', 'dependencies', 'python', 'python.exe'), [], 'DSH runtime (beside executable)')
    }
  } catch {}

  // 2. Python runtimes DSH downloaded into its home directory.
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const runtimes = path.join(home, 'dsh-runtimes')
  try {
    for (const entry of fs.readdirSync(runtimes)) {
      add(path.join(runtimes, entry, 'dependencies', 'python', 'python.exe'), [], `DSH runtime dir (${entry})`)
    }
  } catch {}

  // 3. Ordinary installs, then launchers on PATH.
  for (const dir of ['C:\\Python314', 'C:\\Python313', 'C:\\Python312']) {
    add(path.join(dir, 'python.exe'), [], 'system install')
  }
  add('py', ['-3'], 'py launcher')
  add('python', [], 'PATH')

  return candidates
}

/** Ask one interpreter for its version; null when it is too old or absent. */
async function probePython(candidate) {
  const result = await run(candidate.cmd, [
    ...candidate.prefix,
    '-c',
    'import sys;print("%d.%d.%d" % sys.version_info[:3])',
  ])
  if (result.code !== 0) return null
  const match = /^(\d+)\.(\d+)\.(\d+)/m.exec(result.stdout)
  if (!match) return null
  const version = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (version[0] !== MIN_PY[0] || version[1] < MIN_PY[1]) return null
  return { ...candidate, version: version.join('.') }
}

async function resolvePython(config) {
  for (const candidate of pythonCandidates(config)) {
    state.phase = 'probing'
    const found = await probePython(candidate)
    if (found) return found
  }
  return null
}

/* ------------------------------------------------------------------------ *
 * venv + dependencies
 * ------------------------------------------------------------------------ */

async function ensureVenv(config, python) {
  const dir = venvDirOf(config)
  const exe = venvPythonOf(config)
  if (fs.existsSync(exe)) return { dir, python: exe }

  state.phase = 'installing'
  log(`creating venv at ${dir}`)
  const result = await run(python.cmd, [...python.prefix, '-m', 'venv', dir], {
    timeout: VENV_TIMEOUT_MS,
  })
  if (result.code !== 0 || !fs.existsSync(exe)) {
    throw new ProvisionError(
      `could not create a virtual environment at ${dir}`,
      tail(result.stderr || result.stdout),
      'Check that antivirus or a policy is not blocking new folders under %LOCALAPPDATA%.',
    )
  }
  return { dir, python: exe }
}

async function pipInstall(venvPython, config) {
  const base = [
    '-m', 'pip', 'install',
    '--disable-pip-version-check',
    '--no-input',
    '--upgrade',
    ...DEPS,
  ]
  const indexes = config.pipIndex
    ? [config.pipIndex]
    : ['', 'https://pypi.tuna.tsinghua.edu.cn/simple', 'https://mirrors.aliyun.com/pypi/simple/']
  const failures = []
  for (const index of indexes) {
    const args = index ? [...base, '--index-url', index] : base
    log(`pip install ${index ? `via ${index}` : 'via PyPI'}`)
    const result = await run(venvPython, args, { timeout: PIP_TIMEOUT_MS })
    if (result.code === 0) return { index: index || 'pypi' }
    failures.push(`${index || 'pypi'}: ${tail(result.stderr || result.stdout, 3)}`)
  }
  throw new ProvisionError(
    'pip could not install the runtime requirements (mcp[cli], pywin32)',
    failures.join('\n'),
    'If this machine is behind a proxy, pass a mirror with config.pipIndex, or install the two packages into the venv by hand.',
  )
}

async function verifyRuntime(venvPython) {
  const result = await run(venvPython, [
    '-c',
    'import sys, inventor_mcp_server.server, pythoncom, win32com.client;'
    + 'print("ok", sys.version.split()[0])',
  ], {
    timeout: 120_000,
    env: { PYTHONPATH: EXT_DIR, PYTHONIOENCODING: 'utf-8' },
  })
  if (result.code !== 0) {
    throw new ProvisionError(
      'the Python runtime cannot import inventor_mcp_server / pywin32',
      tail(result.stderr || result.stdout),
      'Delete the venv folder and restart DSH to provision it again.',
    )
  }
  return result.stdout.trim()
}

function readMarker(config) {
  try {
    const data = JSON.parse(fs.readFileSync(markerPath(config), 'utf8'))
    return data && typeof data === 'object' ? data : null
  } catch {
    return null
  }
}

function writeMarker(config, payload) {
  try {
    fs.mkdirSync(path.dirname(markerPath(config)), { recursive: true })
    fs.writeFileSync(markerPath(config), JSON.stringify(payload, null, 2))
  } catch (error) {
    log('could not write the provisioning marker:', error?.message || error)
  }
}

/* ------------------------------------------------------------------------ *
 * mounting DSH's own MCP client
 * ------------------------------------------------------------------------ */

/**
 * Load @deepseek-ai/dsh-mcp-client out of the running DSH installation.
 * Using DSH's copy (rather than vendoring it) keeps tool naming, reconnects and
 * the screenshot/image projection identical to every built-in MCP server.
 */
let mcpClientPromise = null
function importMcpClient() {
  if (mcpClientPromise) return mcpClientPromise
  mcpClientPromise = (async () => {
    const roots = []
    if (process.resourcesPath) {
      roots.push(path.join(process.resourcesPath, 'app.asar'))
      roots.push(path.join(process.resourcesPath, 'app.asar.unpacked'))
      roots.push(path.join(process.resourcesPath, 'app'))
    }
    try {
      const beside = path.join(path.dirname(process.execPath), 'resources')
      roots.push(path.join(beside, 'app.asar'))
    } catch {}
    for (const root of roots) {
      const entry = path.join(root, 'node_modules', '@deepseek-ai', 'dsh-mcp-client', 'lib', 'index.js')
      try {
        if (fs.existsSync(entry)) return await import(pathToFileURL(entry).href)
      } catch (error) {
        log(`could not load mcp-client from ${entry}:`, error?.message || error)
      }
    }
    // Last resort: a copy resolvable from the plugin's own node_modules.
    return await import('@deepseek-ai/dsh-mcp-client')
  })()
  return mcpClientPromise
}

function mountConfig(config, venvPython) {
  return {
    transport: 'stdio',
    serverName: 'inventor',
    command: venvPython,
    args: ['-u', '-m', SERVER_MODULE],
    env: {
      PYTHONPATH: EXT_DIR,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUNBUFFERED: '1',
      INVENTOR_MCP_PRELOAD: config.preload ?? '',
    },
    cwd: '',
    toolCallTimeoutMs: config.toolCallTimeoutMs,
    // Inventor itself may be closed when DSH starts: the MCP server still
    // starts and its `connect` tool opens Inventor on demand.
    failOnStartupError: false,
  }
}

async function mountMcpClient(ctx, config, venvPython) {
  if (state.toolsMounted || disposed) return
  const client = await importMcpClient()
  if (typeof client?.apply !== 'function') {
    throw new ProvisionError(
      'the DSH MCP client could not be loaded from this installation',
      'no apply() export in @deepseek-ai/dsh-mcp-client',
      'This plugin needs DSH 0.2 or newer; open a ticket with the DSH version.',
    )
  }
  ctx.plugin(client, mountConfig(config, venvPython))
  state.toolsMounted = true
  log(`mounted DSH mcp-client on ${venvPython} (server "${SERVER_MODULE}", ${SERVER_TOOLS} tools)`)
}

/* ------------------------------------------------------------------------ *
 * provisioning state machine
 * ------------------------------------------------------------------------ */

class ProvisionError extends Error {
  constructor(message, detail, hint) {
    super(message)
    this.detail = detail
    this.hint = hint
  }
}

async function provision(ctx, config) {
  if (state.phase === 'ready' && state.toolsMounted) return
  state.startedAt = Date.now()
  state.error = null
  state.hint = null
  state.lastOutput = ''
  try {
    if (!fs.existsSync(path.join(EXT_DIR, 'inventor_mcp_server', 'server.py'))) {
      throw new ProvisionError(
        'the vendored Inventor MCP server is missing from the package',
        `expected ${path.join(EXT_DIR, 'inventor_mcp_server', 'server.py')}`,
        'Reinstall the plugin; the tarball should contain runtime/ext/inventor_mcp_server.',
      )
    }

    state.phase = 'probing'
    const python = config.pythonPath
      ? await probePython({ cmd: config.pythonPath, prefix: [], source: 'config.pythonPath' })
      : await resolvePython(config)
    if (!python) {
      throw new ProvisionError(
        'no Python 3.12+ was found',
        `looked at: ${pythonCandidates(config).map((c) => c.cmd).join(', ')}`,
        'Install Python 3.12 or newer, or point config.pythonPath at a python.exe.',
      )
    }
    state.python = { path: python.cmd, version: python.version, source: python.source }

    const venv = await ensureVenv(config, python)
    state.venv = venv

    const marker = readMarker(config)
    const fresh = marker && marker.venv === venv.python && marker.deps === DEPS_TAG
    if (!fresh) {
      await pipInstall(venv.python, config)
      const verified = await verifyRuntime(venv.python)
      state.lastOutput = verified
      writeMarker(config, {
        venv: venv.python,
        python: python.version,
        deps: DEPS_TAG,
        requirements: DEPS,
        verifiedAt: new Date().toISOString(),
      })
    } else {
      log('runtime already provisioned, reusing it')
    }

    if (!disposed) {
      await mountMcpClient(ctx, config, venv.python)
      state.phase = 'ready'
    }
  } catch (error) {
    state.phase = 'failed'
    state.error = error instanceof ProvisionError ? error.message : String(error?.message || error)
    state.hint = error instanceof ProvisionError ? error.hint : null
    if (error instanceof ProvisionError && error.detail) state.lastOutput = error.detail
    log(`provisioning failed: ${state.error}`)
    if (state.lastOutput) console.error('[inventor-mcp]', state.lastOutput)
  } finally {
    state.finishedAt = Date.now()
  }
}

function startProvision(ctx, config) {
  if (provisionPromise) return provisionPromise
  provisionPromise = provision(ctx, config).finally(() => { provisionPromise = null })
  return provisionPromise
}

function retryProvision(ctx, config) {
  provisionPromise = null
  state.phase = 'idle'
  state.retryable = true
  return startProvision(ctx, config)
}

/* ------------------------------------------------------------------------ *
 * status tool
 * ------------------------------------------------------------------------ */

const STATUS_HINTS = {
  idle: 'Provisioning has not started yet.',
  probing: 'Looking for a Python 3.12+ interpreter.',
  installing: 'Creating the venv and installing mcp[cli] + pywin32 (first start only).',
  ready: 'Ready. Start Inventor, then call connect.',
  failed: 'Provisioning failed; see the message below, fix it, then retry.',
}

function formatStatus(value) {
  const lines = []
  lines.push(`Inventor MCP bridge: ${value.phase.toUpperCase()}`)
  if (value.python) lines.push(`Python: ${value.python.path} (${value.python.version}, ${value.python.source})`)
  else lines.push('Python: not found yet')
  if (value.venv) lines.push(`Venv: ${value.venv.dir}`)
  lines.push(`Tools mounted: ${value.toolsMounted ? `yes (${value.serverTools} tools as mcp__inventor__*)` : 'not yet'}`)
  lines.push(`Data folder: ${value.dataRoot}`)
  lines.push(STATUS_HINTS[value.phase] || '')
  if (value.error) {
    lines.push('')
    lines.push(`Error: ${value.error}`)
    if (value.hint) lines.push(`Hint: ${value.hint}`)
    if (value.lastOutput) lines.push('', 'Last output:', value.lastOutput)
  }
  if (value.phase !== 'ready') {
    lines.push('', 'Call inventor_mcp_status with {"retry": true} to provision again.')
  }
  return lines.filter(Boolean).join('\n')
}

function statusTool(config, ctx) {
  return {
    name: 'inventor_mcp_status',
    description:
      'Status of the Inventor MCP bridge: which Python was found, whether the venv and the '
      + 'inventor_mcp_server tools are ready, and what to fix when provisioning failed. '
      + 'Call it when the mcp__inventor__* tools are missing or DSH reports that the '
      + 'inventor MCP server failed to start. Pass {"retry": true} to run provisioning again.',
    parameters: {
      type: 'object',
      properties: {
        retry: {
          type: 'boolean',
          description: 'Run the Python/venv/pip provisioning again after a failure.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: formatStatus(value) }],
    },
    isConcurrencySafe: true,
    async execute(args) {
      if (args?.retry && !provisionPromise) await retryProvision(ctx, config)
      return snapshot(config)
    },
  }
}

function snapshot(config) {
  return {
    phase: state.phase,
    python: state.python,
    venv: state.venv,
    toolsMounted: state.toolsMounted,
    serverTools: SERVER_TOOLS,
    dataRoot: dataRootOf(config),
    error: state.error,
    hint: state.hint,
    lastOutput: state.lastOutput,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
  }
}

/* ------------------------------------------------------------------------ *
 * plugin entry point
 * ------------------------------------------------------------------------ */

export function apply(ctx, rawConfig = {}) {
  const config = { ...DEFAULT_CONFIG, ...(rawConfig && typeof rawConfig === 'object' ? rawConfig : {}) }

  if (!process.env.INVENTOR_MCP_NO_EFFECT && typeof ctx.effect === 'function') {
    ctx.effect(() => () => { disposed = true })
  }

  if (typeof ctx.tools?.register === 'function') {
    ctx.tools.register(statusTool(config, ctx))
  } else {
    log('the tools service is not available; skipping the status tool')
  }

  if (config.autoProvision === false) {
    log('autoProvision is off: the Inventor tools stay unmounted until provisioning runs')
    state.phase = 'failed'
    state.error = 'autoProvision is disabled in the plugin config'
    state.hint = 'Set "autoProvision": true (and optional pythonPath/pipIndex) in the plugin config, then call inventor_mcp_status with {"retry": true}.'
    return
  }

  // Provisioning in the background: DSH must finish loading its own services
  // first, and the user should not wait a minute for the venv at boot.
  void startProvision(ctx, config).catch((error) => {
    state.phase = 'failed'
    state.error = String(error?.message || error)
  })
}

/** Exposed for tests and for diagnostics from a plain Node process. */
export const _internal = {
  DEFAULT_CONFIG,
  EXT_DIR,
  DEPS,
  dataRootOf,
  venvDirOf,
  venvPythonOf,
  pythonCandidates,
  probePython,
  resolvePython,
  mountConfig,
  importMcpClient,
  provision,
  snapshot,
  state,
}
