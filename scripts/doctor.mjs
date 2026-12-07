#!/usr/bin/env node
/**
 * Doctor: print what the plugin would do on this machine, outside DSH.
 *
 *     node scripts/doctor.mjs [--python <path>]
 *
 * Checks the vendored server files, the Python candidates in the same order
 * the plugin tries them, and the venv path it would use.
 */
import fs from 'node:fs'
import path from 'node:path'
import { _internal } from '../index.js'

const args = process.argv.slice(2)
const config = { ..._internal.DEFAULT_CONFIG }
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--python' && args[i + 1]) config.pythonPath = args[i + 1]
  if (args[i] === '--data-root' && args[i + 1]) config.dataRoot = args[i + 1]
}

const serverFile = path.join(_internal.EXT_DIR, 'inventor_mcp_server', 'server.py')
console.log(`package     ${path.dirname(_internal.EXT_DIR)}`)
console.log(`server src  ${serverFile}  ${fs.existsSync(serverFile) ? 'OK' : 'MISSING'}`)
console.log(`data root   ${_internal.dataRootOf(config)}`)
console.log(`venv python ${_internal.venvPythonOf(config)}  ${fs.existsSync(_internal.venvPythonOf(config)) ? 'exists' : 'not created yet'}`)
console.log(`deps        ${_internal.DEPS.join(', ')}`)
console.log('')

const candidates = config.pythonPath
  ? [{ cmd: config.pythonPath, prefix: [], source: 'config.pythonPath' }]
  : _internal.pythonCandidates(config)

console.log('Python candidates (first hit wins):')
let picked = null
for (const candidate of candidates) {
  const found = await _internal.probePython(candidate)
  if (found) {
    picked = found
    console.log(`  OK    ${found.cmd}  ${found.version}  (${found.source})`)
    break
  }
  console.log(`  --    ${candidate.cmd}  (${candidate.source})`)
}

if (!picked) {
  console.log('\nNo Python 3.12+ found: install one or point config.pythonPath at python.exe.')
  process.exit(1)
}

const venvPython = _internal.venvPythonOf(config)
const verify = await new Promise((resolve) => {
  import('node:child_process').then(({ spawn }) => {
    const child = spawn(venvPython, ['-c', 'import inventor_mcp_server.server, pythoncom; print("ok")'], {
      env: { ...process.env, PYTHONPATH: _internal.EXT_DIR },
      windowsHide: true,
    })
    let out = ''
    child.stdout?.on('data', (d) => { out += d })
    child.stderr?.on('data', (d) => { out += d })
    child.on('error', () => resolve({ ok: false, out: 'venv python not found' }))
    child.on('close', (code) => resolve({ ok: code === 0, out: out.trim() }))
  })
})
console.log(`\nvenv check  ${verify.ok ? 'OK' : `FAILED: ${verify.out || 'not provisioned yet'}`}`)
if (!verify.ok) {
  console.log('Provision it by starting DSH once, or:')
  console.log(`  "${picked.cmd}" -m venv "${_internal.venvDirOf(config)}"`)
  console.log(`  "${venvPython}" -m pip install ${_internal.DEPS.map((d) => `"${d}"`).join(' ')}`)
}
