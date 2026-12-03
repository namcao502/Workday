import { PassThrough } from 'node:stream'
import { expect, it, vi } from 'vitest'
import { survivePipeErrors } from './brokenPipe.js'

function pipeError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`write ${code}`), { code })
}

it('a closed pipe (EPIPE) no longer ends the process, and other errors are logged', () => {
  const stream = new PassThrough()
  const log = vi.fn()
  survivePipeErrors(stream, log)

  expect(() => stream.emit('error', pipeError('EPIPE'))).not.toThrow()
  expect(log).not.toHaveBeenCalled()

  expect(() => stream.emit('error', pipeError('EIO'))).not.toThrow()
  expect(log).toHaveBeenCalledWith(expect.stringContaining('EIO'))
})
