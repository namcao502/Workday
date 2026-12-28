import { useEffect, useState } from 'react'
import { t } from '../i18n.js'
import { splitPath } from './splitPath.js'
import { Tip } from './Tip.js'

const RESET_MS = 1500

// A path or name shown as text; a click copies it and the text says so for a moment.
export function CopyPath({ text }: { readonly text: string }): React.JSX.Element {
  const { name, folder } = splitPath(text)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) {
      return undefined
    }
    const timer = setTimeout(() => {
      setCopied(false)
    }, RESET_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [copied])
  return (
    <Tip className="block min-w-0 flex-1" content={`${text}\n${t('ui.clickToCopy')}`}>
      <button
        type="button"
        aria-label={copied ? undefined : text}
        className="list-row w-full truncate px-2 py-1 text-sm text-muted hover:text-foreground"
        onClick={() => {
          navigator.clipboard.writeText(text).then(
            () => {
              setCopied(true)
            },
            () => {
              setCopied(false)
            },
          )
        }}
      >
        {/* The name first: in a narrow bar the end is what gets cut. */}
        {copied ? t('ui.copied') : name}
        {copied || folder === '' ? null : (
          <span className="ml-1.5 text-xs opacity-70">{folder}</span>
        )}
      </button>
    </Tip>
  )
}
