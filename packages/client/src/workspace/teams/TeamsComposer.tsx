import { At, Font, Paperclip, Picture } from '@gravity-ui/icons'
import { Button, CloseButton, Input } from '@heroui/react'
import {
  isEmptyHtml,
  shortName,
  type TeamsDraft,
  type TeamsMention,
  type TeamsPerson,
} from '@workmate/core'
import { useEffect, useRef, useState } from 'react'
import { t } from '../../i18n.js'
import { useTouch } from '../../shell/useNarrow.js'
import { fileProblem, readAttached, sizeText, type AttachedFile } from './teamsComposerFiles.js'
import { imageFiles, imageProblem, pickImage } from './teamsComposerImages.js'
import { TeamsComposerToolbar } from './TeamsComposerToolbar.js'
import {
  activeFormats,
  applyFormat,
  applyLink,
  chipBefore,
  currentRange,
  draftFromEditor,
  editorHtml,
  insertChip,
  insertImage,
  insertImageAbovePrs,
  insertLineBreak,
  insertPlainText,
  makeChip,
  matchPeople,
  mentionTrigger,
  restoreImages,
  setEditorHtml,
  type FormatCommand,
  type PickedImage,
  type MentionTrigger,
} from './teamsComposerDom.js'
import { teamsDrafts } from './teamsDrafts.js'
import { ImageViewer, type ViewerImage } from '../../ui/ImageViewer.js'
import { Tip } from '../../ui/Tip.js'
import { TestImagesButton, type TestImage } from './TestImagesButton.js'

export type ComposeMode = 'reply' | 'post' | 'edit'

export type ComposeOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string; readonly uncertain: boolean }

export interface TeamsComposerProps {
  readonly mode: ComposeMode
  readonly people: readonly TeamsPerson[]
  readonly label: string
  readonly submitLabel: string
  readonly initialHtml?: string // sanitized by the caller's pipeline again on load
  readonly initialMentions?: readonly TeamsMention[]
  readonly withSubject?: boolean
  readonly initialSubject?: string
  readonly draftKey?: string // keeps what is typed under this key until it is sent; it wins over the initial text
  readonly locked?: boolean // another write is running
  readonly onSend: (draft: TeamsDraft, subject: string, confirm: boolean) => Promise<ComposeOutcome>
  readonly onCancel?: () => void
  readonly onChange?: () => void // the user typed in the subject or the body
  readonly testImages?: readonly TestImage[] // a post, a reply or an edit offers the ticket's test screenshots
  readonly actions?: React.ReactNode // more buttons after Post, in the same row
}

const NO_MENTIONS: readonly TeamsMention[] = []
const NO_TEST_IMAGES: readonly TestImage[] = []

export function TeamsComposer({
  mode,
  people,
  label,
  submitLabel,
  initialHtml = '',
  initialMentions = NO_MENTIONS,
  withSubject = false,
  initialSubject = '',
  draftKey,
  locked = false,
  onSend,
  onCancel,
  onChange,
  testImages = NO_TEST_IMAGES,
  actions,
}: TeamsComposerProps): React.JSX.Element {
  const touch = useTouch()
  const editorRef = useRef<HTMLDivElement>(null)
  const [kept] = useState(() => (draftKey === undefined ? null : teamsDrafts.read(draftKey)))
  const mentionsRef = useRef<readonly TeamsMention[]>(kept?.mentions ?? initialMentions)
  const linkRangeRef = useRef<Range | null>(null)
  const testImageRangeRef = useRef<Range | null>(null)
  const imagesRef = useRef<readonly PickedImage[]>(kept?.images ?? [])
  const [files, setFiles] = useState<readonly AttachedFile[]>(kept?.files ?? [])
  const attachInput = useRef<HTMLInputElement>(null)
  const nextImageId = useRef(
    Math.max(0, ...[...imagesRef.current, ...files].map((item) => item.id)) + 1,
  )
  const fileInput = useRef<HTMLInputElement>(null)
  const [subject, setSubject] = useState(kept?.subject ?? initialSubject)
  // What the next save writes beside the editor's text: a file may finish loading after a later keystroke.
  const latest = useRef({ subject, files })
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null)
  const [active, setActive] = useState(0)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [viewing, setViewing] = useState<{
    readonly images: readonly ViewerImage[]
    readonly index: number
  } | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [formats, setFormats] = useState<ReadonlySet<FormatCommand>>(new Set())
  const [formatting, setFormatting] = useState(false)
  const [linkRequest, setLinkRequest] = useState(0)
  const suggestions = trigger === null ? [] : matchPeople(people, trigger.query)

  useEffect(() => {
    if (editorRef.current !== null) {
      setEditorHtml(editorRef.current, kept?.html ?? initialHtml)
      restoreImages(editorRef.current, imagesRef.current)
      if (mode === 'edit') {
        editorRef.current.focus() // so Escape cancels at once
      }
    }
    // Loaded once: the caller remounts the composer to load another draft.
  }, [])

  // The user changed something: tell the caller and keep the draft.
  function changed(next: Partial<typeof latest.current> = {}): void {
    latest.current = { ...latest.current, ...next }
    onChange?.()
    const editor = editorRef.current
    if (draftKey === undefined || editor === null) {
      return
    }
    const html = editorHtml(editor)
    const images = imagesRef.current
    if (
      isEmptyHtml(html) &&
      editor.querySelector('img') === null &&
      latest.current.files.length === 0
    ) {
      teamsDrafts.forget(draftKey)
    } else {
      teamsDrafts.keep(draftKey, { html, mentions: mentionsRef.current, images, ...latest.current })
    }
  }

  // The toolbar shows the formats at the caret; the selection is tracked only while it is inside this editor.
  useEffect(() => {
    function onSelectionChange(): void {
      const editor = editorRef.current
      if (editor !== null && currentRange(editor) !== null) {
        setFormats(activeFormats(editor))
      }
    }
    document.addEventListener('selectionchange', onSelectionChange)
    return () => {
      document.removeEventListener('selectionchange', onSelectionChange)
    }
  }, [])

  function format(command: FormatCommand): void {
    const editor = editorRef.current
    applyFormat(command, editor)
    changed()
    if (editor !== null) {
      setFormats(activeFormats(editor))
    }
  }

  function refreshTrigger(): void {
    const editor = editorRef.current
    setTrigger(editor === null ? null : mentionTrigger(editor))
    setActive(0)
  }

  function pick(person: TeamsPerson): void {
    if (trigger === null) {
      return
    }
    const text = `@${shortName(person.displayName)}`
    const index = mentionsRef.current.length
    mentionsRef.current = [
      ...mentionsRef.current,
      { text, mri: person.mri, displayName: person.displayName },
    ]
    insertChip(trigger, makeChip(index, text))
    setTrigger(null)
    changed()
  }

  // A pasted or chosen image goes where the caret is; a test screenshot where the caret was when the picker
  // opened, or above the PR lines when the caret was never put in the text.
  async function addImages(
    files: readonly File[],
    place: 'caret' | 'testImage' = 'caret',
  ): Promise<void> {
    const editor = editorRef.current
    if (editor === null) {
      return
    }
    for (const file of files) {
      const refused = imageProblem(file, imagesRef.current.length)
      if (refused !== null) {
        setProblem(refused)
        continue
      }
      try {
        const id = nextImageId.current
        nextImageId.current += 1
        const picked = await pickImage(file, id)
        imagesRef.current = [...imagesRef.current, picked]
        const kept = testImageRangeRef.current
        if (place === 'caret') {
          insertImage(editor, picked)
        } else if (kept !== null && editor.contains(kept.startContainer)) {
          insertImage(editor, picked, kept)
        } else {
          insertImageAbovePrs(editor, picked)
        }
        setProblem(null)
        changed()
      } catch {
        setProblem(t('teams.couldNotReadTheImage'))
      }
    }
  }

  async function addFiles(picked: readonly File[]): Promise<void> {
    let attached = files
    for (const file of picked) {
      const refused = fileProblem(file, attached)
      if (refused !== null) {
        setProblem(refused)
        continue
      }
      try {
        const id = nextImageId.current
        nextImageId.current += 1
        attached = [...attached, await readAttached(file, id)]
        setFiles(attached)
        setProblem(null)
        changed({ files: attached })
      } catch {
        setProblem(t('teams.couldNotReadTheFile'))
      }
    }
  }

  // Images join the text where the caret is; every other file is listed under it. An edit takes images only:
  // Teams keeps a message's attached files apart from its text.
  function addDropped(list: FileList | undefined): boolean {
    const all = Array.from(list ?? [])
    const images = imageFiles(list)
    const others = all.filter((file) => !images.includes(file))
    if (mode === 'edit' ? images.length === 0 : all.length === 0) {
      return false
    }
    void addImages(images)
    if (mode !== 'edit') {
      void addFiles(others)
    }
    return true
  }

  function startMention(): void {
    const editor = editorRef.current
    if (editor === null) {
      return
    }
    editor.focus()
    insertPlainText(editor, '@')
    changed()
    refreshTrigger()
  }

  async function submit(): Promise<void> {
    const editor = editorRef.current
    if (editor === null || sending || locked) {
      return
    }
    const edited = draftFromEditor(editor, mentionsRef.current, imagesRef.current)
    const draft: TeamsDraft = {
      ...edited,
      files: files.map(({ data, name }) => ({ data, fileName: name })),
    }
    if (isEmptyHtml(draft.html) && (draft.images ?? []).length === 0 && files.length === 0) {
      return
    }
    setSending(true)
    try {
      const outcome = await onSend(draft, subject, uncertain)
      if (outcome.ok) {
        setProblem(null)
        setUncertain(false)
        if (draftKey !== undefined) {
          teamsDrafts.forget(draftKey)
        }
        if (mode !== 'edit') {
          latest.current = { subject: '', files: [] }
          editor.innerHTML = ''
          mentionsRef.current = []
          imagesRef.current = []
          setFiles([])
          setSubject('')
        }
      } else {
        setProblem(outcome.message)
        setUncertain(outcome.uncertain)
      }
    } finally {
      setSending(false)
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const editor = editorRef.current
    if (editor === null || event.nativeEvent.isComposing) {
      return
    }
    if (suggestions.length !== 0) {
      const chosen = suggestions[active]
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : suggestions.length - 1
        setActive((active + step) % suggestions.length)
        return
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && chosen !== undefined) {
        event.preventDefault()
        pick(chosen)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        setTrigger(null)
        return
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      setLinkRequest((count) => count + 1)
      return
    }
    if ((event.ctrlKey || event.metaKey) && 'biu'.includes(event.key.toLowerCase())) {
      event.preventDefault()
      const keys: Readonly<Record<string, FormatCommand>> = {
        b: 'bold',
        i: 'italic',
        u: 'underline',
      }
      const command = keys[event.key.toLowerCase()]
      if (command !== undefined) {
        format(command)
      }
      return
    }
    if (event.key === 'Backspace') {
      const chip = chipBefore(editor)
      if (chip !== null) {
        event.preventDefault()
        chip.remove()
        changed()
      }
      return
    }
    if (event.key === 'Escape' && onCancel !== undefined) {
      onCancel()
      return
    }
    if (event.key === 'Enter') {
      const sends = mode === 'reply' && !touch ? !event.shiftKey : event.ctrlKey || event.metaKey
      if (sends) {
        event.preventDefault()
        void submit()
      } else if (event.shiftKey && editorRef.current !== null) {
        event.preventDefault()
        insertLineBreak(editorRef.current)
        changed()
      }
    }
  }

  // A new post is long and is the only thing on the pane, so its editor takes the free height; a reply stays compact.
  const fills = mode === 'post'
  return (
    <div
      className={`relative flex flex-col gap-1.5 ${fills ? 'min-h-0 flex-1' : ''}`}
      data-mode={mode}
    >
      <span className="text-xs text-muted">{label}</span>
      {withSubject ? (
        <Input
          variant="secondary"
          className="w-full"
          aria-label={t('teams.subject')}
          value={subject}
          onChange={(event) => {
            setSubject(event.target.value)
            changed({ subject: event.target.value })
          }}
        />
      ) : null}
      <div
        ref={editorRef}
        className={`teams-content ${fills ? 'min-h-40 flex-1' : 'max-h-60 min-h-18 max-[719px]:max-h-32'} overflow-y-auto whitespace-pre-wrap rounded-2xl bg-surface-secondary p-2 text-sm outline-none focus:inset-ring-2 focus:inset-ring-focus`}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        contentEditable
        suppressContentEditableWarning
        onInput={() => {
          refreshTrigger()
          changed()
        }}
        onClick={(event) => {
          // Editable text never follows a link; Ctrl+click opens it, as everywhere else in Workmate.
          const link = event.target instanceof Element ? event.target.closest('a[href]') : null
          if (link !== null && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            window.open(link.getAttribute('href') ?? '', '_blank', 'noopener,noreferrer')
            return
          }
          // A picture in the text opens large, with the others of the post beside it.
          if (event.target instanceof HTMLImageElement && editorRef.current !== null) {
            const pictures = [...editorRef.current.querySelectorAll('img')]
            setViewing({
              images: pictures.map((picture) => ({ src: picture.src, fullSrc: null })),
              index: pictures.indexOf(event.target),
            })
            return
          }
          refreshTrigger()
        }}
        onKeyDown={onKeyDown}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault()
          }
        }}
        onDrop={(event) => {
          // A dropped file never falls through to the browser, which would open it in place of the app.
          if (event.dataTransfer.files.length !== 0) {
            event.preventDefault()
          }
          addDropped(event.dataTransfer.files)
        }}
        onPaste={(event) => {
          event.preventDefault()
          if (addDropped(event.clipboardData.files)) {
            return
          }
          if (editorRef.current !== null) {
            insertPlainText(editorRef.current, event.clipboardData.getData('text/plain'))
            changed()
          }
        }}
      />
      {viewing === null ? null : (
        <ImageViewer
          images={viewing.images}
          startIndex={viewing.index}
          onClose={() => {
            setViewing(null)
          }}
        />
      )}
      {files.length === 0 ? null : (
        <ul
          className="m-0 flex list-none flex-wrap gap-1 p-0"
          aria-label={t('teams.attachedFiles')}
        >
          {files.map((file) => (
            <li
              key={file.id}
              className="flex items-center gap-1 rounded-lg bg-surface-secondary py-0.5 pl-3 pr-1 text-sm"
            >
              <span className="max-w-60 truncate">{file.name}</span>
              <span className="text-xs text-muted">{sizeText(file.size)}</span>
              <CloseButton
                className="size-6 hover:bg-danger hover:text-danger-foreground"
                aria-label={t('teams.remove', { name: file.name })}
                onPress={() => {
                  const left = files.filter((item) => item.id !== file.id)
                  setFiles(left)
                  changed({ files: left })
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {suggestions.length === 0 ? null : (
        <ul
          className="m-0 list-none rounded-2xl bg-overlay p-1 shadow-overlay"
          role="listbox"
          aria-label={t('teams.people')}
        >
          {suggestions.map((person, index) => (
            <li
              key={person.mri}
              role="option"
              aria-selected={index === active}
              className="cursor-pointer rounded-lg px-2 py-1 text-sm aria-selected:bg-default"
              onMouseDown={(event) => {
                event.preventDefault()
                pick(person)
              }}
            >
              {person.displayName}
            </li>
          ))}
        </ul>
      )}
      {/* A narrow pane folds the text formats behind one button, so attaching and tagging always show. */}
      <div className="@container flex items-end gap-2">
        <div
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 [&>*]:shrink-0"
          data-testid="teams-compose-tools"
        >
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            accept="image/png,image/jpeg,image/gif"
            aria-label={t('teams.chooseImages')}
            onChange={(event) => {
              void addImages([...(event.target.files ?? [])])
              event.target.value = ''
            }}
          />
          <Button
            isIconOnly
            variant={formatting ? 'primary' : 'secondary'}
            size="sm"
            className="@2xl:hidden"
            aria-label={t('teams.textFormats')}
            aria-expanded={formatting}
            onMouseDown={(event) => {
              event.preventDefault()
            }}
            onPress={() => {
              setFormatting(!formatting)
            }}
          >
            <Tip content={t('teams.textFormats')} className="flex">
              <Font />
            </Tip>
          </Button>
          <div
            className={`flex max-w-full items-center @max-2xl:order-last @max-2xl:basis-full @max-2xl:shrink ${formatting ? '' : '@max-2xl:hidden'}`}
          >
            <TeamsComposerToolbar
              disabled={sending}
              active={formats}
              linkRequest={linkRequest}
              onFormat={format}
              onLinkClose={() => {
                const range = linkRangeRef.current
                editorRef.current?.focus()
                if (range !== null) {
                  const selection = window.getSelection()
                  selection?.removeAllRanges()
                  selection?.addRange(range)
                }
              }}
              onLinkOpen={() => {
                setFormatting(true) // Ctrl+K opens the address box, which sits among the formats
                const editor = editorRef.current
                linkRangeRef.current =
                  editor === null ? null : (currentRange(editor)?.cloneRange() ?? null)
              }}
              onLink={(url) => {
                const range = linkRangeRef.current
                editorRef.current?.focus()
                if (range !== null) {
                  const selection = window.getSelection()
                  selection?.removeAllRanges()
                  selection?.addRange(range)
                  applyLink(range, url)
                  changed()
                }
              }}
            />
          </div>
          {mode === 'edit' ? null : (
            <>
              <input
                ref={attachInput}
                type="file"
                hidden
                multiple
                aria-label={t('teams.chooseFiles')}
                onChange={(event) => {
                  void addFiles(Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
              <Button
                isIconOnly
                variant="secondary"
                size="sm"
                aria-label={t('teams.attachAFile')}
                isDisabled={sending}
                onPress={() => {
                  attachInput.current?.click()
                }}
              >
                <Tip content={t('teams.attachAFile')} className="flex">
                  <Paperclip />
                </Tip>
              </Button>
            </>
          )}
          <Button
            isIconOnly
            variant="secondary"
            size="sm"
            aria-label={t('teams.addAnImage')}
            isDisabled={sending}
            onPress={() => {
              fileInput.current?.click()
            }}
          >
            <Tip content={t('teams.addAnImage')} className="flex">
              <Picture />
            </Tip>
          </Button>
          {testImages.length === 0 ? null : (
            <TestImagesButton
              images={testImages}
              disabled={sending}
              onInsert={(picked) => addImages(picked, 'testImage')}
              onOpen={() => {
                const editor = editorRef.current
                testImageRangeRef.current =
                  editor === null ? null : (currentRange(editor)?.cloneRange() ?? null)
              }}
            />
          )}
          <Button
            isIconOnly
            variant="secondary"
            size="sm"
            aria-label={t('teams.tagSomeone')}
            isDisabled={sending}
            onMouseDown={(event) => {
              event.preventDefault()
            }}
            onPress={startMention}
          >
            <Tip content={t('teams.tagSomeone')} className="flex">
              <At />
            </Tip>
          </Button>
        </div>
        <Button
          variant="primary"
          size="sm"
          isDisabled={sending || locked}
          onPress={() => {
            void submit()
          }}
        >
          {submitLabel}
        </Button>
        {onCancel === undefined ? null : (
          <Button variant="secondary" size="sm" onPress={onCancel}>
            {t('teams.cancel')}
          </Button>
        )}
        {actions}
      </div>
      {problem === null ? null : (
        <span className="text-sm text-danger" role="alert">
          {uncertain ? t('teams.mayHaveBeenSentCheckThe') : problem}
        </span>
      )}
    </div>
  )
}
