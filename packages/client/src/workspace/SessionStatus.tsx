import { ArrowDown, ArrowUp, CodeFork } from '@gravity-ui/icons'
import { Button, Dropdown } from '@heroui/react'
import type { ChatView } from '@workmate/core'
import { setSessionModel } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { currentModel } from './sessionCommands.js'
import { formatReset, needsLook, TONE_TEXT, toneOf } from './SessionUsage.js'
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
  readonly percent: number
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
        <span className={TONE_TEXT[toneOf(percent)]}>{shown}</span>
      </Button>
    </Tip>
  )
}

interface SessionBranchProps {
  readonly chat: ChatView
  readonly onDetails: () => void // the session settings, which hold the rest
}

// The branch, only while there is something to pull or push; the settings always have it.
export function SessionBranch({ chat, onDetails }: SessionBranchProps): React.JSX.Element | null {
  const { branch } = chat
  const behind = chat.behind ?? 0
  const ahead = chat.ahead ?? 0
  if (branch === null || (behind === 0 && ahead === 0)) {
    return null
  }
  return (
    <Tip className="flex min-w-0" content={`${t('workspace.branch')}: ${branch}`}>
      <Button size="sm" variant="ghost" className={CHIP} onPress={onDetails}>
        <CodeFork width={12} height={12} aria-hidden="true" className="shrink-0" />
        <span className="max-w-40 truncate">{branch}</span>
        {behind === 0 ? null : (
          <span className="flex items-center text-warning">
            <ArrowDown width={12} height={12} aria-hidden="true" />
            <span className="sr-only">{t('workspace.branchPull', { count: behind })}</span>
            <span aria-hidden="true">{behind}</span>
          </span>
        )}
        {ahead === 0 ? null : (
          <span className="flex items-center text-accent">
            <ArrowUp width={12} height={12} aria-hidden="true" />
            <span className="sr-only">{t('workspace.branchPush', { count: ahead })}</span>
            <span aria-hidden="true">{ahead}</span>
          </span>
        )}
      </Button>
    </Tip>
  )
}

interface SessionModelProps extends SessionBranchProps {
  readonly session: string
}

// Beside the send button: the model, and the context and plan used once either runs high.
export function SessionModel({ session, chat, onDetails }: SessionModelProps): React.JSX.Element {
  const { problem, run } = useSessionAction(session)
  const { model } = chat
  const models = chat.catalog?.models ?? []
  const current = currentModel(models, model)
  const percent = chat.usage?.contextPercent ?? null
  const plan = chat.usage?.usage ?? null
  const reset = plan === null ? null : formatReset(plan.resetsAt)
  return (
    <>
      {problem === null ? null : (
        <span role="alert" className="min-w-0 truncate text-xs text-danger">
          {problem}
        </span>
      )}
      {percent === null || !needsLook(percent) ? null : (
        <Meter
          label={t('workspace.contextUsed')}
          shown={`${String(Math.round(percent))}%`}
          percent={percent}
          hint={t('workspace.contextHint')}
          onPress={onDetails}
        />
      )}
      {plan === null || !needsLook(plan.percent) ? null : (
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
      {model === null ? null : (
        <Picker
          label={t('workspace.model')}
          shown={current?.label ?? model}
          hint={
            chat.working ? t('workspace.modelWaitsForTheTurn') : `${t('workspace.model')}: ${model}`
          }
          value={current?.value ?? null}
          options={models}
          disabled={chat.working || models.length === 0}
          onPick={(value) => {
            void run(() => setSessionModel(session, value))
          }}
        />
      )}
    </>
  )
}
