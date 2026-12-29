import {
  repoLabel,
  targetSuffix,
  type BehindTarget,
  type DevDeploy,
  type PrChange,
  type PrReviewRequest,
} from '@workmate/core'
import type { NoticeInput } from '../notices/noticeService.js'

const BOARD_PLACE = 'board'

export function commentsPlace(key: string): string {
  return `pr-comments:${key}`
}

// One notice per state an open PR just entered; e.g. "FE Portal dev" or "BE main -> MDP-7531".
export function changeNotices(
  key: string,
  change: PrChange,
  repoLabels: Readonly<Record<string, string>>,
): readonly NoticeInput[] {
  const { pr } = change
  const branch = `${repoLabel(pr.repository, repoLabels)} ${pr.branch}${targetSuffix(pr.targetBranch)}`
  const onBoard = { kind: 'board', key } as const
  const atUrl = { kind: 'url', url: pr.url } as const
  const notices: NoticeInput[] = []
  if (change.merged) {
    notices.push({
      topic: 'pr',
      tone: 'success',
      event: { type: 'prMerged', key, branch },
      target: onBoard,
      place: BOARD_PLACE,
    })
  }
  if (change.newComments !== 0) {
    notices.push({
      topic: 'pr',
      tone: 'info',
      event: { type: 'prComments', key, branch, count: change.newComments },
      target: atUrl,
      place: commentsPlace(key),
    })
  }
  if (change.buildFailed) {
    notices.push({
      topic: 'pr',
      tone: 'error',
      event: { type: 'prBuildFailed', key, branch },
      target: atUrl,
      place: BOARD_PLACE,
    })
  }
  if (change.conflicted) {
    notices.push({
      topic: 'pr',
      tone: 'error',
      event: { type: 'prConflicted', key, branch },
      target: onBoard,
      place: BOARD_PLACE,
    })
  }
  if (change.newVote !== null) {
    notices.push({
      topic: 'pr',
      tone: change.newVote === 'approved' ? 'success' : 'error',
      event: { type: 'prVote', key, branch, vote: change.newVote },
      target: atUrl,
      place: BOARD_PLACE,
    })
  }
  return notices
}

export function devMergedNotice(key: string): NoticeInput {
  return {
    topic: 'jira',
    tone: 'info',
    event: { type: 'devMerged', key },
    target: { kind: 'board', key },
    place: BOARD_PLACE,
  }
}

export function reviewNotice(request: PrReviewRequest): NoticeInput {
  return {
    topic: 'pr',
    tone: 'info',
    event: { type: 'prReviewRequested', author: request.authorName, title: request.title },
    target: { kind: 'url', url: request.url },
    place: BOARD_PLACE,
  }
}

// moved: the walk already reached Ready to Test, so the notice says so instead of asking.
export function deployNotice(key: string, deploy: DevDeploy, moved: boolean): NoticeInput {
  if (deploy.state === 'deployed') {
    return {
      topic: 'jira',
      tone: 'success',
      event: { type: 'deployed', key, moved },
      target: { kind: 'board', key },
      place: BOARD_PLACE,
    }
  }
  const build = deploy.failedBuild
  return {
    topic: 'jira',
    tone: 'error',
    event: { type: 'deployFailed', key, pipeline: build?.pipelineName ?? '?' },
    target: build === null ? null : { kind: 'url', url: build.url },
    place: BOARD_PLACE,
  }
}

// One notice per ticket for its PRs that just fell behind, e.g. "BE main (3 commits), BE dev (12 commits)";
// it opens the first of them.
export function behindNotices(
  keys: readonly string[],
  targets: readonly BehindTarget[],
  counts: Readonly<Record<string, number>>,
  repoLabels: Readonly<Record<string, string>>,
): readonly NoticeInput[] {
  const fallen = new Set(keys)
  const byTicket = new Map<string, BehindTarget[]>()
  for (const target of targets) {
    if (fallen.has(target.trackingKey)) {
      byTicket.set(target.ticketKey, [...(byTicket.get(target.ticketKey) ?? []), target])
    }
  }
  return [...byTicket].map(([key, prs]) => ({
    topic: 'pr',
    tone: 'info',
    event: {
      type: 'prBehind',
      key,
      prs: prs.map((target) => ({
        branch: `${repoLabel(target.repository, repoLabels)} ${target.label}${targetSuffix(target.target)}`,
        behind: counts[target.trackingKey] ?? 0,
      })),
    },
    target: { kind: 'url', url: prs[0]?.url ?? '' },
    place: `pr-behind:${key}`,
  }))
}
