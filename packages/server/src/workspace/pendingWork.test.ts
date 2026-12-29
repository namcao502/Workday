import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { PendingWork } from './pendingWork.js'

const noLog = (): void => undefined

it('what was waiting is there again after a restart', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'workmate-pending-'))
  const before = new PendingWork(dataDir, noLog)
  expect([before.lines, before.starts]).toEqual([{}, []])
  before.setLines({ 'MDP-1': ['pr-comments MDP-1'] })
  before.setStarts(['MDP-2'])
  await before.saved()

  const after = new PendingWork(dataDir, noLog)
  expect(after.lines).toEqual({ 'MDP-1': ['pr-comments MDP-1'] })
  expect(after.starts).toEqual(['MDP-2'])
})

it('a file of another shape is set aside, not half read', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'workmate-pending-'))
  writeFileSync(join(dataDir, 'pending-work.json'), '{"lines":{"MDP-1":[1]},"starts":[]}')
  expect(new PendingWork(dataDir, noLog).lines).toEqual({})
})
