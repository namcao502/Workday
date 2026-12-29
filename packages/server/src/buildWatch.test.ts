import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { watchBuild } from './buildWatch.js'

it('is outdated once the file was built again, or is gone while a build runs', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'workmate-build-')), 'main.js')
  writeFileSync(file, 'old')
  const isOutdated = watchBuild(file)
  expect(isOutdated()).toBe(false)
  utimesSync(file, new Date(), new Date(Date.now() + 60_000))
  expect(isOutdated()).toBe(true)
  rmSync(file)
  expect(isOutdated()).toBe(true)
})
