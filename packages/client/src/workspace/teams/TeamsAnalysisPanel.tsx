import { ChevronDown, ChevronUp } from '@gravity-ui/icons'
import { Button, CloseButton, Drawer, Input } from '@heroui/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { TeamsAnalysis, TeamsAnalysisView, TeamsIssueStatus } from '@workday/core'
import { useEffect, useRef, useState } from 'react'
import { actionErrorText } from '../../api/useWork.js'
import { analysisKey, getAnalysis, startAnalysis } from '../../api/teamsApi.js'
import { errorText } from '../../errors.js'
import { t } from '../../i18n.js'
import { useNarrow } from '../../shell/useNarrow.js'

const POLL_MS = 3_000
const STATUS_DOT: Readonly<Record<TeamsIssueStatus, string>> = {
  open: 'bg-danger',
  answered: 'bg-warning',
  fixed: 'bg-success',
}

const STATUS_TEXT: Readonly<Record<TeamsIssueStatus, string>> = {
  open: 'text-danger',
  answered: 'text-warning',
  fixed: 'text-success',
}

function statusLabel(status: TeamsIssueStatus): string {
  if (status === 'fixed') {
    return t('teams.fixed')
  }
  return status === 'answered' ? t('teams.answered') : t('teams.open')
}

function summaryOf(analysis: TeamsAnalysis): string {
  const total = analysis.issues.length
  if (total === 0) {
    return t('teams.claudeSAnalysis')
  }
  const open = analysis.issues.filter((issue) => issue.status === 'open').length
  return t('teams.claudeIssueSOpen', { total: String(total), open: String(open) })
}

// Folded, one short line on where things stand: what to do next, else what is wrong.
function gistOf(analysis: TeamsAnalysis): string | null {
  if (analysis.nextStep !== '') {
    return `${t('teams.nextStep')}: ${analysis.nextStep}`
  }
  return analysis.diagnosis === '' ? null : `${t('teams.diagnosis')}: ${analysis.diagnosis}`
}

function Section({
  title,
  children,
}: {
  readonly title: string
  readonly children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-sm font-semibold">{title}</span>
      {children}
    </div>
  )
}

function AnalysisBody({ analysis }: { readonly analysis: TeamsAnalysis }): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2 pt-2 text-sm">
      {analysis.issues.length === 0 ? null : (
        <Section title={t('teams.problemsRaised')}>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {analysis.issues.map((issue, index) => (
              <li key={`${String(index)}-${issue.text}`} className="flex items-start gap-2">
                <span
                  className={`mt-1.5 size-2 flex-none rounded-full ${STATUS_DOT[issue.status]}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">{issue.text}</span>
                <span className={`text-xs ${STATUS_TEXT[issue.status]}`}>
                  {statusLabel(issue.status)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {analysis.diagnosis === '' ? null : (
        <Section title={t('teams.diagnosis')}>
          <p className="m-0">{analysis.diagnosis}</p>
        </Section>
      )}
      {analysis.nextStep === '' ? null : (
        <Section title={t('teams.nextStep')}>
          <p className="m-0">{analysis.nextStep}</p>
        </Section>
      )}
    </div>
  )
}

interface PanelProps {
  readonly ticket: string
  readonly conversationId: string
  readonly lastMessageId: string
  readonly session: string // Claude's session of the ticket
  readonly waitingLine: string | null // "Name is waiting since 3:05 PM", when the last message is not mine
  readonly onUseReply: (text: string) => void
}

// Port of the WPF analysis box: Analyze (with an optional main point), Claude's summary of the thread
// and the replies it suggests; picking a reply only loads it into the composer.
export function TeamsAnalysisPanel({
  ticket,
  conversationId,
  lastMessageId,
  session,
  waitingLine,
  onUseReply,
}: PanelProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const [mainPoint, setMainPoint] = useState('')
  // Not remembered per ticket: the details float over the thread, which a ticket should open on.
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const narrow = useNarrow()
  const [sheetOpen, setSheetOpen] = useState(false)
  const key = analysisKey(ticket, conversationId)
  const { data } = useQuery<TeamsAnalysisView>({
    queryKey: [...key, lastMessageId],
    queryFn: () => getAnalysis(ticket, conversationId, lastMessageId, session),
    refetchInterval: (query) => (query.state.data?.kind === 'running' ? POLL_MS : false),
  })
  const view: TeamsAnalysisView = data ?? { kind: 'none' }
  const running = view.kind === 'running' || starting

  // An analysis seen running here opens once it is done, so a fresh result is not missed.
  const sawRunning = useRef(false)
  useEffect(() => {
    if (view.kind === 'running') {
      sawRunning.current = true
    } else if (view.kind === 'done' && sawRunning.current) {
      sawRunning.current = false
      setOpen(true)
    }
  }, [view.kind])

  async function analyze(): Promise<void> {
    if (running) {
      return
    }
    setStarting(true)
    setProblem(null)
    try {
      const result = await startAnalysis(ticket, {
        conversationId,
        mainPoint: mainPoint.trim() === '' ? null : mainPoint.trim(),
        session,
      })
      if (!result.ok) {
        setProblem(errorText(result.error))
      }
      await queryClient.invalidateQueries({ queryKey: key })
    } catch (error: unknown) {
      setProblem(actionErrorText(error))
    } finally {
      setStarting(false)
    }
  }

  let summary: string | null = null
  if (running) {
    summary = t('teams.claudeIsAnalyzingInTheSession')
  } else if (view.kind === 'failed') {
    summary = t('teams.claudeStoppedWithoutAnAnalysisThe')
  } else if (view.kind === 'done') {
    summary = summaryOf(view.analysis)
  }
  const stale =
    view.kind === 'done' && view.stale ? t('teams.newMessagesSinceThisAnalysisPress') : null
  const parts = [summary, stale, waitingLine].filter((part) => part !== null)
  const done = view.kind === 'done' ? view.analysis : null
  const hint = t('teams.mainPointOfTheReplyOptional')

  const summaryClass = `min-w-0 flex-1 text-sm ${view.kind === 'failed' ? 'text-danger' : ''}`
  const summaryText = parts.join('  -  ')

  // Claude's issues, diagnosis and next step, then the replies it suggests.
  const details =
    done === null ? null : (
      <>
        <AnalysisBody analysis={done} />
        <div
          className="flex flex-col gap-1 pt-2"
          role="group"
          aria-label={t('teams.suggestedReplies')}
        >
          {done.replies.map((reply, index) => (
            <Button
              key={`${String(index)}-${reply}`}
              variant="secondary"
              size="sm"
              className="h-auto justify-start whitespace-normal bg-surface py-1.5 text-left"
              onPress={() => {
                onUseReply(reply)
                setSheetOpen(false)
              }}
            >
              {reply}
            </Button>
          ))}
        </div>
      </>
    )

  // Result first, then the action that refreshes it.
  const actionRow = (
    <div className="flex items-center gap-2">
      <Button variant="secondary" size="sm" isDisabled={running} onPress={() => void analyze()}>
        {view.kind === 'done' || waitingLine !== null
          ? t('teams.analyzeAgain')
          : t('teams.analyze')}
      </Button>
      <Input
        variant="secondary"
        className="min-w-0 flex-1"
        aria-label={hint}
        placeholder={hint}
        value={mainPoint}
        onChange={(event) => {
          setMainPoint(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void analyze()
          }
        }}
      />
    </div>
  )

  const problemLine =
    problem === null ? null : (
      <p className="m-0 text-sm text-danger" role="alert">
        {problem}
      </p>
    )

  if (narrow) {
    // A phone keeps one line here, so the thread and the reply box keep the screen; the rest opens from below.
    return (
      <div className="flex flex-col gap-1 py-1" data-testid="teams-analysis">
        <button
          type="button"
          className="press-flat flex w-full cursor-pointer items-center gap-2 rounded-2xl bg-surface-secondary px-3 py-2 text-left"
          onClick={() => {
            setSheetOpen(true)
          }}
        >
          <span className={`${summaryClass} truncate`} role="status">
            {summaryText === '' ? t('teams.analyze') : summaryText}
          </span>
          <ChevronUp aria-hidden="true" className="pointer-events-none flex-none" />
        </button>
        {problemLine}
        <Drawer.Backdrop isOpen={sheetOpen} onOpenChange={setSheetOpen}>
          <Drawer.Content placement="bottom">
            <Drawer.Dialog aria-label={t('teams.claudeSAnalysis')} className="max-h-[85dvh]">
              <Drawer.Handle />
              <Drawer.Body className="flex flex-col gap-3 overflow-y-auto">
                {summaryText === '' ? null : <p className={`m-0 ${summaryClass}`}>{summaryText}</p>}
                {details}
                {actionRow}
                {problemLine}
              </Drawer.Body>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </div>
    )
  }

  return (
    // Never shorter than its content: squeezed (a phone, the details folded) it drew its lines over the reply box.
    <div className="flex flex-col gap-2 py-1" data-testid="teams-analysis">
      {parts.length === 0 ? null : (
        <div className="flex flex-col rounded-2xl bg-surface-secondary p-3">
          {done === null ? (
            <p className={`m-0 ${summaryClass}`} role="status">
              {summaryText}
            </p>
          ) : (
            // The whole line folds and opens; the chevron only shows that it can.
            <button
              type="button"
              aria-expanded={open}
              className="press-flat flex w-full cursor-pointer items-center gap-2 text-left"
              onClick={() => {
                setOpen(!open)
              }}
            >
              <span className={summaryClass} role="status">
                {summaryText}
              </span>
              <ChevronDown
                aria-hidden="true"
                className={`pointer-events-none flex-none transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          )}
          {done !== null && gistOf(done) !== null ? (
            <p
              className="m-0 line-clamp-2 pt-1 text-xs text-muted"
              data-testid="teams-analysis-gist"
            >
              {gistOf(done)}
            </p>
          ) : null}
        </div>
      )}
      {details !== null && open ? (
        // Floats over the thread's right side (TeamsView is the frame), so the reply box keeps its place.
        <section
          className="absolute bottom-2 right-2 top-12 z-10 flex w-[min(30rem,60%)] flex-col overflow-y-auto rounded-2xl bg-surface p-4 shadow-overlay"
          aria-label={t('teams.claudeSAnalysis')}
          data-testid="teams-analysis-details"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setOpen(false)
            }
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{t('teams.claudeSAnalysis')}</span>
            <CloseButton
              aria-label={t('ui.close')}
              onPress={() => {
                setOpen(false)
              }}
            />
          </div>
          {details}
        </section>
      ) : null}
      {actionRow}
      {problemLine}
    </div>
  )
}
