# Dev Tunnels Remote Access Implementation Plan

> **For agentic workers:** Use impl-write to execute this plan task-by-task.

**Ticket:** side project, manual git

**Frontend repo:** none -- client nằm trong cùng repo (`packages/client`)

**Goal:** Thêm chế độ truy cập từ xa thứ ba qua Microsoft Dev Tunnels, chạy song song với Cloudflare và VPN, và vá lỗ hổng: request đi qua tunnel bị coi là local nên bỏ qua bước ghép thiết bị.

**Expected outcome (acceptance criteria):**
- [ ] Trong Settings > Truy cập từ xa có mục Dev Tunnels: hiện CLI có tìm thấy không, đang đăng nhập tài khoản nào, nút Đăng nhập (hiện mã thiết bị và link), nút Tạo tunnel, công tắc bật/tắt, trạng thái (off/starting/running/failed kèm chi tiết) và URL công khai.
- [ ] Bật lên thì app tự chạy `devtunnel host <id>`, tự chạy lại khi tiến trình chết, và dừng khi tắt hoặc khi server tắt.
- [ ] Tunnel do app tạo là private (không `--allow-anonymous`), kèm `--host-header unchanged` và `--origin-header unchanged`.
- [ ] Request có Host đúng bằng host Dev Tunnels đã cấu hình được coi là remote: chế độ tắt thì 403 `remoteDisabled`; thiết bị chưa ghép thì 401 `notPaired`; POST có Origin khác `https://<host>` thì 403.
- [ ] Request mang `x-forwarded-for` hoặc `x-forwarded-host` mà không khớp Cloudflare hay Dev Tunnels thì bị 403 `forbidden`. Một tunnel tự mở bằng cấu hình mặc định (Host bị đổi thành localhost) không còn lấy được `/api/settings`.
- [ ] Request local thật (trình duyệt trên PC, WebView2, Vite dev proxy) vẫn chạy như cũ.
- [ ] Ghép thiết bị qua Dev Tunnels được: link và QR trong mục Thiết bị dùng URL Dev Tunnels khi Cloudflare không chạy. WebSocket `/api/events` qua tunnel kết nối được. Link trong thông báo đẩy dùng URL đó khi Cloudflare tắt.
- [ ] Tắt chế độ thì đóng các socket thiết bị đang mở.

**Architecture:** Dev Tunnels đi vào cùng listener 127.0.0.1 như Cloudflare. Cổng kiểm tra phân loại request theo Host thành `local` / `cloudflare` / `devTunnel` / `proxied`. `TunnelSupervisor` được tổng quát hóa để chạy cả `cloudflared` lẫn `devtunnel host`. Các thao tác CLI một lần (xem tài khoản, đăng nhập, tạo tunnel) nằm trong một module riêng có seam để test.

**Assumptions:**
- Chỉ tunnel private: điện thoại đăng nhập Microsoft bằng tài khoản chủ tunnel (NOIS), rồi ghép thiết bị một lần. Không làm chế độ anonymous.
- Cổng tunnel bằng cổng app (`deps.port`, mặc định 4870). Hạn tunnel là 30 ngày trượt; đang host thì tự gia hạn.
- Đường dẫn CLI mặc định: `%LOCALAPPDATA%\Microsoft\WinGet\Packages\Microsoft.devtunnel_*\devtunnel.exe`, không có thì dùng `devtunnel` qua PATH. Settings có ô để điền đường dẫn khác.
- Các route quản lý Dev Tunnels theo quy tắc hiện tại: thiết bị đã ghép gọi được mọi route.
- Dev Tunnels thêm `X-Forwarded-For` khi chuyển tiếp. Task 1 phải kiểm chứng điều này trên tunnel thật trước khi code (xem Task 1).

**Tech Stack:** Fastify 5, Node `child_process`, devtunnel CLI 1.0.x, React 19 + HeroUI, Vitest.

---
### Task 1: Cấu hình và cổng kiểm tra (vá lỗ hổng)

**Bước 0, trước khi viết test (kiểm chứng giả định, cần người dùng đồng ý vì tạo tài nguyên Microsoft):** tạo một tunnel tạm có `--expiration 1h`, host một server echo nhỏ trên cổng khác 4870, gọi qua tunnel hai lần: một lần với header mặc định, một lần với `--host-header unchanged --origin-header unchanged`. Ghi lại các header nhận được vào `docs/dev-tunnel/impl-notes.md`, rồi xóa tunnel. Nếu không có `x-forwarded-*` ở chế độ mặc định thì phải dừng và báo lại, vì lớp phòng thủ `proxied` sẽ không bắt được trường hợp đó.

**Files:**
- Modify: `packages/core/src/api.ts` -- thêm `DevTunnelConfig`; `devTunnel: DevTunnelConfig | null` trong config của settings.
- Modify: `packages/server/src/config.ts` -- `parseDevTunnel`, giá trị mặc định `devTunnel: null`.
- Modify: `packages/server/src/settings/parseSettings.ts` -- nhận trường `devTunnel` khi lưu, giống `remote`.
- Modify: `packages/server/src/remote/remoteGate.ts` -- phân loại mới, `checkDevTunnel`.
- Modify: `packages/server/src/security/allowedHosts.ts`, `packages/server/src/app.ts` -- Host của Dev Tunnels được nhận ở hook kiểm tra Host.
- Modify: `packages/server/src/remote/remoteService.ts` -- `configureDevTunnel(config)` chỉ lưu config ở task này (tiến trình thuộc Task 2), getter `devTunnelConfig`; tắt hoặc xóa config thì `closeAllDevices('loopback')`.
- Modify: `packages/server/src/settings/settingsService.ts` -- `apply` gọi `remote.configureDevTunnel(this.config.devTunnel)` cạnh `configure` và `configureVpn`.
- Test: `packages/server/src/remote/remoteGate.test.ts`, `packages/server/src/config.test.ts`, `packages/server/src/app.test.ts`

**Shape:**
```ts
export interface DevTunnelConfig {
  readonly enabled: boolean
  readonly tunnelId: string // "abc123x.asse"
  readonly publicHost: string // "abc123x-4870.asse.devtunnels.ms", no scheme
  readonly cliPath: string | null // null = the default install path, then PATH
}

export type RequestKind = 'local' | 'cloudflare' | 'devTunnel' | 'proxied'
export function classifyRequest(
  headers: IncomingHttpHeaders,
  hosts: { readonly cloudflare: string | null; readonly devTunnel: string | null },
): RequestKind
```

**Logic:**
- Thứ tự phân loại: có header Cloudflare (`TUNNEL_HEADERS` hiện có) hoặc Host = host Cloudflare -> `cloudflare`; Host (bỏ cổng, chữ thường) = host Dev Tunnels -> `devTunnel`; có `x-forwarded-for` hoặc `x-forwarded-host` -> `proxied`; còn lại -> `local`.
- `proxied` -> 403 `forbidden` ngay, trước mọi route kể cả `/api/health`. `isRemote = true` để log hoạt động không ghi nó như request của PC.
- `checkDevTunnel`: config null hoặc `enabled` false -> 403 `remoteDisabled`. `remoteOrigin = https://<publicHost>`, `remoteIp` = phần tử đầu của `x-forwarded-for`. Sau đó gọi `checkDevice` như Cloudflare. Không có bước Access JWT: lớp đăng nhập do Dev Tunnels lo, trước khi request tới app.
- Hook Host trong `app.ts` nhận thêm `remoteHostHeaders(devTunnel.publicHost)`, chỉ khi config khác null.
- `parseDevTunnel`: thiếu `tunnelId` hoặc `publicHost` -> null. `publicHost` phải kết thúc bằng `.devtunnels.ms`, không có scheme hay path, nếu không cũng -> null.

**Tests:**
- `classifyRequest` trả `devTunnel` cho đúng Host đã cấu hình, có hoặc không có `:443`, không phân biệt hoa thường.
- `classifyRequest` trả `proxied` khi Host là `localhost:4870` nhưng có `x-forwarded-for`.
- `classifyRequest` trả `local` cho request thường và cho request qua Vite proxy (không có header proxy).
- Qua Dev Tunnels khi chế độ tắt: 403 `remoteDisabled`; thiết bị chưa ghép: 401 `notPaired`; thiết bị đã ghép: 200; POST có Origin lạ: 403.
- `/api/settings` với Host `localhost:4870` kèm `x-forwarded-for` -> 403. Đây là test hồi quy cho lỗ hổng đã thấy khi thử.
- Host `*.devtunnels.ms` khác host đã cấu hình -> 403 `Forbidden host`.
- WebSocket `/api/events` qua host Dev Tunnels: Origin `https://<publicHost>` từ thiết bị đã ghép được nhận; Origin khác bị 403.
- `parseDevTunnel` bỏ qua host không thuộc `.devtunnels.ms` và config thiếu trường.

### Task 2: Chạy `devtunnel host` và các lệnh CLI

**Files:**
- Modify: `packages/server/src/remote/tunnelSupervisor.ts` -- nhận một `TunnelCommand` thay vì cố định cho `cloudflared`.
- Create: `packages/server/src/remote/devTunnelCli.ts` -- tìm CLI, `user show`, đăng nhập bằng mã thiết bị, tạo tunnel.
- Modify: `packages/server/src/remote/remoteService.ts` -- supervisor thứ hai cho Dev Tunnels, trạng thái, đăng nhập, tạo tunnel; `pushOrigin` thêm Dev Tunnels sau Cloudflare, trước VPN.
- Modify: `packages/core/src/api.ts` -- `DevTunnelStatusView` trong `RemoteStatusView`; ba mã lỗi mới trong union `AppError['code']` (cạnh `remoteDisabled`).
- Modify: `packages/server/src/routes/remoteRoutes.ts` -- ba route mới.
- Test: `packages/server/src/remote/tunnelSupervisor.test.ts`, `packages/server/src/remote/devTunnelCli.test.ts`, `packages/server/src/remote/remoteService.test.ts`, `packages/server/src/routes/remoteRoutes.test.ts`

**Shape:**
```ts
// tunnelSupervisor.ts
export interface TunnelCommand {
  readonly path: string
  readonly args: readonly string[]
  readonly env: NodeJS.ProcessEnv
  readonly readyText: string // a line containing it means the tunnel is up
  readonly secret: string | null // removed from every output line before it is kept
  readonly name: string // "cloudflared" or "devtunnel", for "<name> not found at <path>"
}
start(command: TunnelCommand): void

// devTunnelCli.ts; `run` is the seam the tests fake (execFile with a timeout)
export function defaultDevTunnelPath(env: NodeJS.ProcessEnv): string
export function signedInAccount(cli: DevTunnelCli): Promise<string | null> // "user show", text output
export function createTunnel(cli: DevTunnelCli, port: number): Promise<{ tunnelId: string; publicHost: string }>
export function startLogin(cli: DevTunnelCli, onCode: (code: DeviceCode) => void): Promise<boolean>

// core api.ts
export interface DevTunnelStatusView {
  readonly cliFound: boolean
  readonly account: string | null // the signed-in user, null when not signed in
  readonly login: { readonly code: string; readonly url: string } | null // while a device login waits
  readonly tunnel: 'off' | 'starting' | 'running' | 'failed'
  readonly tunnelDetail: string | null
}
```

**Logic:**
- Cloudflare truyền vào đúng những gì hiện đang cố định trong file: args `tunnel --no-autoupdate run`, `TUNNEL_TOKEN` trong env, readyText `Registered tunnel connection`, secret là token. Hành vi chạy lại (5s, 15s, 60s; về 0 sau 5 phút ổn định) giữ nguyên cho cả hai.
- Dev Tunnels: args `host <tunnelId>`, readyText `Ready to accept connections`, secret null. Không truyền `-p` hay cờ header: chúng đã gắn vào tunnel và cổng lúc tạo.
- `createTunnel`, theo thứ tự: `create --json --expiration 30d --host-header unchanged --origin-header unchanged` (đọc `tunnel.tunnelId`), rồi `port create <id> -p <port> --json --host-header unchanged --origin-header unchanged`, rồi chạy `host <id>` tối đa 30 giây để đọc dòng `Connect via browser: https://<sub>-<port>.<cluster>.devtunnels.ms`, rồi dừng tiến trình đó. `publicHost` lấy từ dòng đó, không tự ghép chuỗi: URL không suy ra được từ id (`fun-book-22wtc1b.asse` -> `29wrnxrb-4899.asse.devtunnels.ms`), và `show --json` chỉ có `portUri` khi tunnel đang được host. URL giữ nguyên qua các lần host lại (đã đo). Bước nào lỗi thì `delete <id> --force` những gì đã tạo, rồi ném lỗi kèm dòng stderr cuối.
- Output thật (CLI 1.0.2115), dùng làm fixture:
  - `create --json`: `{"tunnel":{"tunnelId":"puzzled-lake-vznnc8l.asse","hostConnections":0,...,"hostRequestHeader":"unchanged","originRequestHeader":"unchanged","accessControl":[]}}`
  - `port create --json`: `{"port":{"tunnelId":"puzzled-lake-vznnc8l.asse","portNumber":4870,"protocol":"auto",...}}`
  - `host` khi chạy được: các dòng `Hosting port: 4899`, `Connect via browser: https://29wrnxrb-4899.asse.devtunnels.ms`, `Inspect network activity: https://29wrnxrb-4899-inspect.asse.devtunnels.ms`, `Ready to accept connections for tunnel: fun-book-22wtc1b.asse`.
  - `host` với tunnel đã bị xóa (hết hạn 30 ngày không dùng): `Tunnel not found in asse: nosuch-tunnel-zz`. Supervisor để dòng này làm `tunnelDetail` khi `failed`.
  - `port create` trùng cổng: stderr `Tunnel service error: Conflict with existing entity. Tunnel port number conflicts with an existing port in the tunnel.`, exit 1.
- `startLogin` chạy `user login -d`, bắt mã và URL bằng `/open the page (\S+) and enter the code (\S+)/`, gọi `onCode`, trả `true` khi tiến trình thoát mã 0. Mỗi lúc chỉ một phiên đăng nhập; gọi lần hai khi đang chờ thì trả về phiên đang chạy.
- `account` được kiểm tra khi `configureDevTunnel`, sau khi đăng nhập xong, và khi gọi route `refresh`; giữ trong bộ nhớ, không chạy CLI ở mỗi `GET /api/remote`.
- Supervisor Dev Tunnels chạy khi config `enabled` và có `tunnelId`; tắt thì `stop()`; `shutdown()` dừng cả hai supervisor.
- Routes, đều trả lỗi bằng mã `AppError`, không gửi văn bản:
  - `POST /api/remote/devtunnel/login` -> bắt đầu đăng nhập; mã hiện qua `GET /api/remote`.
  - `POST /api/remote/devtunnel/create` -> `{ tunnelId, publicHost }`. Client lưu chúng qua `PUT /api/settings`; route không tự ghi config.
  - `POST /api/remote/devtunnel/refresh` -> kiểm tra lại CLI và tài khoản.
- Mã lỗi mới, kèm bản dịch en/vi ở client: `devTunnelCliMissing`, `devTunnelNotSignedIn`, `devTunnelCreateFailed`.

**Tests:**
- Supervisor: một Cloudflare command chạy đúng args, env và che token như trước (các test cũ được chuyển sang API `TunnelCommand`).
- Supervisor: Dev Tunnels chuyển sang `running` khi gặp `Ready to accept connections`; tiến trình thoát thì `failed` kèm dòng cuối, rồi tự chạy lại.
- `createTunnel` chạy `create` rồi `port create` (cả hai có `--host-header unchanged --origin-header unchanged`), rồi `host` ngắn, và trả `publicHost` đọc từ dòng `Connect via browser:`; tiến trình `host` tạm bị dừng sau khi đọc.
- `createTunnel` xóa tunnel đã tạo khi `port create` lỗi.
- `startLogin` bắt được mã và URL từ dòng thật: `To sign in, use a web browser to open the page https://login.microsoft.com/device and enter the code HL2K43F5E to authenticate.`
- `signedInAccount` đọc `Logged in as nam.nguyen@nois.vn using Microsoft.` thành `nam.nguyen@nois.vn`, và trả null với `Not logged in.` (hai dòng output thật của CLI 1.0.2115).
- RemoteService: bật config thì chạy `host <tunnelId>`; tắt thì dừng và đóng socket thiết bị; `pushOrigin` ưu tiên Cloudflare, rồi Dev Tunnels, rồi VPN.
- Routes: thiếu CLI -> `devTunnelCliMissing`; chưa đăng nhập mà gọi create -> `devTunnelNotSignedIn`.

### Task 3: Mục Dev Tunnels trong Settings, ghép thiết bị và tài liệu

**Files:**
- Create: `packages/client/src/settings/DevTunnelSection.tsx` -- mục mới, theo bố cục của `CloudflareSection.tsx`.
- Create: `packages/client/src/settings/devTunnelForm.ts` -- form <-> `DevTunnelConfig`, nếu phần chuyển đổi không chỉ là vài dòng.
- Modify: `packages/client/src/settings/settingsGroups.tsx` -- mục `devTunnel` trong nhóm `remote`, giữa `vpn` và `cloudflare`; keywords `dev tunnels devtunnel microsoft entra tunnel phone`; status bật/tắt theo `config.devTunnel?.enabled`.
- Modify: `packages/client/src/settings/RemotePairing.tsx` -- `ready` và `link` tính cả Dev Tunnels đang `running`, theo thứ tự Cloudflare, Dev Tunnels, VPN.
- Modify: `packages/client/src/api/remoteSettingsApi.ts` và `packages/client/src/api/useRemote.ts` -- ba lệnh gọi route mới và action tương ứng.
- Modify: `packages/client/src/i18n/en.ts`, `packages/client/src/i18n/vi.ts`, `packages/client/src/errors.ts` -- nhãn, câu hướng dẫn, ba mã lỗi mới.
- Modify: `packages/client/src/guide/guide.en.md`, `packages/client/src/guide/guide.vi.md` -- dòng Remote access thêm Dev Tunnels và các bước thiết lập.
- Modify: `CLAUDE.md` -- mục Rules thêm một dòng: request qua Dev Tunnels nhận diện bằng Host đã cấu hình và phải từ thiết bị đã ghép; request có header proxy mà không khớp chế độ nào bị từ chối.
- Test: `packages/client/src/settings/DevTunnelSection.test.tsx`, `packages/client/src/settings/RemoteSection.test.tsx`

**Logic:**
- Mục hiển thị theo bước, mỗi lúc chỉ có một việc cần làm:
  1. Không thấy CLI: câu hướng dẫn `winget install Microsoft.devtunnel`, ô đường dẫn CLI, nút Kiểm tra lại.
  2. Chưa đăng nhập: nút Đăng nhập. Khi có mã thì hiện mã (bấm để copy) và link mở trang đăng nhập; trang tự cập nhật khi xong qua sự kiện `remote` sẵn có.
  3. Đã đăng nhập, chưa có tunnel: dòng "Đăng nhập: <email>", nút Tạo tunnel. Xong thì lưu `{ enabled: true, tunnelId, publicHost, cliPath }`.
  4. Có tunnel: công tắc bật/tắt, trạng thái kèm chi tiết khi `failed`, URL công khai có nút copy, nút Tạo lại (hỏi xác nhận, vì URL đổi và điện thoại phải mở link mới).
- Câu ghi chú cố định trong mục: điện thoại phải đăng nhập Microsoft bằng cùng tài khoản rồi ghép thiết bị một lần.
- Nút Tạo tunnel và Đăng nhập bị khóa trong lúc chờ, để không gửi hai lệnh song song.

**Tests:**
- Không có CLI thì hiện hướng dẫn cài và không có nút Tạo tunnel.
- Chưa đăng nhập: bấm Đăng nhập gọi `POST /api/remote/devtunnel/login`; khi status có `login` thì hiện mã và link.
- Đã đăng nhập: bấm Tạo tunnel gọi route tạo, rồi `PUT /api/settings` với `devTunnel` gồm `tunnelId` và `publicHost` vừa nhận.
- Có tunnel: công tắc lưu `enabled: false`; trạng thái `failed` hiện chi tiết.
- `RemotePairing`: Cloudflare tắt, Dev Tunnels `running` thì link ghép là `https://<publicHost>`.
- Mã lỗi `devTunnelCreateFailed` hiện bằng câu đã dịch.

**Kiểm tra cuối (thủ công, cùng người dùng):** restart server, tạo tunnel từ Settings, mở URL trên điện thoại, đăng nhập Microsoft bằng tài khoản NOIS, ghép thiết bị, xem bảng việc và nhận một thông báo. Thử thêm một tunnel tự mở bằng cấu hình mặc định (`devtunnel host -p 4870`): `/api/settings` phải trả 403.
