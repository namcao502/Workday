# Development

Back to the [README](../README.md). Rules and details for contributors: [CLAUDE.md](../CLAUDE.md).

## Running and building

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
| `node scripts/readme-shots.mjs` | the README's screenshots, with made-up data (after a build) |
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
