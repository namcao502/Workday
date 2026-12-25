import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_HOLIDAYS,
  DEFAULT_AUTOPILOT_CONFIG,
  DEFAULT_NOTICE_ROUTING,
  normalizeHolidays,
  parseColumns,
  ROUTING_MINUTES_MAX,
  parseSeasonEffects,
  parseSeasonSetting,
  isIpv4Cidr,
  parseIpv4,
  parseTime,
  SCAN_DAYS,
  SCAN_LIMIT_HOURS,
  type KnowledgeScanConfig,
  type AutopilotAction,
  type AutopilotConfig,
  type AutopilotMode,
  type AzureDevOpsConfig,
  type DbReviewChannel,
  type Holiday,
  type HrmConfig,
  type JiraConfig,
  type JiraTokenSource,
  type NoticeChannels,
  type NoticePrefs,
  type NoticeRouting,
  type NoticeTopic,
  type DevTunnelConfig,
  type StatusFlow,
  type SuggestionsConfig,
  type TeamsConfig,
  type TimesheetConfig,
  type TscConfig,
  type VpnConfig,
  type WorkdayConfig,
  type WorkspaceConfig,
} from '@workday/core'
import { isRecord, readJson, writeJsonAtomic } from './jsonFile.js'
import {
  findMasterKey,
  loadMasterKey,
  openSecret,
  sealSecret,
  SEALED_PREFIX,
} from './security/secretBox.js'

export interface Secrets {
  readonly jiraApiToken: string | null
  readonly hrmApiKey: string | null
  readonly vapidPrivateKey: string | null
  readonly adoPat: string | null
}

type SecretName = keyof Secrets

export const NO_SECRETS: Secrets = {
  jiraApiToken: null,
  hrmApiKey: null,
  vapidPrivateKey: null,
  adoPat: null,
}

export interface JiraToken {
  readonly token: string | null
  readonly source: JiraTokenSource
}

export interface AdoPat {
  readonly pat: string | null
  readonly source: 'env' | 'file' | null
}

const CONFIG_FILE = 'config.json'
const SECRETS_FILE = 'secrets.json'
export interface HrmKey {
  readonly key: string | null
  readonly source: 'env' | 'file' | null
}

export const TOKEN_ENVIRONMENT_VARIABLE = 'WORKDAY_JIRA_API_TOKEN'
export const HRM_KEY_ENVIRONMENT_VARIABLE = 'WORKDAY_HRM_API_KEY'
export const ADO_PAT_ENVIRONMENT_VARIABLE = 'WORKDAY_ADO_PAT'
const GRAPH_TOKEN_ENVIRONMENT_VARIABLE = 'WORKDAY_MS_GRAPH_TOKEN'
const DEFAULT_POLL_MINUTES = 5
const MIN_POLL_MINUTES = 1
const MAX_POLL_MINUTES = 60
const OWNER_ONLY_MODE = 0o600

const DEFAULT_JIRA_JQL = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'
const DEFAULT_MINE_JQL = 'assignee = currentUser() OR assignee WAS currentUser()'
const DEFAULT_MAX_RESULTS = 50
const DEFAULT_LOG_TIME = '18:00'
const LOG_TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const DEFAULT_HEADER_ROWS = 2
export const DEFAULT_OFF_MARKER = 'OFF'
const DEFAULT_OFF_FILL_COLOR = '#FFFF00'

function textOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function wholeNumberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback
}

function stringList(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((item): item is string => typeof item === 'string')
}

function parseStatusFlow(raw: unknown): StatusFlow {
  const source = isRecord(raw) ? raw : {}
  return {
    preWorkStatuses: stringList(source['preWorkStatuses']),
    reworkStatuses: stringList(source['reworkStatuses']),
    readyToTestPath: stringList(source['readyToTestPath']),
    developerStatuses: stringList(source['developerStatuses']),
  }
}

// Not connected (null) until the three required values are all present.
export function parseJira(raw: unknown): JiraConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const baseUrl = textOrNull(raw['baseUrl'])
  const email = textOrNull(raw['email'])
  const projectKey = textOrNull(raw['projectKey'])
  if (baseUrl === null || email === null || projectKey === null) {
    return null
  }
  return {
    baseUrl,
    email,
    projectKey,
    assignedJql: textOr(raw['assignedJql'], DEFAULT_JIRA_JQL),
    mineJql: textOr(raw['mineJql'], DEFAULT_MINE_JQL),
    maxResults: wholeNumberOr(raw['maxResults'], DEFAULT_MAX_RESULTS),
    etaFieldId: textOrNull(raw['etaFieldId']),
    devPriorityFieldId: textOrNull(raw['devPriorityFieldId']),
    statusFlow: parseStatusFlow(raw['statusFlow']),
    suggestions: parseSuggestions(raw['suggestions']),
  }
}

// All four JQL/prefix values are required; a partial block reads as suggestions off.
function parseSuggestions(raw: unknown): SuggestionsConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const epicJql = textOrNull(raw['epicJql'])
  const epicTitlePrefix = textOrNull(raw['epicTitlePrefix'])
  const candidatesJql = textOrNull(raw['candidatesJql'])
  const mineJql = textOrNull(raw['mineJql'])
  if (epicJql === null || epicTitlePrefix === null || candidatesJql === null || mineJql === null) {
    return null
  }
  return {
    epicJql,
    epicTitlePrefix,
    candidatesJql,
    mineJql,
    selectedStatus: textOrNull(raw['selectedStatus']),
  }
}

// Null until organization and project are both present; repoLabels keeps the file's key order.
export function parseAzureDevOps(raw: unknown): AzureDevOpsConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const organization = textOrNull(raw['organization'])
  const project = textOrNull(raw['project'])
  if (organization === null || project === null) {
    return null
  }
  const repoLabels: Record<string, string> = {}
  const rawLabels = raw['repoLabels']
  if (isRecord(rawLabels)) {
    for (const [repository, label] of Object.entries(rawLabels)) {
      const text = textOrNull(label)
      if (text !== null) {
        repoLabels[repository] = text
      }
    }
  }
  return {
    organization,
    project,
    repoLabels,
    devPipelineFolder: textOrNull(raw['devPipelineFolder']),
  }
}

// Only "Team > Channel" lines count; no valid line means Teams is off.
export function parseTeams(raw: unknown): TeamsConfig {
  const record = isRecord(raw) ? raw : {}
  const lines = record['watchedChannels']
  const watchedChannels = Array.isArray(lines)
    ? lines.filter((line): line is string => typeof line === 'string' && line.includes('>'))
    : []
  return {
    watchedChannels,
    postLeadName: textOrNull(record['postLeadName']),
    postGreeting: textOrNull(record['postGreeting']),
    dbReviewChannel: parseDbReviewChannel(record['dbReviewChannel']),
  }
}

// Both names are needed; anything else means no DB review channel.
function parseDbReviewChannel(raw: unknown): DbReviewChannel | null {
  if (!isRecord(raw)) {
    return null
  }
  const teamName = textOrNull(raw['teamName'])?.trim() ?? ''
  const channelName = textOrNull(raw['channelName'])?.trim() ?? ''
  return teamName === '' || channelName === '' ? null : { teamName, channelName }
}

// Null when the command, day, time or limit is not valid, so a bad file or request never half-applies.
export function parseKnowledgeScan(raw: unknown): KnowledgeScanConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const { enabled, command, args, day, time, limitHours, logFile } = raw
  const isValid =
    typeof enabled === 'boolean' &&
    typeof command === 'string' &&
    command.trim() !== '' &&
    Array.isArray(args) &&
    args.every((arg) => typeof arg === 'string') &&
    typeof day === 'string' &&
    SCAN_DAYS.some((choice) => choice === day) &&
    typeof time === 'string' &&
    parseTime(time) !== null &&
    SCAN_LIMIT_HOURS.some((choice) => choice === limitHours) &&
    (logFile === undefined || logFile === null || typeof logFile === 'string')
  if (!isValid) {
    return null
  }
  return {
    enabled,
    command: command.trim(),
    args: stringList(args),
    day: day as KnowledgeScanConfig['day'],
    time,
    limitHours: limitHours as KnowledgeScanConfig['limitHours'],
    logFile: textOrNull(logFile),
  }
}

const NOTICE_TOPICS: readonly NoticeTopic[] = [
  'claude',
  'pr',
  'jira',
  'suggestions',
  'teams',
  'teamsMention',
  'knowledge',
  'log',
  'other',
]
const NOTICE_CHANNELS: readonly (keyof NoticeChannels)[] = ['toast', 'desktop', 'phone']

// Unknown topics and channels, and any non-boolean value, are dropped.
export function parseNotices(raw: unknown): NoticePrefs {
  if (!isRecord(raw)) {
    return {}
  }
  const prefs: Partial<Record<NoticeTopic, Partial<NoticeChannels>>> = {}
  for (const topic of NOTICE_TOPICS) {
    const rawChannels = raw[topic]
    if (!isRecord(rawChannels)) {
      continue
    }
    const channels: Partial<Record<keyof NoticeChannels, boolean>> = {}
    for (const channel of NOTICE_CHANNELS) {
      const value = rawChannels[channel]
      if (typeof value === 'boolean') {
        channels[channel] = value
      }
    }
    prefs[topic] = channels
  }
  return prefs
}

// A missing list takes the yearly defaults; an empty list stays empty (the user removed them all).
export function parseHolidays(raw: unknown): readonly Holiday[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_HOLIDAYS
  }
  // A plain "MM-DD" string is the first saved format, before holidays had names.
  const entries = raw.flatMap((entry): Holiday[] => {
    if (typeof entry === 'string') {
      return [{ date: entry, name: null }]
    }
    if (!isRecord(entry) || typeof entry['date'] !== 'string') {
      return []
    }
    const name = entry['name']
    const holiday = { date: entry['date'], name: typeof name === 'string' ? name : null }
    return [entry['tentative'] === true ? { ...holiday, tentative: true } : holiday]
  })
  return normalizeHolidays(entries)
}

function routingMinutes(value: unknown, min: number, fallback: number): number {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= ROUTING_MINUTES_MAX
    ? value
    : fallback
}

// Each field falls back on its own, so one bad value keeps the rest.
export function parseNoticeRouting(raw: unknown): NoticeRouting {
  if (!isRecord(raw)) {
    return DEFAULT_NOTICE_ROUTING
  }
  const away = raw['phoneOnlyWhenAway']
  return {
    phoneOnlyWhenAway: typeof away === 'boolean' ? away : DEFAULT_NOTICE_ROUTING.phoneOnlyWhenAway,
    idleMinutes: routingMinutes(raw['idleMinutes'], 1, DEFAULT_NOTICE_ROUTING.idleMinutes),
    fallbackMinutes: routingMinutes(
      raw['fallbackMinutes'],
      0,
      DEFAULT_NOTICE_ROUTING.fallbackMinutes,
    ),
  }
}

function parseHrm(raw: unknown): HrmConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const mcpUrl = textOrNull(raw['mcpUrl'])
  const projectId = textOrNull(raw['projectId'])
  return mcpUrl === null || projectId === null
    ? null
    : { mcpUrl, projectId, webUrl: textOrNull(raw['webUrl']) }
}

// Accepts "M, J" or ["M", "J"].
function parseColumnList(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    return parseColumns(value)
  }
  return parseColumns(stringList(value).join(','))
}

function parseTsc(raw: unknown): TscConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const shareUrl = textOrNull(raw['shareUrl'])
  const worksheetPattern = textOrNull(raw['worksheetPattern'])
  const columns = parseColumnList(raw['columns'])
  const tokenPages = stringList(raw['tokenPages']).filter((page) => page !== '')
  if (
    shareUrl === null ||
    worksheetPattern === null ||
    columns.length === 0 ||
    tokenPages.length === 0
  ) {
    return null
  }
  const headerRows = raw['headerRows']
  return {
    shareUrl,
    worksheetPattern,
    columns,
    headerRows:
      typeof headerRows === 'number' && Number.isInteger(headerRows) && headerRows >= 0
        ? headerRows
        : DEFAULT_HEADER_ROWS,
    offMarker: textOr(raw['offMarker'], DEFAULT_OFF_MARKER),
    offFillColor: textOr(raw['offFillColor'], DEFAULT_OFF_FILL_COLOR),
    tokenPages,
    driveId: textOrNull(raw['driveId']),
    itemId: textOrNull(raw['itemId']),
  }
}

// hrm and tsc are null (not connected) until their required values are all present.
export function parseTimesheet(raw: unknown): TimesheetConfig {
  const source = isRecord(raw) ? raw : {}
  const logTime = source['logTime']
  return {
    logTime:
      typeof logTime === 'string' && LOG_TIME_PATTERN.test(logTime) ? logTime : DEFAULT_LOG_TIME,
    hrm: parseHrm(source['hrm']),
    tsc: parseTsc(source['tsc']),
  }
}

export function isLogTime(value: unknown): value is string {
  return typeof value === 'string' && LOG_TIME_PATTERN.test(value)
}

function parsePollMinutes(value: unknown): number {
  const isInRange =
    typeof value === 'number' && value >= MIN_POLL_MINUTES && value <= MAX_POLL_MINUTES
  return isInRange ? value : DEFAULT_POLL_MINUTES
}

export function parseConfig(raw: unknown): WorkdayConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const port = wholeNumberOr(raw['port'], DEFAULT_CONFIG.port)
  return {
    host: textOr(raw['host'], DEFAULT_CONFIG.host),
    port,
    timeZone: textOr(raw['timeZone'], DEFAULT_CONFIG.timeZone),
    pollMinutes: parsePollMinutes(raw['pollMinutes']),
    theme: raw['theme'] === 'light' ? 'light' : 'dark',
    season: parseSeasonSetting(raw['season']) ?? DEFAULT_CONFIG.season,
    seasonEffects: parseSeasonEffects(raw['seasonEffects']) ?? DEFAULT_CONFIG.seasonEffects,
    seasonCursor:
      typeof raw['seasonCursor'] === 'boolean' ? raw['seasonCursor'] : DEFAULT_CONFIG.seasonCursor,
    language: raw['language'] === 'vi' ? 'vi' : 'en',
    jira: parseJira(raw['jira']),
    timesheet: parseTimesheet(raw['timesheet']),
    vpn: parseVpn(raw['vpn'], port),
    devTunnel: parseDevTunnel(raw['devTunnel']),
    workspace: parseWorkspace(raw['workspace']),
    azureDevOps: parseAzureDevOps(raw['azureDevOps']),
    teams: parseTeams(raw['teams']),
    notices: parseNotices(raw['notices']),
    noticeRouting: parseNoticeRouting(raw['noticeRouting']),
    holidays: parseHolidays(raw['holidays']),
    knowledgeScan: parseKnowledgeScan(raw['knowledgeScan']),
    autopilot: parseAutopilot(raw['autopilot']),
  }
}

const AUTOPILOT_MODES: ReadonlySet<unknown> = new Set(['auto', 'ask', 'off'])
const MAX_AUTOPILOT_PER_HOUR = 20

function isAutopilotMode(value: unknown): value is AutopilotMode {
  return AUTOPILOT_MODES.has(value)
}

// A missing or bad field keeps its default, so an older config still loads.
export function parseAutopilot(raw: unknown): AutopilotConfig {
  if (!isRecord(raw)) {
    return DEFAULT_AUTOPILOT_CONFIG
  }
  const modes = isRecord(raw['modes']) ? raw['modes'] : {}
  const modeOf = (action: AutopilotAction): AutopilotMode => {
    const mode = modes[action]
    return isAutopilotMode(mode) ? mode : DEFAULT_AUTOPILOT_CONFIG.modes[action]
  }
  const max = raw['maxAutoPerHour']
  const minBehind = raw['minBehind']
  return {
    enabled:
      typeof raw['enabled'] === 'boolean' ? raw['enabled'] : DEFAULT_AUTOPILOT_CONFIG.enabled,
    paused: typeof raw['paused'] === 'boolean' ? raw['paused'] : DEFAULT_AUTOPILOT_CONFIG.paused,
    modes: {
      refreshBehind: modeOf('refreshBehind'),
      refreshConflict: modeOf('refreshConflict'),
      pullBranch: modeOf('pullBranch'),
      pushBranch: modeOf('pushBranch'),
      fixBuild: modeOf('fixBuild'),
      startTicket: modeOf('startTicket'),
      logDay: modeOf('logDay'),
    },
    maxAutoPerHour:
      typeof max === 'number' && Number.isInteger(max) && max >= 1 && max <= MAX_AUTOPILOT_PER_HOUR
        ? max
        : DEFAULT_AUTOPILOT_CONFIG.maxAutoPerHour,
    minBehind:
      typeof minBehind === 'number' && Number.isInteger(minBehind) && minBehind >= 1
        ? minBehind
        : DEFAULT_AUTOPILOT_CONFIG.minBehind,
    workHoursOnly:
      typeof raw['workHoursOnly'] === 'boolean'
        ? raw['workHoursOnly']
        : DEFAULT_AUTOPILOT_CONFIG.workHoursOnly,
  }
}

const DEFAULT_AUTO_CLEANUP_DAYS = 3
const MAX_AUTO_CLEANUP_DAYS = 365

// null turns it off; a missing or invalid value keeps the default (the user, 2026-12-09: on, after 3 days).
function parseAutoCleanupDays(raw: unknown): number | null {
  if (raw === null) {
    return null
  }
  return typeof raw === 'number' &&
    Number.isInteger(raw) &&
    raw >= 1 &&
    raw <= MAX_AUTO_CLEANUP_DAYS
    ? raw
    : DEFAULT_AUTO_CLEANUP_DAYS
}

// A missing or wrong-typed field takes its default; never null.
export function parseWorkspace(raw: unknown): WorkspaceConfig {
  if (!isRecord(raw)) {
    return DEFAULT_WORKSPACE
  }
  return {
    devRepoPath: textOrNull(raw['devRepoPath']),
    siblingRepoGlob: textOrNull(raw['siblingRepoGlob']),
    startPrompt: textOrNull(raw['startPrompt']),
    autoStartTickets: raw['autoStartTickets'] !== false,
    autoCleanupDays: parseAutoCleanupDays(raw['autoCleanupDays']),
    claudeExecutable: textOrNull(raw['claudeExecutable']),
    localOnlyPaths: stringList(raw['localOnlyPaths']).filter((path) => path !== ''),
  }
}

const DEV_TUNNEL_HOST_PATTERN = /^[a-z0-9][a-z0-9.-]*\.devtunnels\.ms$/

// Null without a tunnel id or without a bare *.devtunnels.ms host (no scheme, path or port).
export function parseDevTunnel(raw: unknown): DevTunnelConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const tunnelId = textOrNull(raw['tunnelId'])
  const publicHost = textOrNull(raw['publicHost'])?.toLowerCase()
  if (tunnelId === null || publicHost === undefined || !DEV_TUNNEL_HOST_PATTERN.test(publicHost)) {
    return null
  }
  return {
    enabled: raw['enabled'] === true,
    tunnelId,
    publicHost,
    cliPath: textOrNull(raw['cliPath']),
  }
}

const DEFAULT_VPN_HTTPS_PORT = 8443
const DEFAULT_VPN_SETUP_PORT = 8444

function parsePortOr(value: unknown, fallback: number): number | null {
  if (value === undefined) {
    return fallback
  }
  const isPort =
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535
  return isPort ? value : null
}

// Null on a bad address or port; enabled needs at least one valid range, and the ports must all differ.
export function parseVpn(raw: unknown, appPort: number): VpnConfig | null {
  if (!isRecord(raw)) {
    return null
  }
  const address = textOrNull(raw['address'])
  const httpsPort = parsePortOr(raw['httpsPort'], DEFAULT_VPN_HTTPS_PORT)
  const setupPort = parsePortOr(raw['setupPort'], DEFAULT_VPN_SETUP_PORT)
  if (address === null || parseIpv4(address) === null || httpsPort === null || setupPort === null) {
    return null
  }
  if (httpsPort === setupPort || httpsPort === appPort || setupPort === appPort) {
    return null
  }
  const allowedRanges = [...new Set(stringList(raw['allowedRanges']).filter(isIpv4Cidr))]
  return {
    enabled: raw['enabled'] === true && allowedRanges.length !== 0,
    address,
    httpsPort,
    setupPort,
    allowedRanges,
  }
}

export const DEFAULT_WORKSPACE: WorkspaceConfig = {
  devRepoPath: null,
  siblingRepoGlob: null,
  startPrompt: null,
  autoStartTickets: true,
  autoCleanupDays: DEFAULT_AUTO_CLEANUP_DAYS,
  claudeExecutable: null,
  localOnlyPaths: [],
}

const DEFAULT_CONFIG: WorkdayConfig = {
  host: '127.0.0.1',
  port: 4870,
  timeZone: 'Asia/Ho_Chi_Minh',
  pollMinutes: DEFAULT_POLL_MINUTES,
  theme: 'dark',
  season: 'auto',
  seasonEffects: 'auto',
  seasonCursor: true,
  language: 'en',
  jira: null,
  timesheet: { logTime: DEFAULT_LOG_TIME, hrm: null, tsc: null },
  vpn: null,
  devTunnel: null,
  workspace: DEFAULT_WORKSPACE,
  azureDevOps: null,
  teams: { watchedChannels: [], postLeadName: null, postGreeting: null, dbReviewChannel: null },
  notices: {},
  noticeRouting: DEFAULT_NOTICE_ROUTING,
  holidays: DEFAULT_HOLIDAYS,
  knowledgeScan: null,
  autopilot: DEFAULT_AUTOPILOT_CONFIG,
}

export function loadConfig(dataDir: string): WorkdayConfig {
  return readJson(join(dataDir, CONFIG_FILE), parseConfig, DEFAULT_CONFIG)
}

// WORKDAY_PORT (dev only) overrides the port in config.json.
export function readPort(configPort: number, environment: NodeJS.ProcessEnv = process.env): number {
  const raw = environment['WORKDAY_PORT']
  if (raw === undefined || raw === '') return configPort
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`WORKDAY_PORT must be a port number, got "${raw}"`)
  }
  return port
}

export async function saveConfig(dataDir: string, config: WorkdayConfig): Promise<void> {
  await writeJsonAtomic(join(dataDir, CONFIG_FILE), config)
}

function secretsFileMode(): number | undefined {
  return process.platform === 'win32' ? undefined : OWNER_ONLY_MODE
}

function sealSecrets(key: Buffer, secrets: Secrets): Record<SecretName, string | null> {
  const seal = (value: string | null): string | null =>
    value === null ? null : sealSecret(key, value)
  return {
    jiraApiToken: seal(secrets.jiraApiToken),
    hrmApiKey: seal(secrets.hrmApiKey),
    vapidPrivateKey: seal(secrets.vapidPrivateKey),
    adoPat: seal(secrets.adoPat),
  }
}

export interface FileSecretsRead {
  readonly secrets: Secrets
  readonly undecryptable: readonly SecretName[]
  readonly plainValue: boolean
}

const SECRET_NAMES: readonly SecretName[] = [
  'jiraApiToken',
  'hrmApiKey',
  'vapidPrivateKey',
  'adoPat',
]

function openFileSecrets(raw: unknown, key: Buffer): FileSecretsRead | null {
  if (!isRecord(raw)) {
    return null
  }
  const undecryptable: SecretName[] = []
  const read = (name: SecretName): string | null => {
    const stored = textOrNull(raw[name])
    if (stored === null || !stored.startsWith(SEALED_PREFIX)) {
      return stored
    }
    const opened = openSecret(key, stored)
    if (opened === null) {
      undecryptable.push(name)
    }
    return opened
  }
  const secrets: Secrets = {
    jiraApiToken: read('jiraApiToken'),
    hrmApiKey: read('hrmApiKey'),
    vapidPrivateKey: read('vapidPrivateKey'),
    adoPat: read('adoPat'),
  }
  const plainValue = SECRET_NAMES.some((name) => {
    const stored = textOrNull(raw[name])
    return stored !== null && !stored.startsWith(SEALED_PREFIX)
  })
  return { secrets, undecryptable, plainValue }
}

// The file's own values, ignoring the environment overrides. A plain-text file is sealed once.
export function readFileSecrets(dataDir: string): Secrets {
  const key = loadMasterKey(dataDir)
  const path = join(dataDir, SECRETS_FILE)
  const read = readJson<FileSecretsRead | null>(path, (raw) => openFileSecrets(raw, key), null)
  if (read === null) {
    return NO_SECRETS
  }
  for (const name of read.undecryptable) {
    console.warn(`Ignoring ${name} in ${SECRETS_FILE}: it cannot be decrypted`)
  }
  if (read.plainValue) {
    rewriteSealed(path, key, read.secrets)
  }
  return read.secrets
}

// Read-only twin of readFileSecrets: never creates master.key or reseals. A missing file reads empty.
export function peekFileSecrets(
  dataDir: string,
  environment: NodeJS.ProcessEnv = process.env,
): FileSecretsRead | 'noKey' | 'invalid' {
  const path = join(dataDir, SECRETS_FILE)
  if (!existsSync(path)) {
    return { secrets: NO_SECRETS, undecryptable: [], plainValue: false }
  }
  const key = findMasterKey(dataDir, environment)
  if (key === null) {
    return 'noKey'
  }
  try {
    return openFileSecrets(JSON.parse(readFileSync(path, 'utf8')), key) ?? 'invalid'
  } catch {
    return 'invalid'
  }
}

function rewriteSealed(path: string, key: Buffer, secrets: Secrets): void {
  try {
    const temporaryPath = `${path}.tmp`
    writeFileSync(temporaryPath, JSON.stringify(sealSecrets(key, secrets), null, 2), {
      mode: secretsFileMode(),
    })
    renameSync(temporaryPath, path)
  } catch {
    console.warn(`Could not re-encrypt ${SECRETS_FILE}; it stays as it was`)
  }
}

// The environment variable wins over secrets.json.
export function loadJiraToken(dataDir: string): JiraToken {
  const environmentToken = textOrNull(process.env[TOKEN_ENVIRONMENT_VARIABLE])
  if (environmentToken !== null) {
    return { token: environmentToken, source: 'env' }
  }
  const fileToken = readFileSecrets(dataDir).jiraApiToken
  return { token: fileToken, source: fileToken === null ? null : 'file' }
}

// The environment variable wins over secrets.json.
export function loadHrmKey(dataDir: string): HrmKey {
  const environmentKey = textOrNull(process.env[HRM_KEY_ENVIRONMENT_VARIABLE])
  if (environmentKey !== null) {
    return { key: environmentKey, source: 'env' }
  }
  const fileKey = readFileSecrets(dataDir).hrmApiKey
  return { key: fileKey, source: fileKey === null ? null : 'file' }
}

// The environment variable wins over secrets.json.
export function loadAdoPat(dataDir: string): AdoPat {
  const environmentPat = textOrNull(process.env[ADO_PAT_ENVIRONMENT_VARIABLE])
  if (environmentPat !== null) {
    return { pat: environmentPat, source: 'env' }
  }
  const filePat = readFileSecrets(dataDir).adoPat
  return { pat: filePat, source: filePat === null ? null : 'file' }
}

// Environment only: a short-lived Graph token is never written to disk.
export function loadGraphTokenOverride(): string | null {
  return textOrNull(process.env[GRAPH_TOKEN_ENVIRONMENT_VARIABLE])
}

export function loadSecrets(dataDir: string): Secrets {
  return {
    jiraApiToken: loadJiraToken(dataDir).token,
    hrmApiKey: loadHrmKey(dataDir).key,
    vapidPrivateKey: readFileSecrets(dataDir).vapidPrivateKey,
    adoPat: loadAdoPat(dataDir).pat,
  }
}

export async function saveSecrets(dataDir: string, secrets: Secrets): Promise<void> {
  const sealed = sealSecrets(loadMasterKey(dataDir), secrets)
  await writeJsonAtomic(join(dataDir, SECRETS_FILE), sealed, secretsFileMode())
}
