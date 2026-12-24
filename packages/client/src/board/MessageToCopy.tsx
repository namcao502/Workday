import { CopyButton } from '../ui/CopyButton.js'

// A prepared message with its copy button always in sight: copying is the one thing to do with it.
export function MessageToCopy({ text }: { readonly text: string }): React.JSX.Element {
  return (
    <div className="flex items-start gap-2 rounded-lg bg-surface-secondary p-3">
      <p className="m-0 max-h-56 min-w-0 flex-1 overflow-y-auto text-sm whitespace-pre-wrap wrap-anywhere">
        {text}
      </p>
      <CopyButton text={text} className="shrink-0" />
    </div>
  )
}
