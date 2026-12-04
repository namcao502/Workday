import { CopyButton } from './CopyButton.js'

interface CopyBlockProps {
  readonly text: string
  readonly children: React.ReactNode
}

// A block of code or quoted text with a copy button in its corner, shown on hover or focus. The button sticks to
// the top of the scrolled view, so a long block can be copied without scrolling back to its start; the layer
// over the block lets it stop at the block's end, and lets the clicks through to the text.
export function CopyBlock({ text, children }: CopyBlockProps): React.JSX.Element {
  return (
    <div className="group relative">
      {children}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-end p-1">
        <div className="pointer-events-auto sticky top-1">
          <CopyButton
            text={text}
            className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
          />
        </div>
      </div>
    </div>
  )
}
