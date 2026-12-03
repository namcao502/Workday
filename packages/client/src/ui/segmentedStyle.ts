// One look for every row of side-by-side choices (Changes / Files / Teams, Working / Done, Source / Rendered).
export const SEGMENT_GROUP =
  'flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-lg bg-surface-secondary p-0.5'

// For a row whose choices should all stay in sight: a narrow screen wraps it onto a second line.
export const SEGMENT_GROUP_WRAP =
  'flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg bg-surface-secondary p-0.5'

// pointer-coarse: a finger needs about 40px; a mouse keeps the compact 28px.
const SEGMENT =
  'flex h-7 pointer-coarse:h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm'

export function segmentClass(selected: boolean): string {
  return selected
    ? `${SEGMENT} segment-on bg-surface shadow-surface`
    : `${SEGMENT} text-muted hover:bg-surface hover:text-foreground`
}
