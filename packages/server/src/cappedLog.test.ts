import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendCappedLog } from './cappedLog.js'

const dirs: string[] = []

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'capped-log-'))
  dirs.push(dir)
  return join(dir, 'x.log')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('appendCappedLog', () => {
  it('appends while the file is under the cap', () => {
    const file = tempFile()
    appendCappedLog(file, 'a\n', 100)
    appendCappedLog(file, 'b\n', 100)
    expect(readFileSync(file, 'utf8')).toBe('a\nb\n')
  })

  it('past the cap keeps the newest half, cut at a line start, then the new line', () => {
    const file = tempFile()
    const old = Array.from({ length: 20 }, (_, index) => `line ${String(index).padStart(2, '0')}\n`)
    writeFileSync(file, old.join(''))
    appendCappedLog(file, 'newest\n', 100)
    const kept = readFileSync(file, 'utf8')
    expect(kept.length).toBeLessThanOrEqual(100)
    expect(kept.endsWith('line 19\nnewest\n')).toBe(true)
    expect(kept.startsWith('line ')).toBe(true)
    expect(kept).not.toContain('line 00')
  })

  it('never throws when the folder is missing', () => {
    expect(() => {
      appendCappedLog(join(tempFile(), 'missing', 'x.log'), 'a\n', 100)
    }).not.toThrow()
  })
})
