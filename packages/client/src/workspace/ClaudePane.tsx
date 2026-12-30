import { Button, CloseButton } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import { sessionLabel, type SessionView, type WorkspaceTab } from '@workmate/core'
import { getLanguage, t } from '../i18n.js'
import { SEGMENT_GROUP_WRAP, segmentClass } from '../ui/segmentedStyle.js'
import { Tip } from '../ui/Tip.js'
import { ChatView } from './ChatView.js'
import { PaneTabs, type PhonePane } from './paneTabs.js'
import { markOf, markText, SessionMark } from './SessionMark.js'

interface ClaudePaneProps {
  readonly tab: WorkspaceTab
  readonly active: boolean // false: another ticket tab is open; stay mounted but hidden
  readonly selected: string
  readonly sessions: readonly SessionView[] // their names and what each is up to
  readonly onSelect: (session: string) => void
  readonly onAdd: () => void
  readonly onClose: (session: string) => void
  readonly onPhonePane?: ((pane: PhonePane) => void) | undefined // one pane at a time: the row that picks it
  readonly headerEnd?: React.ReactNode // a phone: the ticket bar's button, at the end of the tab row
}

// Every session stays mounted (hidden) so its scroll position and draft survive a switch, within a tab and between tabs.
export function ClaudePane({
  tab,
  active,
  selected,
  sessions,
  onSelect,
  onAdd,
  onClose,
  onPhonePane,
  headerEnd = null,
}: ClaudePaneProps): React.JSX.Element {
  // One session: its lone segment picks nothing, so the row is left out. + is in the pane row, or the page's menu.
  const single = tab.sessions.length === 1
  const viewOf = (name: string): SessionView | undefined =>
    sessions.find((session) => session.name === name)
  const labelOf = (name: string): string => sessionLabel(name, viewOf(name)?.title ?? null)
  const hintOf = (name: string): string =>
    [labelOf(name), markText(markOf(viewOf(name)))].filter((line) => line !== null).join('\n')
  const addButton = (
    <Tip className="shrink-0" content={t('workspace.newClaudeSession')}>
      <Button
        isIconOnly
        variant="secondary"
        aria-label={t('workspace.newClaudeSession')}
        onPress={onAdd}
      >
        <Plus />
      </Button>
    </Tip>
  )
  return (
    <div className={`h-full min-h-0 min-w-0 flex-1 flex-col ${active ? 'flex' : 'hidden'}`}>
      {/* Only the open tab's pane draws the row; the others stay mounted but hidden. */}
      {onPhonePane === undefined || !active ? null : (
        <div className="flex flex-wrap items-center gap-1.5 pb-2" data-pane-header>
          <PaneTabs
            tabId={tab.id}
            isTicket={tab.kind === 'ticket'}
            current="chat"
            withChat
            onPick={onPhonePane}
          />
          {single ? addButton : null}
          {headerEnd}
        </div>
      )}
      {single ? null : (
        <div
          className="flex flex-wrap items-center gap-1 pb-2"
          // A group, not a tablist: it also holds the close and new-session buttons.
          role="group"
          aria-label={t('workspace.claudeSessions')}
        >
          {/* The sessions as segments of one track, so a second session reads as a choice, not a label. */}
          <div className={SEGMENT_GROUP_WRAP}>
            {tab.sessions.map((name, index) => (
              <div key={name} className={segmentClass(name === selected)}>
                <Tip className="flex self-stretch" content={hintOf(name)}>
                  <button
                    type="button"
                    className="flex items-center gap-1.5 self-stretch"
                    aria-current={name === selected ? 'true' : undefined}
                    aria-description={markText(markOf(viewOf(name))) ?? undefined}
                    onClick={() => {
                      onSelect(name)
                    }}
                  >
                    <span className="max-w-56 truncate max-[719px]:max-w-24">{labelOf(name)}</span>
                    <SessionMark mark={markOf(viewOf(name))} />
                  </button>
                </Tip>
                {index === 0 ? null : (
                  <Tip
                    className="-mr-2 flex"
                    content={t('workspace.close2', { name: labelOf(name) })}
                  >
                    <CloseButton
                      className="size-6 bg-transparent pointer-coarse:size-9 hover:bg-danger hover:text-danger-foreground"
                      aria-label={t('workspace.close2', { name: labelOf(name) })}
                      onPress={() => {
                        onClose(name)
                      }}
                    />
                  </Tip>
                )}
              </div>
            ))}
          </div>
          {addButton}
        </div>
      )}
      {tab.sessions.map((name) => (
        <div
          key={name}
          data-testid={`claude-session-${name}`}
          className="flex min-h-0 flex-1"
          hidden={!active || name !== selected}
        >
          {/* A new language draws the chat anew: it is memoized, and its texts are read as it draws. */}
          <ChatView
            key={getLanguage()}
            session={name}
            tabId={tab.id}
            shown={active && name === selected}
          />
        </div>
      ))}
    </div>
  )
}
