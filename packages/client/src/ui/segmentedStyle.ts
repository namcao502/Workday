// The hairline every control draws (fields, secondary buttons): the grey fill alone barely parts from the page.
const CONTROL_EDGE = 'shadow-[inset_0_0_0_1px_var(--paper-line-strong)]'

// A value picked from a few (theme, effort): framed like the fields it stands among.
export const SEGMENT_GROUP = `flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-secondary p-0.5 ${CONTROL_EDGE}`

// For a row whose choices should all stay in sight: a narrow screen wraps it onto a second line.
export const SEGMENT_GROUP_WRAP = `flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-secondary p-0.5 ${CONTROL_EDGE}`

const SEGMENT_SELECTED = `segment-on bg-surface ${CONTROL_EDGE}`

// pointer-coarse: a finger needs about 40px. A mouse gets 32px, which the group's 2px padding makes 36px:
// the height of a default button, an input and a select, so a row of them lines up.
const SEGMENT =
  'flex h-8 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm'

export function segmentClass(selected: boolean): string {
  return selected
    ? `${SEGMENT} ${SEGMENT_SELECTED}`
    : `${SEGMENT} text-muted hover:bg-surface hover:text-foreground`
}

// Tabs that change what the page shows (Changes / Files / Teams, Working / Done): no frame, only the open one is filled.
export const TAB_GROUP = 'flex w-fit max-w-full gap-1 overflow-x-auto'
export const TAB_GROUP_WRAP = 'flex w-fit max-w-full flex-wrap gap-1 max-[719px]:gap-x-0'

const TAB =
  'flex h-9 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm transition-colors max-[719px]:px-2'

export function tabClass(selected: boolean): string {
  return selected
    ? `${TAB} bg-surface-secondary text-foreground`
    : `${TAB} text-muted hover:text-foreground`
}
