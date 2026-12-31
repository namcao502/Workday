import { ChevronLeft } from '@gravity-ui/icons'
import { Button, Input } from '@heroui/react'
import { Fragment, useState, useSyncExternalStore } from 'react'
import { useSettings } from '../api/useSettings.js'
import { useAccess } from '../api/useMe.js'
import { t } from '../i18n.js'
import { currentHash, setHash } from '../shell/appHash.js'
import { useNarrow } from '../shell/useNarrow.js'
import { Page } from '../ui/Page.js'
import { FlatSections } from '../ui/Section.js'
import {
  navigateToSettings,
  searchEntries,
  settingsGroups,
  settingsLocation,
  type SettingsEntry,
  type SettingsGroup,
} from './settingsGroups.js'
import { EntryTabs, SettingsMenu } from './SettingsMenu.js'
import { SkeletonSections } from '../ui/SkeletonLayouts.js'

function subscribeToHash(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => {
    window.removeEventListener('hashchange', onChange)
  }
}

function groupLabelOf(groups: readonly SettingsGroup[], entry: SettingsEntry): string {
  return groups.find((group) => group.entries.includes(entry))?.label ?? ''
}

// The groups on the left, the open one's entries as tabs over the entry shown. A phone lists the groups first.
export function SettingsPage(): React.JSX.Element {
  const settings = useSettings()
  const hash = useSyncExternalStore(subscribeToHash, currentHash)
  const narrow = useNarrow()
  const [query, setQuery] = useState('')
  const remote = useAccess().mode === 'remote'
  const groups = settingsGroups(remote)
  const location = settingsLocation(groups, hash)
  const searching = query.trim() !== ''
  const entries: readonly SettingsEntry[] = searching
    ? searchEntries(groups, query)
    : [location.entry]
  const listOnly = narrow && !searching && !location.picked
  const paneShown = !narrow || searching || location.picked

  return (
    <Page
      title={t('settings.settings')}
      wide
      actions={
        <Input
          type="search"
          variant="secondary"
          className="ml-auto w-56 min-w-0 max-[719px]:w-full"
          aria-label={t('settings.searchSettings')}
          placeholder={t('settings.searchSettings')}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
          }}
        />
      }
    >
      <div className="flex flex-col gap-5 md:flex-row md:items-start">
        {narrow && !listOnly ? null : (
          // Sticks where it stands (the page's pt-1): any lower, it dropped by the difference on a tall entry only.
          <div className="shrink-0 md:sticky md:top-1 md:max-h-[calc(100vh-7rem)] md:w-44 md:overflow-y-auto">
            <SettingsMenu
              groups={groups}
              selectedId={searching || listOnly ? null : location.group.id}
              asList={listOnly}
              onPick={() => {
                setQuery('')
              }}
            />
          </div>
        )}
        {paneShown ? (
          <div className="@container flex min-w-0 flex-1 flex-col gap-3">
            {narrow && !searching ? (
              <Button
                variant="ghost"
                size="sm"
                className="self-start"
                onPress={() => {
                  setHash('#/settings')
                }}
              >
                <ChevronLeft aria-hidden="true" />
                {t('settings.allSettings')}
              </Button>
            ) : null}
            {searching ? null : (
              <EntryTabs
                group={location.group}
                settings={settings.data}
                selectedId={location.entry.id}
              />
            )}
            {settings.data === undefined ? (
              <SkeletonSections label={t('settings.loading')} />
            ) : entries.length === 0 ? null : (
              // One flat pane; its sections (an entry may render several) read apart by a 1px divider.
              <FlatSections>
                <div className="flex flex-col divide-y divide-[color:var(--default)] rounded-2xl bg-surface px-5 shadow-surface">
                  {entries.map((entry) => (
                    <Fragment key={entry.id}>
                      {searching ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="my-2 -ml-3 self-start text-muted"
                          onPress={() => {
                            setQuery('')
                            navigateToSettings(entry.id)
                          }}
                        >
                          {groupLabelOf(groups, entry)} / {entry.title}
                        </Button>
                      ) : null}
                      {remote && entry.pcOnly === true ? (
                        <p className="py-3 text-sm text-muted" role="note">
                          {t('settings.pcOnlyNote')}
                        </p>
                      ) : null}
                      {entry.render(settings.data)}
                    </Fragment>
                  ))}
                </div>
              </FlatSections>
            )}
            {searching && entries.length === 0 ? (
              <p className="text-sm text-muted" role="status">
                {t('settings.noSettingsMatch')}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </Page>
  )
}
