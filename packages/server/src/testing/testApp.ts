import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AzureDevOpsConfig, HrmConfig, JiraConfig } from '@workday/core'
import type { FastifyInstance } from 'fastify'
import { createApp } from '../app.js'
import { loadConfig } from '../config.js'
import type { DevTunnelCli } from '../remote/devTunnelCli.js'
import type { FirewallResult } from '../remote/firewall.js'
import type { VpnSurface } from '../remote/remoteGate.js'
import type { TunnelProcess } from '../remote/tunnelSupervisor.js'
import { createServices, type Services } from '../services.js'
import type { WorktreeOptions } from '../workspace/worktreeService.js'
import { FakeHoursLog, FakePullRequests, FakeSheetLog, FakeTracker } from './fakes.js'
import type { EditorCommand } from '../workspace/openInEditor.js'
import { FakeClaudeAgent } from './fakeAgent.js'
import { FakeScanProcess } from './fakeScan.js'
import { FakeTeams } from './fakeTeams.js'

export const TEST_PORT = 4870
export const LOOPBACK_HEADERS = { host: `127.0.0.1:${String(TEST_PORT)}` }
// The fake Access verifier accepts only this JWT.
export const VALID_ACCESS_JWT = 'valid-access-jwt'
export const ACCESS_EMAIL = 'me@example.com'

export interface TrackerCall {
  readonly jira: JiraConfig
  readonly token: string
}

export interface HoursLogCall {
  readonly hrm: HrmConfig
  readonly apiKey: string
}

export interface PullRequestsCall {
  readonly config: AzureDevOpsConfig
  readonly pat: string
}

export interface PushCall {
  readonly endpoint: string
  readonly payload: string
}

export interface TestApp {
  readonly app: FastifyInstance
  readonly services: Services
  readonly dataDir: string
  readonly tracker: FakeTracker
  readonly trackerCalls: TrackerCall[]
  readonly sheet: FakeSheetLog
  readonly hours: FakeHoursLog
  readonly hoursLogCalls: HoursLogCall[]
  readonly pullRequests: FakePullRequests
  readonly pullRequestsCalls: PullRequestsCall[]
  readonly logTimes: string[]
  readonly schedulerStarts: number[]
  readonly schedulerStops: { count: number }
  readonly prSchedulerStarts: number[]
  readonly prSchedulerStops: { count: number }
  readonly teamsSchedulerStarts: number[]
  readonly pushes: PushCall[]
  readonly agent: FakeClaudeAgent // every Claude session the workspace started
  readonly homeDir: string
  readonly editorCommands: EditorCommand[] // what the fake VS Code spawner was asked to run
  readonly worktrees: WorktreeOptions[] // what Start asked the fake worktree service to create
  readonly scans: FakeScanProcess[] // every process the fake scan spawner handed out
  readonly teamsChat: FakeTeams // what the Teams client answers once a watched channel is configured
}

class QuietProcess implements TunnelProcess {
  onOutput(): void {
    // prints nothing
  }
  onExit(): void {
    // never exits on its own
  }
  onError(): void {
    // always starts
  }
  kill(): void {
    // nothing to stop
  }
}

// The default for tests: the devtunnel binary is not installed, so the real one never runs.
function missingDevTunnelCli(path: string): DevTunnelCli {
  return {
    path,
    run: () => Promise.reject(Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })),
    spawn: () => new QuietProcess(),
  }
}

export function newDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'workday-app-'))
}

// Every tracker the app builds is the same FakeTracker; trackerCalls records what it was built with.
export async function buildTestApp(
  options: {
    dataDir?: string
    clientDist?: string
    vpn?: VpnSurface
    openFirewall?: (command: string) => Promise<FirewallResult>
    devTunnelCli?: (path: string) => DevTunnelCli
  } = {},
): Promise<TestApp> {
  const dataDir = options.dataDir ?? newDataDir()
  const tracker = new FakeTracker()
  const trackerCalls: TrackerCall[] = []
  const schedulerStarts: number[] = []
  const schedulerStops = { count: 0 }
  const prSchedulerStarts: number[] = []
  const prSchedulerStops = { count: 0 }
  const teamsSchedulerStarts: number[] = []
  const sheet = new FakeSheetLog()
  const hours = new FakeHoursLog()
  const hoursLogCalls: HoursLogCall[] = []
  const pullRequests = new FakePullRequests()
  const pullRequestsCalls: PullRequestsCall[] = []
  const logTimes: string[] = []
  const pushes: PushCall[] = []
  const agent = new FakeClaudeAgent()
  const worktrees: WorktreeOptions[] = []
  const editorCommands: EditorCommand[] = []
  const homeDir = mkdtempSync(join(tmpdir(), 'workday-home-'))
  const teamsChat = new FakeTeams()
  const scans: FakeScanProcess[] = []
  const services = createServices({
    dataDir,
    config: loadConfig(dataDir),
    createTracker: (jira, token) => {
      trackerCalls.push({ jira, token })
      return tracker
    },
    createHoursLog: (hrm, apiKey) => {
      hoursLogCalls.push({ hrm, apiKey })
      return hours
    },
    createPullRequests: (config, pat) => {
      pullRequestsCalls.push({ config, pat })
      return pullRequests
    },
    createSheetLog: () => sheet,
    logScheduler: {
      start: (logTime) => {
        logTimes.push(logTime)
      },
      setLogTime: (logTime) => {
        logTimes.push(logTime)
      },
      stop: () => undefined,
    },
    // Recorded only: the PR check runs when a test asks for it.
    prScheduler: {
      start: (minutes) => {
        prSchedulerStarts.push(minutes)
      },
      stop: () => {
        prSchedulerStops.count += 1
      },
    },
    // Recorded only: the Teams check runs when a test asks for it.
    teamsScheduler: {
      start: (minutes) => {
        teamsSchedulerStarts.push(minutes)
      },
      stop: () => undefined,
    },
    scheduler: {
      start: (pollMinutes) => {
        schedulerStarts.push(pollMinutes)
      },
      stop: () => {
        schedulerStops.count += 1
      },
    },
    createAccessVerifier: () => ({
      verify: (token) =>
        Promise.resolve(token === VALID_ACCESS_JWT ? { email: ACCESS_EMAIL } : null),
    }),
    // Never reaches a real push service or cloudflared.
    sendPush: (subscription, payload) => {
      pushes.push({ endpoint: subscription.endpoint, payload })
      return Promise.resolve({ statusCode: 201 })
    },
    // A dev tunnel host stays quiet; a test must never start cloudflared.
    spawnTunnel: (_path, args) => {
      if (args[0] !== 'host') {
        throw new Error('A test must not start cloudflared')
      }
      return new QuietProcess()
    },
    devTunnelCli: options.devTunnelCli ?? missingDevTunnelCli,
    agent,
    spawnScan: () => {
      const scan = new FakeScanProcess()
      scans.push(scan)
      return scan
    },
    spawnEditor: (command) => {
      editorCommands.push(command)
      return Promise.resolve()
    },
    homeDir,
    teams: teamsChat,
    tmpDir: homeDir,
    createWorktree: (worktree) => {
      worktrees.push(worktree)
      mkdirSync(worktree.worktreePath, { recursive: true })
      return Promise.resolve('created')
    },
    logError: () => undefined,
  })
  services.settings.start()
  const app = await createApp({
    port: TEST_PORT,
    dev: false,
    dataDir,
    version: '9.9.9',
    clientDist: options.clientDist,
    vpn: options.vpn,
    openFirewall: options.openFirewall,
    ...services,
  })
  await app.ready()
  return {
    app,
    services,
    dataDir,
    tracker,
    trackerCalls,
    sheet,
    hours,
    hoursLogCalls,
    pullRequests,
    pullRequestsCalls,
    logTimes,
    schedulerStarts,
    schedulerStops,
    prSchedulerStarts,
    prSchedulerStops,
    teamsSchedulerStarts,
    pushes,
    agent,
    homeDir,
    worktrees,
    editorCommands,
    scans,
    teamsChat,
  }
}
