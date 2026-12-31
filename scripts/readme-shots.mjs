// Takes the README's screenshots (docs/images) of the built app, with made-up data only: it starts the built server on
// an empty data dir and answers the page's API calls itself. Run `npm run build` first, then `node scripts/readme-shots.mjs`.
/* global URL, localStorage */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 4894
const BASE = `http://127.0.0.1:${PORT}`
const NOW = '2026-11-12T03:00:00Z' // a Thursday, 10:00 in the app's default time zone
const JIRA = 'https://example.atlassian.net'

const TICKETS = [
  [
    'SHOP-412',
    'Checkout keeps the old total after a voucher is removed',
    'inProgress',
    'In Progress',
    '2026-11-13',
    1,
  ],
  [
    'SHOP-398',
    'Order export: add the delivery date column',
    'inProgress',
    'Code Review',
    '2026-11-17',
    2,
  ],
  [
    'SHOP-405',
    'Export: totals per warehouse',
    'inProgress',
    'Code Review',
    '2026-11-18',
    null,
    'SHOP-398',
  ],
  [
    'SHOP-377',
    'Retry a failed payment webhook with backoff',
    'inProgress',
    'Code Review',
    null,
    null,
  ],
  [
    'SHOP-361',
    'Search: accents are ignored in product names',
    'inProgress',
    'Ready to Test',
    '2026-11-20',
    null,
  ],
  ['SHOP-420', 'Show stock per warehouse on the product page', 'new', 'To Do', '2026-11-25', 3],
  ['SHOP-340', 'Print labels in batches of fifty', 'done', 'Done', '2026-11-06', null],
]
const STAGES = {
  'SHOP-412': { stage: 'code', waitsFor: 'you', days: null },
  'SHOP-398': { stage: 'review', waitsFor: 'reviewer', days: 2 },
  'SHOP-405': { stage: 'review', waitsFor: 'reviewer', days: 1 },
  'SHOP-377': { stage: 'review', waitsFor: 'reviewer', days: 6 },
  'SHOP-361': { stage: 'qc', waitsFor: 'qc', days: 1 },
}

const board = {
  connected: true,
  lastPoll: { at: NOW, ok: true, error: null },
  today: '2026-11-12',
  rows: TICKETS.map(([key, summary, section, status, dueDate, devPriority, parentKey = null]) => ({
    ticket: {
      key,
      summary,
      dueDate,
      eta: null,
      devPriority,
      status,
      statusCategory: { new: 'new', done: 'done' }[section] ?? 'indeterminate',
      statusCategoryChangedAt: null,
      issueType: parentKey === null ? 'Task' : 'Sub-task',
      timeSpentSeconds: 14_400,
      updated: NOW,
      parentKey,
      linkedKeys: [],
    },
    section,
    dueUrgency: key === 'SHOP-412' ? 'dueSoon' : 'none',
    etaUrgency: 'none',
    url: `${JIRA}/browse/${key}`,
  })),
}

function pullRequest(key, overrides = {}) {
  return {
    key: `${key}|${key}|7`,
    branch: key,
    pullRequestId: 7,
    pr: {
      status: 'active',
      repository: 'shop-api',
      url: 'https://dev.azure.com/example/shop/_git/shop-api/pullrequest/7',
      commentCount: 0,
      openThreadCount: 0,
      build: 'succeeded',
      merge: 'clean',
      vote: 'noVote',
      mergeCommit: null,
      mergedAt: null,
      targetBranch: 'main',
      createdAt: '2026-11-10T03:00:00Z',
      ...overrides,
    },
  }
}

const work = {
  adoConnected: true,
  lastPrCheck: { at: NOW, ok: true },
  groups: [],
  attention: 0,
  prs: {
    'SHOP-398': [pullRequest('SHOP-398', { vote: 'approved' })],
    'SHOP-405': [pullRequest('SHOP-405')],
    'SHOP-377': [pullRequest('SHOP-377', { vote: 'waitingForAuthor', openThreadCount: 2 })],
    'SHOP-361': [pullRequest('SHOP-361', { status: 'completed' })],
  },
  readyToTest: {},
  stages: STAGES,
  deploys: {},
  suggestions: null,
}

function message(id, role, overrides) {
  return {
    id,
    role,
    text: null,
    toolName: null,
    toolDetail: null,
    isError: false,
    at: NOW,
    uuid: `m${id}`,
    status: null,
    output: null,
    edit: null,
    todos: null,
    isImage: false,
    ...overrides,
  }
}

const ANSWER = `Found it. \`removeVoucher\` updates the cart lines but never recalculates the total, so the page keeps the old one.

**What I changed**
- \`cart.ts\`: the total is recalculated whenever a voucher is added **or** removed.
- A new test removes a voucher and checks the total.

| Case | Before | After |
| --- | --- | --- |
| Remove the only voucher | 90.00 | **100.00** |
| Remove one of two | 80.00 | **90.00** |

All 48 cart tests pass. Shall I open the pull request?`

const chat = {
  messages: [
    message(100, 'user', {
      text: 'The total stays the same after I remove a voucher. Find out why and fix it.',
    }),
    message(200, 'tool', { toolName: 'Grep', toolDetail: 'removeVoucher' }),
    message(300, 'tool', { toolName: 'Read', toolDetail: 'src/cart/cart.ts' }),
    message(400, 'tool', { toolName: 'Edit', toolDetail: 'src/cart/cart.ts' }),
    message(500, 'tool', { toolName: 'Bash', toolDetail: 'npm test -- cart' }),
    message(600, 'assistant', { text: ANSWER, at: '2026-11-12T03:01:40Z' }),
  ],
  hasMore: false,
  working: false,
  background: [],
  stopHooks: 0,
  updatingTo: null,
  requests: [],
  running: true,
  mode: 'default',
  model: 'claude-opus',
  effort: null,
  waiting: [],
  contextTokens: 42_000,
  branch: 'SHOP-412',
  added: 9,
  removed: 2,
  ahead: 1,
  behind: 0,
  usage: null,
  catalog: null,
}

const ORIGINAL = `export function addVoucher(cart: Cart, voucher: Voucher): Cart {
  const vouchers = [...cart.vouchers, voucher]
  return withTotal({ ...cart, vouchers })
}

export function removeVoucher(cart: Cart, code: string): Cart {
  const vouchers = cart.vouchers.filter((it) => it.code !== code)
  return { ...cart, vouchers }
}
`
const MODIFIED = `${ORIGINAL.replace('return { ...cart, vouchers }', 'return withTotal({ ...cart, vouchers })')}
function withTotal(cart: Cart): Cart {
  const discount = sum(cart.vouchers.map((it) => it.amount))
  return { ...cart, total: Math.max(0, cart.subtotal - discount) }
}
`

const workspace = {
  configured: true,
  tabs: [{ id: 'SHOP-412', kind: 'ticket', folder: null, sessions: ['SHOP-412'] }],
  sessions: [
    { name: 'SHOP-412', running: true, working: false, wait: null, title: null, named: false },
  ],
  starting: [],
  recentFolders: [],
}

function coverage(date, hrmHours, tscText, tscState = 'read') {
  return {
    date,
    hrmHours,
    tscText,
    isOff: false,
    holiday: null,
    leaveApproved: null,
    halfLeave: null,
    tscState,
  }
}

function task(date, ticketKey, hours) {
  const summary = TICKETS.find(([key]) => key === ticketKey)[1]
  return { date, ticketKey, summary, workingSeconds: hours * 3600 }
}

const timesheet = {
  tscConnected: true,
  hrmConnected: true,
  logTime: '18:00',
  today: '2026-11-12',
  queue: [{ date: '2026-11-12', tickets: ['SHOP-412', 'SHOP-398'], minutes: null }],
  draining: false,
  lastRun: null,
  week: {
    monday: '2026-11-09',
    reading: false,
    steps: [],
    coverage: [
      coverage('2026-11-09', 8, 'SHOP-361'),
      coverage('2026-11-10', 8, 'SHOP-398, SHOP-377'),
      coverage('2026-11-11', 8, 'SHOP-398'),
      coverage('2026-11-12', null, null),
      coverage('2026-11-13', null, null, 'notDue'),
    ],
    review: [],
    hrmTasks: [
      task('2026-11-09', 'SHOP-361', 8),
      task('2026-11-10', 'SHOP-398', 5),
      task('2026-11-10', 'SHOP-377', 3),
      task('2026-11-11', 'SHOP-398', 8),
    ],
    readAt: NOW,
  },
}

const ANSWERS = [
  [/^\/api\/me$/, { mode: 'local' }],
  [/^\/api\/board$/, board],
  [/^\/api\/work$/, work],
  [/^\/api\/notices$/, { notices: [], unread: 0, prefs: {} }],
  [/^\/api\/workspace$/, workspace],
  [/^\/api\/workspace\/sessions\/[^/]+\/chat$/, chat],
  [
    /^\/api\/workspace\/tabs\/[^/]+\/changes$/,
    [
      {
        id: 'be',
        label: 'BE - shop-api',
        files: [
          { path: 'src/cart/cart.ts', status: 'M' },
          { path: 'src/cart/voucher.test.ts', status: 'M' },
        ],
        error: null,
      },
    ],
  ],
  [
    /^\/api\/workspace\/tabs\/[^/]+\/changes\/diff$/,
    { kind: 'full', original: ORIGINAL, modified: MODIFIED },
  ],
  [/^\/api\/timesheet$/, timesheet],
  [/^\/api\/timesheet\/day-suggestions$/, []],
]

function withJira(settings, theme) {
  const jira = {
    baseUrl: JIRA,
    email: 'me@example.com',
    projectKey: 'SHOP',
    assignedJql: '',
    mineJql: '',
    maxResults: 50,
    etaFieldId: null,
    devPriorityFieldId: null,
    statusFlow: {
      preWorkStatuses: ['To Do'],
      reworkStatuses: [],
      readyToTestPath: ['Code Review', 'Ready to Test'],
      developerStatuses: [],
    },
    suggestions: null,
  }
  return { ...settings, config: { ...settings.config, theme, jira } }
}

async function answer(route, theme) {
  const { pathname } = new URL(route.request().url())
  if (pathname === '/api/settings') {
    const response = await route.fetch()
    await route.fulfill({ response, json: withJira(await response.json(), theme) })
    return
  }
  const found = ANSWERS.find(([pattern]) => pattern.test(pathname))
  if (found !== undefined && route.request().method() === 'GET') {
    await route.fulfill({ json: found[1] })
    return
  }
  await route.continue()
}

async function shoot(browser, { name, hash, theme, width, height, split }) {
  const phone = width < 720
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
    isMobile: phone,
    hasTouch: phone,
    timezoneId: 'Asia/Ho_Chi_Minh',
  })
  await context.addInitScript(
    ([key, value]) => {
      localStorage.setItem('workmate.theme', key)
      localStorage.setItem('workmate.split.SHOP-412', value)
    },
    [theme, JSON.stringify({ share: 0.5, hidden: split ? 'none' : 'left' })],
  )
  const page = await context.newPage()
  await page.clock.setFixedTime(new Date(NOW))
  await page.route('**/api/**', (route) => answer(route, theme))
  await page.goto(`${BASE}/${hash}`)
  await page.waitForTimeout(2000)
  if (split) {
    await page.getByRole('tab', { name: /^Changes/ }).click()
    await page.waitForTimeout(1500)
  }
  await page.screenshot({ path: join(ROOT, 'docs', 'images', `${name}.png`) })
  await context.close()
}

async function waitForServer() {
  for (let attempt = 0; attempt < 50; attempt++) {
    const up = await fetch(`${BASE}/api/health`).then(
      (response) => response.ok,
      () => false,
    )
    if (up) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('The server did not start')
}

const dataDir = mkdtempSync(join(tmpdir(), 'workmate-shots-'))
const server = spawn(process.execPath, [join(ROOT, 'packages/server/dist/main.js')], {
  env: {
    ...process.env,
    WORKMATE_DATA_DIR: dataDir,
    WORKMATE_PORT: String(PORT),
    WORKMATE_EXIT_AFTER_IDLE_MINUTES: '30',
  },
  stdio: 'ignore',
})
try {
  await waitForServer()
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = { width: 1280, height: 720 }
  const phone = { width: 390, height: 760 }
  await shoot(browser, { name: 'tickets', hash: '#/tickets', theme: 'light', ...desktop })
  await shoot(browser, {
    name: 'workspace',
    hash: '#/workspace/SHOP-412',
    theme: 'dark',
    split: true,
    ...desktop,
  })
  await shoot(browser, {
    name: 'timesheet',
    hash: '#/timesheet',
    theme: 'light',
    ...desktop,
    height: 560,
  })
  await shoot(browser, { name: 'phone-tickets', hash: '#/tickets', theme: 'light', ...phone })
  await shoot(browser, {
    name: 'phone-chat',
    hash: '#/workspace/SHOP-412',
    theme: 'dark',
    ...phone,
  })
  await shoot(browser, { name: 'phone-timesheet', hash: '#/timesheet', theme: 'light', ...phone })
  await browser.close()
} finally {
  server.kill()
  await new Promise((resolve) => server.once('exit', resolve))
  rmSync(dataDir, { recursive: true, force: true })
}
