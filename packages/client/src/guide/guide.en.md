Workmate puts your Jira tickets, pull requests, Claude and Teams threads in one window, and logs your hours to **HRM** and
**TSC** every day.

## Getting around

- **Sidebar**: Tickets, Workspace, Timesheet, Settings. **Alt+1** to **Alt+4**
  open them in that order; **Alt+W** jumps to the next Claude session waiting on you. **Ctrl+K** goes to a ticket, tab,
  page or setting: type part of its name, then Enter.
- **Top bar**: the page's name and main controls; the **⋮** at its end holds what is used less.
- **Bell** (top right): every notice. While a job runs in the background the bell spins and the job sits under **Running
  now**.
- **?** lists every keyboard shortcut (also the **Keyboard shortcuts** button above). **Esc** clears the field you are
  typing in. In the app window **F5** reloads the data, not the page. Hover almost anything for details.

## Tickets

Three views in the top bar, **Working**, **Available** and **Done**; **Dismissed** is in the **⋮** menu.

- **To do** (the top row, only when there is something): what waits for you, by ticket, one button each. For example Claude waiting, a new Teams message,
  PR comments, a blocked PR, a QC bug, a PR to review, an overdue ticket. A Teams message unanswered for over 30 days
  leaves the list but stays in the Workspace.
- **Search**: filters every view. Type a ticket key or paste a Jira link that is not on the board, then press **Add**. For a
  sub-branch with no ticket of its own, type the branch name (`MDP-9430-phase-2`).
- **⋮ > Check now**: reads Jira and the PRs at once. Otherwise the app reads them every few minutes.
- Each row: key, priority, summary, PR, status, days waited, date, ⋮ menu. The date is the due date, or the ETA when there is
  none; hover it for both.
- **PR button**: a plain **PR 2** only waits for a review. Any other state is spelled out; the dot is the worst state of the ticket's PRs, the orange number counts open comments. Click to see each PR.
- **Start**: creates the worktree, opens the ticket tab with Claude running the start command, and queues the ticket for
  today's hours. A ticket newly assigned to you starts by itself at the next check (turn it off in Settings > Work >
  Workspace).
- **Ready to Test**: rarely needed. Once the dev PR merges, the app walks the ticket up the flow, and moves it to Ready to
  Test when the dev deploy finishes. It tells you either way.
- A sub-task says **part of** its parent, which opens in Jira; sub-tasks of one parent stand together in their group.
- **Available**: unassigned tickets in the month's epics, best first. **Take** assigns one to you, **⋮ > Hide** drops it from the
  list. A dot on this view means an urgent ticket you have not seen.

## Workspace

Each ticket you open is a tab. The **☰** button at the start of the top bar lists them, with what each is about. A
middle click on one closes it (asked first; a touch screen has a **Close** row). A mark on the button means Claude works or waits in another tab. Its last
row, **Open a ticket or folder**, opens a ticket in progress, Claude in the dev repo,
a folder you used before (× or **Delete** drops it from the list) or another folder.

- **Top bar**: key, summary, status, due, ETA, hours logged, PR button, **Ready to Test**.
- The page is the chat with Claude. **Changes**, **Files** or **Teams** in the top bar opens that view beside it:
  - **Changes**: the ticket's diff and PR comments. Click 💬 next to a line to read the comment in place. The menu next to
    Refresh shows one PR alone. **Alt+↑** and **Alt+↓** move to the previous or next file.
  - **Files**: docs and files in the worktree, markdown rendered.
  - **Teams**: read and answer the ticket's threads, attach files (paper clip, paste or drag). On a new message Claude
    suggests replies.
- Drag the middle line to resize (double-click for the default). **«** closes the view; **⋮ > Hide chat** gives it
  the whole page.
- Your messages are on the right, the answers below them; an older one folds to a line, a click opens it. The time and
  **Go back to here** show while you point at it. While Claude works one line tells its step; a click on the count opens
  all of them. The round button is **Stop** until you type, then **Send**; **Esc** always stops.
- **Claude**: type `/` for commands and skills, `@` for files, `/resume` to reopen an earlier chat. Select text to **Quote**
  or **Copy** it.
- **⋮ > New Claude session** opens another Claude in the same worktree. Automatic work (PR comments, Teams) always goes to the first **Claude**.
- New PR comments or a conflict: the app hands them to the ticket's Claude to fix, push and reply once it is free.
- **Ctrl+F** finds text in Changes, Files and Teams.

## Timesheet

Tickets in the **queue** are logged to HRM and TSC at 6:00 PM by themselves (change it in Settings > Connections > Timesheet).

- **WORKED ON**: tickets you touched that day (commits, Claude) with estimated hours. Click one, or **Queue all**, to queue it.
- **Entry**: in the picked day's card. Click a day, type a ticket, press Enter. For a weekend: **⋮ > Another day...**. A green dot means the ticket exists in Jira, red that it does not.
  A warning mark means it is not yours.
- **Log now** (once a ticket is typed): logs at once instead of waiting. HRM takes no hours for today before 6 PM.
- **⋮** menu: **Read again**, links to TSC and HRM, **Log OFF...**, **Log now: TSC only**, **Log now: HRM only**, **Clear queue...**.
- **Hours on a card**: green ✓ is complete, red is missing, dashed is not due yet, purple stripes are days off. The red line below lists the missing days.
- **Day cards**: logged, queued (edit hours or remove tickets here), off, or nothing logged.
- At auto-log time, if today has nothing queued, the app sends a reminder and the Timesheet page shows it (not on days
  off).
- The red number in the sidebar counts days that need you. Hover it for the reasons.

### Report

The **Report** view: what you worked on over a date range, by ticket.

- Pick a range: **This week**, **Last week**, **This month**, **Last month** or **Custom**.
- Totals: tickets, hours (from HRM), Claude tokens, commits, files.
- **By day** chart: hours and tokens per day.
- Table: one row per ticket. Click a summary to see what Claude used (skills, tools, subagents, compacts, API errors).
- **Copy markdown** and **Export CSV...** to share the report.

## Notifications

- Every notice goes to the **bell**. While the window is open, a short **toast** shows under it too.
- Click a notice with a **›** to go where it points; that spot flashes for a few seconds.
- Each kind of notice has its own channels: toast, desktop, phone. Pick them in **Settings > Notices**.
- The phone gets a notice only while you are away from the PC (Windows locked, idle, or the app closed), or when one
  stays unread on the PC too long. Change it in **Settings > Notices > Phone and PC**.
- A notice is read once you look at what it points to. Read notices clear after 1 day, unread ones after 7.

## Colors and marks

| Mark                  | Meaning                                                       |
| --------------------- | ------------------------------------------------------------- |
| Red                   | Broken or late: overdue, build failed, conflict, QC sent back |
| Orange                | Needs attention: due soon, needs fixes, open comments         |
| Green                 | Done or merged                                                |
| Purple                | On the way to Ready to Test: in review or test                |
| Blue                  | With you                                                      |
| Grey                  | Paused, unknown or not read yet                               |
| Red number in sidebar | New work, Claude waiting, days to log, or an error to look at |
| Mark on ☰ or a tab   | Claude there works, is done, or (red dot) waits for you       |

Priority (P) and ETA are information only and never colored.

## Settings

The menu on the left holds the groups, the tabs on top the settings of one; the search box on top finds a setting by name or content ("jql", "vpn"). A green dot means
set up.

- **General**: appearance (theme, language), backup and moving PCs.
- **Notices**: what pops up where, and when the phone gets it.
- **Connections**: Jira, Azure DevOps, Teams, timesheet (HRM, TSC, auto-log time). **Check** tests what you typed before you **Save**. If Teams is signed out,
  press **Sign in to Teams**.
- **Work**: workspace (repos, start command), public holidays, schedules, agent.
- **Phone**: VPN and Dev Tunnels; each has a **Devices** card to pair and manage the phones that come in that way. Dev Tunnels: run `winget install Microsoft.devtunnel`,
  press **Sign in** and enter the code, press **Create tunnel**, then sign in to Microsoft on the phone with the same account
  and pair once. A phone does all the daily work, but tokens, backups, pairing and remote access setup change on the PC
  only. A device unused for 30 days is unpaired and has to pair again.

## Moving to another PC

Install first: **Microsoft Edge**, **Claude Code** (signed in), **Git**, **Node 22** and a clone of the dev repo.

1. Old PC: **Settings > General > Backup & move to another PC > Export**, pick a password (8+ characters).
2. New PC: same place, pick the file, type the password, **Import**, then **Restart now**.
3. Sign in to TSC again (**Connections > Timesheet**) and Teams (**Connections > Teams**). Sign-ins do not travel in the file.

Keep the file and the password apart: anyone with both can read your tokens. With no backup, fill in Jira (URL, email, API
token) and Timesheet; leave the rest at the defaults.

## Another project or company

Start with an empty `%AppData%\Workmate`. Do not copy someone else's, or the app signs in to their accounts. Then fill in:

- **Jira**: site, email, token, ticket key prefix; status names under **Advanced**.
- **Azure DevOps** and **Teams**: leave empty if you do not use them.
- **Timesheet**: HRM and TSC are NOIS systems; leave them empty elsewhere.
- **Public holidays** and the dev repo.

The app still assumes Jira and Azure DevOps, two PRs per ticket (`<KEY>` into `main`, `<KEY>-dev` into `development`), and
notes in `<dev repo>/docs/<KEY>/`. Change the time zone with `"timeZone"` in `config.json`.

## Tips

- **Update ready** in the top bar means something newer is waiting. **Settings > General > Version** says what, and what to do.
- After a restart every tab continues its Claude chat.
- Days follow the configured time zone, so near midnight the date can differ from yours.
