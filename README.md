# Workmate

A local web app that keeps a developer's day in one window: the Jira tickets, their pull requests, a Claude Code
session per ticket, the Teams threads about them, and the daily work log to HRM and the TSC sheet. It runs on your
own machine, listens on 127.0.0.1 only, and comes with a Windows desktop shell (tray, notifications, auto-start). A
paired phone can reach it over a VPN or a Microsoft Dev Tunnel.

- [Features](#features)
- [Requirements](#requirements)
- [Install](#install)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Windows desktop app](#windows-desktop-app)
- [Remote access from a phone](#remote-access-from-a-phone)
- [Moving to another PC](#moving-to-another-pc)
- [Another project or company](#another-project-or-company)
- [Development](#development)
- [Testing and CI](#testing-and-ci)
- [Repository layout](#repository-layout)
- [How it works](#how-it-works)

## Features

- **Tickets**: the Jira board: Working, Available (tickets to take) and Done, with Dismissed in the menu. A **To do**
  section on top, when there is something to do, gathers what waits on you: Claude waiting, Teams messages, new PR comments, QC bugs,
  tickets ready to move on. Each row shows its pull requests' state from Azure DevOps; **Start** creates the ticket's
  worktree and starts Claude on it.
- **Workspace**: a tab per ticket, on the chat with its Claude (Claude Agent SDK). One press opens beside it the
  ticket's **Files**, its **Changes** (the branch diff with the PR comments in place) or its **Teams** post and chats,
  with suggested replies.
- **Timesheet**: queue tickets for a day and they are logged to TSC and HRM at the auto-log time (6:00 PM by
  default). A card per day shows its HRM and TSC state and takes new tickets; the week's totals and what is still missing
  sit beside. Its **Report** view shows, per ticket over a date range: HRM hours, Claude sessions, turns, time and tokens, commits, files and
  lines, a by-day chart, and each ticket's Claude detail (skills, tools, subagents, compacts).
- **Settings**: six groups, each with its entries as tabs, and a dot on the integrations that are set up.

Around them: a notice bell with per-topic toasts, desktop and phone notifications; English and Vietnamese; light and
dark themes; an in-app guide (Settings > Guide).

## Requirements

To run the installed app ([Install](#install)):

- **Windows 10 or 11.** Linux scripts exist in `deploy/linux` but are untested.
- **Microsoft Edge**: Playwright drives it for the TSC and Teams sign-ins.
- **Claude Code**, signed in on the machine: the Workspace chat runs on the Claude Agent SDK.
- **Git**, and a clone of the dev repo the tickets are worked in.

To build from source, also:

- **Node 22** and npm (see `.nvmrc`).
- **Rust** (rustup with the MSVC host: `rustup set default-host x86_64-pc-windows-msvc`) and **Visual Studio Build
  Tools** with the C++ workload, only to build the desktop shell.

## Install

In PowerShell (Windows 10 or 11, no admin needed):

```powershell
irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1 | iex
```

This downloads the latest release's setup, checks it against the SHA-256 digest GitHub reports for it, installs it per
user to `%LOCALAPPDATA%\Workmate` (the app carries its own Node and server) and starts it. Run the same command again to
update. Your settings and data stay in `%AppData%\Workmate`.

Uninstall in Settings > Apps > Workmate.

For the Workspace, **Claude Code** (signed in) and **git** must be installed on the machine. The release is not
code-signed: its integrity rests on GitHub's SHA-256 digest, so a compromised GitHub account could ship a bad build.

To also clone the source and run the server from it (to change Workmate yourself), pass a folder:

```powershell
& ([scriptblock]::Create((irm https://github.com/namcao502/Workmate/releases/latest/download/install.ps1))) -Source "$HOME\Workmate"
```

This installs the app as above, installs git and Node 22 with winget if they are missing, clones (or pulls) the
repository into the folder, runs `npm ci` and `npm run build`, and sets `serverDir` in `%AppData%\Workmate\desktop.json`
so the app runs that server. Run it again to pull and rebuild. The tray's "Update desktop app" then rebuilds the shell
from the source too, which needs Rust (MSVC); without it, run the command above again.

To build from source by hand, see [Getting started](#getting-started) and [Windows desktop app](#windows-desktop-app).

## Getting started

```sh
npm install
npm run build
npm start
```

Open http://127.0.0.1:4870, then fill in **Settings > Integrations > Jira** (site URL, email, API token from
id.atlassian.com > Security > API tokens) and **Settings > Work > Timesheet** (HRM key, TSC share link). Everything
else is optional and has defaults.

For day-to-day use, install the [desktop app](#windows-desktop-app) instead of running `npm start` by hand.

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

The server only listens on 127.0.0.1. A phone gets in one of two ways, both set up in **Settings > Remote access**,
and both only for a device you paired:

- **VPN**: an HTTPS listener on the PC's VPN address (default port 8443) that accepts only the allowed IP ranges.
  The PC makes its own certificate authority; the phone installs it once from a plain-HTTP setup page (port 8444,
  open only while pairing). Settings can open the Windows firewall for both ports.
- **Dev Tunnels**: a Microsoft Dev Tunnel hosted by the `devtunnel` CLI, which signs you in before a request arrives;
  Settings can sign in and create the tunnel.

Both can run together. Pairing shows a QR code; the phone then gets the full app (installable as a web app) and can
receive push notifications. **Settings > Remote access > Devices** lists the paired devices, their activity, and
revokes them.

## Moving to another PC

**Settings > General > Backup & move to another PC** exports the whole data dir (settings, encrypted secrets with the
key that opens them, the board and its history) to one `.wdbackup` file locked with a password of 8 characters or
more. On the new PC, import it in the same place and restart; the files it replaces are kept in
`before-import-<stamp>/`. Keep the file and the password apart: together they open your tokens.

Sign-ins do not move: sign in again under **Work > Timesheet** (TSC) and **Integrations > Teams**.

## Another project or company

Every company-specific value is a setting, so a new project is mostly Settings. Start from an empty data dir, not a
copy of someone else's: a copied config keeps signing in to their systems.

| What                                    | Where in Settings           | Off when                    |
| --------------------------------------- | --------------------------- | --------------------------- |
| Jira site, email, token, key prefix     | Integrations > Jira         | required                    |
| Board queries, field ids, status flow   | Jira > Advanced             | defaults apply              |
| Available to take queries               | Jira > Advanced             | the three queries are empty |
| Azure DevOps org, project, repos, PAT   | Integrations > Azure DevOps | org or project is empty     |
| Teams channels, posts, DB review        | Integrations > Teams        | no `Team > Channel` line    |
| HRM, TSC, log time                      | Work > Timesheet            | a required field is empty   |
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

## Development

```sh
npm run dev
```

Open http://localhost:5173. Vite serves the UI with hot reload and proxies `/api` (the WebSocket too) to the server
on port 4870, which restarts on every change (`node --watch`). The dev server adds Vite's port to the allowed hosts.

| Command                       | Does                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| `npm run dev`                 | server + Vite client in watch mode                                       |
| `npm run build`               | `tsc -b` for core and server, then the client's typecheck and Vite build |
| `npm start`                   | the built server, serving the built client                               |
| `npm test`                    | the unit and integration tests of core, server and client (Vitest)       |
| `npm run test:coverage`       | the same with v8 coverage; HTML report in `packages/*/coverage/`         |
| `npm run test:e2e`            | end-to-end tests against the built app (run `npm run build` first)       |
| `npm run typecheck`           | `tsc` in every workspace                                                 |
| `npm run lint`                | ESLint, `strictTypeChecked`, no `any`                                    |
| `npm run format`              | Prettier over the repo                                                   |
| `npm run desktop:build`       | the desktop installer, with the staged server (see below)                |
| `npm run desktop:build:shell` | the desktop installer without the server (a clone's own app)             |

One workspace, file or test:

```sh
npm test -w @workmate/server
npx vitest run packages/server/src/app.test.ts
npx vitest run -t "health returns ok" --root packages/server
cd desktop/tauri && cargo test   # desktop shell tests
```

`npm run desktop:build` runs `npm run build`, then `node scripts/stage-desktop-server.mjs --verify`: it copies
`node.exe`, the built server, core and client and the server's production packages (without the Agent SDK's bundled
`claude.exe`; the app uses the installed Claude Code) to `desktop/tauri/bundle-server/`, and starts that copy on a free
port with an empty data dir until `/api/health` answers. Then `tauri build --config tauri.bundle.conf.json` packs it
into the setup as `server\`; plain `cargo build` and `cargo test` do not need it. Never run the built setup on a machine
where Workmate is installed to try it: it replaces that install.

Run the client tests from `packages/client` (or with `--root packages/client`): from the repo root they miss the
jsdom setup. All UI text lives in `packages/client/src/i18n/en.ts` and `vi.ts`; add every new key to both (`vi` is
typed against `en`, so a missing one fails the typecheck).

### Releasing

Every Monday (or from **Actions > Release > Run workflow**) `.github/workflows/release.yml` releases `main` when it has
commits since the last tag, as the next patch after the higher of that tag and `package.json`; the version is set only
in that build, nothing is committed. To release a chosen version, bump `version` in the root `package.json`, commit,
then push the tag `v<version>` (`git tag v0.2.0 && git push origin v0.2.0`). Either way the workflow runs the checks
and tests, builds the installer, installs it once to run the bundled server, and publishes
`Workmate_<version>_x64-setup.exe` and `install.ps1` as a GitHub release.

## Testing and CI

- **Unit and integration tests** sit next to the code (`*.test.ts`, `*.test.tsx`). The server runs its routes
  against fakes of every integration (`packages/server/src/testing/`); the browser sniffers and the Claude SDK
  adapter run against a fake Playwright context and a mocked SDK.
- **End-to-end tests** (`packages/e2e`, `*.e2e.ts`) start the built server on a free port with an empty data dir, so
  no Jira, Teams, HRM or TSC is touched, and drive Edge headless through the pages.
- **Desktop tests**: Rust unit tests in `desktop/tauri` (`cargo test`).
- **CI** (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request, on Windows: Prettier check,
  lint, typecheck, tests, build and the end-to-end tests; and the desktop tests in a second job. A pushed `v*` tag runs
  `release.yml` instead (see [Releasing](#releasing)).

## Repository layout

```
packages/
  core/      domain logic and the port interfaces, no I/O (@workmate/core)
  server/    Fastify app, REST + WebSocket, the adapters for the ports (@workmate/server)
  client/    React UI on HeroUI + Tailwind (@workmate/client)
  e2e/       end-to-end tests (@workmate/e2e)
desktop/
  tauri/     Tauri (Rust + WebView2) shell: tray, notifications, starts the server
deploy/
  windows/install-desktop.ps1   builds and installs the desktop shell from a clone
  windows/install.ps1           one-line installer of the latest release (attached to it)
  windows/check-installed-bundle.ps1  CI-only install and smoke test of the setup
  linux/                        systemd user unit (untested)
scripts/                        dev helpers; stage-desktop-server.mjs stages desktop/tauri/bundle-server
.github/workflows/ci.yml        CI
.github/workflows/release.yml   release on a tag, and weekly when main moved
```

Inside each package, code is grouped by feature: `server/src/jira`, `hrm`, `tsc`, `teams`, `workspace`, `remote`,
`timesheet`, `prs`, ...; `client/src/board`, `workspace`, `timesheet`, `insights`, `settings`, with shared pieces in
`client/src/ui`, `shell` and `api`.

## How it works

- **Ports and adapters.** Core holds the logic and an interface per outside system: `ticketTracker` (Jira),
  `hoursLog` (HRM), `sheetLog` (TSC), `pullRequests` (Azure DevOps), `teamsChat` and `claudeAgent`. The server
  implements them; core never touches the file system, network, clock or environment, so it is tested on its own.
- **One wiring point.** `packages/server/src/services.ts` builds every service; `main.ts` and the tests share it.
- **State changes in order.** A service runs each change through one serial chain: save to disk first, then swap the
  in-memory state, then broadcast.
- **Thin events.** The WebSocket (`/api/events`) only says what changed; the client refetches it through React Query.
- **No display text from the server.** Errors are codes; the client translates them.
- **Security.** The server rejects a foreign `Host` or WebSocket `Origin` (DNS rebinding). A remote request needs a
  paired device, coming through the configured Dev Tunnel host or from an allowed IP range over the VPN. A saved
  secret is only ever sent to the URL it was saved for.
- **Claude.** Each Workspace session is an Agent SDK session; permission, question and plan prompts come through
  `canUseTool` and wait in the UI. The chat history is read from Claude's own transcript.

More detail for contributors: [CLAUDE.md](CLAUDE.md).
