import type { SheetError, SheetWrite, TscConfig } from '@workmate/core'
import type { BrowserContext, Page } from 'playwright-core'
import { BROWSER_CHANNEL } from '../browserChannel.js'
import { logBrowserLaunch } from '../browserLaunchLog.js'
import type { BrowserLock } from './browserLock.js'
import type { TokenSource } from './graphSheetLog.js'
import { hasAllScope, jwtScopes, pickBroadestToken } from './jwt.js'

const GRAPH_HOST = 'https://graph.microsoft.com/'
const SNIFF_WAIT_MILLISECONDS = 30_000
const SNIFF_POLL_MILLISECONDS = 500
const GOTO_TIMEOUT_MILLISECONDS = 60_000
const SESSION_GOTO_TIMEOUT_MILLISECONDS = 30_000
const SESSION_SETTLE_MILLISECONDS = 2_000
const SIGN_IN_POLL_MILLISECONDS = 2_000
const SIGN_IN_TIMEOUT_MILLISECONDS = 270_000
const BEARER = /^bearer\s+(.+)$/i
const LOGIN_URL = /login|microsoftonline/i

const BUSY: SheetError = { failure: 'browserBusy', detail: 'The TSC browser is already in use.' }

export type LaunchContext = (profileDir: string, visible: boolean) => Promise<BrowserContext>

// Playwright is loaded on the first launch: it is slow to load and most starts never need it.
async function launchBrowser(profileDir: string, visible: boolean): Promise<BrowserContext> {
  const { chromium } = await import('playwright-core')
  return chromium.launchPersistentContext(profileDir, {
    channel: BROWSER_CHANNEL,
    headless: !visible,
    serviceWorkers: 'block',
    args: ['--disable-blink-features=AutomationControlled'],
    viewport: { width: 1280, height: 800 },
  })
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

// A launch failure naming the browser as missing becomes browserMissing; anything else stays failed.
function explain(error: unknown): SheetError {
  const detail = error instanceof Error ? error.message : String(error)
  const lower = detail.toLowerCase()
  const missing =
    lower.includes(BROWSER_CHANNEL) &&
    (lower.includes('not found') || lower.includes('distribution'))
  return { failure: missing ? 'browserMissing' : 'failed', detail }
}

// The only module that drives a browser: sniffs a Graph token, checks the saved session, signs in.
export class PlaywrightTokenSource implements TokenSource {
  constructor(
    private readonly config: TscConfig,
    private readonly profileDir: string,
    private readonly lock: BrowserLock,
    private readonly launch: LaunchContext = launchBrowser,
    private readonly now: () => number = Date.now,
  ) {}

  sniff(): Promise<{ readonly token: string } | SheetError> {
    return this.withBrowser('sniff', false, async (context) => {
      const seen = new Map<string, string>()
      context.on('request', (request) => {
        if (request.url().startsWith(GRAPH_HOST)) {
          void collectToken(request, seen)
        }
      })
      const page = await firstPage(context)
      for (const url of this.config.tokenPages) {
        try {
          await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: GOTO_TIMEOUT_MILLISECONDS,
          })
        } catch {
          continue
        }
        const deadline = this.now() + SNIFF_WAIT_MILLISECONDS
        while (this.now() < deadline && ![...seen.values()].some(hasAllScope)) {
          await sleep(SNIFF_POLL_MILLISECONDS)
        }
        if ([...seen.values()].some(hasAllScope)) {
          break
        }
      }
      const token = pickBroadestToken(seen)
      return token === null
        ? ({
            failure: 'noToken',
            detail: 'No Graph token seen; the saved TSC session may be signed out.',
          } as const)
        : { token }
    })
  }

  checkSession(): Promise<{ readonly signedIn: boolean } | SheetError> {
    return this.withBrowser('checkSession', false, async (context) => {
      const page = await firstPage(context)
      await page.goto(this.config.shareUrl, {
        waitUntil: 'domcontentloaded',
        timeout: SESSION_GOTO_TIMEOUT_MILLISECONDS,
      })
      await sleep(SESSION_SETTLE_MILLISECONDS)
      return { signedIn: this.isSignedInAt(page.url()) }
    })
  }

  // The Graph token the sheet page asks for while signed in is kept, so the first read needs no headless sniff.
  async signIn(): Promise<SheetWrite & { readonly token?: string }> {
    const result = await this.withBrowser('signIn', true, async (context) => {
      const seen = new Map<string, string>()
      context.on('request', (request) => {
        if (request.url().startsWith(GRAPH_HOST)) {
          void collectToken(request, seen)
        }
      })
      const page = await firstPage(context)
      await page.goto(this.config.shareUrl, {
        waitUntil: 'domcontentloaded',
        timeout: GOTO_TIMEOUT_MILLISECONDS,
      })
      const deadline = this.now() + SIGN_IN_TIMEOUT_MILLISECONDS
      while (this.now() < deadline) {
        await sleep(SIGN_IN_POLL_MILLISECONDS)
        if (page.isClosed()) {
          return { failure: 'failed', detail: 'Browser closed before login completed.' } as const
        }
        if (this.isSignedInAt(page.url())) {
          // The share page may never call Graph; the pages the headless sniff uses do.
          await this.waitForGraphToken(page, seen)
          const token = pickBroadestToken(seen)
          return token !== null && [...seen.values()].some(hasAllScope)
            ? ({ ok: true, token } as const)
            : ({ ok: true } as const)
        }
      }
      return { failure: 'failed', detail: 'Timed out waiting for login.' } as const
    })
    return 'ok' in result ? result : { ok: false, ...result }
  }

  // Visits the token pages one by one until a token with every scope has been seen.
  private async waitForGraphToken(page: Page, seen: Map<string, string>): Promise<void> {
    const found = (): boolean => [...seen.values()].some(hasAllScope)
    for (const url of this.config.tokenPages) {
      if (found()) {
        return
      }
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: GOTO_TIMEOUT_MILLISECONDS })
      } catch {
        continue
      }
      const deadline = this.now() + SNIFF_WAIT_MILLISECONDS
      while (this.now() < deadline && !found()) {
        await sleep(SNIFF_POLL_MILLISECONDS)
      }
    }
  }

  private isSignedInAt(url: string): boolean {
    return isSignedInUrl(url, this.config.shareUrl)
  }

  // Takes the lock first (busy -> browserBusy) and always closes the browser and releases it.
  private async withBrowser<Result>(
    purpose: string,
    visible: boolean,
    use: (context: BrowserContext) => Promise<Result>,
  ): Promise<Result | SheetError> {
    // A sign-in first stops a background read that holds the browser, instead of failing as busy.
    if (visible) {
      await this.lock.preempt()
    }
    const release = this.lock.tryAcquire()
    if (release === null) {
      return BUSY
    }
    let context: BrowserContext | null = null
    try {
      logBrowserLaunch(this.profileDir, 'tsc', purpose)
      context = await this.launch(this.profileDir, visible)
      const opened = context
      if (!visible) {
        this.lock.offerStop(() => opened.close())
      }
      return await use(context)
    } catch (error: unknown) {
      return explain(error)
    } finally {
      await context?.close().catch(() => undefined)
      release()
    }
  }
}

async function firstPage(context: BrowserContext): Promise<Page> {
  return context.pages()[0] ?? (await context.newPage())
}

async function collectToken(
  request: { allHeaders(): Promise<Record<string, string>> },
  seen: Map<string, string>,
): Promise<void> {
  try {
    const headers = await request.allHeaders()
    const token = BEARER.exec(headers.authorization ?? '')?.[1]
    if (token !== undefined && !seen.has(token)) {
      seen.set(token, jwtScopes(token))
    }
  } catch {
    // a request that ended before its headers could be read carries nothing we need
  }
}

// Signed in when the page stays on the share's host and its path is no login page; the query may say "login".
export function isSignedInUrl(url: string, shareUrl: string): boolean {
  try {
    const page = new URL(url)
    return page.host === new URL(shareUrl).host && !LOGIN_URL.test(page.pathname)
  } catch {
    return false
  }
}
