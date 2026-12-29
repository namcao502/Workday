import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cliFound,
  createTunnel,
  defaultDevTunnelPath,
  signedInAccount,
  startLogin,
  type CliResult,
  type DevTunnelCli,
} from './devTunnelCli.js'
import type { TunnelProcess } from './tunnelSupervisor.js'

const CREATE_JSON =
  '{"tunnel":{"tunnelId":"puzzled-lake-vznnc8l.asse","hostConnections":0,"clientConnections":0,"labels":[],"tunnelExpiration":"1 hours","description":"","hostRequestHeader":"unchanged","originRequestHeader":"unchanged","accessControl":[]}}'
const PORT_JSON =
  '{"port":{"tunnelId":"puzzled-lake-vznnc8l.asse","portNumber":4870,"protocol":"auto","accessControl":[],"hostRequestHeader":"unchanged","originRequestHeader":"unchanged","clientConnections":0}}'
const CONFLICT =
  'Tunnel service error: Conflict with existing entity. Tunnel port number conflicts with an existing port in the tunnel.'
const CONNECT_LINE = 'Connect via browser: https://29wrnxrb-4870.asse.devtunnels.ms'

function ok(stdout: string): CliResult {
  return { code: 0, stdout, stderr: '' }
}

class FakeProcess implements TunnelProcess {
  killed = false
  private readonly outputs: ((line: string) => void)[] = []
  private readonly exits: ((code: number | null) => void)[] = []
  onOutput(listener: (line: string) => void): void {
    this.outputs.push(listener)
  }
  onExit(listener: (code: number | null) => void): void {
    this.exits.push(listener)
  }
  onError(): void {
    // not used
  }
  kill(): void {
    this.killed = true
  }
  emit(line: string): void {
    this.outputs.forEach((listener) => {
      listener(line)
    })
  }
  exit(code: number | null): void {
    this.exits.forEach((listener) => {
      listener(code)
    })
  }
}

function fakeCli(results: (args: readonly string[]) => CliResult) {
  const calls: (readonly string[])[] = []
  const processes: { args: readonly string[]; process: FakeProcess }[] = []
  const cli: DevTunnelCli = {
    path: 'devtunnel',
    run: (_path, args) => {
      calls.push(args)
      return Promise.resolve(results(args))
    },
    spawn: (_path, args) => {
      const process = new FakeProcess()
      processes.push({ args, process })
      return process
    },
  }
  return { cli, calls, processes }
}

const HEADER_FLAGS = ['--host-header', 'unchanged', '--origin-header', 'unchanged']

describe('signedInAccount', () => {
  it('reads the account from the logged-in line, after a banner', () => {
    const { cli } = fakeCli(() =>
      ok('Welcome to devtunnel\nLogged in as nam.nguyen@nois.vn using Microsoft.\n'),
    )
    return expect(signedInAccount(cli)).resolves.toBe('nam.nguyen@nois.vn')
  })

  it('is null when not logged in', () => {
    const { cli } = fakeCli(() => ok('Not logged in.\n'))
    return expect(signedInAccount(cli)).resolves.toBeNull()
  })
})

describe('cliFound', () => {
  it('is false when the binary cannot be started', async () => {
    const missing: DevTunnelCli = {
      ...fakeCli(() => ok('')).cli,
      run: () =>
        Promise.reject(Object.assign(new Error('spawn devtunnel ENOENT'), { code: 'ENOENT' })),
    }
    expect(await cliFound(missing)).toBe(false)
    expect(await cliFound(fakeCli(() => ok('1.0.2115')).cli)).toBe(true)
  })
})

describe('startLogin', () => {
  it('captures the code and url, and resolves true when the process exits 0', async () => {
    const { cli, processes } = fakeCli(() => ok(''))
    const codes: { code: string; url: string }[] = []

    const done = startLogin(cli, (code) => codes.push(code))
    const login = processes[0]
    expect(login?.args).toEqual(['user', 'login', '-d'])
    login?.process.emit(
      'To sign in, use a web browser to open the page https://login.microsoft.com/device and enter the code HL2K43F5E to authenticate.',
    )
    login?.process.emit('Logged in as nam.nguyen@nois.vn using Microsoft.')
    login?.process.exit(0)

    expect(await done).toBe(true)
    expect(codes).toEqual([{ code: 'HL2K43F5E', url: 'https://login.microsoft.com/device' }])
  })

  it('resolves false on a non-zero exit', async () => {
    const { cli, processes } = fakeCli(() => ok(''))
    const done = startLogin(cli, () => undefined)
    processes[0]?.process.exit(1)
    expect(await done).toBe(false)
  })
})

describe('createTunnel', () => {
  function script(failPort: boolean) {
    return (args: readonly string[]): CliResult => {
      if (args[0] === 'create') {
        return ok(CREATE_JSON)
      }
      if (args[0] === 'port') {
        return failPort ? { code: 1, stdout: '', stderr: `${CONFLICT}\n` } : ok(PORT_JSON)
      }
      return ok('')
    }
  }

  it('creates the tunnel and port, hosts briefly, and reads the host from the browser line', async () => {
    const { cli, calls, processes } = fakeCli(script(false))

    const created = createTunnel(cli, 4870)
    await settle()
    const hosted = processes[0]
    expect(hosted?.args).toEqual(['host', 'puzzled-lake-vznnc8l.asse'])
    hosted?.process.emit('Hosting port: 4870')
    hosted?.process.emit(CONNECT_LINE)

    expect(await created).toEqual({
      tunnelId: 'puzzled-lake-vznnc8l.asse',
      publicHost: '29wrnxrb-4870.asse.devtunnels.ms',
    })
    expect(hosted?.process.killed).toBe(true)
    expect(calls[0]).toEqual(['create', '--json', '--expiration', '30d', ...HEADER_FLAGS])
    expect(calls[1]).toEqual([
      'port',
      'create',
      'puzzled-lake-vznnc8l.asse',
      '-p',
      '4870',
      '--json',
      ...HEADER_FLAGS,
    ])
  })

  it('a trailing slash on the browser URL is not part of the host', async () => {
    const { cli, processes } = fakeCli(script(false))

    const created = createTunnel(cli, 4870)
    await settle()
    processes[0]?.process.emit(`${CONNECT_LINE}/`)

    expect((await created).publicHost).toBe('29wrnxrb-4870.asse.devtunnels.ms')
  })

  it('deletes the created tunnel when port create fails', async () => {
    const { cli, calls } = fakeCli(script(true))

    await expect(createTunnel(cli, 4870)).rejects.toThrow(CONFLICT)

    expect(calls.at(-1)).toEqual(['delete', 'puzzled-lake-vznnc8l.asse', '--force'])
  })
})

describe('defaultDevTunnelPath', () => {
  it('takes the newest WinGet install, else the bare name', () => {
    const local = mkdtempSync(join(tmpdir(), 'workmate-localappdata-'))
    const env = { LOCALAPPDATA: local }
    expect(defaultDevTunnelPath(env)).toBe('devtunnel')

    const packages = join(local, 'Microsoft', 'WinGet', 'Packages')
    const old = join(packages, 'Microsoft.devtunnel_old')
    const fresh = join(packages, 'Microsoft.devtunnel_new')
    for (const [dir, seconds] of [
      [old, 1000],
      [fresh, 2000],
    ] as const) {
      mkdirSync(dir, { recursive: true })
      const exe = join(dir, 'devtunnel.exe')
      writeFileSync(exe, '')
      utimesSync(exe, seconds, seconds)
    }

    expect(defaultDevTunnelPath(env)).toBe(join(fresh, 'devtunnel.exe'))
  })
})

// Lets the awaited run() calls inside createTunnel settle before the test drives the host process.
function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
