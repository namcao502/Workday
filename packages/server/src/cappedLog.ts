import { appendFileSync, readFileSync, statSync, writeFileSync } from 'node:fs'

// The diagnostic logs in the data dir run for months; past this they keep only their newest half.
export const LOG_CAP_BYTES = 256 * 1024

function fileSize(file: string): number {
  try {
    return statSync(file).size
  } catch {
    return 0
  }
}

// Appends one entry; a log past maxBytes first drops its oldest half, cut at a line start. Never throws:
// a diagnostic that cannot be written must not stop the work.
export function appendCappedLog(file: string, text: string, maxBytes = LOG_CAP_BYTES): void {
  try {
    if (fileSize(file) + Buffer.byteLength(text) > maxBytes) {
      const content = readFileSync(file, 'utf8')
      const tail = content.slice(Math.floor(content.length / 2))
      const lineStart = tail.indexOf('\n') + 1
      writeFileSync(file, tail.slice(lineStart) + text)
      return
    }
    appendFileSync(file, text)
  } catch {
    // Diagnostic only.
  }
}
