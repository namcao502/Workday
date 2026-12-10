import { readdirSync, lstatSync, type Dirent } from 'node:fs'
import { basename, extname, join, relative, sep } from 'node:path'

// Paths below a ticket folder (docs/<KEY>, or one bug's docs/<KEY>/bugs/<BUG>), lower case with "/".
const SLIM_FOLDERS: ReadonlySet<string> = new Set([
  'ticket/attachments',
  '.pr-scratch',
  'notes/sandbox',
])
const SLIM_FILES: ReadonlySet<string> = new Set([
  'plan/plan-review.md',
  'impl/impl-review.md',
  'test/test-plan.md',
  'ticket/.issue.json',
  'ship/teams-analysis.json',
])
const KEPT_DATA_FILES: ReadonlySet<string> = new Set([
  'translation.sql',
  'schema_migrate.sql',
  'revert.sql',
])
const DATA_EXTENSIONS: ReadonlySet<string> = new Set(['.sql', '.csv'])
// The bugs tree is handled per bug folder; test keeps its scripts and SP copies (the user's call).
const UNTOUCHED_FOLDERS: ReadonlySet<string> = new Set(['bugs', 'test'])
// jira-fetch keeps the previous ticket.md here on every re-fetch.
const TICKET_BACKUP = /^ticket\/ticket\..*\.bak\.md$/i

export function entriesOf(folder: string): Dirent[] {
  try {
    return readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}

// Every file below a folder; a link (junction) is never followed. Root-level folders in skip are left out.
export function listFiles(folder: string, skip: ReadonlySet<string>): string[] {
  return entriesOf(folder).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return skip.has(entry.name.toLowerCase()) ? [] : listFiles(path, new Set())
    }
    return entry.isFile() ? [path] : []
  })
}

function relativeOf(root: string, path: string): string {
  return relative(root, path).split(sep).join('/').toLowerCase()
}

function targetsOfRoot(root: string): string[] {
  const folderPaths = [...SLIM_FOLDERS]
    .map((folder) => join(root, ...folder.split('/')))
    .filter((path) => lstatIsDirectory(path))
  const slimFolders = new Set(folderPaths.map((path) => relativeOf(root, path)))
  const files = listFiles(root, new Set(['bugs'])).filter((path) => {
    const rel = relativeOf(root, path)
    if ([...slimFolders].some((folder) => rel.startsWith(`${folder}/`))) {
      return false // the whole folder goes
    }
    if (SLIM_FILES.has(rel) || TICKET_BACKUP.test(rel)) {
      return true
    }
    const isUntouched = UNTOUCHED_FOLDERS.has(rel.split('/')[0] ?? '')
    return (
      !isUntouched &&
      DATA_EXTENSIONS.has(extname(path).toLowerCase()) &&
      !KEPT_DATA_FILES.has(basename(path).toLowerCase())
    )
  })
  return [...folderPaths, ...files]
}

// What Slim docs deletes under docs/<KEY>: the ticket folder and each docs/<KEY>/bugs/<BUG> as its own root.
export function slimTargets(ticketDocsPath: string): readonly string[] {
  const bugRoots = entriesOf(join(ticketDocsPath, 'bugs'))
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(ticketDocsPath, 'bugs', entry.name))
  const roots = lstatIsDirectory(ticketDocsPath) ? [ticketDocsPath, ...bugRoots] : []
  return roots.flatMap(targetsOfRoot)
}

function lstatIsDirectory(path: string): boolean {
  try {
    return lstatSync(path).isDirectory()
  } catch {
    return false
  }
}

function sizeOf(path: string): number {
  try {
    const stat = lstatSync(path)
    if (!stat.isDirectory()) {
      return stat.size
    }
    return entriesOf(path).reduce((total, entry) => total + sizeOf(join(path, entry.name)), 0)
  } catch {
    return 0
  }
}

export function slimBytes(ticketDocsPath: string): number {
  return slimTargets(ticketDocsPath).reduce((total, target) => total + sizeOf(target), 0)
}
