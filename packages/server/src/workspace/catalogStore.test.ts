import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentCatalog } from '@workmate/core'
import { expect, it } from 'vitest'
import { loadCatalog, saveCatalog } from './catalogStore.js'

const CATALOG: AgentCatalog = {
  models: [
    {
      value: 'opus',
      label: 'Opus',
      description: 'd',
      resolved: 'claude-opus-5-6',
      efforts: ['low'],
    },
  ],
  commands: [{ name: 'ship', description: 'Run', hint: '<key>', builtin: false }],
}

it('saves the catalog and loads it back; none yet is null', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'workmate-catalog-'))
  expect(loadCatalog(dataDir)).toBeNull()
  await saveCatalog(dataDir, CATALOG)
  expect(loadCatalog(dataDir)).toEqual(CATALOG)
})

it('leaves out what does not read as a model or a command', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'workmate-catalog-'))
  const models = [{ value: 'opus', label: 'Opus', efforts: ['low', 'silly'] }, { value: 1 }, null]
  writeFileSync(
    join(dataDir, 'claude-catalog.json'),
    JSON.stringify({ models, commands: [{ name: 'ship' }, 'x'] }),
  )
  expect(loadCatalog(dataDir)).toEqual({
    models: [{ value: 'opus', label: 'Opus', description: '', resolved: null, efforts: ['low'] }],
    commands: [{ name: 'ship', description: '', hint: '', builtin: false }],
  })
})
