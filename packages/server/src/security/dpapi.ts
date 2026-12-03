import { execFileSync } from 'node:child_process'
import type { KeyProtector } from './secretBox.js'

// Windows DPAPI for the current user through .NET's ProtectedData: only this Windows account on this PC can open
// the blob. PowerShell does the call, so no native module is needed; the key travels on stdin, never argv.
const SCRIPT = (method: 'Protect' | 'Unprotect'): string =>
  'Add-Type -AssemblyName System.Security; ' +
  '$in = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); ' +
  `$out = [Security.Cryptography.ProtectedData]::${method}($in, $null, 'CurrentUser'); ` +
  '[Console]::Out.Write([Convert]::ToBase64String($out))'

const TIMEOUT_MS = 30_000

function run(method: 'Protect' | 'Unprotect', input: Buffer): Buffer {
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', SCRIPT(method)],
    { input: input.toString('base64'), encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true },
  )
  return Buffer.from(output.trim(), 'base64')
}

export function dpapiProtector(): KeyProtector {
  return {
    protect: (key) => run('Protect', key),
    unprotect: (blob) => run('Unprotect', blob),
  }
}
