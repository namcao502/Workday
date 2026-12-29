# CLAUDE.md

Workmate: a local web app (Node 22, TypeScript) for daily work-log entries, with a Windows desktop shell.
Plan notes for new work go in `docs/<slug>/`; finished ones are removed (git history keeps them).

## Commands

Run from the repo root.

```sh
npm install
npm run dev        # server (tsx watch, port 4870) + Vite client (port 5173)
npm run build      # tsc -b checks core + server, scripts/bundle-server.mjs writes the server as one file, then vite build and scripts/compress-client.mjs (.br/.gz of the assets)
npm start          # node --env-file-if-exists=.env packages/server/dist/main.js (serves packages/client/dist)
WORKMATE_DATA_DIR=<tmp> WORKMATE_PORT=<port> WORKMATE_EXIT_AFTER_IDLE_MINUTES=30 node packages/server/dist/main.js   # a scratch server: ends itself after 30 min with no request
npm test           # all three workspaces
npm run test:coverage   # the same with v8 coverage (text summary + packages/*/coverage/index.html)
npm run test:e2e   # after npm run build: the built server on a temp data dir, driven through Edge (packages/e2e)
npm run typecheck
npm run lint
npm run format

cd desktop/tauri && cargo test   # desktop shell tests (run cargo inside desktop/tauri; rustup's default host must be x86_64-pc-windows-msvc)
npm run desktop:build   # build, stage + smoke-test the bundled server, then the NSIS installer in desktop/tauri/target/release/bundle/nsis
npm run desktop:build:shell   # the installer without the bundled server, ~30s after a change (install-desktop.ps1's default)
node scripts/stage-desktop-server.mjs --verify   # only the staging: desktop/tauri/bundle-server (node.exe + server + prod node_modules)
git tag v<version> && git push origin v<version>   # release: package.json version must match; release.yml publishes the setup + install.ps1 (it also releases the next patch every Monday when main moved)
powershell -File deploy/windows/install-desktop.ps1   # build + install the shell per user (-Bundled: with the server; -Remove uninstalls it)

# One workspace / one test file / one test
npm test -w @workmate/server
npx vitest run packages/server/src/app.test.ts
npx vitest run -t "health returns ok" --root packages/server
```

## Layout

- `packages/core` (`@workmate/core`): domain logic and the port interfaces. No I/O.
- `packages/server` (`@workmate/server`): Fastify app (`createApp(deps)`), REST + WebSocket, adapters for the ports.
- `packages/client` (`@workmate/client`): Vite + React UI built on HeroUI + Tailwind; `src/ui/` holds the shared components, hand-written CSS remains only for rendered content (markdown, code, diff, Teams HTML).
- `packages/e2e` (`@workmate/e2e`): end-to-end tests (`*.e2e.ts`) against the built app with no integrations configured.
- `desktop/tauri`: Tauri 2 (Rust + WebView2) shell (tray, notifications, starts the server), unit tests inline. The page talks to it
  through `window.chrome.webview` messages (`packages/client/src/shell/desktopHost.ts`), not Tauri IPC.
- `desktop/tauri/bundle-server/` (gitignored): staged by `scripts/stage-desktop-server.mjs`, bundled into the installer as `server\`
  through `tauri.bundle.conf.json` (only `tauri build` reads it, so plain cargo builds need no staging).
- `.github/workflows/release.yml`: on a `v*` tag, Windows: checks, build, installs the setup to smoke-test it (`deploy/windows/check-installed-bundle.ps1`, CI only), then a GitHub release with the setup and `deploy/windows/install.ps1`.
- `.github/workflows/ci.yml`: on push to main and on PRs, Windows: format, lint, typecheck, test, build, e2e; and the desktop tests.

`@workmate/core` exports a `development` condition pointing at `src`, so dev and tests need no core build;
`npm start` uses the built `dist`: one file for the server, with only the packages in `EXTERNAL` (`scripts/bundle-server.mjs`) left in
`node_modules`. Load a heavy package that few starts need on first use, as `playwright-core` is.

Each package has two tsconfigs: `tsconfig.json` (noEmit, includes tests; used by typecheck and lint) and
`tsconfig.build.json` (composite, no tests). `npm run dev` sets `WORKMATE_DEV=1` via `packages/server/dev.env`
(adds Vite's port to the allowed hosts); both `dev` and `start` read a root `.env` if present.

## How the pieces fit

- `packages/server/src/services.ts` wires everything (`createServices`), shared by `main.ts` and the tests
  (`src/testing/testApp.ts`, `src/testing/fakes.ts`). `main.ts` calls `settings.start()` after `listen`.
- State-owning services (`BoardService`) run every mutation through one serial `Promise` chain, save to disk
  first, then swap the in-memory state and broadcast. Core functions return the same object when nothing
  changed, so the service compares with `!==` to decide whether to save.
- WebSocket events (`/api/events`, `ServerEvent` in `core/src/api.ts`) carry no data: the client refetches
  through `@tanstack/react-query`.
- `SettingsService.apply` rebuilds the adapters (e.g. `JiraTracker`) and restarts the scheduler when config
  or a secret changes. A saved secret is only ever sent to the URL it was saved with.
- The server never sends display text: errors are `AppError` codes, translated in `packages/client/src/errors.ts`
  with `t('area.key', params)` (`i18n.ts`).
- All UI text lives in one file per language: `packages/client/src/i18n/en.ts` and `vi.ts`, and core's notices in
  `packages/core/src/i18n/en.ts` and `vi.ts` (`coreText`). Never write a sentence of either language inline; add a key
  to both files (vi is typed against en, so a missing one fails the typecheck).
- Per-user JSON files (`config.json`, `secrets.json`, `board.json`) go through `jsonFile.ts`: runtime-validated
  parse, atomic write, a corrupt file renamed to `<file>.bad`. Data dir: `dataDir.ts` (`WORKMATE_DATA_DIR` overrides).
  Everything the server writes lives in the data dir (browser profiles, scan logs, `tmp/` for Teams
  hand-offs); secrets belong in the encrypted `secrets.json`, the `WORKMATE_*` env variables are only overrides. Its
  `master.key` is wrapped with Windows DPAPI for the signed-in account (`security/dpapi.ts`, set in `main.ts`), so
  data moves to another PC through the backup export, never by copying the folder.
- Claude in the Workspace runs through `@anthropic-ai/claude-agent-sdk`: one `AgentSession` per session
  (`server/src/workspace/agentSession.ts`, port `ClaudeAgent` in core), started by the first prompt. Permission,
  question and plan prompts arrive through `canUseTool` and wait as `ChatRequest`s; chat history is read from the
  transcript. No PTY, no hooks.
  The session settings dialog (`SessionDialog.tsx`) stands in for the slash commands; an effort picked there is kept per
  session in `workspace.json`, the models and commands last offered in `claude-catalog.json`.
- The desktop shell picks its server once at start (`desktop/tauri/src/server/source.rs`): `desktop.json`'s `serverDir`
  with a built server, or a repo above the exe, is `Repo` (system `node`, tray "Build & restart", update pulls new commits
  via `repo_update.rs`, then `install-desktop.ps1` when `desktop/tauri` changed); otherwise the installed `server\` is `Bundled` (its own `node.exe`, update from the latest
  GitHub release in `update.rs`, accepted only from this repo's release URL with a matching SHA-256 `digest`).
  `deploy/windows/install.ps1 -Source <dir>` clones and builds the source and sets `serverDir`. `auto_update.rs` checks
  for either kind of update at start and every six hours and toasts it once; the toast runs the same update.
- Shell text lives in `desktop/tauri/src/text.rs` (en + vi). Toasts take a web notification's title as theirs. The
  tray "W" is drawn at run time (`tray_icon.rs`) and follows the taskbar theme; `icons/icon.ico` comes from
  `scripts/make-icon.py` and is committed. Tauri sets only the window's small icon, so `window.rs` sets the big one the
  taskbar shows.

## Rules

- Core does no I/O: no fs, network, clock or env access; those arrive as arguments or port implementations.
- Never run a built `Workmate_*_x64-setup.exe` (or `install.ps1`, `check-installed-bundle.ps1`) on a machine with Workmate
  installed to try it: same identifier, it replaces that install. Check its contents with 7-Zip; CI installs it.
- Every company-specific value (URLs, project keys, names) lives in config, never in code.
- The app was called Workday until 2026-12. Only what takes over its data still says so (`dataDir.ts`, `paths.rs`,
  `oldStorage.ts`, `backupFile.ts`, `install-desktop.ps1`); `workdays` in the timesheet code means business days.
- Each integration is an interface in `packages/core/src/ports`; adapters live in the server.
- The server listens on 127.0.0.1 only (plus the VPN HTTPS listener when VPN mode is on) and rejects a foreign `Host` or WebSocket `Origin`
  (`packages/server/src/security/allowedHosts.ts`).
- A remote request must come from a paired device, through Dev Tunnels or the VPN. A paired
  device may then call every route except the PC-only ones, which declare `LOCAL_ONLY` (area `local`): backup,
  integration checks and sign-ins, pairing and devices, firewall and Dev Tunnels setup. From a phone,
  `PUT /api/settings` takes only the personal keys (`PERSONAL_KEYS` in `settingsRoutes.ts`). A device unused for 30
  days is unpaired. Only the pairing routes declare `{ area: 'unpaired' }`.
- A request over the VPN is accepted only from the allowed IP ranges and from a paired device, with the same access.
- A request through Dev Tunnels is recognized by the configured Host and must come from a paired device; a request with
  proxy headers that matches no surface is refused, and so is one carrying Cloudflare's headers (that way in was removed).
- No `any` (lint error). English, ASCII punctuation in code, comments and docs.
