// Removes __pycache__ / *.pyc from the packaged tree before `npm pack` / `pnpm pack`.
// Running the smoke test or the server from the repo creates them under
// runtime/ext/inventor_mcp_server; they are build artifacts and must not ship.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
let removedDirs = 0
let removedFiles = 0

function walk(dir) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__pycache__') {
        fs.rmSync(full, { recursive: true, force: true })
        removedDirs += 1
        continue
      }
      if (entry.name === 'node_modules' && dir === root) continue
      walk(full)
    } else if (entry.name.endsWith('.pyc')) {
      fs.rmSync(full, { force: true })
      removedFiles += 1
    }
  }
}

walk(path.join(root, 'runtime'))
console.log(`clean-pycache: removed ${removedDirs} __pycache__ dir(s), ${removedFiles} .pyc file(s)`)
