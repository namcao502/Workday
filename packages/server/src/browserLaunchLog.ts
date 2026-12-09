import { dirname, join } from 'node:path'
import { appendCappedLog } from './cappedLog.js'

const LOG_FILE = 'browser-launches.log'

// Every time the app opens a browser on a Microsoft profile, one line says which one and why. A sign-in prompt on
// the phone can then be matched with a time in this file; it never holds a token, URL or page content.
export function logBrowserNote(dataDir: string, text: string): void {
  appendCappedLog(join(dataDir, LOG_FILE), `${new Date().toISOString()} ${text}\n`)
}

export function logBrowserLaunch(profileDir: string, who: 'tsc' | 'teams', purpose: string): void {
  logBrowserNote(dirname(profileDir), `${who} ${purpose}`)
}
