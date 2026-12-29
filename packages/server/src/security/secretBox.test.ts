import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dpapiProtector } from './dpapi.js'
import {
  findMasterKey,
  loadMasterKey,
  openSecret,
  sealSecret,
  setKeyProtector,
  type KeyProtector,
} from './secretBox.js'

let directory = ''

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'workmate-secretbox-'))
  vi.stubEnv('WORKMATE_MASTER_KEY', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  setKeyProtector(null)
})

// Reversible and visibly different from the key; stands in for DPAPI, which needs Windows and a PowerShell call.
const FAKE: KeyProtector = {
  protect: (key) => Buffer.concat([Buffer.from('wrapped:'), key.map((byte) => byte ^ 0xff)]),
  unprotect: (blob) => {
    if (!blob.subarray(0, 8).equals(Buffer.from('wrapped:'))) {
      throw new Error('not ours')
    }
    return Buffer.from(blob.subarray(8).map((byte) => byte ^ 0xff))
  },
}

it('sealSecret round-trips and openSecret returns null for another key', () => {
  const key = randomBytes(32)
  const sealed = sealSecret(key, 'hunter2')
  expect(sealed.startsWith('enc:v1:')).toBe(true)
  expect(sealed).not.toContain('hunter2')
  expect(openSecret(key, sealed)).toBe('hunter2')
  expect(openSecret(randomBytes(32), sealed)).toBeNull()
  expect(openSecret(key, 'enc:v1:not-base64-data')).toBeNull()
})

it('two seals of the same text differ', () => {
  const key = randomBytes(32)
  expect(sealSecret(key, 'same')).not.toBe(sealSecret(key, 'same'))
})

it('the master key is created once and reused', () => {
  const first = loadMasterKey(directory)
  expect(first.length).toBe(32)
  expect(loadMasterKey(directory).equals(first)).toBe(true)
  expect(readFileSync(join(directory, 'master.key')).length).toBe(32)
})

it('WORKMATE_MASTER_KEY wins over the file and must be 32 bytes of base64', () => {
  const key = randomBytes(32)
  vi.stubEnv('WORKMATE_MASTER_KEY', key.toString('base64'))
  expect(loadMasterKey(directory).equals(key)).toBe(true)
  vi.stubEnv('WORKMATE_MASTER_KEY', randomBytes(16).toString('base64'))
  expect(() => loadMasterKey(directory)).toThrow(/WORKMATE_MASTER_KEY/)
})

it('with a protector the key file is written wrapped, never as the raw key, and reads back the same', () => {
  setKeyProtector(FAKE)
  const key = loadMasterKey(directory)
  const file = readFileSync(join(directory, 'master.key'), 'utf8')
  expect(file.startsWith('dpapi:v1:')).toBe(true)
  expect(file).not.toContain(key.toString('base64'))
  expect(findMasterKey(directory)?.equals(key)).toBe(true)
})

it('an older raw key file is wrapped in place on the next load, keeping the same key', () => {
  const raw = randomBytes(32)
  writeFileSync(join(directory, 'master.key'), raw)
  setKeyProtector(FAKE)

  expect(loadMasterKey(directory).equals(raw)).toBe(true)
  expect(readFileSync(join(directory, 'master.key'), 'utf8').startsWith('dpapi:v1:')).toBe(true)
  expect(loadMasterKey(directory).equals(raw)).toBe(true)
})

it('a wrapped key that will not open (another Windows account) throws and is never replaced', () => {
  writeFileSync(
    join(directory, 'master.key'),
    `dpapi:v1:${Buffer.from('garbage').toString('base64')}`,
  )
  setKeyProtector(FAKE)
  expect(() => loadMasterKey(directory)).toThrow(/master\.key/)
  expect(readFileSync(join(directory, 'master.key'), 'utf8')).toContain('dpapi:v1:')
})

it.runIf(process.platform === 'win32')('DPAPI round-trips a key for this Windows account', () => {
  const key = randomBytes(32)
  const protector = dpapiProtector()
  const blob = protector.protect(key)
  expect(blob.equals(key)).toBe(false)
  expect(protector.unprotect(blob).equals(key)).toBe(true)
})
