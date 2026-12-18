// The hairline every control draws (fields, secondary buttons): the grey fill alone barely parts from the page.
const CONTROL_EDGE = 'shadow-[inset_0_0_0_1px_var(--paper-line-strong)]'

// One look for every row of side-by-side choices (Changes / Files / Teams, Working / Done, Source / Rendered).
export const SEGMENT_GROUP = `flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-secondary p-0.5 ${CONTROL_EDGE}`

// For a row whose choices should all stay in sight: a narrow screen wraps it onto a second line.
export const SEGMENT_GROUP_WRAP = `flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-secondary p-0.5 ${CONTROL_EDGE}`

// The chosen segment, also used by the Workspace tabs.
export const SEGMENT_SELECTED = `segment-on bg-surface ${CONTROL_EDGE}`

// pointer-coarse: a finger needs about 40px. A mouse gets 32px, which the group's 2px padding makes 36px:
// the height of a default button, an input and a select, so a row of them lines up.
const SEGMENT =
  'flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm'

export function segmentClass(selected: boolean): string {
  return selected
    ? `${SEGMENT} ${SEGMENT_SELECTED}`
    : `${SEGMENT} text-muted hover:bg-surface hover:text-foreground`
}
