import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AUTOPILOT_CONFIG, DEFAULT_HOLIDAYS } from '@workday/core'
import {
  parseAutopilot,
  parseHolidays,
  parseNoticeRouting,
  DEFAULT_WORKSPACE,
  loadConfig,
  loadGraphTokenOverride,
  loadAdoPat,
  loadHrmKey,
  loadSecrets,
  NO_SECRETS,
  parseDevTunnel,
  parseVpn,
  parseWorkspace,
  readFileSecrets,
  saveConfig,
  saveSecrets,
} from './config.js'

let directory = ''

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'workday-config-'))
  vi.stubEnv('WORKDAY_MASTER_KEY', '')
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

function writeConfig(value: unknown): void {
  writeFileSync(join(directory, 'config.json'), JSON.stringify(value))
}

describe('loadConfig', () => {
  it('returns the defaults when there is no file', () => {
    expect(loadConfig(directory)).toEqual({
      host: '127.0.0.1',
      port: 4870,
      timeZone: 'Asia/Ho_Chi_Minh',
      pollMinutes: 5,
      theme: 'dark',
      season: 'auto',
      seasonEffects: 'auto',
      seasonCursor: true,
      language: 'en',
      jira: null,
      vpn: null,
      devTunnel: null,
      workspace: DEFAULT_WORKSPACE,
      azureDevOps: null,
      teams: { watchedChannels: [], postLeadName: null, postGreeting: null, dbReviewChannel: null },
      notices: {},
      noticeRouting: { phoneOnlyWhenAway: true, idleMinutes: 5, fallbackMinutes: 5 },
      holidays: DEFAULT_HOLIDAYS,
      knowledgeScan: null,
      autopilot: DEFAULT_AUTOPILOT_CONFIG,
      timesheet: { logTime: '18:00', hrm: null, tsc: null },
    })
  })

  it('reads the workspace block; a missing or wrong-typed field takes its default', () => {
    writeConfig({
      workspace: {
        devRepoPath: 'C:\\repo',
        startPrompt: 5,
        localOnlyPaths: ['a', 2],
        chatView: true,
      },
    })
    expect(loadConfig(directory).workspace).toEqual({
      ...DEFAULT_WORKSPACE,
      devRepoPath: 'C:\\repo',
      localOnlyPaths: ['a'],
    })
    writeConfig({ workspace: 'junk' })
    expect(loadConfig(directory).workspace).toEqual(DEFAULT_WORKSPACE)
  })

  it('a config file with chatView loads with the workspace defaults', () => {
    writeConfig({ workspace: { devRepoPath: 'C:\repo', chatView: true } })
    expect(loadConfig(directory).workspace).toEqual({
      ...DEFAULT_WORKSPACE,
      devRepoPath: 'C:\repo',
    })
  })

  it('takes the default of a field that is missing or of the wrong type', () => {
    writeConfig({ port: 'abc', theme: 'light', language: 'fr' })
    const config = loadConfig(directory)
    expect(config.port).toBe(4870)
    expect(config.theme).toBe('light')
    expect(config.season).toBe('auto')
    expect(config.language).toBe('en')
  })

  it('resets a poll interval outside 1..60 to 5', () => {
    writeConfig({ pollMinutes: 0 })
    expect(loadConfig(directory).pollMinutes).toBe(5)
    writeConfig({ pollMinutes: 61 })
    expect(loadConfig(directory).pollMinutes).toBe(5)
    writeConfig({ pollMinutes: 10 })
    expect(loadConfig(directory).pollMinutes).toBe(10)
  })

  it('a config without a Jira base URL loads as not connected', () => {
    writeConfig({ jira: { email: 'a@b.c', projectKey: 'MDP' } })
    expect(loadConfig(directory).jira).toBeNull()
  })

  it('a config with a Jira URL but no project key loads as not connected', () => {
    writeConfig({ jira: { baseUrl: 'https://x.atlassian.net', email: 'a@b.c' } })
    expect(loadConfig(directory).jira).toBeNull()
  })

  it('statusFlow defaults to empty lists and the Jira defaults apply', () => {
    writeConfig({ jira: { baseUrl: 'https://x.atlassian.net', email: 'a@b.c', projectKey: 'MDP' } })
    expect(loadConfig(directory).jira).toEqual({
      baseUrl: 'https://x.atlassian.net',
      email: 'a@b.c',
      projectKey: 'MDP',
      assignedJql: 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC',
      maxResults: 50,
      etaFieldId: null,
      mineJql: 'assignee = currentUser() OR assignee WAS currentUser()',
      devPriorityFieldId: null,
      statusFlow: {
        preWorkStatuses: [],
        reworkStatuses: [],
        readyToTestPath: [],
        developerStatuses: [],
      },
      suggestions: null,
    })
  })

  it('round-trips through saveConfig', async () => {
    const config = { ...loadConfig(directory), theme: 'light' as const, pollMinutes: 12 }
    await saveConfig(directory, config)
    expect(loadConfig(directory)).toEqual(config)
  })
})

describe('secrets', () => {
  it('has no token by default', () => {
    vi.stubEnv('WORKDAY_JIRA_API_TOKEN', '')
    vi.stubEnv('WORKDAY_HRM_API_KEY', '')
    vi.stubEnv('WORKDAY_ADO_PAT', '')
    expect(loadSecrets(directory)).toEqual({
      jiraApiToken: null,
      hrmApiKey: null,
      vapidPrivateKey: null,
      adoPat: null,
    })
  })

  it('reads the token saved in secrets.json', async () => {
    vi.stubEnv('WORKDAY_JIRA_API_TOKEN', '')
    await saveSecrets(directory, { ...NO_SECRETS, jiraApiToken: 'from-file' })
    expect(loadSecrets(directory).jiraApiToken).toBe('from-file')
  })

  it('the token from the environment wins over secrets.json', () => {
    writeFileSync(join(directory, 'secrets.json'), JSON.stringify({ jiraApiToken: 'from-file' }))
    vi.stubEnv('WORKDAY_JIRA_API_TOKEN', 'from-env')
    expect(loadSecrets(directory).jiraApiToken).toBe('from-env')
  })

  it.skipIf(process.platform === 'win32')('writes secrets.json with mode 600', async () => {
    await saveSecrets(directory, { ...NO_SECRETS, jiraApiToken: 't' })
    expect(statSync(join(directory, 'secrets.json')).mode % 0o1000).toBe(0o600)
  })

  it('saveSecrets never writes a plain value', async () => {
    await saveSecrets(directory, { ...NO_SECRETS, jiraApiToken: 'visible', adoPat: 'pat' })
    const text = readFileSync(join(directory, 'secrets.json'), 'utf8')
    expect(text).not.toContain('visible')
    expect(text).toContain('enc:v1:')
    expect(readFileSecrets(directory).jiraApiToken).toBe('visible')
    expect(readFileSecrets(directory).adoPat).toBe('pat')
  })

  it('a plain-text secrets.json is rewritten sealed on load', () => {
    writeFileSync(join(directory, 'secrets.json'), JSON.stringify({ hrmApiKey: 'plain-key' }))
    expect(readFileSecrets(directory).hrmApiKey).toBe('plain-key')
    const text = readFileSync(join(directory, 'secrets.json'), 'utf8')
    expect(text).not.toContain('plain-key')
    expect(text).toContain('enc:v1:')
    expect(readFileSecrets(directory).hrmApiKey).toBe('plain-key')
  })

  it('a value sealed with a lost key loads as null without throwing', async () => {
    await saveSecrets(directory, { ...NO_SECRETS, hrmApiKey: 'gone' })
    rmSync(join(directory, 'master.key'))
    expect(readFileSecrets(directory).hrmApiKey).toBeNull()
  })
})

describe('a config from before Cloudflare was dropped', () => {
  it('loads without its remote block and saves without it', async () => {
    const remote = { enabled: true, publicHost: 'workday.example.com', accessAud: 'aud123' }
    writeConfig({ remote, port: 4999 })
    const loaded = loadConfig(directory)
    expect(loaded.port).toBe(4999)
    expect(loaded).not.toHaveProperty('remote')
    await saveConfig(directory, loaded)
    expect(readFileSync(join(directory, 'config.json'), 'utf8')).not.toContain('publicHost')
  })

  it('a secrets.json still holding a tunnel token loads its other secrets', () => {
    writeFileSync(
      join(directory, 'secrets.json'),
      JSON.stringify({ tunnelToken: 'old', hrmApiKey: 'key' }),
    )
    expect(readFileSecrets(directory)).toEqual({ ...NO_SECRETS, hrmApiKey: 'key' })
  })
})

describe('vpn config', () => {
  const VPN = { enabled: true, address: '10.20.30.40', allowedRanges: ['10.20.0.0/16'] }

  it('parseVpn reads the shape with default ports and drops invalid ranges', () => {
    const raw = {
      ...VPN,
      allowedRanges: ['10.20.0.0/16', 'nope', '10.20.0.0/16', 'fd00::/8', '10.0.0.0/8'],
    }
    expect(parseVpn(raw, 4870)).toEqual({
      enabled: true,
      address: '10.20.30.40',
      httpsPort: 8443,
      setupPort: 8444,
      allowedRanges: ['10.20.0.0/16', '10.0.0.0/8'],
    })
    expect(parseVpn({ ...VPN, httpsPort: 9000, setupPort: 9001 }, 4870)).toMatchObject({
      httpsPort: 9000,
      setupPort: 9001,
    })
  })

  it('parseVpn returns null for a bad address or a port equal to the other or to the app port', () => {
    expect(parseVpn({ ...VPN, address: '10.20.30' }, 4870)).toBeNull()
    expect(parseVpn({ allowedRanges: ['10.0.0.0/8'] }, 4870)).toBeNull()
    expect(parseVpn({ ...VPN, httpsPort: 9000, setupPort: 9000 }, 4870)).toBeNull()
    expect(parseVpn({ ...VPN, httpsPort: 4870 }, 4870)).toBeNull()
    expect(parseVpn({ ...VPN, setupPort: 4870 }, 4870)).toBeNull()
    expect(parseVpn({ ...VPN, httpsPort: 70000 }, 4870)).toBeNull()
    expect(parseVpn(null, 4870)).toBeNull()
  })

  it('vpn stays disabled without an allowed range', () => {
    expect(parseVpn({ ...VPN, enabled: true, allowedRanges: ['junk'] }, 4870)?.enabled).toBe(false)
    writeConfig({ vpn: { ...VPN, enabled: true, allowedRanges: [] } })
    expect(loadConfig(directory).vpn?.enabled).toBe(false)
  })

  it('a saved vpn config reads back unchanged', async () => {
    writeConfig({ vpn: VPN })
    const loaded = loadConfig(directory)
    await saveConfig(directory, loaded)
    expect(loadConfig(directory).vpn).toEqual(loaded.vpn)
  })
})

describe('parseDevTunnel', () => {
  const DEV_TUNNEL = {
    enabled: true,
    tunnelId: 'abc123x.asse',
    publicHost: 'ABC123X-4870.asse.devtunnels.ms',
    cliPath: 'C:/tools/devtunnel.exe',
  }

  it('reads the shape and lowercases the host', () => {
    expect(parseDevTunnel(DEV_TUNNEL)).toEqual({
      ...DEV_TUNNEL,
      publicHost: 'abc123x-4870.asse.devtunnels.ms',
    })
    expect(parseDevTunnel({ ...DEV_TUNNEL, enabled: undefined, cliPath: 3 })).toMatchObject({
      enabled: false,
      cliPath: null,
    })
  })

  it('drops a host outside .devtunnels.ms or with a scheme, path or port', () => {
    for (const publicHost of [
      'workday.example.com',
      'https://abc-4870.asse.devtunnels.ms',
      'abc-4870.asse.devtunnels.ms/x',
      'abc-4870.asse.devtunnels.ms:443',
      'devtunnels.ms.evil.com',
    ]) {
      expect(parseDevTunnel({ ...DEV_TUNNEL, publicHost })).toBeNull()
    }
  })

  it('drops a config missing a field', () => {
    expect(parseDevTunnel({ ...DEV_TUNNEL, tunnelId: undefined })).toBeNull()
    expect(parseDevTunnel({ ...DEV_TUNNEL, publicHost: undefined })).toBeNull()
    expect(parseDevTunnel(null)).toBeNull()
  })
})

const HRM = {
  mcpUrl: 'https://hrm.example/mcp',
  projectId: 'P1',
  webUrl: 'https://hrm.example',
}
const TSC = {
  shareUrl: 'https://share.example/x',
  worksheetPattern: 'Daily Reports - {year}',
  columns: 'M, J',
  tokenPages: ['https://tsc.example/a'],
}

describe('timesheet config', () => {
  it('a timesheet config without columns loads with tsc null', () => {
    writeConfig({ timesheet: { hrm: HRM, tsc: { ...TSC, columns: '' } } })
    const { timesheet } = loadConfig(directory)
    expect(timesheet.tsc).toBeNull()
    expect(timesheet.hrm).toEqual(HRM)
  })

  it('tsc is null without a share URL, worksheet pattern or token pages', () => {
    for (const missing of ['shareUrl', 'worksheetPattern', 'tokenPages']) {
      writeConfig({ timesheet: { tsc: { ...TSC, [missing]: undefined } } })
      expect(loadConfig(directory).timesheet.tsc).toBeNull()
    }
    writeConfig({ timesheet: { tsc: { ...TSC, tokenPages: [] } } })
    expect(loadConfig(directory).timesheet.tsc).toBeNull()
  })

  it('hrm without a website stays connected', () => {
    writeConfig({ timesheet: { hrm: { ...HRM, webUrl: undefined } } })
    expect(loadConfig(directory).timesheet.hrm).toEqual({ ...HRM, webUrl: null })
  })

  it('hrm is null without an MCP URL or project id', () => {
    writeConfig({ timesheet: { hrm: { mcpUrl: HRM.mcpUrl } } })
    expect(loadConfig(directory).timesheet.hrm).toBeNull()
    writeConfig({ timesheet: { hrm: { projectId: 'P1' } } })
    expect(loadConfig(directory).timesheet.hrm).toBeNull()
  })

  it('parses tsc columns from a string or an array, with neutral defaults', () => {
    writeConfig({ timesheet: { tsc: TSC } })
    expect(loadConfig(directory).timesheet.tsc).toEqual({
      shareUrl: TSC.shareUrl,
      worksheetPattern: TSC.worksheetPattern,
      columns: ['M', 'J'],
      headerRows: 2,
      offMarker: 'OFF',
      offFillColor: '#FFFF00',
      tokenPages: TSC.tokenPages,
      driveId: null,
      itemId: null,
    })
    writeConfig({ timesheet: { tsc: { ...TSC, columns: ['m', 'j'], headerRows: 0 } } })
    const tsc = loadConfig(directory).timesheet.tsc
    expect(tsc?.columns).toEqual(['M', 'J'])
    expect(tsc?.headerRows).toBe(0)
  })

  it('headerRows that is not a whole number >= 0 falls back to 2', () => {
    writeConfig({ timesheet: { tsc: { ...TSC, headerRows: -1 } } })
    expect(loadConfig(directory).timesheet.tsc?.headerRows).toBe(2)
    writeConfig({ timesheet: { tsc: { ...TSC, headerRows: 1.5 } } })
    expect(loadConfig(directory).timesheet.tsc?.headerRows).toBe(2)
  })

  it('logTime 25:00 falls back to 18:00', () => {
    writeConfig({ timesheet: { logTime: '25:00' } })
    expect(loadConfig(directory).timesheet.logTime).toBe('18:00')
    writeConfig({ timesheet: { logTime: '17:30' } })
    expect(loadConfig(directory).timesheet.logTime).toBe('17:30')
  })

  it('reads mineJql from the Jira config', () => {
    writeConfig({
      jira: {
        baseUrl: 'https://x',
        email: 'a@b.c',
        projectKey: 'MDP',
        mineJql: 'cf[1] = currentUser()',
      },
    })
    expect(loadConfig(directory).jira?.mineJql).toBe('cf[1] = currentUser()')
  })
})

describe('HRM key', () => {
  it('the HRM key from the environment wins over secrets.json', () => {
    writeFileSync(join(directory, 'secrets.json'), JSON.stringify({ hrmApiKey: 'from-file' }))
    vi.stubEnv('WORKDAY_HRM_API_KEY', '')
    expect(loadHrmKey(directory)).toEqual({ key: 'from-file', source: 'file' })
    vi.stubEnv('WORKDAY_HRM_API_KEY', 'from-env')
    expect(loadHrmKey(directory)).toEqual({ key: 'from-env', source: 'env' })
  })

  it('has no key by default', () => {
    vi.stubEnv('WORKDAY_HRM_API_KEY', '')
    expect(loadHrmKey(directory)).toEqual({ key: null, source: null })
  })
})

describe('Graph token override', () => {
  it('comes only from WORKDAY_MS_GRAPH_TOKEN', () => {
    vi.stubEnv('WORKDAY_MS_GRAPH_TOKEN', '')
    expect(loadGraphTokenOverride()).toBeNull()
    vi.stubEnv('WORKDAY_MS_GRAPH_TOKEN', 'graph')
    expect(loadGraphTokenOverride()).toBe('graph')
  })
})

describe('Azure DevOps PAT', () => {
  it('loadAdoPat prefers WORKDAY_ADO_PAT', () => {
    writeFileSync(join(directory, 'secrets.json'), JSON.stringify({ adoPat: 'from-file' }))
    vi.stubEnv('WORKDAY_ADO_PAT', '')
    expect(loadAdoPat(directory)).toEqual({ pat: 'from-file', source: 'file' })
    vi.stubEnv('WORKDAY_ADO_PAT', 'from-env')
    expect(loadAdoPat(directory)).toEqual({ pat: 'from-env', source: 'env' })
  })
})

describe('azureDevOps, suggestions and notices config', () => {
  it('config drops azureDevOps without organization or project', () => {
    writeConfig({ azureDevOps: { organization: 'acme' } })
    expect(loadConfig(directory).azureDevOps).toBeNull()
    writeConfig({ azureDevOps: { project: 'Shop' } })
    expect(loadConfig(directory).azureDevOps).toBeNull()
  })

  it('keeps the file order of repoLabels and defaults the pipeline folder to null', () => {
    writeConfig({
      azureDevOps: {
        organization: 'acme',
        project: 'Shop',
        repoLabels: { Zeta: 'Z', Alpha: 'A', Bad: 3 },
      },
    })
    const ado = loadConfig(directory).azureDevOps
    expect(ado?.devPipelineFolder).toBeNull()
    expect(Object.entries(ado?.repoLabels ?? {})).toEqual([
      ['Zeta', 'Z'],
      ['Alpha', 'A'],
    ])
  })

  it('suggestions need all four values; selectedStatus is optional', () => {
    const jira = { baseUrl: 'https://j', email: 'e', projectKey: 'P' }
    const suggestions = { epicJql: 'a', epicTitlePrefix: 'P - ', candidatesJql: 'c', mineJql: 'm' }
    writeConfig({ jira: { ...jira, suggestions } })
    expect(loadConfig(directory).jira?.suggestions).toEqual({
      ...suggestions,
      selectedStatus: null,
    })
    writeConfig({ jira: { ...jira, suggestions: { ...suggestions, mineJql: '' } } })
    expect(loadConfig(directory).jira?.suggestions).toBeNull()
  })

  it('notices keep boolean channels of known topics and drop the rest', () => {
    writeConfig({
      notices: { pr: { toast: false, phone: 'yes', fax: true }, weird: { toast: true }, jira: 5 },
    })
    expect(loadConfig(directory).notices).toEqual({ pr: { toast: false } })
  })

  it('a teams notice pref survives parsing', () => {
    writeConfig({ notices: { teams: { desktop: false }, teamsMention: { phone: false } } })
    expect(loadConfig(directory).notices).toEqual({
      teams: { desktop: false },
      teamsMention: { phone: false },
    })
  })
})

describe('teams config', () => {
  it('config drops a watched channel line without ">"', () => {
    writeConfig({
      teams: {
        watchedChannels: ['Team A > General', 'no separator', 7],
        postLeadName: 'Lead',
        postGreeting: '',
        dbReviewChannel: { teamName: ' MDP ', channelName: 'Database Review' },
      },
    })
    expect(loadConfig(directory).teams).toEqual({
      watchedChannels: ['Team A > General'],
      postLeadName: 'Lead',
      postGreeting: null,
      dbReviewChannel: { teamName: 'MDP', channelName: 'Database Review' },
    })
  })

  it('config reads a dbReviewChannel missing a name as null', () => {
    writeConfig({ teams: { dbReviewChannel: { teamName: 'MDP', channelName: ' ' } } })
    expect(loadConfig(directory).teams.dbReviewChannel).toBeNull()
  })

  it('config turns Teams off when the block is missing', () => {
    writeConfig({})
    expect(loadConfig(directory).teams.watchedChannels).toEqual([])
  })
})

describe('workspace auto start', () => {
  it('is on by default and for a config written before it existed', () => {
    expect(DEFAULT_WORKSPACE.autoStartTickets).toBe(true)
    expect(parseWorkspace({ devRepoPath: 'C:/Dev' }).autoStartTickets).toBe(true)
    expect(parseWorkspace({ autoStartTickets: 'no' }).autoStartTickets).toBe(true)
  })

  it('is off only when the file says false', () => {
    expect(parseWorkspace({ autoStartTickets: false }).autoStartTickets).toBe(false)
  })
})

describe('workspace auto cleanup', () => {
  it('removes a Done ticket worktree after 3 days by default, also for an older config', () => {
    expect(DEFAULT_WORKSPACE.autoCleanupDays).toBe(3)
    expect(parseWorkspace({ devRepoPath: 'C:/Dev' }).autoCleanupDays).toBe(3)
  })

  it('takes a whole number of days, null for off, and the default for anything else', () => {
    expect(parseWorkspace({ autoCleanupDays: 7 }).autoCleanupDays).toBe(7)
    expect(parseWorkspace({ autoCleanupDays: null }).autoCleanupDays).toBeNull()
    expect(parseWorkspace({ autoCleanupDays: 0 }).autoCleanupDays).toBe(3)
    expect(parseWorkspace({ autoCleanupDays: 2.5 }).autoCleanupDays).toBe(3)
    expect(parseWorkspace({ autoCleanupDays: '3' }).autoCleanupDays).toBe(3)
  })
})

describe('parseNoticeRouting', () => {
  it('takes the defaults for a missing value', () => {
    expect(parseNoticeRouting(undefined)).toEqual({
      phoneOnlyWhenAway: true,
      idleMinutes: 5,
      fallbackMinutes: 5,
    })
  })

  it('keeps valid fields and replaces only the bad ones', () => {
    expect(
      parseNoticeRouting({ phoneOnlyWhenAway: false, idleMinutes: 0, fallbackMinutes: 0 }),
    ).toEqual({ phoneOnlyWhenAway: false, idleMinutes: 5, fallbackMinutes: 0 })
    expect(parseNoticeRouting({ idleMinutes: 10, fallbackMinutes: 61 })).toEqual({
      phoneOnlyWhenAway: true,
      idleMinutes: 10,
      fallbackMinutes: 5,
    })
  })
})

describe('parseHolidays', () => {
  it('takes the defaults when missing, keeps an empty list, and reads both saved formats', () => {
    expect(parseHolidays(undefined)).toBe(DEFAULT_HOLIDAYS)
    expect(parseHolidays([])).toEqual([])
    expect(
      parseHolidays([
        '04-30',
        { date: '2027-02-08', name: 'Tet' },
        { date: 'nope' },
        5,
        { name: 'x' },
      ]),
    ).toEqual([
      { date: '04-30', name: null },
      { date: '2027-02-08', name: 'Tet' },
    ])
  })

  it('keeps a day marked tentative, to be confirmed once the official calendar is out', () => {
    expect(
      parseHolidays([
        { date: '2028-01-25', name: 'Tet', tentative: true },
        { date: '2028-04-04', name: 'Hung Kings', tentative: false },
        { date: '2028-09-01', name: 'National', tentative: 'yes' },
      ]),
    ).toEqual([
      { date: '2028-01-25', name: 'Tet', tentative: true },
      { date: '2028-04-04', name: 'Hung Kings' },
      { date: '2028-09-01', name: 'National' },
    ])
  })
})

describe('parseAutopilot', () => {
  it('keeps valid fields and falls back to the default for the rest', () => {
    expect(
      parseAutopilot({
        paused: true,
        modes: { refreshBehind: 'ask', refreshConflict: 'merge' },
        maxAutoPerHour: 5,
      }),
    ).toEqual({
      enabled: true,
      paused: true,
      modes: { ...DEFAULT_AUTOPILOT_CONFIG.modes, refreshBehind: 'ask' },
      maxAutoPerHour: 5,
      minBehind: 20,
      workHoursOnly: true,
    })
    expect(parseAutopilot({ maxAutoPerHour: 0 })).toEqual(DEFAULT_AUTOPILOT_CONFIG)
    expect(parseAutopilot('x')).toEqual(DEFAULT_AUTOPILOT_CONFIG)
    expect(parseAutopilot({ enabled: false }).enabled).toBe(false)
  })
})
