import { Chip } from '@heroui/react'

interface KeyPillProps {
  readonly ticketKey: string
  readonly url: string
}

export function KeyPill({ ticketKey, url }: KeyPillProps): React.JSX.Element {
  return (
    <button
      type="button"
      // Read by the right-click menu (ui/contextMenu.ts); an empty url gives no Jira items.
      data-ticket-key={ticketKey}
      data-ticket-url={url}
      className="key-pill-button cursor-pointer whitespace-nowrap rounded hover:opacity-80"
      onClick={() => {
        window.open(url, '_blank', 'noopener')
      }}
    >
      <Chip
        size="lg"
        color="accent"
        className="key-pill h-7 whitespace-nowrap px-3 text-sm font-medium"
      >
        {/* A key is capitals and digits: trimmed to cap height it centers on what shows, not on the line box. */}
        <span className="[text-box:trim-both_cap_alphabetic]">{ticketKey}</span>
      </Chip>
    </button>
  )
}
