// Messages not sent yet, one per key. The page keeps each one whole, so it survives leaving the view that shows it;
// its text also goes to localStorage, so a refresh or a restart keeps that. Pictures and files stay in the page only:
// localStorage holds about 5 MB in all.

export interface DraftStore<T> {
  readonly read: (key: string) => T | null
  readonly keep: (key: string, draft: T) => void
  readonly forget: (key: string) => void
}

interface DraftStoreOptions<T> {
  readonly prefix: string
  readonly toStored: (draft: T) => unknown // the part a restart keeps; null for none
  readonly fromStored: (value: unknown) => T | null // null when it is not ours
}

export function createDraftStore<T>({
  prefix,
  toStored,
  fromStored,
}: DraftStoreOptions<T>): DraftStore<T> {
  const drafts = new Map<string, T>()

  function store(key: string, value: unknown): void {
    try {
      if (value === null) {
        localStorage.removeItem(prefix + key)
      } else {
        localStorage.setItem(prefix + key, JSON.stringify(value))
      }
    } catch {
      // Storage blocked or full: the draft still lives until the page is closed.
    }
  }

  return {
    read: (key) => {
      const known = drafts.get(key)
      if (known !== undefined) {
        return known
      }
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(prefix + key) ?? 'null')
        return fromStored(parsed)
      } catch {
        return null // storage blocked or not ours: start empty
      }
    },
    keep: (key, draft) => {
      drafts.set(key, draft)
      store(key, toStored(draft))
    },
    forget: (key) => {
      drafts.delete(key)
      store(key, null)
    },
  }
}
