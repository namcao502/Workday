import type {
  AgentCommand,
  AgentEffort,
  AgentImage,
  AgentModel,
  AgentRewind,
  AsideTurn,
  ChangeGroupView,
  ChatAnswer,
  ChatPage,
  ChatView,
  DiffView,
  FileContentView,
  FolderListing,
  FilesGroupView,
  OpenOutcome,
  PastChat,
  SessionView,
  StartOutcome,
  WorkspaceView,
} from '@workmate/core'
import { isRecord } from '../json.js'
import { allowEditorForeground, allowExplorerForeground } from '../shell/desktopHost.js'
import { ApiError, hasOkFlag, isPlainCode, readError, send, type RawResponse } from './client.js'

function isWorkspaceView(value: unknown): value is WorkspaceView {
  return (
    isRecord(value) &&
    typeof value['configured'] === 'boolean' &&
    Array.isArray(value['tabs']) &&
    Array.isArray(value['sessions'])
  )
}

export async function getWorkspace(): Promise<WorkspaceView> {
  const raw = await send('GET', '/api/workspace')
  if (!raw.ok || !isWorkspaceView(raw.body)) {
    throw new ApiError(raw.status, '/api/workspace')
  }
  // A server from before the session names sends none.
  return {
    ...raw.body,
    sessions: raw.body.sessions.map((session) => {
      const { title, named } = session as Partial<SessionView>
      return { ...session, title: title ?? null, named: named ?? false }
    }),
  }
}

async function expectOk(method: string, path: string, payload?: unknown): Promise<void> {
  const raw = await send(method, path, payload)
  if (!raw.ok) {
    throw new ApiError(raw.status, path)
  }
}

export function addTerminal(folder: string | null): Promise<void> {
  return expectOk('POST', '/api/workspace/terminals', { folder })
}

export function forgetRecentFolder(folder: string): Promise<void> {
  return expectOk('DELETE', '/api/workspace/recent-folders', { folder })
}

// The undo of a forget: the folder goes back at its old place in the list.
export function rememberRecentFolder(folder: string, index: number): Promise<void> {
  return expectOk('POST', '/api/workspace/recent-folders', { folder, index })
}

export function closeTab(id: string): Promise<void> {
  return expectOk('DELETE', `/api/workspace/tabs/${encodeURIComponent(id)}`)
}

export function addSession(tabId: string): Promise<void> {
  return expectOk('POST', `/api/workspace/tabs/${encodeURIComponent(tabId)}/sessions`)
}

export function closeSession(name: string): Promise<void> {
  return expectOk('DELETE', `/api/workspace/sessions/${encodeURIComponent(name)}`)
}

export function markSeen(name: string): Promise<void> {
  return expectOk('POST', `/api/workspace/sessions/${encodeURIComponent(name)}/seen`)
}

function readOutcome(raw: RawResponse, path: string): OpenOutcome {
  if (!hasOkFlag(raw.body)) {
    throw new ApiError(raw.status, path)
  }
  if (!raw.body.ok) {
    if (raw.body['confirmRecreate'] === true) {
      return { ok: false, confirmRecreate: true }
    }
    return { ok: false, error: readError(raw, path) }
  }
  const warning = raw.body['warning']
  if (!isRecord(warning)) {
    return { ok: true, warning: null }
  }
  return { ok: true, warning: readError({ ...raw, body: { error: warning } }, path) }
}

export async function startTicket(key: string): Promise<StartOutcome> {
  const path = `/api/workspace/start/${encodeURIComponent(key)}`
  const outcome = readOutcome(await send('POST', path), path)
  if (!outcome.ok && 'confirmRecreate' in outcome) {
    throw new ApiError(409, path)
  }
  return outcome
}

export async function openTicket(key: string, recreate: boolean): Promise<OpenOutcome> {
  const path = `/api/workspace/open/${encodeURIComponent(key)}`
  return readOutcome(await send('POST', path, recreate ? { recreate: true } : {}), path)
}

function tabPath(tabId: string, suffix: string): string {
  return `/api/workspace/tabs/${encodeURIComponent(tabId)}/${suffix}`
}

function fileQuery(group: string, path: string): string {
  return `group=${encodeURIComponent(group)}&path=${encodeURIComponent(path)}`
}

// The URL of an image the server streams; used by <img> directly.
export function rawFileUrl(tabId: string, group: string, path: string): string {
  return `${tabPath(tabId, 'files/raw')}?${fileQuery(group, path)}`
}

async function getJson(path: string, isValid: (body: unknown) => boolean): Promise<unknown> {
  const raw = await send('GET', path)
  if (!raw.ok || !isValid(raw.body)) {
    throw new ApiError(raw.status, path)
  }
  return raw.body
}

export async function getChanges(tabId: string): Promise<readonly ChangeGroupView[]> {
  const body = await getJson(tabPath(tabId, 'changes'), Array.isArray)
  return body as readonly ChangeGroupView[]
}

export async function getDiff(tabId: string, group: string, path: string): Promise<DiffView> {
  const body = await getJson(
    `${tabPath(tabId, 'changes/diff')}?${fileQuery(group, path)}`,
    (value) => isRecord(value) && typeof value['kind'] === 'string',
  )
  return body as DiffView
}

export async function getFolders(path: string | null): Promise<FolderListing> {
  const query = path === null ? '' : `?path=${encodeURIComponent(path)}`
  const body = await getJson(
    `/api/workspace/folders${query}`,
    (value) => isRecord(value) && Array.isArray(value['folders']),
  )
  return body as FolderListing
}

export async function getFiles(tabId: string): Promise<readonly FilesGroupView[]> {
  const body = await getJson(tabPath(tabId, 'files'), Array.isArray)
  // A server from before groups carried their folder sends none: '' maps no full path, and breaks nothing.
  return (body as readonly FilesGroupView[]).map((group) => ({
    ...group,
    root: typeof (group as { root?: unknown }).root === 'string' ? group.root : '',
  }))
}

export async function getFileContent(
  tabId: string,
  group: string,
  path: string,
): Promise<FileContentView> {
  const body = await getJson(
    `${tabPath(tabId, 'files/content')}?${fileQuery(group, path)}`,
    (value) => isRecord(value) && typeof value['kind'] === 'string',
  )
  return body as FileContentView
}

export function openInVsCode(tabId: string, group?: string, path?: string): Promise<void> {
  // Grant foreground rights first so a VS Code window that is already open rises to the front.
  allowEditorForeground()
  return expectOk('POST', '/api/workspace/vscode', { tabId, group, path })
}

// The tab's project, with the file being viewed open in the same window.
export function openProjectInVsCode(
  tabId: string,
  file: { readonly group: string; readonly path: string } | null,
): Promise<void> {
  allowEditorForeground()
  return expectOk('POST', '/api/workspace/vscode', { tabId, ...file, withProject: true })
}

export async function getChat(session: string): Promise<ChatView> {
  const body = await getJson(
    `/api/workspace/sessions/${encodeURIComponent(session)}/chat`,
    (value) => isRecord(value) && Array.isArray(value['messages']),
  )
  return withSettings(body as ChatView)
}

// The messages before this one, for a reader who wants to go further back than the chat view reaches.
export async function getEarlierChat(session: string, before: number): Promise<ChatPage> {
  const body = await getJson(
    `/api/workspace/sessions/${encodeURIComponent(session)}/chat/earlier?before=${String(before)}`,
    (value) => isRecord(value) && Array.isArray(value['messages']),
  )
  return body as ChatPage
}

// A server from before the session settings sends less: filled in, so the dialog opens without them.
function withSettings(chat: ChatView): ChatView {
  const { effort, waiting, catalog } = chat as Omit<ChatView, 'effort' | 'waiting' | 'catalog'> & {
    readonly waiting?: ChatView['waiting']
    readonly effort?: AgentEffort | null
    readonly catalog?: {
      readonly models: readonly (Pick<AgentModel, 'value' | 'label'> & Partial<AgentModel>)[]
      readonly commands: readonly (Omit<AgentCommand, 'builtin'> & Partial<AgentCommand>)[]
    } | null
  }
  return {
    ...chat,
    effort: effort ?? null,
    waiting: waiting ?? [],
    catalog:
      catalog == null
        ? null
        : {
            models: catalog.models.map((model) => ({
              description: '',
              resolved: null,
              efforts: [],
              ...model,
            })),
            commands: catalog.commands.map((command) => ({ builtin: false, ...command })),
          },
  }
}

// A refusal names itself in `error.code`; it rides on the ApiError so the composer can show its text.
async function postWithCode(path: string, payload: unknown): Promise<unknown> {
  const raw = await send('POST', path, payload)
  if (raw.ok) {
    return raw.body
  }
  const error = isRecord(raw.body) ? raw.body['error'] : undefined
  const code = isRecord(error) && isPlainCode(error['code']) ? error['code'] : null
  throw new ApiError(raw.status, path, code)
}

async function expectOkWithCode(path: string, payload: unknown): Promise<void> {
  await postWithCode(path, payload)
}

function sessionPath(session: string, suffix: string): string {
  return `/api/workspace/sessions/${encodeURIComponent(session)}/${suffix}`
}

export function sendPrompt(
  session: string,
  text: string,
  images: readonly AgentImage[] = [],
  later = false, // for the end of the running turn, not its next step
): Promise<void> {
  return expectOkWithCode(sessionPath(session, 'prompt'), {
    text,
    images,
    ...(later ? { later } : {}),
  })
}

export interface TakenPrompt {
  readonly text: string
  readonly images: readonly AgentImage[]
}

function isTakenPrompt(value: unknown): value is TakenPrompt {
  return isRecord(value) && typeof value['text'] === 'string' && Array.isArray(value['images'])
}

function waitingPath(session: string, id: string, action: 'take' | 'hold' | 'now'): string {
  return sessionPath(session, `waiting/${encodeURIComponent(id)}/${action}`)
}

// Takes a waiting prompt back before Claude reads it; refused with promptTaken once it has.
export async function takeWaiting(session: string, id: string): Promise<TakenPrompt> {
  const path = waitingPath(session, id, 'take')
  const raw = await send('POST', path)
  if (!raw.ok || !isTakenPrompt(raw.body)) {
    const error = isRecord(raw.body) ? raw.body['error'] : undefined
    const code = isRecord(error) && isPlainCode(error['code']) ? error['code'] : null
    throw new ApiError(raw.status, path, code)
  }
  return raw.body
}

export function holdWaiting(session: string, id: string): Promise<void> {
  return expectOkWithCode(waitingPath(session, id, 'hold'), {})
}

export function sendWaitingNow(session: string, id: string): Promise<void> {
  return expectOkWithCode(waitingPath(session, id, 'now'), {})
}

function isPastChat(value: unknown): value is PastChat {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    (value['title'] === null || typeof value['title'] === 'string') &&
    typeof value['modifiedAt'] === 'string' &&
    typeof value['current'] === 'boolean'
  )
}

// The chats of the session's folder, newest first, for /resume.
export async function getPastChats(session: string): Promise<readonly PastChat[]> {
  const body = await getJson(
    sessionPath(session, 'past-chats'),
    (value) => Array.isArray(value) && value.every(isPastChat),
  )
  return body as readonly PastChat[]
}

// The session's next prompt resumes this chat; a working Claude refuses with claudeWorking.
export function resumeChat(session: string, sessionId: string): Promise<void> {
  return expectOkWithCode(sessionPath(session, 'resume'), { sessionId })
}

// Answered from the chat so far; neither the question nor the answer enters it.
export async function askAside(
  session: string,
  question: string,
  history: readonly AsideTurn[],
): Promise<string> {
  const path = sessionPath(session, 'aside')
  const body = await postWithCode(path, { question, history })
  if (!isRecord(body) || typeof body['answer'] !== 'string') {
    throw new Error(`Unexpected response from ${path}`)
  }
  return body['answer']
}

export function setSessionModel(session: string, model: string): Promise<void> {
  return expectOk('POST', sessionPath(session, 'model'), { model })
}

// An empty name goes back to what the chat is about.
export function setSessionName(session: string, name: string): Promise<void> {
  return expectOk('POST', sessionPath(session, 'name'), { name })
}

export function setSessionEffort(session: string, effort: AgentEffort): Promise<void> {
  return expectOk('POST', sessionPath(session, 'effort'), { effort })
}

function isRewind(value: unknown): value is AgentRewind {
  return (
    isRecord(value) &&
    typeof value['canRewind'] === 'boolean' &&
    typeof value['files'] === 'number' &&
    typeof value['insertions'] === 'number' &&
    typeof value['deletions'] === 'number'
  )
}

// A dry run previews what would change; the real call puts the files back.
export async function rewindFiles(
  session: string,
  messageId: string,
  dryRun: boolean,
): Promise<AgentRewind> {
  const path = sessionPath(session, 'rewind')
  const raw = await send('POST', path, { messageId, dryRun })
  if (!raw.ok || !isRewind(raw.body)) {
    throw new ApiError(raw.status, path, null)
  }
  return raw.body
}

// Drops this prompt and what followed from the chat; the next prompt is asked in its place.
export function askAgain(session: string, messageId: string): Promise<void> {
  return expectOkWithCode(sessionPath(session, 'ask-again'), { messageId })
}

export function interruptSession(session: string): Promise<void> {
  return expectOk('POST', sessionPath(session, 'interrupt'))
}

// Fetches the session's repo, so its branch shows what there is to pull.
export function fetchSessionGit(session: string): Promise<void> {
  return expectOk('POST', sessionPath(session, 'git-fetch'))
}

// Ends every background task (subagent, shell) the session started.
export function stopBackground(session: string): Promise<void> {
  return expectOk('POST', sessionPath(session, 'background/stop'))
}

export function answerRequest(session: string, id: string, answer: ChatAnswer): Promise<void> {
  return expectOk('POST', sessionPath(session, `requests/${encodeURIComponent(id)}`), answer)
}

export type RevealOutcome = 'shown' | 'missing' | 'failed'

// A file or folder of a tab's Files / Changes tree in Explorer; path '' is the group's root.
export async function revealTreeFile(
  tabId: string,
  group: string,
  path: string,
): Promise<RevealOutcome> {
  allowExplorerForeground()
  const raw = await send('POST', '/api/workspace/reveal-file', { tabId, group, path })
  if (!raw.ok || !isRecord(raw.body)) {
    return 'failed'
  }
  return raw.body['ok'] === true ? 'shown' : 'missing'
}

// The full path on the PC of a file or folder of a tab's tree; path '' is the group's root.
export async function treeFilePath(tabId: string, group: string, path: string): Promise<string> {
  const route = '/api/workspace/file-path'
  const raw = await send('POST', route, { tabId, group, path })
  if (!raw.ok || !isRecord(raw.body) || typeof raw.body['path'] !== 'string') {
    throw new ApiError(raw.status, route)
  }
  return raw.body['path']
}

// Explorer on the PC, the file selected (or its folder once the file is gone). Missing: the server found
// nothing to show; failed: the server could not answer (an old one without the route, an error).
export async function revealInExplorer(path: string): Promise<RevealOutcome> {
  allowExplorerForeground()
  const raw = await send('POST', '/api/workspace/reveal', { path })
  if (!raw.ok || !isRecord(raw.body)) {
    return 'failed'
  }
  return raw.body['ok'] === true ? 'shown' : 'missing'
}
