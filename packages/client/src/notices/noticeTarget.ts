import type { NoticeTarget } from '@workday/core'
import { openTicketUpdate } from '../board/TicketUpdateHost.js'
import { openAutopilot } from '../autopilot/AutopilotHost.js'
import { navigateTo, navigateToBoard, navigateToWorkspace } from '../shell/pages.js'
import { navigateToSettings } from '../settings/settingsNav.js'

// A remote device has no Workspace page, so a workspace or Teams notice opens the board there.
export function openNoticeTarget(target: NoticeTarget | null, remote: boolean): void {
  if (target === null) {
    return
  }
  if (target.kind === 'url') {
    window.open(target.url, '_blank', 'noopener')
  } else if (target.kind === 'ticketUpdate') {
    openTicketUpdate(target.key)
  } else if (target.kind === 'autopilot') {
    openAutopilot()
  } else if (target.kind === 'timesheet') {
    navigateTo('timesheet')
  } else if (target.kind === 'schedules' && !remote) {
    navigateToSettings('work')
  } else if (target.kind === 'workspace' && !remote) {
    navigateToWorkspace(target.tab, target.session)
  } else if (target.kind === 'teams' && !remote) {
    navigateToWorkspace(target.key, null, target.conversationId)
  } else if (target.kind === 'board') {
    // The board shows the tab (Available, or the one holding the row) and scrolls to the row.
    navigateToBoard({ view: target.view ?? null, key: target.key })
  } else {
    navigateTo('tickets')
  }
}
