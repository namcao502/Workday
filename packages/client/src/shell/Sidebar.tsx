import { Badge } from '@heroui/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { t } from '../i18n.js'
import { PageIcon } from './pageIcons.js'
import { NAV_PAGES, navPageOf, tabBarLabel, type PageId } from './pages.js'
import { Tip } from '../ui/Tip.js'

interface NavProps {
  readonly current: PageId
  readonly onSelect: (page: PageId) => void
  readonly attention?: boolean // dot on the Timesheet item
  readonly pages?: readonly PageId[]
  readonly workspaceBadge?: number // sessions waiting for the user
  readonly boardBadge?: number // to-dos that need the user now
  readonly settingsBadge?: number // a knowledge scan ended badly and was not seen yet
}

const PULSE_MS = 1200
const BADGE_CAP = 99

// "99+" past 99, as the WPF row shows it.
export function badgeText(count: number): string {
  return count > BADGE_CAP ? `${String(BADGE_CAP)}+` : String(count)
}

// True for a moment after the count goes up (the WPF row pulses its badge).
function usePulse(count: number): boolean {
  const previous = useRef(count)
  const [pulsing, setPulsing] = useState(false)
  useEffect(() => {
    const rose = count > previous.current
    previous.current = count
    if (!rose) {
      return undefined
    }
    setPulsing(true)
    const timer = setTimeout(() => {
      setPulsing(false)
    }, PULSE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [count])
  return pulsing
}

// What a row's badge counts, one line each, shown in the tooltip while the badge is up.
function badgeTip(page: PageId, workspaceBadge: number, boardBadge: number, settingsBadge: number) {
  if (page === 'workspace' && workspaceBadge !== 0) {
    return [t('shell.sessionSWaiting', { workspaceBadge: String(workspaceBadge) })]
  }
  if (page === 'tickets' && boardBadge !== 0) {
    return [t('shell.ticketSNeedAction', { boardBadge: String(boardBadge) })]
  }
  if (page === 'settings' && settingsBadge !== 0) {
    return [t('shell.aKnowledgeScanFailed')]
  }
  return []
}

interface Slot {
  readonly top: number
  readonly height: number
}

// Offset of an element inside the nav, summing offsetTop up the offsetParent chain.
// Measured on screen, so it matches what is drawn whatever the offset parents in between are.
function offsetWithin(nav: HTMLElement, element: HTMLElement): number {
  return element.getBoundingClientRect().top - nav.getBoundingClientRect().top - nav.clientTop
}

// Where the sliding highlight sits: behind the active item's icon, re-measured on page change and resize.
function useActiveSlot(nav: React.RefObject<HTMLElement | null>, current: PageId): Slot | null {
  const [slot, setSlot] = useState<Slot | null>(null)
  useLayoutEffect(() => {
    const element = nav.current
    if (element === null) {
      return undefined
    }
    function measure(): void {
      const active =
        element?.querySelector<HTMLElement>('[aria-current="page"] [data-nav-icon]') ?? null
      if (element === null || active === null) {
        setSlot(null)
        return
      }
      const top = offsetWithin(element, active)
      const height = active.offsetHeight
      setSlot((old) => (old?.top === top && old.height === height ? old : { top, height }))
    }
    measure()
    // The first layout can still move while the shell settles, so measure once more after it.
    const frame = requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [nav, current])
  return slot
}

// A rail of icons flush with the window's edge, each with its name under it. The highlight is a pill behind the
// icon alone: around the name too it became a heavy block, as wide as the rail.
export function Sidebar({
  current,
  onSelect,
  attention = false,
  pages = NAV_PAGES,
  workspaceBadge = 0,
  boardBadge = 0,
  settingsBadge = 0,
}: NavProps): React.JSX.Element {
  const mainPages = pages.filter((page) => page !== 'settings')
  const item = (page: PageId): React.JSX.Element => (
    <SidebarItem
      key={page}
      page={page}
      current={current}
      onSelect={onSelect}
      attention={page === 'timesheet' && attention}
      workspaceBadge={page === 'workspace' ? workspaceBadge : 0}
      boardBadge={page === 'tickets' ? boardBadge : 0}
      settingsBadge={page === 'settings' ? settingsBadge : 0}
    />
  )
  const nav = useRef<HTMLElement>(null)
  const slot = useActiveSlot(nav, current)
  return (
    <nav
      ref={nav}
      className="app-sidebar relative flex w-20 shrink-0 flex-col px-1 py-3"
      aria-label={t('shell.pages')}
    >
      <div
        aria-hidden="true"
        data-testid="nav-indicator"
        className="nav-indicator pointer-events-none absolute left-1/2 w-12 -translate-x-1/2 rounded-full bg-accent-soft"
        style={{
          top: slot?.top ?? 0,
          height: slot?.height ?? 0,
          opacity: slot === null ? 0 : 1,
        }}
      />
      <div className="flex flex-col gap-2">{mainPages.map(item)}</div>
      <div className="mt-auto">{pages.includes('settings') ? item('settings') : null}</div>
    </nav>
  )
}

function SidebarItem({
  page,
  current,
  onSelect,
  attention = false,
  workspaceBadge = 0,
  boardBadge = 0,
  settingsBadge = 0,
}: NavProps & { readonly page: PageId }): React.JSX.Element {
  const count = workspaceBadge + boardBadge + settingsBadge
  const pulsing = usePulse(count)
  const selected = page === navPageOf(current)
  const tip = badgeTip(page, workspaceBadge, boardBadge, settingsBadge)
  const badgeClass = `absolute right-3 top-0${pulsing ? ' animate-pulse' : ''}`
  return (
    <Tip className="block w-full" placement="right" content={tip.join('\n')}>
      <button
        type="button"
        className={`group relative flex w-full cursor-pointer flex-col items-center gap-1 rounded-lg py-1 transition-colors ${
          selected ? 'text-accent' : 'text-muted hover:text-foreground'
        }`}
        aria-current={selected ? 'page' : undefined}
        onClick={() => {
          onSelect(page)
        }}
      >
        <span
          data-nav-icon
          className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
            selected ? '' : 'group-hover:bg-default'
          }`}
        >
          <PageIcon page={page} className="size-[18px]" />
        </span>
        <span className="max-w-full truncate text-[12px] leading-4">{tabBarLabel(page)}</span>
        {attention ? (
          <Badge
            className={badgeClass}
            color="danger"
            size="sm"
            data-testid="nav-dot"
            aria-hidden="true"
          />
        ) : null}
        {count === 0 ? null : (
          <Badge
            className={badgeClass}
            color="danger"
            size="sm"
            data-testid="nav-badge"
            aria-hidden="true"
          >
            {badgeText(count)}
          </Badge>
        )}
      </button>
    </Tip>
  )
}
