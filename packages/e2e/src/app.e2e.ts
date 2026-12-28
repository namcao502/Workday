import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { afterAll, beforeAll, beforeEach, afterEach, expect, it } from 'vitest'
import { startApp, type RunningApp } from './harness.js'

let app: RunningApp
let page: Page

beforeAll(async () => {
  app = await startApp()
})

afterAll(async () => {
  await app.stop()
})

beforeEach(async () => {
  page = await app.newPage()
})

afterEach(async () => {
  await page.close()
})

async function open(hash: string): Promise<void> {
  await page.goto(`${app.baseUrl}/${hash}`)
}

function pageTitle(name: string): ReturnType<Page['getByRole']> {
  return page.getByRole('heading', { level: 1, name, exact: true })
}

// A raw request, since fetch drops a hand-set Host header.
function statusOf(
  method: string,
  path: string,
  headers: Readonly<Record<string, string>>,
): Promise<number> {
  const url = new URL(`${app.baseUrl}${path}`)
  return new Promise((resolve, reject) => {
    const sent = request(
      { method, hostname: url.hostname, port: url.port, path: url.pathname, headers },
      (response) => {
        response.resume()
        resolve(response.statusCode ?? 0)
      },
    )
    sent.on('error', reject)
    sent.end()
  })
}

it('every page opens from the sidebar', async () => {
  // waitFor, not a 1 s poll: the first load on a cold CI runner takes longer.
  await pageTitle('Tickets').waitFor()
  const nav = page.getByRole('navigation', { name: 'Pages' })
  for (const name of ['Workspace', 'Timesheet', 'Insights', 'Settings', 'Tickets']) {
    await nav.getByRole('button', { name }).click()
    await pageTitle(name).waitFor()
  }
})

it('Tickets without Jira points to the Jira settings', async () => {
  await open('#/tickets')
  await page.getByText('Jira is not connected yet.').waitFor()
  await page.getByRole('button', { name: 'Open Settings' }).click()
  await page.getByRole('heading', { level: 2, name: 'Jira', exact: true }).waitFor()
  expect(page.url()).toContain('#/settings/jira')
})

it('Timesheet without HRM and TSC says so and points to the timesheet settings', async () => {
  await open('#/timesheet')
  // Both missing: one notice names them together.
  await page.getByText('TSC and HRM are not connected - open Settings').waitFor()
  await page.getByRole('button', { name: 'Open Settings' }).first().click()
  await page.getByRole('heading', { level: 2, name: 'Timesheet', exact: true }).waitFor()
  expect(page.url()).toContain('#/settings/timesheet')
})

it('the settings search finds an entry in another group', async () => {
  await open('#/settings')
  await page.getByRole('heading', { level: 2, name: 'Appearance', exact: true }).waitFor()
  await page.getByRole('searchbox', { name: 'Search settings' }).fill('jql')
  await page.getByRole('heading', { level: 2, name: 'Jira', exact: true }).waitFor()
  expect(await page.getByRole('heading', { level: 2, name: 'Appearance' }).count()).toBe(0)
})

it('a language change is saved to config.json and survives a reload', async () => {
  await open('#/settings/appearance')
  await page.getByRole('radio', { name: 'Tiếng Việt' }).click()
  await expect.poll(() => pageTitle('Cài đặt').isVisible()).toBe(true)
  const config = JSON.parse(readFileSync(join(app.dataDir, 'config.json'), 'utf8')) as {
    language?: string
  }
  expect(config.language).toBe('vi')
  await page.reload()
  await expect.poll(() => pageTitle('Cài đặt').isVisible()).toBe(true)
  await page.getByRole('radio', { name: 'English' }).click()
  await expect.poll(() => pageTitle('Settings').isVisible()).toBe(true)
})

it('the server refuses a foreign Host header', async () => {
  expect(await statusOf('GET', '/api/health', { host: new URL(app.baseUrl).host })).toBe(200)
  expect(await statusOf('GET', '/api/health', { host: 'evil.example.com' })).toBe(403)
})

it('the server refuses a write sent by another site', async () => {
  const post = (origin: string): Promise<number> =>
    statusOf('POST', '/api/notices/read-all', { host: new URL(app.baseUrl).host, origin })
  expect(await post('https://evil.example')).toBe(403)
  expect(await post(app.baseUrl)).toBe(200)
})

it('buttons show no focus ring, after a click and a key or on Tab', async () => {
  await open('#/settings')
  const guide = page.getByRole('button', { name: 'Guide', exact: true })
  const hasRing = (): Promise<boolean> =>
    page.evaluate(() => {
      const style = getComputedStyle(document.activeElement ?? document.body)
      const ringShadow = /\) 0px 0px 0px [1-9]/.test(
        style.boxShadow.replace(/rgba\(0, 0, 0, 0\)[^,]*/g, ''),
      )
      return ringShadow || style.outlineStyle !== 'none'
    })
  for (const key of ['F5', 'Escape', 'Tab']) {
    await guide.click()
    await page.keyboard.press(key)
    expect(await hasRing()).toBe(false)
  }
})
