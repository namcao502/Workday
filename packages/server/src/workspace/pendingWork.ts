// Work handed out but not started yet, kept across a restart: lines waiting for a ticket's Claude (AutoLineRunner)
// and tickets whose Start has not sent its prompt (TicketLauncher).
import { join } from 'node:path'
import type { AutoLines } from '@workmate/core'
import { isRecord, readJson, writeJsonAtomic } from '../jsonFile.js'

const PENDING_FILE = 'pending-work.json'

interface PendingState {
  readonly lines: AutoLines
  readonly starts: readonly string[]
}

const EMPTY: PendingState = { lines: {}, starts: [] }

function isTextList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function parsePending(raw: unknown): PendingState | null {
  if (!isRecord(raw) || !isRecord(raw['lines']) || !isTextList(raw['starts'])) {
    return null
  }
  const entries = Object.entries(raw['lines'])
  return entries.every(([, lines]) => isTextList(lines))
    ? { lines: Object.fromEntries(entries) as AutoLines, starts: raw['starts'] }
    : null
}

export class PendingWork {
  private state: PendingState
  private writes: Promise<void> = Promise.resolve()

  constructor(
    private readonly dataDir: string,
    private readonly logError: (message: string, error: unknown) => void,
  ) {
    this.state = readJson(join(dataDir, PENDING_FILE), parsePending, EMPTY)
  }

  get lines(): AutoLines {
    return this.state.lines
  }

  get starts(): readonly string[] {
    return this.state.starts
  }

  setLines(lines: AutoLines): void {
    this.set({ ...this.state, lines })
  }

  setStarts(starts: readonly string[]): void {
    this.set({ ...this.state, starts })
  }

  // Resolves once everything set so far is on disk.
  saved(): Promise<void> {
    return this.writes
  }

  // A failed save only costs the memory of a restart, so it is logged and the work goes on.
  private set(state: PendingState): void {
    this.state = state
    this.writes = this.writes
      .then(() => writeJsonAtomic(join(this.dataDir, PENDING_FILE), state))
      .catch((error: unknown) => {
        this.logError('Saving the pending work failed', error)
      })
  }
}
