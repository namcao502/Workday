import type { SettingsView } from '@workmate/core'
import { ChevronRight } from '@gravity-ui/icons'
import { t } from '../i18n.js'
import { useHasDraft } from './settingsDraft.js'
import { SEGMENT_GROUP_WRAP, segmentClass } from '../ui/segmentedStyle.js'
import { Tip } from '../ui/Tip.js'
import {
  navigateToSettings,
  type EntryStatus,
  type SettingsEntryId,
  type SettingsGroup,
  type SettingsGroupId,
} from './settingsGroups.js'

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

interface SettingsMenuProps {
  readonly groups: readonly SettingsGroup[]
  readonly selectedId: SettingsGroupId | null // null = nothing highlighted (searching, or the phone's list)
  readonly asList: boolean // the phone's first screen: full-width rows with a chevron
  readonly onPick: () => void
}

// The groups, each with what it holds under its name; EntryTabs picks one entry of the open group.
export function SettingsMenu({
  groups,
  selectedId,
  asList,
  onPick,
}: SettingsMenuProps): React.JSX.Element {
  return (
    <nav className="flex flex-col gap-1" aria-label={t('settings.settingsGroups')}>
      {groups.map((group) => {
        const selected = group.id === selectedId
        const [first] = group.entries
        const holds = group.entries.length < 2 ? null : group.entries.map((entry) => entry.title)
        return (
          <button
            key={group.id}
            type="button"
            className={`press-flat flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-left hover:bg-default${
              selected ? ' bg-accent-soft text-accent' : ''
            }`}
            aria-current={selected ? 'page' : undefined}
            aria-label={group.label}
            onClick={() => {
              onPick()
              if (first !== undefined) {
                navigateToSettings(first.id)
              }
            }}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{group.label}</span>
              {holds === null ? null : (
                <span className="line-clamp-2 text-xs text-muted">{holds.join(', ')}</span>
              )}
            </span>
            {group.entries.map((entry) => (
              <DraftMark key={entry.id} id={entry.id} />
            ))}
            {asList ? <ChevronRight className="size-4 text-muted" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </nav>
  )
}

interface EntryTabsProps {
  readonly group: SettingsGroup
  readonly settings: SettingsView | undefined
  readonly selectedId: SettingsEntryId
  readonly withWord: boolean // a phone has no hover, so its status dots carry a word
}

// The open group's entries side by side; one that connects to something shows whether it is on.
export function EntryTabs({
  group,
  settings,
  selectedId,
  withWord,
}: EntryTabsProps): React.JSX.Element | null {
  if (group.entries.length < 2) {
    return null
  }
  return (
    <nav className={SEGMENT_GROUP_WRAP} aria-label={group.label}>
      {group.entries.map((entry) => {
        const selected = entry.id === selectedId
        const status = settings === undefined ? undefined : entry.status?.(settings)
        return (
          <button
            key={entry.id}
            type="button"
            className={segmentClass(selected)}
            aria-current={selected ? 'page' : undefined}
            onClick={() => {
              navigateToSettings(entry.id)
            }}
          >
            {entry.title}
            <DraftMark id={entry.id} />
            {status === undefined ? null : <StatusDot status={status} withWord={withWord} />}
          </button>
        )
      })}
    </nav>
  )
}
