import { useQueryClient } from '@tanstack/react-query'
import {
  addDays,
  buildLogDays,
  evenSplit,
  isHrmClosed,
  mondayOf,
  parseTicketKeys,
  WORK_MINUTES,
  zonedClock,
  type LogDayView,
  type QueueEntry,
  type SettingsView,
  type TimesheetView,
} from '@workmate/core'
import { useEffect, useRef, useState } from 'react'
import { queryKeys, readWeek, type LogTarget } from '../api/client.js'
import { useAccess } from '../api/useMe.js'
import { useSettings } from '../api/useSettings.js'
import {
  useDaySuggestions,
  useNow,
  useRefreshDaySuggestions,
  useRefreshTimesheet,
  useTicketChecks,
  useTimesheetView,
} from '../api/useTimesheet.js'
import { errorText } from '../errors.js'
import { formatClock, t } from '../i18n.js'
import { useNarrow } from '../shell/useNarrow.js'
import { Card } from '@heroui/react'
import { ActionMenu, type MenuAction } from '../ui/ActionMenu.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { DateInput } from '../ui/DateInput.js'
import { Page } from '../ui/Page.js'
import { DayCard } from './DayCard.js'
import { DaySuggestions } from './DaySuggestions.js'
import { HoursSwitch } from './HoursSwitch.js'
import { LogInput, TypedTickets, type LogAction } from './LogInput.js'
import { LogOffDialog } from './LogOffDialog.js'
import { TimesheetBanners } from './TimesheetBanners.js'
import { logTimeMinutes, showReminder } from './timesheetState.js'
import { dateLabel, formatMinutes } from './timesheetText.js'
import { useTimesheetActions } from './useTimesheetActions.js'
import { hrmCell } from './weekCells.js'
import { WeekNav, WeekReadStatus } from './WeekNav.js'
import { WeekNotes, WeekSummary } from './WeekSummary.js'
import { WeekTotals } from './WeekTotals.js'
import { Tip } from '../ui/Tip.js'
import { LoadError } from '../ui/LoadError.js'
import { SkeletonCardGrid } from '../ui/SkeletonLayouts.js'

const WORKDAYS = 5

// A phone lists the days: today, the one to act on, comes before the days already done.
function todayFirst(days: readonly LogDayView[], today: string): readonly LogDayView[] {
  return [...days.filter((day) => day.date === today), ...days.filter((day) => day.date !== today)]
}

type Confirming = 'off' | 'clear' | null

// As in the WPF app: the first view of the current week reads with a background browser (the saved sign-in), and the
// server keeps the token until it expires. A server with no week at all (it restarted under an open page) is asked
// again without a browser, or the page would load forever. Kept in the query cache so a test gets a fresh one.
function useFirstRead(thisMonday: string, hasWeek: boolean): void {
  const queryClient = useQueryClient()
  useEffect(() => {
    queryClient.setQueryDefaults(queryKeys.timesheetVisited, { gcTime: Infinity })
    const visited = queryClient.getQueryData(queryKeys.timesheetVisited) === true
    if (visited && hasWeek) {
      return
    }
    queryClient.setQueryData(queryKeys.timesheetVisited, true)
    readWeek(thisMonday, !visited).catch(() => undefined)
  }, [queryClient, thisMonday, hasWeek])
}

// Once a new week starts, the page that followed into it asks the server to read it.
function useWeekRollover(thisMonday: string, monday: string): void {
  const lastThisMonday = useRef(thisMonday)
  useEffect(() => {
    if (lastThisMonday.current === thisMonday) {
      return
    }
    lastThisMonday.current = thisMonday
    if (monday === thisMonday) {
      readWeek(thisMonday, false).catch(() => undefined)
    }
  }, [thisMonday, monday])
}

interface BodyProps {
  readonly view: TimesheetView
  readonly config: SettingsView['config']
}

function TimesheetBody({ view, config }: BodyProps): React.JSX.Element {
  const { language, timeZone } = config
  const clock = zonedClock(timeZone, useNow())
  const refresh = useRefreshTimesheet()
  const actions = useTimesheetActions(language)
  const canAct = useAccess().canAct('timesheet')
  const narrow = useNarrow()
  // The page's own clock, not the server's today: a page left open must follow a new day and week.
  const thisMonday = mondayOf(clock.date)
  const [monday, setMonday] = useState(thisMonday)
  const [date, setDate] = useState(clock.date)
  const [today, setToday] = useState(clock.date)
  if (today !== clock.date) {
    // A new day moves what was on the old today (the week shown, the picked day); a day picked by hand stays.
    setToday(clock.date)
    if (date === today) {
      setDate(clock.date)
    }
    if (monday === mondayOf(today)) {
      setMonday(thisMonday)
    }
  }
  useWeekRollover(thisMonday, monday)
  const [text, setText] = useState('')
  const [custom, setCustom] = useState<readonly number[] | null>(null)
  const [pickingDay, setPickingDay] = useState(false) // the date field for a day outside the week
  const [confirming, setConfirming] = useState<Confirming>(null)
  const [pointed, setPointed] = useState<string | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  useFirstRead(thisMonday, view.week !== null)
  const daySuggestions = useDaySuggestions(date, canAct)
  const refreshDaySuggestions = useRefreshDaySuggestions()
  const refreshSuggestions = (): void => {
    void refreshDaySuggestions()
  }

  const projectKey = config.jira?.projectKey ?? null
  const parsed = parseTicketKeys(text, projectKey)
  const typedKeys = parsed.tickets
  const usesCustom = custom !== null && custom.length === typedKeys.length
  const typedMinutes = usesCustom ? custom : evenSplit(typedKeys.length)
  const checks = useTicketChecks(typedKeys)
  const queuedChecks = useTicketChecks([...new Set(view.queue.flatMap((entry) => entry.tickets))])
  const summaries = Object.fromEntries(
    Object.values(queuedChecks).flatMap((check) =>
      check.summary === null ? [] : [[check.key, check.summary]],
    ),
  )
  // HRM's own summary for a logged ticket, Jira's for a queued one.
  const weekSummaries: Readonly<Record<string, string>> = {
    ...summaries,
    ...Object.fromEntries(
      (view.week?.hrmTasks ?? []).flatMap((task) =>
        task.summary === null || task.summary === '' ? [] : [[task.ticketKey, task.summary]],
      ),
    ),
  }
  const total = typedMinutes.reduce((sum, minutes) => sum + minutes, 0)
  const problem = ((): string | null => {
    if (parsed.invalid.length !== 0) {
      return errorText({ code: 'invalidTicket' })
    }
    if (typedMinutes.some((minutes) => !(minutes > 0))) {
      return t('timesheet.eachTicketNeeds0h')
    }
    return total > WORK_MINUTES ? `${formatMinutes(total)} - ${t('timesheet.over8h')}` : null
  })()

  const week = view.week !== null && view.week.monday === monday ? view.week : null
  const reading = week === null || week.reading
  const weekdays = Array.from({ length: WORKDAYS }, (_, index) => addDays(monday, index))
  const days = buildLogDays(weekdays, week?.coverage ?? null, view.queue, clock.date)
  const outside = view.queue.filter(
    (entry) => !days.some((day) => day.queued !== null && day.date === entry.date),
  )
  const baseUrl = config.jira?.baseUrl
  const urlFor = (key: string): string => (baseUrl === undefined ? '' : `${baseUrl}/browse/${key}`)
  const typed = { date, tickets: typedKeys, minutes: usesCustom ? typedMinutes : null }
  const clearTyped = (): void => {
    setText('')
    setCustom(null)
  }
  const canLog = view.tscConnected && view.hrmConnected
  const working = actions.working
  // What a day already holds: queued, written in TSC, or logged in HRM.
  const keysOn = (target: string): ReadonlySet<string> =>
    new Set([
      ...view.queue.flatMap((entry) => (entry.date === target ? entry.tickets : [])),
      ...parseTicketKeys(
        week?.coverage?.find((day) => day.date === target)?.tscText ?? null,
        projectKey,
      ).tickets,
      ...(week?.hrmTasks ?? []).flatMap((task) => (task.date === target ? [task.ticketKey] : [])),
    ])
  // The same request as typing the ticket: an even split with what the day has queued.
  const addTicket = (target: string, key: string): void => {
    void actions.addTyped({ date: target, tickets: [key], minutes: null }, refreshSuggestions)
  }
  const pickedDay = days.find((day) => day.date === date)
  // Only once the search ran, on a day still to be logged; without a dev repo there was no search.
  const nothingFound =
    daySuggestions.data !== undefined &&
    config.workspace.devRepoPath !== null &&
    !reading &&
    date <= clock.date &&
    (pickedDay?.state === 'empty' || pickedDay?.state === 'queued')
  const suggestions = canAct ? (
    <DaySuggestions
      emptyNote={nothingFound}
      suggestions={daySuggestions.data ?? []}
      busy={working !== null}
      onAdd={(tickets, minutes) => {
        void actions.addTyped({ date, tickets, minutes }, refreshSuggestions)
      }}
    />
  ) : null
  // The picked day's entry and suggestions sit in its card; a day outside the week shown has them on top.
  const pickedInWeek = pickedDay !== undefined

  function shiftWeek(weeks: -1 | 1): void {
    const next = addDays(monday, weeks * 7)
    setMonday(next)
    // The entry follows into the week shown: today in this week, else its Monday.
    setDate(next === thisMonday ? clock.date : next)
    setPickingDay(false)
    readWeek(next, false).catch(() => undefined)
  }

  function onAction(action: LogAction): void {
    if (action === 'add') {
      void actions.addTyped(typed, clearTyped)
    } else if (action === 'off' || action === 'clear') {
      setConfirming(action)
    } else {
      const targets: Record<'now' | 'tsc' | 'hrm', LogTarget> = {
        now: 'both',
        tsc: 'tsc',
        hrm: 'hrm',
      }
      void actions.logTyped(typed, targets[action], clearTyped)
    }
  }

  // A day's own Log now or hours edit does not hold the entry.
  const logWorking =
    working !== null && working.action !== 'drain' && working.action !== 'save'
      ? working.action
      : null
  const ready = typedKeys.length !== 0 && problem === null && logWorking === null
  const hrmClosed = isHrmClosed(date, clock)
  const entry = canAct ? (
    <>
      <LogInput
        text={text}
        ready={ready}
        working={logWorking}
        hrmClosed={hrmClosed}
        canLog={canLog}
        onText={(next) => {
          setText(next)
          setCustom(null)
        }}
        onAction={onAction}
      />
      {suggestions}
    </>
  ) : null

  function renderCard(day: ReturnType<typeof buildLogDays>[number]): React.JSX.Element {
    return (
      <DayCard
        key={day.date}
        day={day}
        clock={clock}
        language={language}
        logTime={view.logTime}
        logTimeMinutes={logTimeMinutes(view.logTime)}
        compact={narrow}
        selected={day.date === date}
        hrm={canLog && day.coverage !== null ? hrmCell(day, clock.date) : null}
        summaries={summaries}
        extra={day.date === date ? entry : null}
        canLog={canLog}
        reading={reading}
        working={working !== null && working.action === 'drain' && working.date === day.date}
        hrmTasks={week?.hrmTasks ?? []}
        review={week?.review ?? []}
        urlFor={urlFor}
        pointed={pointed}
        onPoint={setPointed}
        onSelect={(picked) => {
          setDate(picked)
          setPickingDay(false)
        }}
        onLogNow={(target) => void actions.drainDay(target)}
        onSaveMinutes={(target, tickets, minutes) =>
          void actions.saveMinutes(target, tickets, minutes)
        }
        onRemove={(target, key) => void actions.removeTicket(target, key)}
        onDropTicket={
          dragged === null ||
          working !== null ||
          day.state === 'off' ||
          keysOn(day.date).has(dragged)
            ? undefined
            : () => {
                setDragged(null)
                addTicket(day.date, dragged)
              }
        }
      />
    )
  }

  const typedTickets = (
    <TypedTickets
      typed={typedKeys.map((key, index) => ({ key, minutes: typedMinutes[index] ?? 0 }))}
      checks={checks}
      problem={problem}
      urlFor={urlFor}
      onTypedHours={(key, minutes) => {
        setCustom(typedMinutes.map((value, index) => (typedKeys[index] === key ? minutes : value)))
      }}
      onUseKey={(from, to) => {
        setText(typedKeys.map((key) => (key === from ? to : key)).join(', '))
      }}
    />
  )
  const closedNote = hrmClosed ? ` ${t('timesheet.after6Pm')}` : ''
  const siteLink = (name: string, url: string | null): readonly MenuAction[] =>
    url === null
      ? []
      : [
          {
            label: t('timesheet.openSite', { name }),
            disabled: false,
            onSelect: () => {
              window.open(url, '_blank', 'noopener,noreferrer')
            },
          },
        ]
  const readClock =
    week?.readAt == null ? '' : ` (${formatClock(new Date(week.readAt), language, timeZone)})`
  const menuActions: readonly MenuAction[] = [
    {
      label: `${t('timesheet.readAgain')}${readClock}`,
      disabled: reading,
      onSelect: () => {
        readWeek(monday, true)
          .then(refresh)
          .catch(() => undefined)
      },
    },
    ...siteLink('TSC', config.timesheet.tsc?.shareUrl ?? null),
    ...siteLink('HRM', config.timesheet.hrm?.webUrl ?? null),
    ...(canAct
      ? [
          {
            label: t('timesheet.anotherDay'),
            disabled: false,
            onSelect: () => {
              setPickingDay(true)
            },
          },
          {
            label: t('timesheet.logOff'),
            disabled: logWorking !== null || !view.tscConnected,
            onSelect: () => {
              onAction('off')
            },
          },
          {
            label: t('timesheet.logNowTscOnly'),
            disabled: !ready || !view.tscConnected,
            onSelect: () => {
              onAction('tsc')
            },
          },
          {
            label: `${t('timesheet.logNowHrmOnly')}${closedNote}`,
            disabled: !ready || hrmClosed || !view.hrmConnected,
            onSelect: () => {
              onAction('hrm')
            },
          },
          {
            label: t('timesheet.clearQueue'),
            disabled: logWorking !== null || view.queue.length === 0,
            onSelect: () => {
              onAction('clear')
            },
          },
        ]
      : []),
  ]

  const queuedViews = (entries: readonly QueueEntry[]): ReturnType<typeof buildLogDays> =>
    entries.map((entry) => ({ date: entry.date, state: 'queued', coverage: null, queued: entry }))

  return (
    <Page
      title={t('timesheet.timesheet')}
      wide
      phoneActionsBelow
      actions={
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <HoursSwitch view="timesheet" />
          <div className="ml-auto flex items-center gap-2">
            <WeekNav
              monday={monday}
              thisMonday={thisMonday}
              language={language}
              reading={reading}
              onShift={shiftWeek}
            />
            <ActionMenu actions={menuActions} />
          </div>
        </div>
      }
    >
      <TimesheetBanners view={view} reminder={showReminder(view, clock, timeZone)} />
      {canAct && (pickingDay || !pickedInWeek) ? (
        <Card>
          <Card.Content className="flex flex-col items-start gap-3">
            <DateInput
              label={t('timesheet.date')}
              name="log-date"
              className="w-44"
              value={date}
              onChange={setDate}
            />
            {pickedInWeek ? null : entry}
          </Card.Content>
        </Card>
      ) : null}
      {actions.status === null ? null : (
        <p className={actions.status.tone === 'ok' ? 'text-sm text-muted' : 'text-sm text-danger'}>
          <Tip content={actions.status.detail}>{actions.status.text}</Tip>
        </p>
      )}
      {outside.length === 0 ? null : (
        <section className="flex flex-col gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted">
            {t('timesheet.queued2')}
          </span>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
            {queuedViews(outside).map(renderCard)}
          </div>
        </section>
      )}
      <WeekReadStatus week={week} reading={reading} />
      {/* From 768px wide a column per day in week order, the week's totals last; narrower, a list. Reading dims
          each card's content, not the grid itself. */}
      <div className="@container">
        <div
          className={`grid gap-3 @3xl:grid-cols-[repeat(5,minmax(0,1fr))_8rem] ${reading ? 'pointer-events-none [&>*>*]:opacity-70' : ''}`}
        >
          {(narrow ? todayFirst(days, clock.date) : days).map(renderCard)}
          {/* Until both are connected every total is 0h; the banners above say what to connect. */}
          {canLog && week?.coverage != null ? (
            <WeekSummary coverage={week.coverage} today={clock.date} />
          ) : null}
        </div>
      </div>
      {canAct && (typedKeys.length !== 0 || problem !== null) ? (
        <Card>
          <Card.Content>{typedTickets}</Card.Content>
        </Card>
      ) : null}
      {canLog && week?.coverage != null ? (
        <WeekNotes days={days} today={clock.date} language={language} logTime={view.logTime} />
      ) : null}
      <WeekTotals
        hrmTasks={week?.hrmTasks ?? null}
        queue={view.queue}
        weekdays={weekdays}
        urlFor={urlFor}
        summaries={weekSummaries}
        pointed={pointed}
        onPoint={setPointed}
        {...(canAct
          ? {
              add: {
                day: dateLabel(date, language),
                dayKeys: keysOn(date),
                busy: working !== null,
                onAdd: (key: string) => {
                  addTicket(date, key)
                },
                onDrag: setDragged,
              },
            }
          : {})}
      />
      {confirming === 'off' ? (
        <LogOffDialog
          date={date}
          holidays={config.holidays}
          language={language}
          onCancel={() => {
            setConfirming(null)
          }}
          onConfirm={(dates) => {
            setConfirming(null)
            void actions.logOffDays(dates)
          }}
        />
      ) : null}
      {confirming === 'clear' ? (
        <ConfirmDialog
          message={t('timesheet.removeEverythingFromTheQueue')}
          confirmLabel={t('timesheet.clearQueue2')}
          onCancel={() => {
            setConfirming(null)
          }}
          onConfirm={() => {
            setConfirming(null)
            void actions.clear()
          }}
        />
      ) : null}
    </Page>
  )
}

export function TimesheetPage(): React.JSX.Element {
  const settings = useSettings()
  const view = useTimesheetView()
  if (settings.data === undefined || view.data === undefined) {
    return (
      <Page
        title={t('timesheet.timesheet')}
        wide
        phoneActionsBelow
        actions={<HoursSwitch view="timesheet" />}
      >
        {view.isError ? (
          <LoadError error={view.error} onRetry={() => void view.refetch()} />
        ) : settings.isError ? (
          <LoadError error={settings.error} onRetry={() => void settings.refetch()} />
        ) : (
          <SkeletonCardGrid label={t('timesheet.loading')} />
        )}
      </Page>
    )
  }
  return <TimesheetBody view={view.data} config={settings.data.config} />
}
