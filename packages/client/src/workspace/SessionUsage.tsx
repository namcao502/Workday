import { Label, Meter } from '@heroui/react'
import type { UsageWindow } from '@workmate/core'
import { dateFormatter, getLanguage, t } from '../i18n.js'

const TOKENS_PER_K = 1000
const WARNING_PERCENT = 70
const DANGER_PERCENT = 90

// "Tue Nov 17, 5:00 PM" for a reset after today, "5:00 PM" for one today.
export function formatReset(iso: string | null): string | null {
  if (iso === null) {
    return null
  }
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) {
    return null
  }
  const sameDay = at.toDateString() === new Date().toDateString()
  return dateFormatter(getLanguage() === 'vi' ? 'vi-VN' : 'en-US', {
    ...(sameDay ? {} : { weekday: 'short', month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(at)
}

// 75500 -> "75.5K"; small counts stay whole.
export function formatTokens(count: number): string {
  return count < TOKENS_PER_K ? String(count) : `${(count / TOKENS_PER_K).toFixed(1)}K`
}

type MeterTone = 'default' | 'warning' | 'danger'

// Plain until it needs a look: yellow from 70%, red from 90%.
export function toneOf(percent: number): MeterTone {
  if (percent >= DANGER_PERCENT) {
    return 'danger'
  }
  return percent >= WARNING_PERCENT ? 'warning' : 'default'
}

// Worth a place on screen: the meter is no longer plain.
export function needsLook(percent: number): boolean {
  return toneOf(percent) !== 'default'
}

export const TONE_TEXT: Readonly<Record<MeterTone, string>> = {
  default: '',
  warning: 'text-warning',
  danger: 'text-danger',
}

interface UsageMeterProps {
  readonly label: string
  readonly percent: number
  readonly detail: string | null // muted, before the percent
}

function UsageMeter({ label, percent, detail }: UsageMeterProps): React.JSX.Element {
  const value = Math.round(percent)
  const tone = toneOf(percent)
  const shown = `${String(value)}%`
  return (
    <Meter
      size="sm"
      color={tone}
      value={value}
      valueLabel={detail === null ? shown : `${shown}, ${detail}`}
    >
      <Label className="text-xs font-normal">{label}</Label>
      <Meter.Output className="flex gap-2 text-xs font-normal">
        {detail === null ? null : <span className="text-muted">{detail}</span>}
        <span className={`font-semibold ${TONE_TEXT[tone]}`}>{shown}</span>
      </Meter.Output>
      <Meter.Track>
        <Meter.Fill />
      </Meter.Track>
    </Meter>
  )
}

interface SessionUsageProps {
  readonly tokens: number | null
  readonly contextPercent: number | null
  readonly plan: UsageWindow | null
}

// How full the chat's context is, and how much of the plan's window is used.
export function SessionUsage({
  tokens,
  contextPercent,
  plan,
}: SessionUsageProps): React.JSX.Element {
  const reset = plan === null ? null : formatReset(plan.resetsAt)
  return (
    <div className="flex w-full flex-col gap-2 text-xs">
      {contextPercent !== null ? (
        <UsageMeter
          label={t('workspace.contextUsed')}
          percent={contextPercent}
          detail={tokens === null ? null : formatTokens(tokens)}
        />
      ) : tokens !== null ? (
        // No percent until Claude reports one: the count alone.
        <span className="flex justify-between">
          {t('workspace.tokens')}
          <span className="font-semibold">{formatTokens(tokens)}</span>
        </span>
      ) : null}
      {plan === null ? null : (
        <div className="flex flex-col gap-1">
          <UsageMeter label={t('workspace.usage')} percent={plan.percent} detail={null} />
          {reset === null ? null : (
            <span className="text-right text-muted">
              {t('workspace.resets')} {reset}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
