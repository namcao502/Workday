import { Disclosure } from '@heroui/react'
import { useAccess } from '../api/useMe.js'

interface AdvancedDisclosureProps {
  readonly title: string
  readonly children: React.ReactNode
}

// Collapsed by default, but open where nothing can be pressed (ReadOnlyArea on a phone).
// The trigger is a button named after the title.
export function AdvancedDisclosure({
  title,
  children,
}: AdvancedDisclosureProps): React.JSX.Element {
  return (
    <Disclosure defaultExpanded={useAccess().mode === 'remote'}>
      <Disclosure.Heading>
        <Disclosure.Trigger className="press-flat flex w-full items-center justify-between rounded-lg px-2 py-1 text-sm font-medium">
          {title}
          <Disclosure.Indicator />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="flex flex-col gap-3 px-2 pt-2">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  )
}
