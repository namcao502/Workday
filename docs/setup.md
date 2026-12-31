# Setup and configuration

Back to the [README](../README.md).

- [Running from the source](#running-from-the-source)
- [Configuration](#configuration)
- [Windows desktop app](#windows-desktop-app)
- [Remote access from a phone](#remote-access-from-a-phone)
- [Moving to another PC](#moving-to-another-pc)
- [Another project or company](#another-project-or-company)

## Running from the source

To change Workmate yourself, install it with its source in a folder of yours:

```powershell
& ([scriptblock]::Create((irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1))) -Source "$HOME\Workmate"
```

This installs the app, installs git and Node 22 with winget if they are missing, clones (or pulls) the
repository into the folder, runs `npm ci` and `npm run build`, and sets `serverDir` in `%AppData%\Workmate\desktop.json`
so the app runs that server. Run it again to pull and rebuild. The tray's "Update desktop app" then rebuilds the shell
from the source too, which needs Rust (MSVC); without it, run the command above again.

By hand, with Node 22 (see `.nvmrc`):

```sh
npm install
npm run build
npm start   # then open http://127.0.0.1:4870
```

The desktop shell also needs **Rust** (`rustup set default-host x86_64-pc-windows-msvc`) and the **Visual Studio Build
Tools** with the C++ workload.

## Configuration

### Data directory

Everything the server writes lives in one folder:

- Windows: `%AppData%\Workmate`
- Linux and others: `$XDG_DATA_HOME/workmate`, default `~/.local/share/workmate`
- `WORKMATE_DATA_DIR` overrides both.

It holds `config.json` (the settings), `secrets.json` (tokens, encrypted with `master.key` beside it), `board.json`
and the other state files, the browser profiles for TSC and Teams, and the logs. Each JSON file is validated when
read and written atomically; a corrupt one is kept as `<file>.bad` and replaced by defaults, so it never stops the
server.

Most settings are edited in the app. `config.json` also holds a few that have no screen: `port` (default 4870),
`host` (`127.0.0.1` or `localhost`; anything else exits with "Remote access is not available yet") and `timeZone`
(default `Asia/Ho_Chi_Minh`).

### Environment variables

`npm start` and `npm run dev` read a `.env` file at the repo root when there is one (gitignored; never commit it).
All of these are optional overrides; secrets normally live in `secrets.json`, saved from Settings.

| Variable                  | Effect                                                                            |
| ------------------------- | --------------------------------------------------------------------------------- |
| `WORKMATE_JIRA_API_TOKEN` | Jira API token; wins over the saved one and locks its box in Settings             |
| `WORKMATE_HRM_API_KEY`    | HRM API key, the same way                                                         |
| `WORKMATE_ADO_PAT`        | Azure DevOps personal access token                                                |
| `WORKMATE_MASTER_KEY`     | base64 key for `secrets.json`; wins over `master.key` in the data dir             |
| `WORKMATE_MS_GRAPH_TOKEN` | a Microsoft Graph token that replaces the TSC sign-in (a machine with no display) |
| `WORKMATE_PORT`           | the port, over `config.json`                                                      |
| `WORKMATE_DATA_DIR`       | the data directory                                                                |

## Windows desktop app

```powershell
powershell -File deploy/windows/install-desktop.ps1
```

This builds the Tauri shell (`desktop/tauri`, Rust + WebView2) from this clone as an NSIS setup
(`npm run desktop:build:shell`, under a minute after a change) and installs it per user to `%LOCALAPPDATA%\Workmate`,
with a **Workmate** Start Menu shortcut and an entry in Settings > Apps; `-Remove` uninstalls it. When
`%AppData%\Workmate\desktop.json` has no `serverDir` yet, it sets it to this clone, whose server the app then runs. The
shell alone is enough for that; `-Bundled` builds the full release installer with the bundled server instead
(`npm run desktop:build`, several minutes, mostly packing its 13,000 files).

The app shows the UI in its own window, stays in the tray and starts the server. Which server it runs:

- **From source**, when `desktop.json` has a `serverDir` holding a built server (this script, or `install.ps1 -Source`):
  `node` from PATH runs that clone. The tray offers **Build & restart server** (after a `git pull`). **Update desktop
  app** pulls new commits from GitHub when there are any (not over uncommitted changes), runs `npm install` when
  `package-lock.json` changed, builds and restarts the server, and reinstalls the shell when `desktop/tauri` changed;
  with nothing new it rebuilds and reinstalls the shell from the clone.
- **Bundled** otherwise (the one-line install): the `node.exe` and server inside the install folder. **Update desktop
  app** asks GitHub for the latest release and, when it is newer, downloads the setup, checks its SHA-256 digest,
  installs it silently and reopens the app; a failed setup reopens the current one.

Either way the app looks for an update two minutes after it starts and every six hours, and shows a toast when it
finds one (once per update); clicking it starts **Update desktop app**. A failed check only goes to
`desktop/update.log` in the data dir.

The tray menu also has: open Workmate, start with Windows, restart the server if it stops, the server log, and quit.
Toasts show the notice itself as their title. The tray icon is a plain "W" drawn at run time, black or white to match
the taskbar theme; the app icon (`desktop/tauri/icons/icon.ico`) is generated by `desktop/tauri/scripts/make-icon.py`
(Pillow), and the generated file is committed.

### After updating the desktop app

Tests do not reach the taskbar, the window manager or WebView2, so check these by hand after **Update desktop app**
(about a minute):

1. The taskbar button and the Start Menu shortcut show the W icon (a blank one: quit from the tray and reopen).
2. Minimize, then restore: the window comes back at its normal size, not filling the screen. Maximize and restore too.
3. Hover a ticket row and the top bar: hints and hover colors follow the pointer, and the app keeps responding.
4. A notice arrives as a toast titled with the notice itself, not just "Workmate".
5. The tray menu opens; close the window, reopen it from the tray, and the page is where you left it.
6. `desktop\server.log` in the data dir shows no new error since the restart.

## Remote access from a phone

The server only listens on 127.0.0.1. A phone gets in one of two ways, both set up in **Settings > Phone**,
and both only for a device you paired:

- **VPN**: an HTTPS listener on the PC's VPN address (default port 8443) that accepts only the allowed IP ranges.
  The PC makes its own certificate authority; the phone installs it once from a plain-HTTP setup page (port 8444,
  open only while pairing). Settings can open the Windows firewall for both ports.
- **Dev Tunnels**: a Microsoft Dev Tunnel hosted by the `devtunnel` CLI, which signs you in before a request arrives;
  Settings can sign in and create the tunnel.

Both can run together. Pairing shows a QR code; the phone then gets the full app (installable as a web app) and can
receive push notifications. **Settings > Phone** lists the paired devices, their activity, and
revokes them.

## Moving to another PC

**Settings > General > Backup & move to another PC** exports the whole data dir (settings, encrypted secrets with the
key that opens them, the board and its history) to one `.wdbackup` file locked with a password of 8 characters or
more. On the new PC, import it in the same place and restart; the files it replaces are kept in
`before-import-<stamp>/`. Keep the file and the password apart: together they open your tokens.

Sign-ins do not move: sign in again under **Connections > Timesheet** (TSC) and **Connections > Teams**.

## Another project or company

Every company-specific value is a setting, so a new project is mostly Settings. Start from an empty data dir, not a
copy of someone else's: a copied config keeps signing in to their systems.

| What                                    | Where in Settings           | Off when                    |
| --------------------------------------- | --------------------------- | --------------------------- |
| Jira site, email, token, key prefix     | Connections > Jira         | required                    |
| Board queries, field ids, status flow   | Jira > Advanced             | defaults apply              |
| Available to take queries               | Jira > Advanced             | the three queries are empty |
| Azure DevOps org, project, repos, PAT   | Connections > Azure DevOps | org or project is empty     |
| Teams channels, posts, DB review        | Connections > Teams        | no `Team > Channel` line    |
| HRM, TSC, log time                      | Connections > Timesheet          | a required field is empty   |
| Public holidays (default: Vietnam's)    | Work > Public holidays      |                             |
| Dev repo, sibling repos, start prompt   | Work > Workspace            |                             |
| Knowledge scan command                  | Work > Schedules            | not set                     |
| `timeZone` (default `Asia/Ho_Chi_Minh`) | `config.json` only          |                             |

HRM and TSC are NOIS systems; elsewhere leave them empty and the Timesheet page has nothing to log to.

Still built in, so a project that differs needs a code change:

- Jira is the only tracker and Azure DevOps the only PR host (`packages/core/src/ports`).
- Two PRs per ticket: branch `<KEY>` into `main` and `<KEY>-dev` into `development`
  (`server/src/azureDevOps/adoClient.ts`, `server/src/prs/prPass.ts`, `core/src/prTracking.ts`,
  `core/src/gitParse.ts`).
- Ticket notes in `<dev repo>/docs/<KEY>/`, written by the Claude skills of the dev repo (`teams-post.md`,
  `teams-analysis.json`).
- The Teams thread analysis asks Claude for Vietnamese replies (`server/src/teams/teamsAnalysis.ts`).
- The in-app guide (`packages/client/src/guide/`) describes NOIS's setup.
