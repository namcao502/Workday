// `npm run build`: a .br and a .gz beside each script and stylesheet of the client, which the server sends to a
// browser that accepts them. Compressed once here, so no request pays for it.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'

const assetsDir = join(import.meta.dirname, '..', 'packages', 'client', 'dist', 'assets')

for (const name of readdirSync(assetsDir).filter((file) => /\.(js|css)$/.test(file))) {
  const path = join(assetsDir, name)
  const content = readFileSync(path)
  writeFileSync(`${path}.br`, brotliCompressSync(content))
  writeFileSync(`${path}.gz`, gzipSync(content, { level: 9 }))
}
