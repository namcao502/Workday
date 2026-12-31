Workmate gom ticket Jira, pull request, Claude và thread Teams của bạn vào một cửa sổ, và tự log giờ làm lên **HRM** và
**TSC** mỗi ngày.

## Đi lại trong app

- **Thanh bên**: Ticket, Không gian làm việc, Giờ công, Cài đặt. **Alt+1** đến
  **Alt+4** mở từng trang theo thứ tự đó; **Alt+W** nhảy tới phiên Claude kế tiếp đang chờ bạn. **Ctrl+K** đi tới ticket,
  tab, trang hoặc mục cài đặt: gõ một phần tên rồi Enter.
- **Thanh trên cùng**: tên trang và các nút chính; dấu **⋮** ở cuối chứa những việc ít dùng.
- **Chuông** (góc phải): mọi thông báo. Có việc chạy nền thì chuông xoay, việc đó nằm ở mục **Đang chạy**.
- **?** hiện mọi phím tắt (hoặc nút **Phím tắt** ở trên). **Esc** xóa ô đang gõ. Trong cửa sổ app, **F5** tải lại dữ
  liệu chứ không tải lại trang. Rê chuột lên gần như mọi thứ để xem chi tiết.

## Ticket

Ba view trên thanh trên cùng, **Đang làm**, **Có thể nhận** và **Xong**; **Đã bỏ qua** nằm trong menu **⋮**.

- **Việc cần làm** (dòng trên cùng, chỉ hiện khi có việc): những gì đang chờ bạn, theo ticket, mỗi việc một nút. Ví dụ Claude đang chờ, tin
  Teams mới, comment PR, PR bị chặn, bug QC, PR cần bạn review, ticket quá hạn. Tin Teams chưa trả lời quá 30 ngày rời
  khỏi danh sách nhưng vẫn còn trong Không gian làm việc.
- **Tìm kiếm**: lọc mọi view. Gõ mã ticket hoặc dán link Jira chưa có trên bảng, rồi bấm **Thêm**. Nhánh con không có
  ticket riêng thì gõ đúng tên nhánh (`MDP-9430-phase-2`).
- **⋮ > Kiểm tra ngay**: đọc Jira và PR liền. Bình thường app tự đọc vài phút một lần.
- Mỗi dòng: mã, ưu tiên, tóm tắt, PR, trạng thái, số ngày chờ, ngày, menu ⋮. Ngày là hạn, không có hạn thì là ETA; rê chuột để
  xem cả hai.
- **Nút PR**: chỉ ghi **PR 2** là PR đang chờ review. Trạng thái khác thì hiện bằng chữ; chấm màu là trạng thái tệ nhất của các PR, số cam là comment chưa xử lý. Bấm để xem từng PR.
- **Bắt đầu**: tạo worktree, mở tab ticket với Claude chạy câu lệnh bắt đầu, và đưa ticket vào hàng đợi giờ hôm nay.
  Ticket mới được giao cho bạn tự bắt đầu ở lần kiểm tra kế tiếp (tắt ở Cài đặt > Công việc > Không gian làm việc).
- **Ready to Test**: hiếm khi phải bấm. Khi PR dev merge, app tự chuyển ticket theo luồng, và chuyển sang Ready to Test
  khi deploy dev chạy xong. Cả hai lần app đều báo bạn.
- Ticket con ghi **thuộc** ticket cha, bấm vào mở cha trong Jira; các con cùng cha đứng cạnh nhau trong nhóm.
- **Có thể nhận**: ticket chưa ai nhận trong epic của tháng, tốt nhất trước. **Nhận** gán cho bạn, **⋮ > Ẩn** bỏ khỏi danh
  sách. Chấm trên view này nghĩa là có ticket gấp bạn chưa xem.

## Không gian làm việc

Mỗi ticket bạn mở là một tab. Nút **☰** ở đầu thanh trên cùng liệt kê các tab kèm tóm tắt. Bấm
chuột giữa vào một tab để đóng, app sẽ hỏi trước (màn hình cảm ứng có dòng **Đóng**). Dấu trên nút nghĩa là Claude đang chạy hoặc đang chờ ở tab khác. Dòng cuối, **Mở ticket hoặc thư mục**, mở
ticket đang làm, Claude trong dev repo, một thư
mục từng dùng (× hoặc **Delete** để xóa khỏi danh sách) hoặc thư mục khác.

- **Thanh trên cùng**: mã, tóm tắt, trạng thái, hạn, ETA, giờ đã log, nút PR, **Ready to Test**.
- Trang chính là chat với Claude. Bấm **Thay đổi**, **File** hoặc **Teams** trên thanh trên cùng để mở view đó bên cạnh:
  - **Thay đổi**: diff của ticket và comment PR. Bấm 💬 cạnh dòng để đọc comment ngay tại chỗ. Menu cạnh Làm mới để xem
    riêng một PR. **Alt+↑** và **Alt+↓** chuyển sang file trước hoặc sau.
  - **File**: docs và file trong worktree, markdown được hiển thị đẹp.
  - **Teams**: đọc và trả lời thread của ticket, đính kèm file (kẹp giấy, dán hoặc kéo thả). Có tin mới thì Claude tự gợi
    ý câu trả lời.
- Kéo đường giữa để đổi độ rộng (nhấp đúp để về mặc định). **«** đóng view; **⋮ > Ẩn chat** để view chiếm cả
  trang.
- Tin của bạn nằm bên phải, câu trả lời ở dưới; lượt cũ thu lại còn một dòng, bấm để mở. Giờ gửi và nút quay lại hiện khi
  rê chuột. Lúc Claude chạy có một dòng cho biết đang làm bước nào, bấm số bước để xem hết. Nút tròn là **Dừng**, gõ chữ
  vào thì thành **Gửi**; **Esc** luôn dừng.
- **Claude**: gõ `/` để chọn lệnh và skill, `@` để chọn file, `/resume` để mở lại cuộc trò chuyện cũ. Bôi đen chữ để
  **Trích dẫn** hoặc **Sao chép**.
- **⋮ > Phiên Claude mới** mở thêm Claude trong cùng worktree. Việc tự động (comment PR, Teams) luôn gửi vào **Claude** đầu tiên.
- Comment PR mới hoặc conflict: app tự giao cho Claude của ticket sửa, push và trả lời khi Claude rảnh.
- **Ctrl+F** tìm chữ trong Thay đổi, File và Teams.

## Giờ công

Ticket trong **hàng đợi** được log tự động lên HRM và TSC lúc 6:00 CH (đổi ở Cài đặt > Kết nối > Giờ công).

- **ĐÃ LÀM**: ticket bạn đã đụng tới trong ngày (commit, Claude) kèm giờ ước tính. Bấm một ticket, hoặc **Thêm tất cả**,
  để đưa vào hàng đợi.
- **Ô nhập**: nằm trong thẻ của ngày đang chọn. Bấm một ngày, gõ ticket, Enter. Ngày cuối tuần: **⋮ > Ngày khác...**. Chấm xanh là ticket có trên Jira, đỏ là không có. Dấu cảnh báo là ticket không
  phải của bạn.
- **Log ngay** (hiện khi đã gõ ticket): log liền thay vì chờ. HRM không nhận giờ hôm nay trước 6 PM.
- Menu **⋮**: **Đọc lại**, link TSC và HRM, **Log nghỉ...**, log chỉ TSC hoặc chỉ HRM, **Xóa hàng đợi...**.
- **Giờ trên thẻ**: xanh ✓ là đủ, đỏ là còn thiếu, viền đứt là chưa tới hạn, sọc tím là nghỉ. Dòng đỏ bên dưới liệt kê các ngày còn thiếu.
- **Thẻ ngày**: đã log, đang trong hàng đợi (sửa giờ hoặc xóa ticket ở đây), nghỉ, hoặc chưa log gì.
- Tới giờ auto-log mà hôm nay chưa có gì trong hàng đợi, app gửi thông báo nhắc và trang Giờ công hiện lời nhắc (trừ
  ngày nghỉ).
- Số đỏ trên thanh bên: số ngày cần bạn xử lý. Rê chuột để xem lý do.

### Báo cáo

View **Báo cáo**: bạn đã làm gì trong một khoảng ngày, theo từng ticket.

- Chọn khoảng: **Tuần này**, **Tuần trước**, **Tháng này**, **Tháng trước** hoặc **Tùy chọn**.
- Dòng tổng: ticket, giờ (từ HRM), token Claude, commit, file.
- Biểu đồ **Theo ngày**: giờ và token mỗi ngày.
- Bảng: một dòng mỗi ticket. Bấm tóm tắt để xem Claude đã dùng gì (skill, tool, subagent, compact, lỗi API).
- **Sao chép markdown** và **Xuất CSV...** để gửi báo cáo.

## Thông báo

- Mọi thông báo vào **chuông**. Khi cửa sổ đang mở, một **toast** hiện ngắn bên dưới.
- Bấm thông báo có dấu **›** để tới đúng chỗ nó nói tới; chỗ đó nhấp nháy vài giây.
- Mỗi loại thông báo có kênh riêng: toast, desktop, điện thoại. Chọn ở **Cài đặt > Thông báo**.
- Điện thoại chỉ nhận thông báo khi bạn rời máy (khóa Windows, lâu không đụng máy, hoặc đóng app), hoặc khi thông báo
  chưa đọc trên PC quá lâu. Đổi ở **Cài đặt > Thông báo > Điện thoại và PC**.
- Thông báo tự thành đã đọc khi bạn xem chỗ nó nói tới. Đã đọc thì tự xóa sau 1 ngày, chưa đọc sau 7 ngày.

## Màu và dấu hiệu

| Dấu hiệu             | Ý nghĩa                                                      |
| -------------------- | ------------------------------------------------------------ |
| Đỏ                   | Hỏng hoặc trễ: quá hạn, build lỗi, conflict, QC trả về       |
| Cam                  | Cần để ý: sắp tới hạn, cần sửa, còn comment mở               |
| Xanh lá              | Xong hoặc đã merge                                           |
| Tím                  | Trên đường tới Ready to Test: đang review hoặc test          |
| Xanh dương           | Đang ở chỗ bạn                                               |
| Xám                  | Tạm dừng, chưa rõ hoặc chưa đọc được                         |
| Số đỏ trên thanh bên | Có việc mới, Claude đang chờ, ngày cần log, hoặc lỗi cần xem |
| Dấu trên ☰ hoặc tab | Claude ở đó đang chạy, đã xong, hoặc (chấm đỏ) đang chờ bạn  |

Ưu tiên (P) và ETA chỉ là thông tin, không tô màu.

## Cài đặt

Menu bên trái là các nhóm, hàng tab phía trên là các mục trong nhóm; ô tìm kiếm trên cùng tìm theo tên hoặc nội dung ("jql", "vpn"). Chấm xanh là đã thiết lập.

- **Chung**: giao diện (theme, ngôn ngữ), sao lưu và chuyển máy.
- **Thông báo**: cái gì hiện ở đâu, và khi nào gửi tới điện thoại.
- **Kết nối**: Jira, Azure DevOps, Teams, giờ công (HRM, TSC, giờ auto-log). **Kiểm tra** thử thông tin trước khi **Lưu**. Teams bị đăng xuất thì bấm
  **Đăng nhập Teams**.
- **Công việc**: không gian làm việc (repo, câu lệnh bắt đầu), ngày lễ, lịch chạy, agent.
- **Điện thoại**: VPN và Dev Tunnels; mỗi mục có thẻ **Thiết bị** để ghép và quản lý điện thoại vào qua đường đó. Dev Tunnels: chạy
  `winget install Microsoft.devtunnel`, bấm **Đăng nhập** rồi nhập mã, bấm **Tạo tunnel**, sau đó đăng nhập Microsoft trên
  điện thoại bằng cùng tài khoản và ghép nối một lần. Điện thoại làm được mọi việc thường ngày, nhưng token, sao lưu,
  ghép thiết bị và thiết lập truy cập từ xa chỉ chỉnh trên PC. Thiết bị không dùng 30 ngày tự bị gỡ, phải ghép lại.

## Chuyển sang máy khác

Cài trước: **Microsoft Edge**, **Claude Code** (đã đăng nhập), **Git**, **Node 22** và bản clone dev repo.

1. Máy cũ: **Cài đặt > Chung > Sao lưu & chuyển máy > Xuất file**, đặt mật khẩu (từ 8 ký tự).
2. Máy mới: cùng chỗ đó, chọn file, gõ mật khẩu, **Nhập file**, rồi **Khởi động lại ngay**.
3. Đăng nhập lại TSC (**Kết nối > Giờ công**) và Teams (**Kết nối > Teams**). Phiên đăng nhập không đi theo file.

Giữ file và mật khẩu ở hai nơi riêng: ai có cả hai đều đọc được token của bạn. Không có bản sao lưu thì chỉ cần điền Jira
(URL, email, API token) và Giờ công, phần còn lại để mặc định.

## Dùng cho dự án hoặc công ty khác

Bắt đầu với `%AppData%\Workmate` trống. Đừng copy của người khác, vì app sẽ đăng nhập vào hệ thống của họ. Sau đó điền:

- **Jira**: site, email, token, tiền tố mã ticket; tên trạng thái trong **Nâng cao**.
- **Azure DevOps** và **Teams**: để trống nếu không dùng.
- **Giờ công**: HRM và TSC là của NOIS; nơi khác thì để trống.
- **Ngày lễ** và dev repo.

App vẫn giả định: Jira và Azure DevOps, hai PR mỗi ticket (`<KEY>` vào `main`, `<KEY>-dev` vào `development`), ghi chú ở
`<dev repo>/docs/<KEY>/`. Múi giờ đổi bằng `"timeZone"` trong `config.json`.

## Mẹo

- Thanh trên cùng hiện **Có bản mới** khi có bản mới hơn. **Cài đặt > Chung > Phiên bản** cho biết thiếu gì và cách cập nhật.
- Sau khi khởi động lại, mọi tab tự tiếp tục cuộc trò chuyện Claude cũ.
- App tính ngày theo múi giờ đã cấu hình, nên gần nửa đêm ngày có thể lệch.
