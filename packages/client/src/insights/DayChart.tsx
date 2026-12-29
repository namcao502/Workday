import { Card } from '@heroui/react'
import { mondayOf } from '@workmate/core'
import { useLayoutEffect, useRef } from 'react'
import { t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { dayLabel, formatHours, formatTokens } from './insightsText.js'

export interface DayValue {
  readonly day: string // "YYYY-MM-DD"
  readonly hours: number | null // null = HRM was not read
  readonly tokens: number
}

interface DayChartProps {
  readonly days: readonly DayValue[]
}

// Past this many days the labels shrink to the day of the month and the values live only in the tooltips.
const FULL_LABEL_DAYS = 10
// Past this many days one bar pair stands for a week, so a quarter fits without scrolling.
const DAILY_DAYS = 31
const PLOT_PX = 96
const EMPTY_PX = 2

function heightOf(value: number, max: number): number {
  return max === 0 || value === 0 ? EMPTY_PX : Math.max(EMPTY_PX, (value / max) * PLOT_PX)
}

// The days summed per week, each under its Monday.
function byWeek(days: readonly DayValue[]): readonly DayValue[] {
  const mondays = [...new Set(days.map((day) => mondayOf(day.day)))]
  return mondays.map((monday) => {
    const week = days.filter((day) => mondayOf(day.day) === monday)
    const hours = week.flatMap((day) => (day.hours === null ? [] : [day.hours]))
    return {
      day: monday,
      hours: hours.length === 0 ? null : hours.reduce((sum, value) => sum + value, 0),
      tokens: week.reduce((sum, day) => sum + day.tokens, 0),
    }
  })
}

// Hours and tokens per day in one chart, each scaled to its own maximum, side by side in their own colors.
export function DayChart({ days: allDays }: DayChartProps): React.JSX.Element | null {
  const strip = useRef<HTMLDivElement>(null)
  const weekly = allDays.length > DAILY_DAYS
  const days = weekly ? byWeek(allDays) : allDays
  // What does not fit scrolls; the newest days are the ones to see first.
  useLayoutEffect(() => {
    if (strip.current !== null) {
      strip.current.scrollLeft = strip.current.scrollWidth
    }
  }, [allDays])
  // One bar pair compares nothing, and the totals above the chart already hold its values.
  if (days.length < 2) {
    return null
  }
  const withHours = days.some((day) => day.hours !== null)
  const maxHours = Math.max(0, ...days.map((day) => day.hours ?? 0))
  const maxTokens = Math.max(0, ...days.map((day) => day.tokens))
  const full = !weekly && days.length <= FULL_LABEL_DAYS
  return (
    <Card>
      <Card.Content className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="heading-sub m-0">{weekly ? t('insights.byWeek') : t('insights.byDay')}</h2>
          <span className="flex items-center gap-3 text-xs text-muted">
            {withHours ? (
              <span className="flex items-center gap-1">
                <span className="size-2.5 rounded-sm bg-info" aria-hidden="true" />
                {t('insights.hoursLegend')}
              </span>
            ) : null}
            <span className="flex items-center gap-1">
              <span className="size-2.5 rounded-sm bg-chart-2" aria-hidden="true" />
              tokens
            </span>
          </span>
        </div>
        <div ref={strip} className="flex items-end gap-1 overflow-x-auto pb-1">
          {days.map((day) => {
            const values = [
              ...(day.hours === null ? [] : [formatHours(day.hours)]),
              formatTokens(day.tokens),
            ]
            const label = weekly
              ? t('insights.weekOf', { day: dayLabel(day.day) })
              : dayLabel(day.day)
            return (
              <Tip
                key={day.day}
                className="flex min-w-7 flex-1 flex-col items-center gap-1"
                content={`${label}: ${values.join(' · ')}`}
              >
                <span
                  role="img"
                  aria-label={`${label}: ${values.join(', ')}`}
                  className="flex items-end gap-0.5"
                  style={{ height: PLOT_PX }}
                >
                  {day.hours === null ? null : (
                    <span
                      className="w-3 rounded-t bg-info"
                      style={{ height: heightOf(day.hours, maxHours) }}
                    />
                  )}
                  <span
                    className="w-3 rounded-t bg-chart-2"
                    style={{ height: heightOf(day.tokens, maxTokens) }}
                  />
                </span>
                <span className="whitespace-nowrap text-xs text-muted">
                  {full || weekly ? dayLabel(day.day) : day.day.slice(8).replace(/^0/, '')}
                </span>
                {full ? (
                  // No room on a phone: the tooltip has them.
                  <span className="whitespace-nowrap text-xs tabular-nums max-[719px]:hidden">
                    {values.join(' · ')}
                  </span>
                ) : null}
              </Tip>
            )
          })}
        </div>
      </Card.Content>
    </Card>
  )
}
