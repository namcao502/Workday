import { join } from 'node:path'
import { appendCappedLog } from './cappedLog.js'

const LOG_FILE = 'server-life.log'

// Written by the server itself: after "Update desktop app" its stdout leads to an exited shell, so a crash goes nowhere.
export function logServerLife(dataDir: string, text: string, now: Date): void {
  appendCappedLog(join(dataDir, LOG_FILE), `${now.toISOString()} ${text}\n`)
}
