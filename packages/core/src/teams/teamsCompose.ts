// Builds a Teams message body from browser HTML, which is untrusted: only whitelisted output is written.
import type { TeamsMessage, TeamsThread } from './teamsChat.js'
import { escapeHtml, htmlDecode, indexAfterClosingTag, isAmsImageUrl } from './teamsHtml.js'
import { getAttribute, tokenizeTags } from './teamsTags.js'

export interface TeamsMention {
  readonly text: string
  readonly mri: string
  readonly displayName: string
}

export interface TeamsDraftImage {
  readonly data: string // base64
  readonly contentType: string
  readonly fileName: string
  readonly width: number
  readonly height: number
}

export const MAX_FILES = 10
export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_TOTAL_FILE_BYTES = 40 * 1024 * 1024

export interface TeamsDraftFile {
  readonly data: string // base64
  readonly fileName: string
}

/** html carries `<span data-mention="i">` markers into mentions and `<img data-image="i">` markers into images. */
export interface TeamsDraft {
  readonly html: string
  readonly mentions: readonly TeamsMention[]
  readonly images?: readonly TeamsDraftImage[]
  readonly files?: readonly TeamsDraftFile[]
}

export interface TeamsMessageBody {
  readonly html: string
  readonly mentionsJson: string | null
  readonly amsReferences: readonly string[] // object ids of the images in html
  readonly filesJson?: string | null // properties.files of a message with attachments
}

export interface TeamsPerson {
  readonly mri: string
  readonly displayName: string
}

export const MAX_PEOPLE = 300
export const MAX_IMAGES = 10
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024
const MAX_IMAGE_SIDE = 1000
const AMS_OBJECTS_URL = 'https://as-api.asm.skype.com/v1/objects'
const AMS_IMAGE_ITEM_TYPE = 'http://schema.skype.com/AMSImage'

const MENTION_ITEM_TYPE = 'http://schema.skype.com/Mention'
const PERSON_MRI = /^8:orgid:[0-9a-f-]{36}$/
const URL_PATTERN = /https?:\/\/[^\s<>"']+/g
const DIGITS = /^[0-9]+$/
const AMS_OBJECT_ID = /\/objects\/([A-Za-z0-9-]+)\/views\//
/** Marks an image the message already had: its AMS address, while src shows it through the proxy. */
export const KEPT_IMAGE_ATTRIBUTE = 'data-ams-src'

const KEPT_TAGS: ReadonlySet<string> = new Set([
  'p',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'code',
  'pre',
  'blockquote',
  'ul',
  'ol',
  'li',
])
// Everything buildBody turns into something Teams keeps; a message with any other tag is not editable here.
const EDITABLE_TAGS: ReadonlySet<string> = new Set([...KEPT_TAGS, 'div', 'br', 'a'])
const DROPPED_WITH_CONTENT_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'template',
])

export function isPersonMri(mri: string): boolean {
  return PERSON_MRI.test(mri)
}

/** "Minh Dinh (Monster Digital)" -> "Minh Dinh"; a name that is only a parenthesis stays whole. */
export function shortName(displayName: string): string {
  const trimmed = displayName.trimEnd()
  const open = trimmed.lastIndexOf('(')
  if (!trimmed.endsWith(')') || open === -1 || trimmed.slice(open + 1, -1).includes(')')) {
    return displayName
  }
  const short = trimmed.slice(0, open).trim()
  return short === '' ? displayName : short
}

function sentTime(message: TeamsMessage): number {
  return Date.parse(message.sentAt)
}

/** Senders in the threads, newest first with their newest name, then the known people not already listed; never me or a bot. */
export function people(
  threads: readonly TeamsThread[],
  known: readonly TeamsPerson[],
  myId: string,
): readonly TeamsPerson[] {
  const messages = threads
    .flatMap((thread) => thread.messages)
    .filter(
      (message) =>
        message.senderName !== '' && isPersonMri(message.senderId) && message.senderId !== myId,
    )
    .sort((a, b) => sentTime(b) - sentTime(a))
  const found = new Map<string, TeamsPerson>()
  for (const message of messages) {
    if (!found.has(message.senderId)) {
      found.set(message.senderId, { mri: message.senderId, displayName: message.senderName })
    }
  }
  for (const person of known) {
    if (!found.has(person.mri) && isPersonMri(person.mri) && person.mri !== myId) {
      found.set(person.mri, person)
    }
  }
  return [...found.values()]
}

function trimUrl(url: string): string {
  const marks = url.includes('(') ? '.,;:!?]' : '.,;:!?)]'
  let end = url.length
  while (end > 0 && marks.includes(url[end - 1] ?? '')) {
    end--
  }
  return url.slice(0, end)
}

// URLs are found on the raw line, so an escaped "&gt;" next to one never ends up inside its href.
function lineToHtml(line: string): string {
  let html = ''
  let position = 0
  for (const match of line.matchAll(URL_PATTERN)) {
    const url = trimUrl(match[0])
    const escaped = escapeHtml(url)
    html += `${escapeHtml(line.slice(position, match.index))}<a href="${escaped}">${escaped}</a>`
    position = match.index + url.length
  }
  return html + escapeHtml(line.slice(position))
}

/** Plain text as HTML: lines joined by `<br>`, URLs made clickable. */
export function toHtml(text: string): string {
  return text.replace(/\r\n?/g, '\n').split('\n').map(lineToHtml).join('<br>')
}

/** One `<p>` per line, links made clickable: plain text as the composer's HTML. */
export function paragraphsFromText(text: string): string {
  return text
    .trim()
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => (line === '' ? '<p><br></p>' : `<p>${toHtml(line)}</p>`))
    .join('')
}

function stripTags(html: string): string {
  let text = ''
  let cursor = 0
  for (const tag of tokenizeTags(html)) {
    text += html.slice(cursor, tag.index)
    cursor = tag.index + tag.length
  }
  return text + html.slice(cursor)
}

export function isEmptyHtml(html: string): boolean {
  return htmlDecode(stripTags(html)).trim() === ''
}

/** True when the composer can send this message back without losing anything: no files, only kept tags, only mentions with an mri. */
export function isEditable(message: TeamsMessage): boolean {
  if (message.hasFiles) {
    return false
  }
  if (message.isPlainText) {
    return true
  }
  for (const tag of tokenizeTags(message.content)) {
    if (tag.isClosing) {
      continue
    }
    if (tag.name === 'span') {
      const itemType = (getAttribute(tag.attributes, 'itemtype') ?? '').toLowerCase()
      const itemId = getAttribute(tag.attributes, 'itemid') ?? ''
      const isMention = itemType.includes('schema.skype.com/mention')
      if (!isMention || !Object.hasOwn(message.mentionMris, itemId)) {
        return false
      }
    } else if (tag.name === 'img') {
      // An image Teams stored is kept on save (buildBody); any other picture would be lost.
      if (!isAmsImageUrl(htmlDecode(getAttribute(tag.attributes, 'src') ?? ''))) {
        return false
      }
    } else if (!EDITABLE_TAGS.has(tag.name)) {
      return false
    }
  }
  return true
}

// The open tags with a per-name count, so a flood of unmatched closing tags never rescans the stack.
class OpenTags {
  private readonly stack: { readonly name: string; readonly emitted: string | null }[] = []
  private readonly counts = new Map<string, number>()

  has(name: string): boolean {
    return (this.counts.get(name) ?? 0) !== 0
  }

  push(name: string, emitted: string | null): void {
    this.stack.push({ name, emitted })
    this.counts.set(name, (this.counts.get(name) ?? 0) + 1)
  }

  // Closes from the top down to the last open tag called `name`, writing the tags that were emitted.
  close(output: string[], name: string): void {
    if (this.has(name)) {
      this.closeFrom(
        output,
        this.stack.findLastIndex((open) => open.name === name),
      )
    }
  }

  closeFrom(output: string[], index: number): void {
    for (let at = this.stack.length - 1; at >= index; at--) {
      const open = this.stack[at]
      if (open !== undefined) {
        this.counts.set(open.name, (this.counts.get(open.name) ?? 1) - 1)
        if (open.emitted !== null) {
          output.push(`</${open.emitted}>`)
        }
      }
    }
    this.stack.length = index
  }
}

// The composer keeps an empty line after a block to type into; trailing empty paragraphs are not sent.
function withoutTrailingEmptyParagraphs(html: string): string {
  let end = html.length
  while (html.startsWith('</p>', end - 4) && end >= 4) {
    const start = html.lastIndexOf('<p>', end - 4)
    const inner = start === -1 ? 'x' : html.slice(start + 3, end - 4)
    if (inner.replaceAll('<br>', '').replaceAll('&nbsp;', '').trim() !== '') {
      break
    }
    end = start
  }
  return html.slice(0, end)
}

interface MentionResult {
  readonly cursor: number
}

// A valid marker becomes a Teams mention (its text is the span's own); an invalid one keeps only its text.
function appendMentionSpan(
  output: string[],
  open: OpenTags,
  posted: Record<string, string>[],
  html: string,
  lower: string,
  cursor: number,
  attributes: string,
  mentions: readonly TeamsMention[],
): MentionResult {
  const marker = getAttribute(attributes, 'data-mention')
  const mention = marker !== null && DIGITS.test(marker) ? mentions[Number(marker)] : undefined
  if (mention === undefined || !isPersonMri(mention.mri)) {
    open.push('span', null)
    return { cursor }
  }
  const innerEnd = lower.indexOf('</span', cursor)
  const inner = innerEnd === -1 ? html.slice(cursor) : html.slice(cursor, innerEnd)
  const label = htmlDecode(stripTags(inner)).trim()
  const itemId = String(posted.length)
  output.push(
    `<span itemtype="${MENTION_ITEM_TYPE}" itemscope itemid="${itemId}">${escapeHtml(label === '' ? mention.text : label)}</span>`,
  )
  posted.push({
    '@type': MENTION_ITEM_TYPE,
    itemid: itemId,
    mri: mention.mri,
    mentionType: 'person',
    displayName: mention.displayName,
  })
  return {
    cursor: innerEnd === -1 ? html.length : indexAfterClosingTag(html, lower, cursor, 'span'),
  }
}

// Longest side at most MAX_IMAGE_SIDE, never below 1 px.
export function displaySize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  const scale = longest <= MAX_IMAGE_SIDE ? 1 : MAX_IMAGE_SIDE / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

// An image the edited message already had, written back from its AMS address; any other address writes nothing.
function appendKeptImage(
  output: string[],
  references: string[],
  attributes: string,
  url: string,
): void {
  const objectId = AMS_OBJECT_ID.exec(url)?.[1]
  if (!isAmsImageUrl(url) || objectId === undefined || references.includes(objectId)) {
    return
  }
  const width = getAttribute(attributes, 'width') ?? ''
  const height = getAttribute(attributes, 'height') ?? ''
  const size =
    DIGITS.test(width) && DIGITS.test(height) ? displaySize(Number(width), Number(height)) : null
  const sizeText =
    size === null ? '' : ` width="${String(size.width)}" height="${String(size.height)}"`
  const id = escapeHtml(objectId)
  output.push(
    `<img itemtype="${AMS_IMAGE_ITEM_TYPE}" src="${escapeHtml(url)}"${sizeText} id="${id}" itemscope="" alt="image">`,
  )
  references.push(objectId)
}

// The AMS object an uploaded image became, once per marker; an unknown or repeated marker writes nothing.
function appendImage(
  output: string[],
  references: string[],
  attributes: string,
  draft: TeamsDraft,
  uploaded: readonly string[],
): void {
  const kept = htmlDecode(getAttribute(attributes, KEPT_IMAGE_ATTRIBUTE) ?? '')
  if (kept !== '') {
    appendKeptImage(output, references, attributes, kept)
    return
  }
  const marker = getAttribute(attributes, 'data-image')
  const index = marker !== null && DIGITS.test(marker) ? Number(marker) : -1
  const objectId = uploaded[index]
  const image = draft.images?.[index]
  if (objectId === undefined || image === undefined || references.includes(objectId)) {
    return
  }
  const { width, height } = displaySize(image.width, image.height)
  const id = escapeHtml(objectId)
  output.push(
    `<img itemtype="${AMS_IMAGE_ITEM_TYPE}" src="${AMS_OBJECTS_URL}/${id}/views/imgo" width="${String(width)}" height="${String(height)}" id="${id}" itemscope="" alt="image">`,
  )
  references.push(objectId)
}

function appendLink(output: string[], open: OpenTags, attributes: string): void {
  const href = htmlDecode(getAttribute(attributes, 'href') ?? '').trim()
  const isWebLink = /^https?:\/\//i.test(href)
  if (isWebLink) {
    const escaped = escapeHtml(href)
    output.push(`<a href="${escaped}" title="${escaped}">`)
  }
  open.push('a', isWebLink ? 'a' : null)
}

const CODE_BLOCK_ITEM_TYPE = 'http://schema.skype.com/CodeBlockEditor'
// The open-tag name of the <code> a Teams code block writes itself; no real tag has it.
const TEAMS_CODE = '#teams-code'
const LANGUAGE_CLASS = /\blanguage-([a-z0-9+#-]+)/i
const SQL_START =
  /^\s*(alter|create|drop|select|insert|update|delete|merge|exec|execute|declare|with|if|begin|truncate|set)\b/i

// The block's language: a language-* class on <pre> or its <code>, else SQL when it starts like SQL, else none.
function codeLanguage(preAttributes: string, inner: string): string | null {
  const firstTag = tokenizeTags(inner)[0]
  const codeClass = firstTag?.name === 'code' ? getAttribute(firstTag.attributes, 'class') : null
  const named = LANGUAGE_CLASS.exec(
    `${getAttribute(preAttributes, 'class') ?? ''} ${codeClass ?? ''}`,
  )?.[1]
  if (named !== undefined) {
    return named.toLowerCase()
  }
  return SQL_START.test(htmlDecode(stripTags(inner))) ? 'sql' : null
}

/** Code as HTML: escaped text and highlight.js spans only; null leaves the block uncoloured. */
export type CodeHighlighter = (code: string, language: string) => string | null

export interface BuildBodyOptions {
  readonly newId?: () => string // names each code block (a GUID in Teams)
  readonly highlight?: CodeHighlighter
}

const NO_BREAK_SPACE = String.fromCharCode(0xa0)
// What a highlighter may write; anything else is not trusted into the message.
const HIGHLIGHTED_HTML = /^(?:[^<]|<span class="hljs-[a-z0-9_ -]+">|<\/span>)*$/

// The block's text as typed: <br> as a line break, entities decoded, non-breaking spaces plain.
function blockText(inner: string): string {
  return htmlDecode(stripTags(inner.replace(/<br\s*\/?>/gi, '\n'))).replaceAll(NO_BREAK_SPACE, ' ')
}

// A code block in Teams' own shape (label + Copy button): a marker paragraph, then <pre> naming it and its language.
// Coloured, the block is written whole and true comes back: the caller skips to its </pre>.
function appendCodeBlock(
  output: string[],
  open: OpenTags,
  attributes: string,
  inner: string,
  options: Required<Pick<BuildBodyOptions, 'newId'>> & BuildBodyOptions,
): boolean {
  const language = codeLanguage(attributes, inner)
  if (language === null) {
    output.push('<pre>')
    open.push('pre', 'pre')
    return false
  }
  const id = `codeBlockEditor-${escapeHtml(options.newId())}`
  output.push(
    `<p itemtype="${CODE_BLOCK_ITEM_TYPE}" id="${id}">&nbsp;</p><pre class="language-${language}" itemid="${id}"><code>`,
  )
  const coloured = options.highlight?.(blockText(inner), language) ?? null
  if (coloured !== null && HIGHLIGHTED_HTML.test(coloured)) {
    output.push(`${coloured}</code></pre>`)
    return true
  }
  open.push('pre', 'pre')
  // Teams' block holds one <code>, written here; a <code> inside it writes nothing more.
  open.push(TEAMS_CODE, 'code')
  return false
}

function isCodeBlockMarker(attributes: string): boolean {
  return (
    (getAttribute(attributes, 'itemtype') ?? '').toLowerCase() ===
    CODE_BLOCK_ITEM_TYPE.toLowerCase()
  )
}

/** Ids for code blocks when the caller gives none: unique within the message, the same each run. */
function sequentialIds(): () => string {
  let next = 0
  return () => {
    next++
    return `00000000-0000-4000-8000-${String(next).padStart(12, '0')}`
  }
}

function appendText(output: string[], open: OpenTags, raw: string): void {
  const text = escapeHtml(htmlDecode(raw))
  output.push(open.has('pre') ? text.replaceAll('\u00a0', '&nbsp;') : text)
}

/** The security boundary for a sent message: null when nothing is left after the whitelist. */
/** uploaded[i] is the AMS object id of draft.images[i]. */
export function buildBody(
  draft: TeamsDraft,
  uploaded: readonly string[] = [],
  options: BuildBodyOptions = {},
): TeamsMessageBody | null {
  const blockOptions = { ...options, newId: options.newId ?? sequentialIds() }
  const { html, mentions } = draft
  const lower = html.toLowerCase()
  const output: string[] = []
  const open = new OpenTags()
  const posted: Record<string, string>[] = []
  const references: string[] = []
  let cursor = 0
  for (const tag of tokenizeTags(html)) {
    if (tag.index < cursor) {
      continue
    }
    appendText(output, open, html.slice(cursor, tag.index))
    cursor = tag.index + tag.length
    const { name, attributes } = tag
    if (tag.isClosing) {
      open.close(output, name)
    } else if (DROPPED_WITH_CONTENT_TAGS.has(name)) {
      if (!attributes.trimEnd().endsWith('/')) {
        cursor = indexAfterClosingTag(html, lower, cursor, name)
      }
    } else if (name === 'br') {
      output.push('<br>')
    } else if (name === 'img') {
      appendImage(output, references, attributes, draft, uploaded)
    } else if (name === 'span') {
      cursor = appendMentionSpan(
        output,
        open,
        posted,
        html,
        lower,
        cursor,
        attributes,
        mentions,
      ).cursor
    } else if (name === 'a') {
      appendLink(output, open, attributes)
    } else if (name === 'div') {
      output.push('<p>')
      open.push('div', 'p')
    } else if (name === 'p' && isCodeBlockMarker(attributes)) {
      // An edited message's old marker: its block gets a new one below.
      cursor = indexAfterClosingTag(html, lower, cursor, 'p')
    } else if ((name === 'pre' && open.has('pre')) || (name === 'code' && open.has(TEAMS_CODE))) {
      open.push(name, null)
    } else if (name === 'pre') {
      const end = lower.indexOf('</pre', cursor)
      const inner = html.slice(cursor, end === -1 ? undefined : end)
      if (appendCodeBlock(output, open, attributes, inner, blockOptions)) {
        cursor = indexAfterClosingTag(html, lower, cursor, 'pre')
      }
    } else if (KEPT_TAGS.has(name)) {
      output.push(`<${name}>`)
      open.push(name, name)
    }
  }
  if (cursor < html.length) {
    appendText(output, open, html.slice(cursor))
  }
  open.closeFrom(output, 0)
  const body = withoutTrailingEmptyParagraphs(output.join(''))
  if (isEmptyHtml(body) && references.length === 0) {
    return null
  }
  return {
    html: body,
    mentionsJson: posted.length === 0 ? null : JSON.stringify(posted),
    amsReferences: references,
  }
}
