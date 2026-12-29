import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const MASTER_KEY_FILE = 'master.key'
const MASTER_KEY_ENVIRONMENT_VARIABLE = 'WORKMATE_MASTER_KEY'
const KEY_BYTES = 32
const IV_BYTES = 12
const TAG_BYTES = 16
const OWNER_ONLY_MODE = 0o600
export const SEALED_PREFIX = 'enc:v1:'
const PROTECTED_PREFIX = 'dpapi:v1:'

// Wraps master.key so a copy of the data dir alone does not open secrets.json (DPAPI on Windows, set by main.ts).
export interface KeyProtector {
  readonly protect: (key: Buffer) => Buffer
  readonly unprotect: (blob: Buffer) => Buffer
}

let protector: KeyProtector | null = null
// Unwrapping costs a PowerShell call, and the key is read on every secrets load; keyed by path, mtime and size.
const unwrapped = new Map<string, Buffer>()

// Off until set: tests and other platforms keep the raw file.
export function setKeyProtector(next: KeyProtector | null): void {
  protector = next
  unwrapped.clear()
}

function readKeyFile(path: string): Buffer {
  const content = readFileSync(path)
  const text = content.toString('utf8')
  if (!text.startsWith(PROTECTED_PREFIX)) {
    return content
  }
  if (protector === null) {
    throw new Error(
      'master.key is wrapped with Windows DPAPI and can only be opened on that Windows account',
    )
  }
  const stat = statSync(path)
  const cacheKey = `${path}|${String(stat.mtimeMs)}|${String(stat.size)}`
  const cached = unwrapped.get(cacheKey)
  if (cached !== undefined) {
    return cached
  }
  let key: Buffer
  try {
    key = protector.unprotect(Buffer.from(text.slice(PROTECTED_PREFIX.length), 'base64'))
  } catch (error) {
    throw new Error(
      'master.key cannot be opened by this Windows account: move data with Settings > Backup export, not by copying the folder',
      { cause: error },
    )
  }
  if (key.length !== KEY_BYTES) {
    throw new Error('master.key did not unwrap to a 32-byte key')
  }
  unwrapped.set(cacheKey, key)
  return key
}

function isWrapped(path: string): boolean {
  return readFileSync(path).toString('utf8').startsWith(PROTECTED_PREFIX)
}

// Written beside the target and renamed over it, so a crash never leaves a half-written key.
function writeKeyFile(dataDir: string, key: Buffer): void {
  mkdirSync(dataDir, { recursive: true })
  const path = join(dataDir, MASTER_KEY_FILE)
  const content =
    protector === null
      ? key
      : Buffer.from(PROTECTED_PREFIX + protector.protect(key).toString('base64'), 'utf8')
  const mode = process.platform === 'win32' ? undefined : OWNER_ONLY_MODE
  const temporary = `${path}.tmp`
  writeFileSync(temporary, content, { mode })
  renameSync(temporary, path)
}

// WORKMATE_MASTER_KEY (base64) wins over the file; null when neither exists. Never writes. Throws for a wrapped
// file this account cannot open, so the caller never mistakes it for a missing key and replaces it.
export function findMasterKey(
  dataDir: string,
  environment: NodeJS.ProcessEnv = process.env,
): Buffer | null {
  const fromEnvironment = environment[MASTER_KEY_ENVIRONMENT_VARIABLE]
  if (fromEnvironment !== undefined && fromEnvironment !== '') {
    const key = Buffer.from(fromEnvironment, 'base64')
    if (key.length !== KEY_BYTES) {
      throw new Error(`${MASTER_KEY_ENVIRONMENT_VARIABLE} must be base64 of exactly 32 bytes`)
    }
    return key
  }
  const path = join(dataDir, MASTER_KEY_FILE)
  return existsSync(path) ? readKeyFile(path) : null
}

// The file is created on first use; with a protector, an older raw file is wrapped in place.
export function loadMasterKey(dataDir: string): Buffer {
  const found = findMasterKey(dataDir)
  if (found === null) {
    const created = randomBytes(KEY_BYTES)
    writeKeyFile(dataDir, created)
    return created
  }
  const path = join(dataDir, MASTER_KEY_FILE)
  const fromFile = (process.env[MASTER_KEY_ENVIRONMENT_VARIABLE] ?? '') === ''
  if (protector !== null && fromFile && existsSync(path) && !isWrapped(path)) {
    writeKeyFile(dataDir, found)
  }
  return found
}

export function sealSecret(key: Buffer, plain: string): string {
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return SEALED_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64')
}

// Null for any value that will not decrypt: wrong key, tampered or malformed.
export function openSecret(key: Buffer, sealed: string): string | null {
  if (!sealed.startsWith(SEALED_PREFIX)) {
    return null
  }
  try {
    const bytes = Buffer.from(sealed.slice(SEALED_PREFIX.length), 'base64')
    if (bytes.length < IV_BYTES + TAG_BYTES) {
      return null
    }
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, IV_BYTES))
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES))
    const plain = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ])
    return plain.toString('utf8')
  } catch {
    return null
  }
}
