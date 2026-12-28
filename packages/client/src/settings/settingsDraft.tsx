import { Button } from '@heroui/react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import { t } from '../i18n.js'
import type { SettingsEntryId } from './settingsNav.js'

export interface SettingsDraft<Form> {
  readonly form: Form
  readonly dirty: boolean
  readonly change: (changes: Partial<Form>) => void
  readonly discard: () => void // back to what is saved; also called once a save went through
}

type Drafts = ReadonlyMap<SettingsEntryId, object>

interface DraftStore {
  readonly read: () => Drafts
  readonly write: (id: SettingsEntryId, draft: object | null) => void
  readonly subscribe: (listener: () => void) => () => void
}

function createDraftStore(): DraftStore {
  let drafts: Drafts = new Map()
  const listeners = new Set<() => void>()
  return {
    read: () => drafts,
    write: (id, draft) => {
      const others = [...drafts].filter(([key]) => key !== id)
      drafts = new Map(draft === null ? others : [...others, [id, draft]])
      for (const listener of listeners) {
        listener()
      }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

// One per app, found by its query client. Not in the query cache itself: that tells its readers a tick later,
// and a text box whose value lags behind the typing moves its caret.
const stores = new WeakMap<QueryClient, DraftStore>()

function useDraftStore(): DraftStore {
  const queryClient = useQueryClient()
  const known = stores.get(queryClient)
  if (known !== undefined) {
    return known
  }
  const made = createDraftStore()
  stores.set(queryClient, made)
  return made
}

function useDraftValue(store: DraftStore, id: SettingsEntryId): object | null {
  return useSyncExternalStore(store.subscribe, () => store.read().get(id) ?? null)
}

// A form's unsaved edits, kept while the user looks at another entry or page. Tokens and keys do not go here.
export function useSettingsDraft<Form extends object>(
  id: SettingsEntryId,
  saved: Form,
): SettingsDraft<Form> {
  const store = useDraftStore()
  const draft = useDraftValue(store, id) as Form | null
  return {
    form: draft ?? saved,
    dirty: draft !== null,
    change: (changes) => {
      const current = (store.read().get(id) as Form | undefined) ?? saved
      const next = { ...current, ...changes }
      store.write(id, JSON.stringify(next) === JSON.stringify(saved) ? null : next)
    },
    discard: () => {
      store.write(id, null)
    },
  }
}

export function useHasDraft(id: SettingsEntryId): boolean {
  return useDraftValue(useDraftStore(), id) !== null
}

// Beside Save: says the edits are not saved yet, and takes them back.
export function DraftNote({
  draft,
}: {
  readonly draft: Pick<SettingsDraft<object>, 'dirty' | 'discard'>
}): React.JSX.Element | null {
  if (!draft.dirty) {
    return null
  }
  return (
    <>
      <Button variant="ghost" size="sm" onPress={draft.discard}>
        {t('settings.discardChanges')}
      </Button>
      <span className="text-sm text-warning">{t('settings.unsavedChanges')}</span>
    </>
  )
}
