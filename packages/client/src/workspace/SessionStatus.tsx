import { ArrowDown, ArrowUp, CodeFork } from '@gravity-ui/icons'
import { Button, Dropdown } from '@heroui/react'
import { AGENT_EFFORTS, isAgentEffort, type ChatView } from '@workmate/core'
import { setSessionEffort, setSessionModel } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { ChangedLines } from './BranchStatus.js'
import { toggleAside } from './asideStore.js'
import { toggleChatDetail, useChatDetail } from './chatDetail.js'
import { showChanges } from './paneTabs.js'
import { currentModel } from './sessionCommands.js'
import { chatDetailLabel, effortLabel } from './SessionDialog.js'
import { formatReset, formatTokens, TONE_TEXT, toneOf } from './SessionUsage.js'
import { useSessionAction } from './useSessionAction.js'

const CHIP = 'h-6 min-w-0 gap-1 px-1.5 text-xs font-normal text-muted pointer-coarse:h-9'

interface PickerProps {
  readonly label: string
  readonly shown: string
  readonly hint: string
  readonly value: string | null
  readonly options: readonly { readonly value: string; readonly label: string }[]
  readonly disabled?: boolean
  readonly onPick: (value: string) => void
}

function Picker({
  label,
  shown,
  hint,
  value,
  options,
  disabled = false,
  onPick,
}: PickerProps): React.JSX.Element {
  return (
    <Dropdown>
      <Tip className="flex" content={hint}>
        <Button
          size="sm"
          variant="ghost"
          className={CHIP}
          aria-label={`${label}: ${shown}`}
          isDisabled={disabled}
        >
          {shown}
        </Button>
      </Tip>
      <Dropdown.Popover placement="top end">
        <Dropdown.Menu
          aria-label={label}
          selectionMode="single"
          selectedKeys={value === null ? [] : [value]}
          onAction={(key) => {
            onPick(String(key))
          }}
        >
          {options.map((option) => (
            <Dropdown.Item key={option.value} id={option.value} textValue={option.label}>
              <Dropdown.ItemIndicator />
              {option.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

interface MeterProps {
  readonly label: string
  readonly shown: string
  readonly percent: number | null // colors the value once it needs a look
  readonly hint: string
  readonly onPress: () => void
}

function Meter({ label, shown, percent, hint, onPress }: MeterProps): React.JSX.Element {
  return (
    <Tip className="flex" content={hint}>
      <Button
        size="sm"
        variant="ghost"
        className={`${CHIP} tabular-nums`}
        aria-label={`${label}: ${shown}`}
        onPress={onPress}
      >
        {label}
        <span className={percent === null ? '' : TONE_TEXT[toneOf(percent)]}>{shown}</span>
      </Button>
    </Tip>
  )
}

interface SessionStatusProps {
  readonly session: string
  readonly tabId: string
  readonly chat: ChatView
  readonly onDetails: () => void // the session settings, which hold the rest
}

// Under the message box: the branch and its changes, the model and effort (each picked right here), the context and plan used.
export function SessionStatus({
  session,
  tabId,
  chat,
  onDetails,
}: SessionStatusProps): React.JSX.Element | null {
  const { problem, run } = useSessionAction(session)
  const detail = useChatDetail()
  const { branch, added, removed, ahead, behind, model, effort, contextTokens } = chat
  const models = chat.catalog?.models ?? []
  const current = currentModel(models, model)
  const efforts = current === null ? AGENT_EFFORTS : current.efforts
  const percent = chat.usage?.contextPercent ?? null
  const plan = chat.usage?.usage ?? null
  const reset = plan === null ? null : formatReset(plan.resetsAt)
  const context =
    percent !== null
      ? `${String(Math.round(percent))}%`
      : contextTokens !== null
        ? formatTokens(contextTokens)
        : null
  return (
    <div
      className="flex shrink-0 flex-wrap items-center gap-x-1 px-1"
      role="group"
      aria-label={t('workspace.sessionStatus')}
    >
      {branch === null ? null : (
        <Tip className="flex min-w-0" content={`${t('workspace.branch')}: ${branch}`}>
          <Button size="sm" variant="ghost" className={CHIP} onPress={onDetails}>
            <CodeFork width={12} height={12} aria-hidden="true" className="shrink-0" />
            <span className="max-w-56 truncate">{branch}</span>
            {behind === null || behind === 0 ? null : (
              <span className="flex items-center text-warning">
                <ArrowDown width={12} height={12} aria-hidden="true" />
                <span className="sr-only">{t('workspace.branchPull', { count: behind })}</span>
                <span aria-hidden="true">{behind}</span>
              </span>
            )}
            {ahead === null || ahead === 0 ? null : (
              <span className="flex items-center text-accent">
                <ArrowUp width={12} height={12} aria-hidden="true" />
                <span className="sr-only">{t('workspace.branchPush', { count: ahead })}</span>
                <span aria-hidden="true">{ahead}</span>
              </span>
            )}
          </Button>
        </Tip>
      )}
      {added === 0 && removed === 0 ? null : (
        <Tip className="flex" content={t('workspace.seeTheChanges')}>
          <Button
            size="sm"
            variant="ghost"
            className={CHIP}
            aria-label={`${t('workspace.seeTheChanges')}: +${String(added)} -${String(removed)}`}
            onPress={() => {
              showChanges(tabId)
            }}
          >
            <ChangedLines added={added} removed={removed} />
          </Button>
        </Tip>
      )}
      {problem === null ? null : (
        <span role="alert" className="min-w-0 truncate text-xs text-danger">
          {problem}
        </span>
      )}
      <div className="ml-auto flex items-center gap-x-1">
        <Tip className="flex" content={t('workspace.asideOpenHint')}>
          <Button
            size="sm"
            variant="ghost"
            className={CHIP}
            onPress={() => {
              toggleAside(session)
            }}
          >
            {t('workspace.aside')}
          </Button>
        </Tip>
        <Tip className="flex" content={t('workspace.chatDetailHint')}>
          <Button
            size="sm"
            variant="ghost"
            className={CHIP}
            aria-label={`${t('workspace.chatDetail')}: ${chatDetailLabel(detail)}`}
            onPress={toggleChatDetail}
          >
            {chatDetailLabel(detail)}
          </Button>
        </Tip>
        {model === null ? null : (
          <Picker
            label={t('workspace.model')}
            shown={current?.label ?? model}
            hint={
              chat.working
                ? t('workspace.modelWaitsForTheTurn')
                : `${t('workspace.model')}: ${model}`
            }
            value={current?.value ?? null}
            options={models}
            disabled={chat.working || models.length === 0}
            onPick={(value) => {
              void run(() => setSessionModel(session, value))
            }}
          />
        )}
        {efforts.length === 0 ? null : (
          <Picker
            label={t('workspace.effort')}
            shown={effort === null ? t('workspace.effortDefault') : effortLabel(effort)}
            hint={
              effort === null
                ? `${t('workspace.effort')}: ${t('workspace.effortNotPicked')}`
                : t('workspace.effort')
            }
            value={effort}
            options={efforts.map((value) => ({ value, label: effortLabel(value) }))}
            onPick={(value) => {
              if (isAgentEffort(value)) {
                void run(() => setSessionEffort(session, value))
              }
            }}
          />
        )}
        {context === null ? null : (
          <Meter
            label={t('workspace.contextUsed')}
            shown={context}
            percent={percent}
            hint={t('workspace.contextHint')}
            onPress={onDetails}
          />
        )}
        {plan === null ? null : (
          <Meter
            label={t('workspace.usage')}
            shown={`${String(Math.round(plan.percent))}%`}
            percent={plan.percent}
            hint={
              reset === null
                ? t('workspace.usage')
                : `${t('workspace.usage')}: ${t('workspace.resets')} ${reset}`
            }
            onPress={onDetails}
          />
        )}
      </div>
    </div>
  )
}
