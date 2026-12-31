import { Button, Chip, Input, Modal } from '@heroui/react'
import { AGENT_EFFORTS, type AgentEffort, type AgentModel, type ChatView } from '@workmate/core'
import { useState } from 'react'
import { useSettings } from '../api/useSettings.js'
import { usePastChats } from '../api/useWorkspace.js'
import { resumeChat, setSessionEffort, setSessionModel } from '../api/workspaceApi.js'
import { formatShortDate, getLanguage, t } from '../i18n.js'
import { Segmented } from '../ui/Segmented.js'
import { Tip } from '../ui/Tip.js'
import { BranchStatus, ChangedLines } from './BranchStatus.js'
import { commandGroups, currentModel, type CommandGroupId } from './sessionCommands.js'
import { setChatDetail, useChatDetail, type ChatDetail } from './chatDetail.js'
import { SessionName } from './SessionName.js'
import { SessionUsage } from './SessionUsage.js'
import { useSessionAction } from './useSessionAction.js'

export function effortLabel(effort: AgentEffort): string {
  switch (effort) {
    case 'low':
      return t('workspace.effortLow')
    case 'medium':
      return t('workspace.effortMedium')
    case 'high':
      return t('workspace.effortHigh')
    case 'xhigh':
      return t('workspace.effortXhigh')
    case 'max':
      return t('workspace.effortMax')
  }
}

export function chatDetailLabel(detail: ChatDetail): string {
  return detail === 'full' ? t('workspace.chatDetailFull') : t('workspace.chatDetailShort')
}

const CHAT_DETAILS: readonly ChatDetail[] = ['short', 'full']

function groupLabel(id: CommandGroupId): string {
  switch (id) {
    case 'yours':
      return t('workspace.commandsYours')
    case 'plugins':
      return t('workspace.commandsOfPlugins')
    case 'claude':
      return t('workspace.commandsOfClaude')
  }
}

interface PartProps {
  readonly title: string
  readonly children: React.ReactNode
}

function Part({ title, children }: PartProps): React.JSX.Element {
  return (
    <section className="flex flex-col gap-2 border-t border-separator pt-3 first:border-0 first:pt-0">
      <h3 className="m-0 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

interface ModelRowsProps {
  readonly models: readonly AgentModel[]
  readonly current: AgentModel | null
  readonly disabled: boolean
  readonly onPick: (model: string) => void
}

function ModelRows({ models, current, disabled, onPick }: ModelRowsProps): React.JSX.Element {
  return (
    <div role="radiogroup" aria-label={t('workspace.model')} className="flex flex-col gap-0.5">
      {models.map((model) => (
        <button
          key={model.value}
          type="button"
          role="radio"
          aria-checked={model === current}
          aria-label={model.label}
          disabled={disabled}
          className={`list-row flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm disabled:opacity-60 ${model === current ? 'bg-surface-secondary' : ''}`}
          onClick={() => {
            onPick(model.value)
          }}
        >
          <span className={`shrink-0 ${model === current ? 'font-semibold text-accent' : ''}`}>
            {model.label}
          </span>
          <span className="min-w-0 truncate text-xs text-muted">{model.description}</span>
        </button>
      ))}
    </div>
  )
}

interface PastChatsProps {
  readonly session: string
  readonly onPick: (id: string) => void
}

function PastChats({ session, onPick }: PastChatsProps): React.JSX.Element {
  const chats = usePastChats(session, true).data
  const timeZone = useSettings().data?.config.timeZone ?? 'UTC'
  if (chats?.length === 0) {
    return <p className="m-0 text-sm text-muted">{t('workspace.noEarlierChats')}</p>
  }
  return (
    <ul className="m-0 flex max-h-56 list-none flex-col overflow-auto p-0">
      {(chats ?? []).map((chat) => (
        <li key={chat.id}>
          <button
            type="button"
            disabled={chat.current}
            className="list-row flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm disabled:opacity-60"
            onClick={() => {
              onPick(chat.id)
            }}
          >
            <span className="min-w-0 flex-1 truncate">
              {chat.title ?? t('workspace.untitledChat')}
            </span>
            <span className="shrink-0 text-xs text-muted">
              {chat.current
                ? t('workspace.shownNow')
                : formatShortDate(new Date(chat.modifiedAt), getLanguage(), timeZone)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

interface SessionDialogProps {
  readonly session: string
  readonly chat: ChatView
  readonly onClose: () => void
  readonly onCompact: () => void
  readonly onClear: () => void
  readonly onAside: () => void // opens the questions beside the chat
  readonly onCommand: (name: string) => void // goes to the message box, to be completed and sent there
}

// Everything about one Claude session that would else be a slash command: its model and effort, what the chat
// uses, compact / clear / an earlier chat, and the other commands behind one button.
export function SessionDialog({
  session,
  chat,
  onClose,
  onCompact,
  onClear,
  onAside,
  onCommand,
}: SessionDialogProps): React.JSX.Element {
  const { problem, run } = useSessionAction(session)
  const detail = useChatDetail()
  const [picking, setPicking] = useState(false) // the earlier chats are listed
  const [listing, setListing] = useState(false) // the commands are listed
  const [search, setSearch] = useState('')
  const { model, working, branch, added, removed, ahead, behind, contextTokens, usage } = chat
  const models = chat.catalog?.models ?? []
  const commands = chat.catalog?.commands ?? []
  const current = currentModel(models, model)
  const groups = commandGroups(commands, search)
  const contextPercent = usage?.contextPercent ?? null
  const plan = usage?.usage ?? null
  const hasUsage = contextTokens !== null || contextPercent !== null || plan !== null
  // Unknown until Claude ran: offer every level, it runs the nearest one it has.
  const efforts = current === null || models.length === 0 ? AGENT_EFFORTS : current.efforts

  return (
    <Modal.Backdrop
      isOpen
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <Modal.Container>
        <Modal.Dialog aria-label={t('workspace.sessionSettings')} className="sm:max-w-2xl">
          <Modal.CloseTrigger />
          <Modal.Header>
            <Modal.Heading>{t('workspace.sessionSettings')}</Modal.Heading>
          </Modal.Header>
          <Modal.Body className="flex flex-col gap-3">
            {problem === null ? null : (
              <p role="alert" className="m-0 text-sm text-danger">
                {problem}
              </p>
            )}
            <Part title={t('workspace.sessionName')}>
              <SessionName session={session} run={run} />
            </Part>
            <Part title={t('workspace.model')}>
              {model === null ? null : <span className="text-xs text-muted">{model}</span>}
              {models.length === 0 ? (
                <p className="m-0 text-xs text-muted">{t('workspace.modelsAfterTheFirstRun')}</p>
              ) : (
                <ModelRows
                  models={models}
                  current={current}
                  disabled={working}
                  onPick={(value) => {
                    void run(() => setSessionModel(session, value))
                  }}
                />
              )}
              {working ? (
                <p className="m-0 text-xs text-muted">{t('workspace.modelWaitsForTheTurn')}</p>
              ) : null}
            </Part>
            {efforts.length === 0 ? null : (
              <Part title={t('workspace.effort')}>
                <Segmented
                  label={t('workspace.effort')}
                  value={chat.effort}
                  options={efforts.map((value) => ({ value, label: effortLabel(value) }))}
                  onChange={(value) => {
                    void run(() => setSessionEffort(session, value))
                  }}
                  wrap
                />
                <p className="m-0 text-xs text-muted">
                  {chat.effort === null ? `${t('workspace.effortNotPicked')} ` : ''}
                  {t('workspace.effortHint')}
                </p>
              </Part>
            )}
            <Part title={t('workspace.chatDetail')}>
              <Segmented
                label={t('workspace.chatDetail')}
                value={detail}
                options={CHAT_DETAILS.map((value) => ({ value, label: chatDetailLabel(value) }))}
                onChange={setChatDetail}
              />
              <p className="m-0 text-xs text-muted">{t('workspace.chatDetailExplained')}</p>
            </Part>
            <Part title={t('workspace.thisChat')}>
              <div className="flex flex-wrap items-center gap-2">
                {branch !== null ? (
                  <BranchStatus
                    session={session}
                    branch={branch}
                    ahead={ahead}
                    behind={behind}
                    added={added}
                    removed={removed}
                  />
                ) : added !== 0 || removed !== 0 ? (
                  <span className="flex text-xs">
                    <ChangedLines added={added} removed={removed} />
                  </span>
                ) : null}
                {chat.mode === 'bypassPermissions' ? (
                  <Tip content={t('workspace.bypassPermissionsOn')}>
                    <Chip size="sm" color="warning">
                      {t('workspace.bypassShort')}
                    </Chip>
                  </Tip>
                ) : null}
              </div>
              {hasUsage ? (
                <SessionUsage tokens={contextTokens} contextPercent={contextPercent} plan={plan} />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onPress={onAside}>
                  {t('workspace.aside')}
                </Button>
                <Button size="sm" variant="secondary" isDisabled={working} onPress={onCompact}>
                  {t('workspace.compactChat')}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={working}
                  aria-expanded={picking}
                  onPress={() => {
                    setPicking(!picking)
                  }}
                >
                  {t('workspace.openAnEarlierChat')}
                </Button>
                {commands.length === 0 ? null : (
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-expanded={listing}
                    onPress={() => {
                      setListing(!listing)
                    }}
                  >
                    {t('workspace.commands')}
                  </Button>
                )}
                <Button size="sm" variant="danger-soft" isDisabled={working} onPress={onClear}>
                  {t('workspace.clearChat')}
                </Button>
              </div>
              {picking && !working ? (
                <PastChats
                  session={session}
                  onPick={(id) => {
                    void run(() => resumeChat(session, id)).then((done) => {
                      if (done) {
                        onClose()
                      }
                    })
                  }}
                />
              ) : null}
            </Part>
            {commands.length === 0 || !listing ? null : (
              <Part title={t('workspace.commands')}>
                <p className="m-0 text-xs text-muted">{t('workspace.commandsHint')}</p>
                <Input
                  autoFocus // also scrolls the list into view, below the button that opened it
                  variant="secondary"
                  className="w-full"
                  aria-label={t('workspace.findACommand')}
                  placeholder={t('workspace.findACommand')}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                  }}
                />
                {groups.length === 0 ? (
                  <p className="m-0 text-sm text-muted" role="status">
                    {t('workspace.noCommandFound')}
                  </p>
                ) : null}
                {groups.map((group) => (
                  <div key={group.id} className="flex flex-col gap-1">
                    <h4 className="m-0 text-xs font-medium text-muted">{groupLabel(group.id)}</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {group.commands.map((command) => (
                        <Tip key={command.name} content={command.description}>
                          <Button
                            size="sm"
                            variant="secondary"
                            onPress={() => {
                              onCommand(command.name)
                            }}
                          >
                            {command.name}
                          </Button>
                        </Tip>
                      ))}
                    </div>
                  </div>
                ))}
              </Part>
            )}
          </Modal.Body>
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
