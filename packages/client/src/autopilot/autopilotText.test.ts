import { expect, it } from 'vitest'
import { detailText } from './autopilotText.js'

const BACKSLASH = String.fromCharCode(92)

it("names a worktree by its repo folder, with either slash, and lists a day's tickets", () => {
  const pull = { ticketKey: 'MDP-1', action: 'pullBranch' } as const
  expect(
    detailText({
      ...pull,
      detail: ['C:', 'Project', 'Backend-DotNet', '.claude', 'worktrees', 'MDP-1'].join(BACKSLASH),
    }),
  ).toBe('Backend-DotNet')
  expect(detailText({ ...pull, detail: 'C:/Project/Portal/.claude/worktrees/MDP-1' })).toBe(
    'Portal',
  )
  expect(detailText({ ticketKey: 'd', action: 'logDay', detail: 'MDP-1,MDP-2' })).toBe(
    'MDP-1, MDP-2',
  )
  expect(detailText({ ticketKey: 'MDP-1', action: 'fixBuild', detail: 'https://x' })).toBeNull()
  expect(detailText(pull)).toBeNull()
})
