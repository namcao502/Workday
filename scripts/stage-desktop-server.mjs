// `npm run desktop:build`: stage node.exe, the built server and its production node_modules into
// desktop/tauri/bundle-server/ so the NSIS installer can carry them. Run after `npm run build`.
// `--verify` then starts the staged server on a free port with a throwaway data dir.
import { spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'

const root = join(import.meta.dirname, '..')
const rootModules = join(root, 'node_modules')
const stageDir = join(root, 'desktop', 'tauri', 'bundle-server')
const appDir = join(stageDir, 'app')
const nodeExe = join(stageDir, 'node.exe')
const serverDir = join(appDir, 'packages', 'server')
const SKIPPED_PREFIX = '@anthropic-ai/claude-agent-sdk-'
const HEALTH_TIMEOUT_MS = 30_000

function fail(message) {
  console.error(`stage-desktop-server: ${message}`)
  process.exit(1)
}

function copyPackageFiles(name, entries) {
  const target = join(appDir, 'packages', name)
  mkdirSync(target, { recursive: true })
  for (const entry of entries) {
    const source = join(root, 'packages', name, entry)
    if (!existsSync(source)) {
      fail(`${source} is missing; run npm run build first`)
    }
    cpSync(source, join(target, entry), { recursive: true, dereference: true })
  }
}

function writeRootPackageJson() {
  const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  writeFileSync(
    join(appDir, 'package.json'),
    `${JSON.stringify({ name, version, type: 'module' }, null, 2)}\n`,
  )
}

// Production packages of the server, as paths relative to node_modules (forward slashes).
function productionPackages() {
  const run = spawnSync(
    'npm',
    ['ls', '--omit=dev', '--all', '--parseable', '-w', '@workmate/server'],
    { cwd: root, encoding: 'utf8', shell: true },
  )
  if (run.status !== 0) {
    fail(`npm ls failed: ${run.stderr || run.stdout}`)
  }
  const relatives = run.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(rootModules + sep))
    .map((line) => relative(rootModules, line).split(sep).join('/'))
    .filter((path) => !path.startsWith('@workmate/') && !path.startsWith(SKIPPED_PREFIX))
  const unique = [...new Set(relatives)].sort()
  // Sorted, so a parent precedes anything nested in it.
  return unique.filter(
    (path, index) => !unique.slice(0, index).some((p) => path.startsWith(`${p}/`)),
  )
}

function copyNodeModules() {
  const packages = productionPackages()
  for (const path of packages) {
    cpSync(join(rootModules, path), join(appDir, 'node_modules', path), {
      recursive: true,
      dereference: true,
    })
  }
  copyPackageFiles('core', ['package.json', 'dist'])
  cpSync(join(appDir, 'packages', 'core'), join(appDir, 'node_modules', '@workmate', 'core'), {
    recursive: true,
  })
  return packages.length + 1
}

function measure(dir) {
  let bytes = 0
  let files = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      const inner = measure(full)
      bytes += inner.bytes
      files += inner.files
    } else {
      bytes += statSync(full).size
      files += 1
    }
  }
  return { bytes, files }
}

function stage() {
  rmSync(stageDir, { recursive: true, force: true })
  mkdirSync(appDir, { recursive: true })
  cpSync(process.execPath, nodeExe)
  writeRootPackageJson()
  copyPackageFiles('server', ['dist', 'package.json'])
  copyPackageFiles('client', ['dist'])
  const count = copyNodeModules()
  const { bytes, files } = measure(stageDir)
  console.log(
    `Staged ${String(count)} packages: ${String(files)} files, ${(bytes / 1024 / 1024).toFixed(1)} MB in ${stageDir}`,
  )
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => {
        resolve(port)
      })
    })
  })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function verifySdkImport() {
  const run = spawnSync(
    nodeExe,
    [
      '-e',
      "import('@anthropic-ai/claude-agent-sdk').catch((e) => { console.error(e); process.exit(1) })",
    ],
    { cwd: serverDir, encoding: 'utf8' },
  )
  if (run.status !== 0) {
    fail(`import of @anthropic-ai/claude-agent-sdk failed: ${run.stderr || run.stdout}`)
  }
}

async function waitForHealth(port, child, output) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      fail(`server exited with code ${String(child.exitCode)}: ${output.join('')}`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${String(port)}/api/health`)
      if (response.ok) {
        return
      }
    } catch {
      // not listening yet
    }
    await sleep(300)
  }
  fail(`no healthy answer from the staged server within 30 s: ${output.join('')}`)
}

async function verifyServer() {
  const port = await freePort()
  const dataDir = mkdtempSync(join(tmpdir(), 'workmate-verify-'))
  writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ port }))
  const child = spawn(nodeExe, [join(serverDir, 'dist', 'main.js')], {
    cwd: serverDir,
    env: { ...process.env, WORKMATE_DATA_DIR: dataDir, WORKMATE_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const output = []
  child.stdout.on('data', (chunk) => output.push(String(chunk)))
  child.stderr.on('data', (chunk) => output.push(String(chunk)))
  try {
    await waitForHealth(port, child, output)
    console.log(`Verified: staged server answered /api/health on port ${String(port)}`)
  } finally {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    await sleep(500)
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

stage()
if (process.argv.includes('--verify')) {
  verifySdkImport()
  await verifyServer()
}
