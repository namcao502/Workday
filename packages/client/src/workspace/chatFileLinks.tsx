import { createContext, useContext, useMemo, useState } from 'react'
import { useAccess } from '../api/useMe.js'
import { useFiles } from '../api/useWorkspace.js'
import { revealInExplorer, type RevealOutcome } from '../api/workspaceApi.js'
import { t } from '../i18n.js'
import { ctrlLinkHint, openLinkOnCtrl } from '../ui/ctrlLink.js'
import { openWorkspaceFile, pcPathOf, resolveFileLink, type FileLinkTarget } from './fileLinks.js'
import { Tip } from '../ui/Tip.js'

interface FileLinks {
  readonly resolve: (raw: string) => FileLinkTarget | null
  readonly open: (target: FileLinkTarget) => void
}

const FileLinksContext = createContext<FileLinks | null>(null)

// The chat of one workspace tab: its links and path-like code open that tab's files.
export function ChatFileLinks({
  tabId,
  children,
}: {
  readonly tabId: string
  readonly children: React.ReactNode
}): React.JSX.Element {
  const { data } = useFiles(tabId)
  const links = useMemo<FileLinks>(
    () => ({
      resolve: (raw) => resolveFileLink(raw, data ?? []),
      open: (target) => {
        openWorkspaceFile(tabId, target)
      },
    }),
    [data, tabId],
  )
  return <FileLinksContext.Provider value={links}>{children}</FileLinksContext.Provider>
}

// A markdown link: a file of the tab opens in Files on a plain click; a web link keeps Ctrl+click.
export function ChatLink({
  href,
  children,
}: {
  readonly href?: string | undefined
  readonly children?: React.ReactNode
}): React.JSX.Element {
  const links = useContext(FileLinksContext)
  const target = href === undefined || links === null ? null : links.resolve(href)
  if (target !== null && links !== null) {
    return (
      <Tip className="inline" content={t('workspace.openInFiles')}>
        <a
          href={href}
          onClick={(event) => {
            event.preventDefault()
            links.open(target)
          }}
        >
          {children}
        </a>
      </Tip>
    )
  }
  return (
    <Tip className="inline" content={ctrlLinkHint()}>
      <a href={href} target="_blank" rel="noreferrer noopener" onClick={openLinkOnCtrl}>
        {children}
      </a>
    </Tip>
  )
}

// Inline code naming a file of the tab ("src/app.ts:42") opens it; any other full path on the PC shows in
// Explorer; any other code stays plain. A code block's text ends with a newline, so blocks never become links.
export function ChatCode({
  className,
  children,
}: {
  readonly className?: string | undefined
  readonly children?: React.ReactNode
}): React.JSX.Element {
  const links = useContext(FileLinksContext)
  const text = typeof children === 'string' && !children.includes('\n') ? children : null
  const target = text === null || links === null ? null : links.resolve(text)
  if (target === null || links === null) {
    const pcPath = text === null ? null : pcPathOf(text)
    return pcPath === null ? (
      <code className={className}>{children}</code>
    ) : (
      <PcPathCode path={pcPath} className={className}>
        {children}
      </PcPathCode>
    )
  }
  return (
    <Tip className="inline" content={t('workspace.openInFiles')}>
      <button
        type="button"
        className="cursor-pointer text-accent hover:underline"
        onClick={() => {
          links.open(target)
        }}
      >
        <code className={className}>{children}</code>
      </button>
    </Tip>
  )
}

// A full path on the PC: a click selects it in Explorer. A phone cannot open the PC's Explorer, so there it
// stays text; a path with nothing left to show is struck through, and a failed request only says so.
function PcPathCode({
  path,
  className,
  children,
}: {
  readonly path: string
  readonly className?: string | undefined
  readonly children?: React.ReactNode
}): React.JSX.Element {
  const isRemote = useAccess().mode === 'remote'
  const [outcome, setOutcome] = useState<RevealOutcome>('shown')
  const isGone = outcome === 'missing'
  if (isRemote) {
    return <code className={className}>{children}</code>
  }
  return (
    <Tip
      className="inline"
      content={
        isGone
          ? t('workspace.pathNotFound')
          : outcome === 'failed'
            ? t('workspace.explorerFailed')
            : t('workspace.showInExplorer')
      }
    >
      <button
        type="button"
        data-failed={outcome === 'failed' ? 'true' : undefined}
        className={`cursor-pointer hover:underline ${isGone ? 'text-muted line-through' : 'text-accent'}`}
        onClick={() => {
          revealInExplorer(path)
            .then(setOutcome)
            .catch(() => {
              setOutcome('failed')
            })
        }}
      >
        <code className={className}>{children}</code>
      </button>
    </Tip>
  )
}
