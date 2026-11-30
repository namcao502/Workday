# UX review of the whole client

A full UX pass over `packages/client`, after the UI consistency waves. Report first, fixes in waves the user approves.
Nothing here changes code until a wave is approved.

## Goal

Find where the app is slow, unclear, risky or unreachable for its one real user (a developer on Windows, desktop shell
and phone), and rank each finding P0 to P3 with a concrete fix.

## Scope

| Area | Surfaces |
|---|---|
| Shell | Sidebar, top bar, phone tab bar, notice bell and toasts, shell confirm dialog, connection status, error boundary |
| Tickets | Board views (Working, Available, Done, Dismissed), To do, search and Add, row menu, PR pills, ticket update dialog, Ready to Test, Take / Hide |
| Workspace | Tabs, ticket info bar, Changes (diff, PR comments), Files, Teams (thread, composer, analysis panel), Claude chat (composer, `/` and `@`, requests, rewind, quote/copy), cleanup and folder picker dialogs |
| Timesheet | Worked on, entry row, Log now and the menu, week table, day cards, edit hours, queue |
| Insights | Range picker, totals, By day chart, report table and detail, copy / CSV |
| Settings | Every section, search, phone list mode, backup / import, pairing, remote devices |
| Remote | Pair page on a phone |

## Method

### 1. Test data

The scratch server has no integrations, so most surfaces are empty. A Playwright harness under `%LOCALAPPDATA%\Temp\rev\ux\`
(not committed) intercepts `/api/*` with `page.route` and serves fixture JSON shaped by the types in `@workday/core`
(`WorkView`, `TimesheetView`, `TicketReport`, chat, Teams). Fixtures cover a normal day, an empty state, an error
state and a heavy state (many tickets, long names, Vietnamese text).

### 2. Heuristic review (per surface)

Nielsen's ten heuristics, applied surface by surface with screenshots:

1. Visibility of status: every action shows progress and result.
2. Match with the real world: labels in the user's words (Jira, HRM, TSC terms kept as the user knows them).
3. User control: undo, cancel, Esc, back.
4. Consistency: same action, same name and place everywhere.
5. Error prevention: confirm only what is hard to undo; disable what cannot run, and say why.
6. Recognition over recall: no hidden gestures without a visible hint.
7. Flexibility: keyboard shortcuts for frequent work.
8. Minimal design: nothing on screen that does not help the current task.
9. Error recovery: every error says what happened and what to do.
10. Help: the Guide covers what the UI cannot say itself.

### 3. Task walkthroughs

Count steps, clicks and waits; note every point where the user must guess.

- Start the day: open the app, read To do, act on the first item.
- Take a ticket from Available, Start it, work with Claude, answer a permission request, Ready to Test.
- Answer a PR comment and a Teams message from their notices.
- Log hours: queue from Worked on, fix a missing day in the week table, mark a day off.
- Read Insights for last week and copy it as markdown.
- First run: an empty config, from the empty states to a working Jira and timesheet.
- Phone: pair, read notices, answer Claude.

### 4. Keyboard and focus (automated)

Playwright tabs through each surface and records the focus order, unreachable controls, focus traps, focus lost after a
dialog closes, and Esc / Enter behaviour.

### 5. Accessibility (automated + manual)

- `axe-core` scan of every surface in light and dark, with and without a season. Needs `axe-core` (and
  `@axe-core/playwright`) as a dev dependency of `@workday/e2e`: asks the user before installing.
- Contrast of text and accent on every season tint, light and dark.
- Icon-only buttons have names; live regions for toasts and status lines.
- Touch targets at least 44px on the phone layout.

### 6. Responsive

Screenshots at 390px (phone), 768px and 1280px: clipping, horizontal scroll, crowded top bars, tab bar labels.

### 7. Copy

Button labels say the action, errors say the fix, no term used two ways, en and vi read naturally.

## Deliverable

`docs/ux-review/report.md`: a score per heuristic, findings ranked P0 to P3 with screenshot, location (`file:line`),
and fix, grouped into waves:

- Wave 1: errors and feedback (P0/P1: lost actions, silent failures, unclear errors).
- Wave 2: keyboard and accessibility.
- Wave 3: flows (fewer steps on the daily tasks).
- Wave 4: phone layout and copy polish.

Screenshots stay in `%LOCALAPPDATA%\Temp\rev\ux\` and are opened for the user, not committed.

## Order and checkpoints

| Step | Output | Checkpoint |
|---|---|---|
| 1. Fixture harness | Every surface renders with data | Show a contact sheet of all surfaces |
| 2. Automated checks (keyboard, axe, responsive) | Raw findings | Ask before installing axe-core |
| 3. Heuristic review and walkthroughs | Findings with screenshots | |
| 4. Report | `report.md` + contact sheets | User picks the waves |
| 5. Waves | One commit per wave, tests and build green | User reviews each wave |

## Out of scope

- The desktop shell's native parts (tray, Windows notifications) beyond what the page shows.
- Server behaviour, unless a UX finding traces to it; then it is listed, not fixed in the review.
- Visual style, done in the consistency waves.
