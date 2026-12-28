import { ArrowUturnCcwLeft, Check, ChevronRight } from '@gravity-ui/icons'
import { Button } from '@heroui/react'
import { useState } from 'react'
import { dateFormatter, getLanguage, t } from '../i18n.js'
import { Tip } from '../ui/Tip.js'
import { EditBlock, groupRows, PastedImage, RowList, type Row } from './ChatRows.js'
import {
  answerLine,
  changedFiles,
  stepCount,
  taskMs,
  taskOutcome,
  taskParts,
  type ChangedFile,
  type ChatTask,
} from './taskModel.js'
import { useChatDetail, type ChatDetail } from './chatDetail.js'
import { formatDuration } from '../schedules/scheduleFormat.js'

// "11:42" today, with the date before it on an earlier day.
function formatAt(iso: string | null): string | null {
  const at = new Date(iso ?? '')
  if (Number.isNaN(at.getTime())) {
    return null
  }
  const today = at.toDateString() === new Date().toDateString()
  return dateFormatter(getLanguage(), {
    ...(today ? {} : { month: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(at)
}

function LineCounts({
  added,
  removed,
}: Pick<ChangedFile, 'added' | 'removed'>): React.JSX.Element | null {
  if (added === null || removed === null) {
    return null
  }
  return (
    <span className="tabular-nums">
      <span className="text-success">+{added}</span> <span className="text-danger">-{removed}</span>
    </span>
  )
}

function total(files: readonly ChangedFile[], key: 'added' | 'removed'): number | null {
  return files.reduce<number | null>((sum, file) => {
    const count = file[key]
    return sum === null || count === null ? null : sum + count
  }, 0)
}

// The files a request changed; a click on one opens its edits below.
function FileChips({ files }: { readonly files: readonly ChangedFile[] }): React.JSX.Element {
  const [openPath, setOpenPath] = useState<string | null>(null)
  const open = files.find((file) => file.path === openPath)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {files.map((file) => (
          <Tip key={file.path} content={file.path}>
            <button
              type="button"
              aria-expanded={file.path === openPath}
              className="flex items-center gap-1.5 rounded bg-default px-2 py-0.5 text-xs hover:bg-accent-soft aria-expanded:bg-accent-soft pointer-coarse:min-h-10"
              onClick={() => {
                setOpenPath(file.path === openPath ? null : file.path)
              }}
            >
              <span className="wrap-anywhere">{file.name}</span>
              <LineCounts added={file.added} removed={file.removed} />
            </button>
          </Tip>
        ))}
      </div>
      {open === undefined ? null : (
        <div className="flex max-h-96 flex-col gap-2 overflow-auto rounded-lg bg-surface-secondary p-2">
          <span className="font-mono text-xs wrap-anywhere text-muted">{open.path}</span>
          {open.edits.map((edit, index) => (
            <EditBlock key={index} edit={edit} />
          ))}
        </div>
      )}
    </div>
  )
}

interface WorkLineProps {
  readonly task: ChatTask
  readonly work: ChatTask['replies']
  readonly files: readonly ChangedFile[]
  readonly live: boolean
}

// What it took, in one line; a click opens the steps, each on its own row.
function WorkLine({ task, work, files, live }: WorkLineProps): React.JSX.Element {
  const detail = useChatDetail()
  // What the reader clicked holds only for the detail it was clicked under: a switch opens or folds every line.
  const [picked, setPicked] = useState<{ detail: ChatDetail; open: boolean } | null>(null)
  const open = picked?.detail === detail ? picked.open : detail === 'full'
  const outcome = taskOutcome(task.replies)
  const ms = live ? null : taskMs(task)
  const span = ms === null ? null : formatDuration(ms)
  const steps = stepCount(work)
  const rows = work.flatMap((message) => groupRows([message], false)) satisfies readonly Row[]
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg bg-surface-secondary px-2.5 py-1.5 text-left text-xs pointer-coarse:min-h-10"
        onClick={() => {
          setPicked({ detail, open: !open })
        }}
      >
        {live ? (
          <span className="size-2 animate-pulse rounded-full bg-info" aria-hidden="true" />
        ) : null}
        {!live && outcome === 'done' ? (
          <span className="flex items-center gap-1">
            <Check width={14} height={14} aria-hidden="true" className="text-success" />
            {span === null ? t('workspace.taskDone') : t('workspace.taskDoneIn', { span })}
          </span>
        ) : null}
        {!live && outcome !== 'done' && span !== null ? <span>{span}</span> : null}
        {files.length === 0 ? null : (
          <Tip content={t('workspace.taskFilesHint')}>
            {t('workspace.taskFiles', { count: String(files.length) })}
          </Tip>
        )}
        {files.length === 0 ? null : (
          <LineCounts added={total(files, 'added')} removed={total(files, 'removed')} />
        )}
        {steps === 0 ? null : (
          <span className="text-muted">{t('workspace.steps', { length: String(steps) })}</span>
        )}
        <ChevronRight
          width={14}
          height={14}
          aria-hidden="true"
          className={`ml-auto text-muted transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
        />
      </button>
      {open ? (
        <div
          className={`flex flex-col gap-1 py-1 pl-2 ${detail === 'full' ? '' : 'max-h-[32rem] overflow-auto'}`}
        >
          <RowList rows={rows} />
        </div>
      ) : null}
    </div>
  )
}

interface TaskBlockProps {
  readonly task: ChatTask
  readonly live: boolean // Claude is working on it now
  readonly startsOpen: boolean
  readonly onRewind: ((uuid: string) => void) | undefined // absent: no live session to rewind
}

// One request as a block of a work log: the request on top, what it took, the answer, the files it changed.
export function TaskBlock({ task, live, startsOpen, onRewind }: TaskBlockProps): React.JSX.Element {
  // Null until the reader clicks: the block then follows startsOpen, so an old request folds by itself.
  const [picked, setPicked] = useState<boolean | null>(null)
  const foldable = task.replies.length !== 0
  const open = !foldable || (picked ?? (live || startsOpen))
  const text = task.prompt
    .filter((message) => !message.isImage)
    .map((message) => message.text ?? '')
    .join('\n')
  const images = task.prompt.filter((message) => message.isImage)
  const uuid = task.prompt[0]?.uuid ?? null
  const canRewind = uuid !== null && onRewind !== undefined
  const at = formatAt(task.prompt[0]?.at ?? null)
  const result = open ? null : answerLine(task.replies)
  // Open, the notice itself says it.
  const ending = open || live ? null : taskOutcome(task.replies)
  const { work, shown } = taskParts(task.replies)
  const files = changedFiles(task.replies)

  // The tinted band means one thing, the user's words: grey is what tables, code and steps use in the answer, so a
  // running request is told by its border and dot instead. A folded one has no band, so the old ones stay a light
  // list. Rounded inside the block's own 1px border.
  const headTone = !open
    ? ''
    : `bg-accent-soft ${foldable ? `rounded-t-[7px] border-b ${live ? 'border-info' : 'border-separator'}` : 'rounded-[7px]'}`

  return (
    <section
      data-live={live}
      className={`flex shrink-0 flex-col rounded-lg border bg-surface ${live ? 'border-info' : 'border-separator'}`}
    >
      {/* data-chat-*: what the right-click menu copies, quotes and rewinds (ui/contextMenu.ts). */}
      <div
        data-chat-message={text}
        data-chat-role="user"
        data-chat-rewind={String(canRewind)}
        className={`flex items-start gap-2 px-3 py-2 ${headTone} ${foldable ? 'cursor-pointer' : ''}`}
        onClick={(event) => {
          // The buttons in it act on their own, and selecting the text must not fold the block.
          const onButton =
            event.target instanceof Element && event.target.closest('button') !== null
          if (foldable && !onButton && (window.getSelection()?.toString() ?? '') === '') {
            setPicked(!open)
          }
        }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {text === '' && !open ? (
            <span className="text-sm text-muted">{t('workspace.pastedImage')}</span>
          ) : null}
          {text === '' ? null : (
            <div
              data-chat-body
              className={`text-sm font-semibold whitespace-pre-wrap wrap-anywhere ${open ? 'max-h-60 overflow-auto' : 'line-clamp-2'}`}
            >
              {text}
            </div>
          )}
          {open && images.length !== 0 ? (
            <div className="flex flex-wrap gap-2">
              {images.map((image) => (
                <PastedImage key={image.id} id={image.id} />
              ))}
            </div>
          ) : null}
          {ending === 'failed' ? (
            <span className="text-xs text-danger">{t('workspace.taskFailed')}</span>
          ) : ending === 'stopped' ? (
            <span className="text-xs text-muted">{t('workspace.taskStopped')}</span>
          ) : null}
          {result === null ? null : (
            <span className="truncate text-xs text-muted" data-testid="task-result">
              {result}
            </span>
          )}
        </div>
        {at === null ? null : (
          <span className="shrink-0 pt-0.5 text-xs text-muted tabular-nums">{at}</span>
        )}
        {canRewind ? (
          <Tip content={t('workspace.goBackToHere')}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              className="size-6 min-w-6 pointer-coarse:size-10"
              aria-label={t('workspace.goBackToHere')}
              data-rewind-button
              onPress={() => {
                onRewind(uuid)
              }}
            >
              <ArrowUturnCcwLeft width={14} height={14} aria-hidden="true" />
            </Button>
          </Tip>
        ) : null}
        {foldable ? (
          <Tip
            className="flex shrink-0"
            content={open ? t('workspace.taskFold') : t('workspace.taskOpen')}
          >
            <button
              type="button"
              aria-expanded={open}
              aria-label={t('workspace.taskToggle')}
              className="grid size-6 shrink-0 place-items-center rounded text-muted hover:text-foreground pointer-coarse:size-10"
              onClick={() => {
                setPicked(!open)
              }}
            >
              <ChevronRight
                width={14}
                height={14}
                aria-hidden="true"
                className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
              />
            </button>
          </Tip>
        ) : null}
      </div>
      {open && foldable ? (
        <div className="flex min-w-0 flex-col gap-2.5 px-3 pt-2.5 pb-3">
          {work.length === 0 ? null : (
            <WorkLine task={task} work={work} files={files} live={live} />
          )}
          <RowList rows={groupRows(shown, false)} />
          {files.length === 0 ? null : <FileChips files={files} />}
        </div>
      ) : null}
    </section>
  )
}
