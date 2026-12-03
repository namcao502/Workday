# Dev Tunnels implementation notes

## Step 0: headers through a real tunnel (2026-12-02, devtunnel CLI 1.0.2115, cluster asse)

A temporary private tunnel to a header echo server on port 4899, called with a connect token.

Default (no header flags): `host: localhost:4899`, `origin: http://localhost:4899`, plus
`x-forwarded-for`, `x-forwarded-host: <id>-4899.asse.devtunnels.ms`, `x-forwarded-port: 443`,
`x-forwarded-proto: https`, `x-forwarded-scheme`, `x-original-uri`, `x-real-ip`, `x-request-id`, `x-scheme`.

With `--host-header unchanged --origin-header unchanged` on create and port create:
`host: <id>-4899.asse.devtunnels.ms`, `origin: https://<id>-4899.asse.devtunnels.ms`, same `x-forwarded-*` set.

So the `proxied` rule (x-forwarded-for or x-forwarded-host on a request that matches no surface) catches a
default-mode tunnel, and an app-made tunnel is recognized by its Host. Both probe tunnels were deleted.

## Task 1: Cấu hình và cổng kiểm tra
- **Lệch:** implementer viết test và code cùng lúc, không thấy test fail trước. Bù lại bằng test hồi quy `/api/settings` + `x-forwarded-for` -> 403 và lần kiểm tra thủ công cuối (tunnel mặc định thật).
- **Lệch:** `devTunnel` có trong `view()` / `WorkdayConfig` để client đọc được ở Task 3.
- **Quyết định:** `parseDevTunnel` từ chối host có cổng; config null thì Host `*.devtunnels.ms` bị chặn ở hook Host (403 `Forbidden host`) trước khi tới cổng kiểm tra.
- **Sửa ở main thread:** `configureDevTunnel` chỉ đóng socket khi chuyển từ bật sang tắt. Bản đầu đóng ở mọi lần `apply`, tức mọi lần lưu Settings, kể cả socket của thiết bị Cloudflare. Có test riêng.
- Thêm `devTunnel: null` vào `settingsView()` trong `packages/client/src/testSupport.tsx`.
- Build PASS, server 119/119 (remote + app), client 566/566.

## Trước Task 2: output thật của CLI
- `show --json` không có URL cổng nếu tunnel chưa được host; URL không suy được từ id; URL giữ nguyên qua các lần host lại. Plan Task 2 đã sửa: `createTunnel` đọc URL từ một lần `host` ngắn. Ba tunnel tạm dùng để đo đã bị xóa.

## Task 2: Chạy `devtunnel host` và các lệnh CLI
- **Lệch:** test-first chỉ một phần (supervisor sửa trước test; test RemoteService và route viết sau code). Bù bằng gate đủ suite server.
- **Quyết định:** route lỗi 409 cho `devTunnelCliMissing` / `devTunnelNotSignedIn` (như route firewall), 502 cho `devTunnelCreateFailed`; `cliFound` = chạy được `--version`; `TunnelProcess.onExit` nhận exit code; `registerRemoteRoutes` thêm tham số `port`.
- **Quyết định:** `cliFound` là false cho tới lần kiểm tra đầu (khi `configureDevTunnel` thấy đường dẫn CLI đổi, sau đăng nhập, hoặc route refresh).
- **Sửa ở main thread:** regex đọc URL dừng ở `/`, để một URL có `/` cuối không thành host sai (bị `parseDevTunnel` loại âm thầm). Có test.
- Server 936/936 (1 skip), lint và prettier sạch. Client typecheck chờ Task 3 (`errors.ts` thiếu 3 mã mới).

## Task 3: Mục Dev Tunnels trong Settings, ghép thiết bị và tài liệu
- **Lệch:** không có `devTunnelForm.ts` (chuyển đổi chỉ vài dòng). Đường dẫn CLI nhập ở bước 1 chỉ được lưu khi tạo tunnel, vì server không nhận config thiếu `tunnelId`/`publicHost`; nút Kiểm tra lại dùng đường dẫn mặc định. Đủ dùng với bản cài bằng winget.
- **Lệch:** implementer không thấy test fail trước khi viết code.
- **Sửa ở main thread (server):** CLI được kiểm tra ngay cả khi chưa có tunnel. Bản đầu chỉ kiểm tra khi đã có config, nên người dùng mới luôn thấy "Không tìm thấy CLI". Có test.
- Toàn repo: client 574, core 620, server 937 (1 skip); typecheck, lint, prettier sạch; build PASS.
- Kiểm tra thật: tunnel mặc định (`devtunnel host -p 4890`) tới server scratch -> `/api/settings` 403 `forbidden`, `/api/health` 403; local 200. Tunnel tạm đã xóa.
