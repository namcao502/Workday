import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { resolveDataDir } from './dataDir.js'

it('uses the folder of the old name until one of the new name is there', () => {
  const parent = mkdtempSync(join(tmpdir(), 'workmate-data-'))
  const resolve = (): string => resolveDataDir({ APPDATA: parent }, 'win32')
  expect(resolve()).toBe(join(parent, 'Workmate'))
  mkdirSync(join(parent, 'Workday'))
  expect(resolve()).toBe(join(parent, 'Workday'))
  mkdirSync(join(parent, 'Workmate'))
  expect(resolve()).toBe(join(parent, 'Workmate'))
})

it('takes the folder of the environment before any other', () => {
  expect(resolveDataDir({ WORKMATE_DATA_DIR: 'D:/data', APPDATA: 'C:/x' }, 'win32')).toBe('D:/data')
})
