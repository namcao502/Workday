import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'

export const MAX_WHOLE_FILE_BYTES = 20 * 1024 * 1024
export const TAIL_BYTES = 4 * 1024 * 1024
const LINE_FEED = 0x0a

export interface TranscriptLines {
  readonly lines: readonly string[]
  readonly offsets: readonly number[] // absolute byte offset of each line, so ids stay stable
}

// Above 20 MB only the last 4 MB is read; the first (cut) line of a tail is dropped.
export function readTranscriptLines(path: string): TranscriptLines {
  const descriptor = openSync(path, 'r')
  try {
    const { size } = fstatSync(descriptor)
    const start = size > MAX_WHOLE_FILE_BYTES ? size - TAIL_BYTES : 0
    const bytes = Buffer.alloc(size - start)
    let read = 0
    while (read < bytes.length) {
      const count = readSync(descriptor, bytes, read, bytes.length - read, start + read)
      if (count === 0) {
        break
      }
      read += count
    }
    return splitLines(bytes.subarray(0, read), start)
  } finally {
    closeSync(descriptor)
  }
}

// Same cut as readTranscriptLines, without blocking the event loop.
export async function readTranscriptLinesAsync(path: string): Promise<TranscriptLines> {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    return await readRange(handle, size > MAX_WHOLE_FILE_BYTES ? size - TAIL_BYTES : 0, size)
  } finally {
    await handle.close()
  }
}

// The whole lines between two byte offsets; the first is dropped as cut unless the range starts the file.
export async function readTranscriptRange(
  path: string,
  start: number,
  end: number,
): Promise<TranscriptLines> {
  const handle = await open(path, 'r')
  try {
    return await readRange(handle, start, end)
  } finally {
    await handle.close()
  }
}

async function readRange(handle: FileHandle, start: number, end: number): Promise<TranscriptLines> {
  const bytes = Buffer.alloc(end - start)
  let read = 0
  while (read < bytes.length) {
    const result = await handle.read(bytes, read, bytes.length - read, start + read)
    if (result.bytesRead === 0) {
      break
    }
    read += result.bytesRead
  }
  return splitLines(bytes.subarray(0, read), start)
}

function splitLines(bytes: Buffer, start: number): TranscriptLines {
  const lines: string[] = []
  const offsets: number[] = []
  let lineStart = 0
  if (start !== 0) {
    const firstBreak = bytes.indexOf(LINE_FEED)
    lineStart = firstBreak < 0 ? bytes.length : firstBreak + 1
  }
  while (lineStart < bytes.length) {
    const lineBreak = bytes.indexOf(LINE_FEED, lineStart)
    const lineEnd = lineBreak < 0 ? bytes.length : lineBreak
    lines.push(bytes.toString('utf8', lineStart, lineEnd).replace(/\r$/, ''))
    offsets.push(start + lineStart)
    lineStart = lineEnd + 1
  }
  return { lines, offsets }
}

const LINE_CHUNK_BYTES = 1024 * 1024

// The one line that starts at this byte offset, read up to its line feed; null past the end or above the cap.
export async function readTranscriptLineAt(path: string, offset: number): Promise<string | null> {
  const handle = await open(path, 'r')
  try {
    const chunks: Buffer[] = []
    let position = offset
    while (position - offset < MAX_WHOLE_FILE_BYTES) {
      const chunk = Buffer.alloc(LINE_CHUNK_BYTES)
      const { bytesRead } = await handle.read(chunk, 0, LINE_CHUNK_BYTES, position)
      const end = chunk.subarray(0, bytesRead).indexOf(LINE_FEED)
      if (end !== -1) {
        chunks.push(chunk.subarray(0, end))
        return Buffer.concat(chunks).toString('utf8')
      }
      if (bytesRead === 0) {
        return chunks.length === 0 ? null : Buffer.concat(chunks).toString('utf8')
      }
      chunks.push(chunk.subarray(0, bytesRead))
      position += bytesRead
    }
    return null
  } finally {
    await handle.close()
  }
}
