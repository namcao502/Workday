import type { DeployBuild } from '../devDeploys.js'
import type { PrLookup, PrReviewRequest } from '../prTracking.js'

export type PullRequestsValidation =
  | { readonly ok: true; readonly displayName: string }
  | { readonly ok: false; readonly reason: 'rejected' | 'unreachable' }

export interface PullRequests {
  validate(): Promise<PullRequestsValidation>
  // Throws NetworkFailure when there is no response at all.
  ticketPrs(ticketKey: string): Promise<PrLookup>
  // Review requests come back with seen: false.
  reviewRequests(): Promise<readonly PrReviewRequest[]>
  devDeployBuilds(since: string): Promise<readonly DeployBuild[]>
  // How many commits of target the branch lacks (0 = up to date); throws when it cannot tell.
  branchBehind(repository: string, branch: string, target: string): Promise<number>
}

export class NetworkFailure extends Error {}
