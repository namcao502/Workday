import type { Writable } from 'node:stream'

// When whatever reads the server's stdout or stderr goes away (the desktop app restarting, a closed console),
// the next console line fails with EPIPE. Unhandled, that error ended the server (2026-11-27). A closed pipe
// only loses log lines, so it is ignored; any other stream error is logged instead of crashing.
export function survivePipeErrors(stream: Writable, log: (text: string) => void): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EPIPE') {
      log(`stream error: ${error.stack ?? String(error)}`)
    }
  })
}
