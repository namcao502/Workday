import { useLayoutEffect, useRef, useState } from 'react'
import {
  SEGMENT_GROUP,
  SEGMENT_GROUP_WRAP,
  segmentClass,
  TAB_GROUP,
  TAB_GROUP_WRAP,
  tabClass,
} from './segmentedStyle.js'

interface Overflow {
  readonly left: boolean
  readonly right: boolean
}

const NO_OVERFLOW: Overflow = { left: false, right: false }
const FADE_LEFT = '[mask-image:linear-gradient(to_right,transparent,black_2rem)]'
const FADE_RIGHT = '[mask-image:linear-gradient(to_left,transparent,black_2rem)]'
const FADE_BOTH =
  '[mask-image:linear-gradient(to_right,transparent,black_2rem,black_calc(100%-2rem),transparent)]'

function fadeClass(overflow: Overflow): string {
  if (overflow.left && overflow.right) {
    return FADE_BOTH
  }
  return overflow.left ? FADE_LEFT : overflow.right ? FADE_RIGHT : ''
}

// Which edges hide a choice: a narrow screen scrolls the row, and the fade says there is more.
function useOverflow(group: React.RefObject<HTMLDivElement | null>): Overflow {
  const [overflow, setOverflow] = useState(NO_OVERFLOW)
  useLayoutEffect(() => {
    const element = group.current
    if (element === null) {
      return
    }
    function measure(): void {
      if (element === null) {
        return
      }
      const left = element.scrollLeft > 1
      const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 1
      setOverflow((current) =>
        current.left === left && current.right === right ? current : { left, right },
      )
    }
    measure()
    element.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      element.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [group])
  return overflow
}

interface SegmentedProps<Value extends string> {
  readonly label: string
  readonly value: Value | null // null: nothing chosen yet
  readonly options: readonly {
    readonly value: Value
    readonly label: string
    readonly dot?: boolean // a small badge after the label, e.g. something new in that view
  }[]
  readonly onChange: (value: Value) => void
  readonly wrap?: boolean // wrap onto a second line rather than scroll sideways
  readonly tabs?: boolean // switches what the page shows, rather than setting a value: drawn without the frame
}

// A single choice among a few; arrow keys move the choice.
export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
  wrap = false,
  tabs = false,
}: SegmentedProps<Value>): React.JSX.Element {
  const group = useRef<HTMLDivElement>(null)
  const rowClass = tabs ? TAB_GROUP : SEGMENT_GROUP
  const wrapClass = tabs ? TAB_GROUP_WRAP : SEGMENT_GROUP_WRAP
  const overflow = useOverflow(group)
  const selectedIndex = options.findIndex((option) => option.value === value)

  // Keep the chosen chip in sight within the row's own horizontal scroll. scrollIntoView would also scroll
  // the page vertically, which on mount yanks a tall settings page down to a segmented control below the fold.
  useLayoutEffect(() => {
    const row = group.current
    const button = row?.children[selectedIndex]
    if (row === null || !(button instanceof HTMLElement)) {
      return
    }
    const rowRect = row.getBoundingClientRect()
    const buttonRect = button.getBoundingClientRect()
    if (buttonRect.left < rowRect.left) {
      row.scrollLeft -= rowRect.left - buttonRect.left
    } else if (buttonRect.right > rowRect.right) {
      row.scrollLeft += buttonRect.right - rowRect.right
    }
  }, [selectedIndex])

  function move(from: number, step: number): void {
    const next = options[(from + step + options.length) % options.length]
    if (next !== undefined) {
      onChange(next.value)
    }
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={label}
      className={wrap ? wrapClass : `${rowClass} ${fadeClass(overflow)}`}
      data-overflow={overflow.left || overflow.right ? 'true' : undefined}
    >
      {options.map((option, index) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (selectedIndex === -1 && index === 0) ? 0 : -1}
            className={tabs ? tabClass(selected) : segmentClass(selected)}
            onClick={() => {
              onChange(option.value)
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                event.preventDefault()
                move(index, 1)
              } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                event.preventDefault()
                move(index, -1)
              }
            }}
          >
            {option.label}
            {option.dot === true ? (
              <span
                data-testid="view-dot"
                aria-hidden="true"
                className="size-2 rounded-full bg-danger"
              />
            ) : null}
          </button>
        )
      })}
    </div>
  )
}
