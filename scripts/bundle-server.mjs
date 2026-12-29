// `npm run build`: the server and most of its packages as one file, packages/server/dist/main.js. Node spends
// most of a start opening over a thousand small module files; one file more than halves it.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'

const serverDir = join(import.meta.dirname, '..', 'packages', 'server')
const outDir = join(serverDir, 'dist')

// Left in node_modules: the first three find files next to their own; ws tries the last two and does without.
const EXTERNAL = [
  '@anthropic-ai/claude-agent-sdk',
  'playwright-core',
  'highlight.js',
  'bufferutil',
  'utf-8-validate',
]

// The CommonJS packages inside call require() for Node's own modules, which an ES module does not have.
const REQUIRE = `import { createRequire as bundleRequire } from 'node:module'
const require = bundleRequire(import.meta.url)`

rmSync(outDir, { recursive: true, force: true })
await build({
  entryPoints: [join(serverDir, 'src', 'main.ts')],
  outfile: join(outDir, 'main.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  conditions: ['development'], // @workmate/core from its source
  external: EXTERNAL,
  banner: { js: REQUIRE },
  logLevel: 'warning',
})
