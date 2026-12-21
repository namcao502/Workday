import type { PrTracking } from './prTracking.js'

// An open PR whose source branch may fall behind its target as the target moves on.
export interface BehindTarget {
  readonly trackingKey: string // "<ticket>|<label>|<pullRequestId>"
  readonly ticketKey: string
  readonly label: string // "main", "dev", "<x>"
  readonly repository: string
  readonly url: string
  readonly source: string // the branch the PR merges from
  readonly target: string // the branch it merges into
}

// The label names the source branch: "main" is <KEY>, any other label is <KEY>-<label>.
function sourceBranch(ticketKey: string, label: string): string {
  return label === 'main' ? ticketKey : `${ticketKey}-${label}`
}

export function behindTargets(tracking: PrTracking): readonly BehindTarget[] {
  return Object.entries(tracking).flatMap(([trackingKey, pr]) => {
    const [ticketKey, label] = trackingKey.split('|')
    if (
      pr.status !== 'active' ||
      pr.targetBranch === null ||
      ticketKey === undefined ||
      label === undefined
    ) {
      return []
    }
    return [
      {
        trackingKey,
        ticketKey,
        label,
        repository: pr.repository,
        url: pr.url,
        source: sourceBranch(ticketKey, label),
        target: pr.targetBranch,
      },
    ]
  })
}

// The PRs that were level (or not seen) and are now behind: a PR that stays behind is told once.
export function newlyBehind(
  previous: Readonly<Record<string, number>>,
  current: Readonly<Record<string, number>>,
): readonly string[] {
  return Object.entries(current)
    .filter(([key, behind]) => behind > 0 && (previous[key] ?? 0) === 0)
    .map(([key]) => key)
}
