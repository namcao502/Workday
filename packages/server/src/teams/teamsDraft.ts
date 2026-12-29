// The ticket's new-post draft: the file Claude wrote, else one built from the board and its PRs.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  buildPostDraft,
  resolvePostLead,
  safeHtml,
  splitSubject,
  withGreeting,
  type BoardState,
  type TeamsConfig,
  type TeamsPerson,
  type TicketPr,
} from '@workmate/core'
import { marked } from 'marked'
import { worktreePathOf } from '../workspace/ticketWorktrees.js'

// ship/ first; the root is where teams-post wrote it before the docs moved into subfolders.
const DRAFT_FILES = [join('ship', 'teams-post.md'), 'teams-post.md']
// The schema change plan-write writes for the Database Review channel; the root again before the move.
const DB_REVIEW_FILES = [join('plan', 'db-review.md'), 'db-review.md']

export interface PostDraft {
  readonly subject: string
  readonly body: string
  readonly bodyHtml: string
  readonly lead: TeamsPerson | null
}

export interface DraftSources {
  readonly devRepoPath: string | null
  readonly summary: string | null
  readonly prs: readonly TicketPr[]
  readonly repoLabels: Readonly<Record<string, string>>
  readonly config: TeamsConfig
  readonly people: readonly TeamsPerson[]
}

// The dev repo's docs first (the docs hook mirrors worktree edits there), then the ticket's worktree.
async function readDraftFile(
  devRepoPath: string | null,
  ticketKey: string,
  files: readonly string[],
): Promise<string | null> {
  if (devRepoPath === null) {
    return null
  }
  const roots = [devRepoPath, worktreePathOf(devRepoPath, ticketKey)]
  for (const root of roots) {
    for (const file of files) {
      try {
        const text = await readFile(join(root, 'docs', ticketKey, file), 'utf8')
        if (text.trim() !== '') {
          return text
        }
      } catch {
        // A missing or unreadable file falls through to the next place.
      }
    }
  }
  return null
}

/** Markdown to HTML, then the same whitelist as a received message: the draft may hold anything. */
export function draftHtml(markdown: string): string {
  // A line break typed in the draft stays one (<br>), and the newlines marked puts between blocks are dropped:
  // HTML ignores them in Teams, but the composer's pre-wrap would show them as blank lines.
  const html = marked
    .parse(markdown, { async: false, breaks: true })
    .replace(/>\s*\n\s*</g, '><')
    // marked ends a code block with a newline, which Teams shows as an empty last line.
    .replace(/\n+<\/code><\/pre>/g, '</code></pre>')
    .trim()
  // A blank line between blocks becomes the empty paragraph Teams itself writes for one; without it they touch.
  const spaced = html.replace(
    /<\/(p|ul|ol|pre|blockquote|table)>(?=<(?:p|ul|ol|pre|blockquote|table)\b)/g,
    '</$1><p>&nbsp;</p>',
  )
  return safeHtml(spaced, false)
}

/** The ticket's post, or with isDbReview its Database Review post (db-review.md, no PRs); both open with the greeting. */
export async function loadPostDraft(
  ticketKey: string,
  sources: DraftSources,
  isDbReview = false,
): Promise<PostDraft> {
  const files = isDbReview ? DB_REVIEW_FILES : DRAFT_FILES
  const draft =
    (await readDraftFile(sources.devRepoPath, ticketKey, files)) ??
    buildPostDraft(
      { key: ticketKey, summary: sources.summary ?? '' },
      isDbReview ? [] : sources.prs,
      sources.repoLabels,
    )
  const lead = resolvePostLead(sources.people, sources.config.postLeadName)
  const greeted = withGreeting(draft, lead, sources.config.postGreeting)
  const { subject, body } = splitSubject(greeted)
  return { subject, body, bodyHtml: draftHtml(body), lead }
}

export function ticketSummary(board: BoardState, key: string): string | null {
  const sections = [board.new, board.inProgress, board.done]
  for (const section of sections) {
    if (Object.hasOwn(section, key)) {
      return section[key]?.summary ?? null
    }
  }
  return Object.hasOwn(board.dismissed, key) ? (board.dismissed[key]?.ticket.summary ?? null) : null
}
