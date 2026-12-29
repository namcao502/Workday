import { sessionLabel, type WaitReason, type WaitRequest, type WorkspaceTab } from '@workmate/core'
import type { NoticeInput } from './noticeService.js'

function folderName(folder: string | null): string {
  if (folder === null) {
    return 'Dev repo'
  }
  const parts = folder.split(/[\\/]/).filter((part) => part !== '')
  return parts[parts.length - 1] ?? folder
}

// Same subject as the Workspace's own desktop notice: the ticket key, else the terminal's folder.
export function claudeWaitNotice(
  session: string,
  tab: WorkspaceTab,
  wait: WaitReason,
  request: WaitRequest | null = null,
  title: string | null = null, // what the session is called
): NoticeInput {
  const place = tab.kind === 'ticket' ? tab.id : `Terminal ${folderName(tab.folder)}`
  // A second session of the tab says which one, as its button in the Claude pane does.
  const subject = session.includes('~') ? `${place} - ${sessionLabel(session, title)}` : place
  return {
    topic: 'claude',
    tone: 'info',
    event: {
      type: 'claudeWait',
      subject,
      wait,
      ...(request === null
        ? {}
        : { request: { id: request.id, toolName: request.toolName, detail: request.detail } }),
    },
    target: { kind: 'workspace', tab: tab.id, session },
    place: `session:${session}`,
  }
}
