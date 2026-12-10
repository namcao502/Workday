import { Button, CloseButton } from '@heroui/react'
import { Plus } from '@gravity-ui/icons'
import { sessionLabel, type WorkspaceTab } from '@workday/core'
import { t } from '../i18n.js'
import { SEGMENT_GROUP_WRAP, segmentClass } from '../ui/segmentedStyle.js'
import { ChatView } from './ChatView.js'
import { PaneTabs, type PhonePane } from './paneTabs.js'
import type { PaneToggle } from './paneToggle.js'

interface ClaudePaneProps {
  readonly tab: WorkspaceTab
  readonly active: boolean // false: another ticket tab is open; stay mounted but hidden
  readonly selected: string
  readonly waiting: ReadonlySet<string> // sessions waiting for the user: a dot, as on the tab
  readonly toggle: PaneToggle // hides this pane, or brings the other one back
  readonly onSelect: (session: string) => void
  readonly onAdd: () => void
  readonly onClose: (session: string) => void
  readonly onPhonePane?: ((pane: PhonePane) => void) | undefined // a phone: one tab row in place of the toggle
}

// Every session stays mounted (hidden) so its scroll position and draft survive a switch, within a tab and between tabs.
export function ClaudePane({
  tab,
  active,
  selected,
  waiting,
  toggle,
  onSelect,
  onAdd,
  onClose,
  onPhonePane,
}: ClaudePaneProps): React.JSX.Element {
  return (
    <div
      className={`h-full min-h-0 min-w-0 flex-1 flex-col rounded-2xl bg-surface p-3 shadow-surface ${active ? 'flex' : 'hidden'}`}
    >
      {/* Only the open tab's pane draws the row; the others stay mounted but hidden. */}
      {onPhonePane === undefined || !active ? null : (
        <div className="pb-2">
          <PaneTabs
            tabId={tab.id}
            isTicket={tab.kind === 'ticket'}
            current="chat"
            withChat
            onPick={onPhonePane}
          />
        </div>
      )}
      <div
        className="flex flex-wrap items-center gap-1 pb-2"
        // A group, not a tablist: it also holds the close, new-session and chat toggle buttons.
        role="group"
        aria-label={t('workspace.claudeSessions')}
      >
        {/* The sessions as segments of one track, so a second session reads as a choice, not a label. */}
        <div className={SEGMENT_GROUP_WRAP}>
          {tab.sessions.map((name, index) => (
            <div key={name} className={segmentClass(name === selected)}>
              <button
                type="button"
                className="flex items-center gap-1.5 self-stretch"
                aria-current={name === selected ? 'true' : undefined}
                onClick={() => {
                  onSelect(name)
                }}
              >
                {sessionLabel(name)}
                {waiting.has(name) ? (
                  <span
                    className="size-2 flex-none rounded-full bg-danger"
                    data-testid="session-dot"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
              {index === 0 ? null : (
                <CloseButton
                  className="-mr-2 size-6 bg-transparent pointer-coarse:size-9 hover:bg-danger hover:text-danger-foreground"
                  aria-label={t('workspace.close2', { name: sessionLabel(name) })}
                  onPress={() => {
                    onClose(name)
                  }}
                />
              )}
            </div>
          ))}
        </div>
        <Button
          isIconOnly
          variant="secondary"
          size="sm"
          aria-label={t('workspace.newClaudeSession')}
          onPress={onAdd}
        >
          <Plus />
        </Button>
        {onPhonePane === undefined ? (
          <Button className="ml-auto" variant="secondary" size="sm" onPress={toggle.onPress}>
            {toggle.label}
          </Button>
        ) : null}
      </div>
      {tab.sessions.map((name) => (
        <div
          key={name}
          data-testid={`claude-session-${name}`}
          className="flex min-h-0 flex-1"
          hidden={!active || name !== selected}
        >
          <ChatView session={name} tabId={tab.id} shown={active && name === selected} />
        </div>
      ))}
    </div>
  )
}
