# UX review report

Method and scope: [plan.md](plan.md). Fixture harness, contact sheets and raw output stay in
`%LOCALAPPDATA%\Temp\rev\ux\` (not committed). Checked: 18 surfaces in light and dark, axe in six theme/season
pairs, a keyboard walk per surface, phone touch targets, 768px shots, and 20 walkthroughs, including failing,
slow and first-run cases.

Re-scan on 2026-12-01, after the four waves: the same harness, with phone shots on a touch screen. axe ran on
light/dark and on six theme/season pairs; the season accents were also checked on all nine light seasons. Wave 5
then fixed the leftovers it found (21, 22, 23, 26), checked again with axe and 768px shots.

## Scores (0 to 4)

| # | Heuristic | Before | After | Main gap now |
|---|---|---|---|---|
| 1 | Visibility of status | 2 | 4 | Every page's failed read says why with Retry; slow actions disable and spin the bell |
| 2 | Match with the real world | 4 | 4 | Jira, HRM, TSC and PR terms as the user knows them |
| 3 | User control | 3 | 3 | Esc closes every dialog and menu and focus returns; Done has Reopen; no undo toast |
| 4 | Consistency | 3 | 4 | One confirm tone rule, one load-error card, one top-bar layout below 1024px |
| 5 | Error prevention | 3 | 4 | Red only on hard-to-undo confirms; Log now stays disabled until a key is typed |
| 6 | Recognition over recall | 3 | 3 | Row actions sit in a menu; the page shortcuts are listed in the Guide only |
| 7 | Flexibility | 2 | 4 | Alt+1 to Alt+5 switch pages; Alt+W jumps to the next Claude session waiting on you |
| 8 | Minimal design | 3 | 4 | The first-run Timesheet waits for TSC and HRM before it shows the week table |
| 9 | Error recovery | 1 | 3 | Every failure checked says what happened; a bare server error (500) names no next step |
| 10 | Help | 3 | 3 | The Guide covers each area; first-run empty states point to Settings or Tickets |
| | **Total** | **27/40** | **36/40** | |

## Status after the waves

All 20 findings below and leftovers 21, 22, 23 and 26 are fixed, verified by tests and by the re-scan. Left open:
one axe warning on the Teams conversation Select (24) and the 28px ticket keys (25). The status of each finding
is in the Waves table at the end.

| Check | Before | After |
|---|---|---|
| axe hits, light theme without a season | 26 (color contrast, `tablist`, names, headings, empty headers, scroll regions) | 1 (24) |
| axe, light seasons | Winter 3.2:1, autumn 3.17:1 on the accent tint | None on the nine light seasons |
| Phone controls under 24px | Workspace tabs 20px, "N steps" 16px, clear search 20px | None; ticket keys stay 28px (25) |
| Failure walkthroughs | 3 silent, 2 misleading | Each says why; reads offer Retry |
| 768px | Workspace unusable, ticket summary "B..." | Sidebar as icons, one Workspace pane, ticket cards, top-bar controls on their own wrapping row |

### Found by the re-scan (P3)

| # | Finding | Where | Fix | Status |
|---|---|---|---|---|
| 21 | A failed Insights read shows a red line with no Retry, unlike the `LoadError` card on the other pages | `insights/InsightsPage.tsx:99` | Use `LoadError` when there is no report yet | Fixed: `LoadError` with Retry; a kept report still shows the line above it |
| 22 | At 768px the top bar crowds: the Tickets view switch and the Insights ranges scroll and cut their labels; workspace tab names show "MD..." | Page top bars | Move the view switch under the title below 1024px | Fixed: below 1024px the controls sit on a row under the title and wrap; workspace tab names still ellipsize, with the full name in a tooltip |
| 23 | On the phone a markdown table in the chat breaks file names mid-word (`LabelServi ceTests.cs`) | Chat markdown tables | Let the table scroll sideways, and do not break inside code | Fixed: code in a cell stays whole, the table scrolls and takes keyboard focus |
| 24 | axe still flags the Teams conversation Select (label-content-name-mismatch). Its name per the spec is the shown conversation plus "Conversation" (a test checks it); axe does not follow an `aria-labelledby` that points inside the trigger | `workspace/teams/TeamsPanels.tsx` | None needed; recheck after a HeroUI or axe update | Open (axe limitation) |
| 25 | Ticket key chips are 28px tall on the phone | Board cards | Meets WCAG 2.2 AA (24px); grow with `pointer-coarse` if they prove hard to hit | Open (by choice) |
| 26 | No key for the next waiting Claude session (left from 17) | Shell | `Alt+W` to the next session with a request | Fixed: Alt+W, listed in the Guide |

## Findings

### P1

| # | Finding | Where | Fix |
|---|---|---|---|
| 1 | A failing read (500) on Tickets, Timesheet or Workspace leaves the skeleton up for good, even after the 3 retries | `board/BoardPage.tsx`, `timesheet/TimesheetPage.tsx`, `workspace/WorkspacePage.tsx`: no `isError` branch | One shared `PageError` (message + Retry) shown when the page's main query errors |
| 2 | Row menu actions (Done, Dismiss, Reopen, Start...) fail silently | `board/BoardPage.tsx:127` (`act` has no `onError`, nothing renders `act.isError`) | Show `actionErrorText(act.error)` next to the poll error line |
| 3 | Answering a Claude request (Allow, Deny, a question) fails silently: the card stays with no message, so the user clicks again and waits | `workspace/ChatView.tsx:293` (`settle` swallows the error) | Keep the refetch, and set an inline error on the request card |
| 4 | Status colors fail contrast: danger 3.47:1 (dark 3.39), warning 1.98:1, success 2.13:1 (1.88:1 on the success tint). Affects overdue and due-soon dates, P2, Ready to Test, HRM/TSC cells | HeroUI default `--danger/--warning/--success` (not set in `styles/app.css`) | Darker text tokens for light and lighter ones for dark, used for text only; keep the fills |

### P2

| # | Finding | Where | Fix |
|---|---|---|---|
| 5 | Every confirm dialog uses the danger button, so non-destructive Take and Move to Ready to Test look like deletes | `ui/ConfirmDialog.tsx:37` | A `tone` prop: `danger` only for Recreate worktree, Clear queue and device removal |
| 6 | Insights says "Could not reach the Workday server" for any error without a code, including a server 500 | `api/useWork.ts:34` | Split the two cases: no response vs a server error |
| 7 | Log now failing shows only "Request failed", with no next step | Timesheet log input | Map the queue error codes; otherwise say the entry stays in the queue |
| 8 | At 768px the sidebar stays expanded (the narrow layout starts at 719px). The Workspace becomes unusable: the composer wraps one word per line, the file tree is unreadable and the tabs show "MD...". Ticket summaries collapse to one letter, and the Insights and Appearance controls are cut | `shell/useNarrow.ts:3`, `Shell.tsx` | Collapse the sidebar to icons below ~1024px; let the Workspace stack its panes below ~900px |
| 9 | `tablist` holds non-tab children (close, +), which is the critical axe rule | `workspace/WorkspaceTabs.tsx:112`, `workspace/ClaudePane.tsx:40` | Move the close and + buttons out of the tablist element, or drop the tab roles |
| 10 | Phone touch targets 16-28px: workspace tabs 20px, "4 steps" 16px, clear search 20px, board view tabs and ticket keys 28px, day headers 24px | Phone layout | At least 40px hit areas on the phone (padding or `::before` extension) |
| 11 | Winter and autumn accent on the accent tint: 3.2:1 (active sidebar item), 4.1:1 on the primary button | `styles/season.css` accents | Darken the winter and autumn accent one step in light mode |
| 12 | Diff and code blocks scroll but are not keyboard-reachable | DiffView, chat `pre` | `tabIndex={0}` plus an `aria-label` on the scroller |

### P3

| # | Finding | Where | Fix |
|---|---|---|---|
| 13 | Muted text on the accent-soft selected row in dark mode: about 4.25:1 | `--ink-muted` dark | Raise muted a little on `aria-selected` rows |
| 14 | Syntax colors on added-line backgrounds: 3.1-4.3:1 | hljs theme in diff | Reduce the added-line tint, or use a darker comment color |
| 15 | Accessible names do not contain the visible text (axe label-content-name-mismatch) | Tickets, Teams (react-aria ids) | Put the visible text first in `aria-label` |
| 16 | Heading levels skip in the Workspace; the menu and dot columns have empty `<th>` | Workspace panes, BoardTable, week table | `h2` before `h3`; add `sr-only` header text |
| 17 | No page shortcuts (for example `Alt+1..5`, or `G` then `W`), and no "next waiting Claude" key | Shell | Add a few shortcuts and list them in the Guide |
| 18 | First run Timesheet shows red "HRM missing 8h" warnings while HRM is not connected | TimesheetPage | Hide the coverage warnings until HRM/TSC is connected |
| 19 | The empty Workspace state is a left-aligned line, unlike the centered empty cards elsewhere | WorkspacePage | Use the shared empty-state card with "Open a ticket" and "Open a folder" |
| 20 | Phone bell: "Unread" wraps onto two lines beside each notice | Notice list row | Use a dot only, with the word kept for screen readers |

### By design (not findings)

- No focus ring on buttons and tabs (`styles/app.css:525`), the user's choice. The cost: a keyboard user cannot
  see where focus is on ticket keys, tabs and timesheet cells. Text fields keep their ring.

## What works

- Start the day is one click: To do "Open" lands on the waiting session with the request in view.
- Slow actions disable their buttons and spin the bell; there are no double submits.
- Esc closes every dialog and menu, and focus returns to the trigger.
- First-run empty states say what is missing and link to the right Settings section.
- The Settings phone list mode and the phone notice flow (bell, tap, session) work well.

## Waves

| Wave | Findings | Status |
|---|---|---|
| 1. Errors and feedback | 1, 2, 3, 6, 7 | Done: `LoadError` (reason and Retry), inline action errors, coded server errors kept |
| 2. Accessibility | 4, 9, 11, 12, 13, 14, 15, 16 | Done: status text tokens, light accents at L 0.46-0.48, button groups with `aria-current` |
| 3. Flows | 5, 17, 18, 19 | Done: confirm `tone`, Alt+1 to Alt+5, week table waits for TSC/HRM, empty-state cards |
| 4. Phone and tablet | 8, 10, 20 | Done: compact layout below 1024px, `pointer-coarse` sizes, `sr-only` unread label |
| 5. Leftovers | 21 to 26 | Done: 21, 22, 23, 26; 24 and 25 left open on purpose |
