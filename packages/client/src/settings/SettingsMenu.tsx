import type { SettingsView } from '@workmate/core'
import { ChevronRight } from '@gravity-ui/icons'
import { buttonVariants } from '@heroui/react'
import { t } from '../i18n.js'
import { useHasDraft } from './settingsDraft.js'
import { Tip } from '../ui/Tip.js'
import {
  navigateToSettings,
  type EntryStatus,
  type SettingsEntryId,
  type SettingsGroup,
} from './settingsGroups.js'

interface SettingsMenuProps {
  readonly groups: readonly SettingsGroup[]
  readonly settings: SettingsView | undefined
  readonly selectedId: SettingsEntryId | null // null = nothing highlighted (searching, or the phone's list)
  readonly asList: boolean // the phone's first screen: full-width rows with a chevron
  readonly onPick: () => void
}

// A grey dot alone says nothing: a PC gets its meaning on hover, a phone (no hover) a word beside it.
function StatusDot({
  status,
  withWord,
}: {
  readonly status: EntryStatus
  readonly withWord: boolean
}): React.JSX.Element {
  const label = status === 'on' ? t('settings.statusOn') : t('settings.statusOff')
  const dot = (
    <span
      className={`size-2 flex-none rounded-full ${status === 'on' ? 'bg-success' : 'bg-default-foreground/25'}`}
      role="img"
      aria-label={label}
    />
  )
  if (!withWord) {
    return (
      <Tip className="flex flex-none" content={label}>
        {dot}
      </Tip>
    )
  }
  return (
    <span className="flex flex-none items-center gap-1.5 text-xs text-muted">
      {dot}
      {status === 'on' ? t('settings.statusOnShort') : t('settings.statusOffShort')}
    </span>
  )
}

// Edits left in an entry that were not saved yet.
function DraftMark({ id }: { readonly id: SettingsEntryId }): React.JSX.Element | null {
  return useHasDraft(id) ? (
    <span className="flex-none text-xs text-warning">{t('settings.unsavedShort')}</span>
  ) : null
}

// Every group as a small heading over its entries; an entry that connects to something shows whether it is on.
export function SettingsMenu({
  groups,
  settings,
  selectedId,
  asList,
  onPick,
}: SettingsMenuProps): React.JSX.Element {
  return (
    <nav className="flex flex-col gap-3" aria-label={t('settings.settingsGroups')}>
      {groups.map((group) => (
        <div
          key={group.id}
          className="flex flex-col gap-0.5"
          role="group"
          aria-labelledby={`settings-group-${group.id}`}
        >
          <p
            id={`settings-group-${group.id}`}
            className="px-3 pb-1 text-xs font-medium tracking-wide text-muted uppercase"
          >
            {group.label}
          </p>
          {group.entries.map((entry) => {
            const selected = entry.id === selectedId
            const status = settings === undefined ? undefined : entry.status?.(settings)
            return (
              <button
                key={entry.id}
                type="button"
                className={`${buttonVariants({ variant: 'ghost', size: asList ? 'md' : 'sm' })} press-flat w-full justify-start gap-2${
                  selected ? ' bg-accent-soft text-accent' : ''
                }`}
                aria-current={selected ? 'page' : undefined}
                onClick={() => {
                  onPick()
                  navigateToSettings(entry.id)
                }}
              >
                <span className="min-w-0 flex-1 truncate text-left">{entry.title}</span>
                <DraftMark id={entry.id} />
                {status === undefined ? null : <StatusDot status={status} withWord={asList} />}
                {asList ? <ChevronRight className="size-4 text-muted" aria-hidden="true" /> : null}
              </button>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
