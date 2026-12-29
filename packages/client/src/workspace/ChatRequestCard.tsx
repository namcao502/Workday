import {
  Button,
  Card,
  Checkbox,
  CheckboxGroup,
  Description,
  Input,
  Label,
  Radio,
  RadioGroup,
  TextArea,
} from '@heroui/react'
import type { ChatAnswer, ChatQuestion, ChatRequest } from '@workmate/core'
import { useRef, useState } from 'react'
import { t } from '../i18n.js'
import { useTouch } from '../shell/useNarrow.js'
import { forgetKept, useKeptState } from '../useKeptState.js'
import { ChatMarkdown } from './ChatRows.js'

interface ChatRequestCardProps {
  readonly request: ChatRequest
  readonly onAnswer: (answer: ChatAnswer) => void
  readonly busy: boolean // the answer is being sent
}

interface Pick {
  readonly labels: readonly string[]
  readonly otherOn: boolean
  readonly otherText: string
}

// Half an answer is kept while its card waits, so leaving the page to look something up does not lose it.
function picksKey(id: string): string {
  return `request:${id}:picks`
}
function reasonKey(id: string): string {
  return `request:${id}:reason`
}

const EMPTY_PICK: Pick = { labels: [], otherOn: false, otherText: '' }
// Cannot collide with an option label.
// The field's own border is all but invisible on the (frosted) card in the light theme.
const CONTROL_OUTLINE = 'border-[1.5px] border-muted/60'
const OTHER = '\u0000other'

// The labels picked plus the Other text, joined the way the server expects; '' while incomplete.
function answerOf(pick: Pick): string {
  const other = pick.otherOn ? pick.otherText.trim() : ''
  return [...pick.labels, ...(other === '' ? [] : [other])].join(', ')
}

function QuestionBlock({
  question,
  pick,
  disabled,
  onChange,
}: {
  readonly question: ChatQuestion
  readonly pick: Pick
  readonly disabled: boolean
  readonly onChange: (pick: Pick) => void
}): React.JSX.Element {
  const otherBox = useRef<HTMLInputElement>(null)
  const selected = pick.otherOn ? [...pick.labels, OTHER] : [...pick.labels]
  const change = (values: readonly string[]): void => {
    const otherOn = values.includes(OTHER)
    const labels = values.filter((value) => value !== OTHER)
    // A single choice drops the typed text when Other is left.
    onChange({ labels, otherOn, otherText: otherOn ? pick.otherText : '' })
    if (otherOn && !pick.otherOn) {
      requestAnimationFrame(() => otherBox.current?.focus())
    }
  }
  const items = [...question.options.map((option) => option.label), OTHER]
  const renderLabel = (value: string): string => (value === OTHER ? t('workspace.other') : value)
  // Claude writes a line on what each option means; it sits under the option, indented to its label.
  const descriptionOf = (value: string): React.ReactNode => {
    const text = question.options.find((option) => option.label === value)?.description ?? ''
    return text === '' ? null : <Description>{text}</Description>
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm font-medium">{question.question}</div>
      {question.multiSelect ? (
        <CheckboxGroup
          // On the card's own surface the default white circle all but vanishes in the light theme.
          variant="secondary"
          aria-label={question.question}
          isDisabled={disabled}
          value={selected}
          onChange={change}
        >
          {items.map((value) => (
            <Checkbox key={value} value={value}>
              {/* The box sits inside the row with its label: the row is the one thing to click. */}
              <Checkbox.Content>
                <Checkbox.Control className={CONTROL_OUTLINE}>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <Label>{renderLabel(value)}</Label>
              </Checkbox.Content>
              {descriptionOf(value)}
            </Checkbox>
          ))}
        </CheckboxGroup>
      ) : (
        <RadioGroup
          // On the card's own surface the default white circle all but vanishes in the light theme.
          variant="secondary"
          aria-label={question.question}
          isDisabled={disabled}
          value={pick.otherOn ? OTHER : (pick.labels[0] ?? null)}
          onChange={(value) => {
            change([value])
          }}
        >
          {items.map((value) => (
            <Radio key={value} value={value}>
              <Radio.Content>
                <Radio.Control className={CONTROL_OUTLINE}>
                  <Radio.Indicator />
                </Radio.Control>
                <Label>{renderLabel(value)}</Label>
              </Radio.Content>
              {descriptionOf(value)}
            </Radio>
          ))}
        </RadioGroup>
      )}
      {pick.otherOn ? (
        <Input
          ref={otherBox}
          variant="secondary"
          aria-label={`${question.question} ${t('workspace.other')}`}
          disabled={disabled}
          value={pick.otherText}
          onChange={(event) => {
            onChange({ ...pick, otherText: event.target.value })
          }}
        />
      ) : null}
    </div>
  )
}

function QuestionCard({ request, onAnswer, busy }: ChatRequestCardProps): React.JSX.Element {
  const [picks, setPicks] = useKeptState<readonly Pick[]>(picksKey(request.id), [])
  const pickOf = (index: number): Pick => picks[index] ?? EMPTY_PICK
  const answers = request.questions.map((_question, index) => answerOf(pickOf(index)))
  const complete = request.questions.length !== 0 && answers.every((answer) => answer !== '')
  return (
    <>
      {request.questions.map((question, index) => (
        <QuestionBlock
          key={question.question}
          question={question}
          pick={pickOf(index)}
          disabled={busy}
          onChange={(pick) => {
            setPicks(request.questions.map((_q, i) => (i === index ? pick : pickOf(i))))
          }}
        />
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          isDisabled={busy || !complete}
          onPress={() => {
            onAnswer({
              kind: 'answers',
              answers: Object.fromEntries(
                request.questions.map((question, index) => [
                  question.question,
                  answers[index] ?? '',
                ]),
              ),
            })
          }}
        >
          {t('workspace.submit')}
        </Button>
      </div>
    </>
  )
}

// A button that opens a text box; the second button sends the text with the given answer.
function ReasonBox({
  requestId,
  open,
  label,
  sendLabel,
  busy,
  onSend,
}: {
  readonly requestId: string
  readonly open: boolean
  readonly label: string
  readonly sendLabel: string
  readonly busy: boolean
  readonly onSend: (text: string) => void
}): React.JSX.Element | null {
  const touch = useTouch()
  const [text, setText] = useKeptState(reasonKey(requestId), '')
  if (!open) {
    return null
  }
  return (
    <div className="flex flex-col gap-2">
      <TextArea
        // Opened by the button just pressed: the reason can be typed at once.
        autoFocus
        variant="secondary"
        rows={2}
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
        }}
        onKeyDown={(event) => {
          const sends = event.key === 'Enter' && !event.shiftKey && !touch
          if (sends && !event.nativeEvent.isComposing) {
            event.preventDefault()
            if (!busy) {
              onSend(text.trim())
            }
          }
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            onSend(text.trim())
          }}
        >
          {sendLabel}
        </Button>
      </div>
    </div>
  )
}

function PermissionCard({ request, onAnswer, busy }: ChatRequestCardProps): React.JSX.Element {
  const [denying, setDenying] = useState(false)
  return (
    <>
      {request.detail === null ? null : (
        <pre
          tabIndex={0}
          className="max-h-80 overflow-auto rounded-lg bg-surface-secondary p-2 font-mono text-xs whitespace-pre-wrap"
        >
          {request.detail}
        </pre>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            onAnswer({ kind: 'allow', always: false })
          }}
        >
          {t('workspace.allow')}
        </Button>
        {request.canAlwaysAllow ? (
          <Button
            variant="secondary"
            size="sm"
            isDisabled={busy}
            onPress={() => {
              onAnswer({ kind: 'allow', always: true })
            }}
          >
            {t('workspace.alwaysAllow')}
          </Button>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            setDenying(true)
          }}
        >
          {t('workspace.deny')}
        </Button>
      </div>
      <ReasonBox
        requestId={request.id}
        open={denying}
        label={t('workspace.reasonOptional')}
        sendLabel={t('workspace.sendDenial')}
        busy={busy}
        onSend={(message) => {
          onAnswer({ kind: 'deny', message })
        }}
      />
    </>
  )
}

function PlanCard({ request, onAnswer, busy }: ChatRequestCardProps): React.JSX.Element {
  const [revising, setRevising] = useState(false)
  return (
    <>
      <div className="max-h-[50vh] overflow-auto rounded-lg bg-surface-secondary p-2">
        <ChatMarkdown text={request.detail ?? ''} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            onAnswer({ kind: 'approvePlan' })
          }}
        >
          {t('workspace.approve')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          isDisabled={busy}
          onPress={() => {
            setRevising(true)
          }}
        >
          {t('workspace.keepPlanning')}
        </Button>
      </div>
      <ReasonBox
        requestId={request.id}
        open={revising}
        label={t('workspace.feedback')}
        sendLabel={t('workspace.sendFeedback')}
        busy={busy}
        onSend={(feedback) => {
          onAnswer({ kind: 'revisePlan', feedback })
        }}
      />
    </>
  )
}

function titleOf(request: ChatRequest): string {
  if (request.kind === 'plan') {
    return t('workspace.claudeHasAPlan')
  }
  if (request.kind === 'question') {
    return t('workspace.claudeHasAQuestion')
  }
  return t('workspace.claudeWantsToUse', { toolName: request.toolName })
}

export function ChatRequestCard({
  request,
  busy,
  onAnswer,
}: ChatRequestCardProps): React.JSX.Element {
  const props = {
    request,
    busy,
    onAnswer: (answer: ChatAnswer) => {
      forgetKept(picksKey(request.id))
      forgetKept(reasonKey(request.id))
      onAnswer(answer)
    },
  }
  return (
    <Card variant="secondary" role="group" aria-label={titleOf(request)}>
      <Card.Content className="flex flex-col gap-2">
        <div className="text-base font-semibold">{titleOf(request)}</div>
        {request.kind === 'question' ? <QuestionCard {...props} /> : null}
        {request.kind === 'permission' ? <PermissionCard {...props} /> : null}
        {request.kind === 'plan' ? <PlanCard {...props} /> : null}
      </Card.Content>
    </Card>
  )
}
