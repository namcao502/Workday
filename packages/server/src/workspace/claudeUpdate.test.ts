import { describe, expect, it, vi } from 'vitest'
import { claudeRunner, createClaudeUpdater, type RunClaude } from './claudeUpdate.js'

function fakeClaude(installed: string, install: (version: string) => string) {
  let current = installed
  const calls: string[] = []
  const run: RunClaude = (args) => {
    calls.push(args.join(' '))
    if (args[0] === 'install') {
      current = install(args[1] ?? '')
    }
    return Promise.resolve(`${current} (Claude Code)\n`)
  }
  return { run, calls }
}

describe('createClaudeUpdater', () => {
  it('installs the version once for sessions refused together', async () => {
    const { run, calls } = fakeClaude('2.1.325', (version) => version)
    const update = createClaudeUpdater(run, vi.fn())
    await expect(Promise.all([update('2.1.355'), update('2.1.355')])).resolves.toEqual([true, true])
    expect(calls.filter((call) => call.startsWith('install'))).toEqual(['install 2.1.355'])
  })

  it('is false when the executable is still another version after the install', async () => {
    const { run } = fakeClaude('2.1.325', () => '2.1.325')
    const logError = vi.fn()
    await expect(createClaudeUpdater(run, logError)('2.1.355')).resolves.toBe(false)
    expect(logError).toHaveBeenCalledOnce()
  })

  it('logs a failed install and can be tried again', async () => {
    let broken = true
    const fake = fakeClaude('2.1.325', (version) => {
      if (broken) {
        throw new Error('offline')
      }
      return version
    })
    const run: RunClaude = async (args, timeoutMs) => fake.run(args, timeoutMs)
    const logError = vi.fn()
    const update = createClaudeUpdater(run, logError)
    await expect(update('2.1.355')).resolves.toBe(false)
    expect(logError).toHaveBeenCalledOnce()
    broken = false
    await expect(update('2.1.355')).resolves.toBe(true)
  })
})

describe('claudeRunner', () => {
  it('returns stdout, and rejects when the command fails', async () => {
    const run = claudeRunner(
      () => process.execPath,
      () => ({}),
    )
    await expect(run(['--version'], 10_000)).resolves.toContain(process.version)
    await expect(run(['-e', 'process.exit(3)'], 10_000)).rejects.toThrow()
  })
})
