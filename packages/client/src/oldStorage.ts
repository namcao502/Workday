// The app was called Workday until 2026-12. What this browser kept under that name (theme, layout, drafts) moves to
// the new one. Runs on import, before any module reads its key: keep it the first import of main.tsx.
const OLD_PREFIX = 'workday.'
const PREFIX = 'workmate.'

export function adoptOldStorage(storage: Storage): void {
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
  for (const key of keys) {
    if (key?.startsWith(OLD_PREFIX) === true) {
      const renamed = PREFIX + key.slice(OLD_PREFIX.length)
      const value = storage.getItem(key)
      if (value !== null && storage.getItem(renamed) === null) {
        storage.setItem(renamed, value)
      }
      storage.removeItem(key)
    }
  }
}

try {
  adoptOldStorage(window.localStorage)
} catch (error: unknown) {
  console.warn('Could not take over the settings kept under the old name', error)
}
