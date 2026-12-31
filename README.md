# Workmate

A developer's day in one window: Jira tickets, their pull requests, a Claude Code session per ticket, the Teams threads
about them, and the daily work log. It runs on your own Windows PC; nothing is hosted.

![Tickets, grouped by who they wait for](docs/images/tickets.png)

## What it does

**Tickets.** Your Jira board, grouped by who each ticket waits for, with the state of its pull requests. **Start** makes
the ticket's worktree and puts Claude on it.

**Workspace.** A tab per ticket: the chat with Claude, and beside it the ticket's changes, files or Teams thread.

![The chat beside the ticket's changes](docs/images/workspace.png)

**Timesheet.** Queue tickets for a day and they are logged to HRM and the TSC sheet at 6 PM. A report shows hours, Claude
use and commits per ticket.

![The week, a card per day](docs/images/timesheet.png)

**On your phone.** A paired phone gets the same app, and notifications, over a VPN or a Microsoft Dev Tunnel.

<p>
  <img src="docs/images/phone-tickets.png" width="240" alt="Tickets on a phone">
  <img src="docs/images/phone-chat.png" width="240" alt="The chat on a phone">
  <img src="docs/images/phone-timesheet.png" width="240" alt="The timesheet on a phone">
</p>

Also: desktop notifications, light and dark themes, English and Vietnamese, and a guide inside the app
(Settings > Guide). The screenshots use made-up data.

## Install

You need Windows 10 or 11 with Microsoft Edge, [Claude Code](https://claude.com/claude-code) signed in, git, and a clone
of the repo your tickets are about. In PowerShell, no admin rights needed:

```powershell
irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1 | iex
```

Run it again to update, or use **Update desktop app** in the tray menu. Uninstall it in Windows Settings > Apps; your
data stays in `%AppData%\Workmate`.

The setup is not code-signed. The script checks it against the SHA-256 digest GitHub reports, so it is as safe as the
GitHub account that published it.

## First steps

1. **Settings > Connections > Jira**: site address, email and an API token (id.atlassian.com > Security > API tokens).
2. **Settings > Work > Workspace**: the folder of your repo.
3. Optional, in **Settings > Connections**: Azure DevOps for pull requests, Teams, and the Timesheet (HRM and TSC).

## Privacy and security

- The server listens on this PC only (127.0.0.1). A phone gets in only after you pair it.
- Tokens are stored encrypted, and each is sent only to the address it was saved for.

## More

- [Setup and configuration](docs/setup.md): running from the source, settings, the desktop app, phone access, moving to
  another PC, using it for another project.
- [Development](docs/development.md): commands, tests, releases, how the code is laid out.
