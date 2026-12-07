# Quản lý công việc

Ứng dụng quản lý công việc đơn giản, hiệu quả. Chỉ có HTML, CSS và JavaScript thuần: không cần máy chủ, không cần tài khoản, không tải thư viện ngoài.

**Dùng ngay:** https://huynhdangnghia.github.io/quan-ly-cong-viec/

## Tính năng

- **Bảng Kanban** 3 cột *Cần làm → Đang làm → Xong*. Kéo thả để đổi cột hoặc tự sắp thứ tự; trên điện thoại dùng nút ▶ / ↩ và ô tick.
- **Danh sách theo hạn chót**: Quá hạn, Hôm nay, Ngày mai, 7 ngày tới, Sau này, Không có hạn, Đã xong.
- **Nhập nhanh một dòng**: gõ `Gửi báo cáo @mai !cao #dự-án` là có luôn hạn chót, ưu tiên và nhãn. Dòng "Hiểu là:" cho thấy app hiểu thế nào trước khi lưu.
- **Bộ lọc** Hôm nay · 7 ngày tới · Quá hạn · Ưu tiên cao · theo nhãn, và **tìm kiếm không cần gõ dấu** (`bao cao` tìm ra "báo cáo").
- **Chi tiết công việc**: ghi chú, các bước nhỏ (checklist), hạn chót, ưu tiên, nhãn.
- **Tổng quan**: tiến độ hôm nay, số việc quá hạn, đang làm, xong trong tuần; nhắc khi cột *Đang làm* có hơn 3 việc.
- **Hoàn tác** khi xóa, giao diện **sáng/tối**, **phím tắt**, dùng được **offline** và **cài lên điện thoại** như một app (PWA).
- **Sao lưu**: xuất/nhập file JSON. Khi nhập, dữ liệu được gộp; việc trùng nhau giữ bản sửa sau cùng.

## Cú pháp nhập nhanh

| Gõ | Nghĩa |
|---|---|
| `@hn` `@mai` `@mốt` | hôm nay · ngày mai · ngày kia |
| `@t2` … `@t7` `@cn` | thứ gần nhất (tính cả hôm nay) |
| `@tuần-sau` `@cuối-tuần` | thứ 2 tuần sau · thứ 7 tuần này |
| `@25/12` `@25/12/2027` `@+3` | ngày cụ thể · 3 ngày nữa |
| `!cao` `!tb` `!thấp` | mức ưu tiên (cũng nhận `!gấp`, `!1` `!2` `!3`) |
| `#nhãn` | gắn nhãn, ví dụ `#khách-hàng` |

Tên người như "Mai", email như `abc@gmail.com` hay mã `#123` vẫn giữ nguyên trong tên việc.

## Phím tắt

`N` thêm việc · `/` tìm kiếm · `B` / `L` xem bảng / danh sách · `↑ ↓ ← →` di chuyển giữa các thẻ · `Enter` mở thẻ ·
`X` xong / chưa xong · `S` bắt đầu / đưa về *Cần làm* · `Delete` xóa · `Ctrl + Enter` lưu · `Esc` đóng · `?` trợ giúp

## Dữ liệu nằm ở đâu?

Toàn bộ dữ liệu lưu trong `localStorage` của trình duyệt đang dùng, không gửi đi đâu. Vì vậy:

- Mỗi trình duyệt, mỗi thiết bị có dữ liệu riêng. Muốn chuyển máy: **Xuất dữ liệu** ở máy cũ → **Nhập dữ liệu** ở máy mới (menu ⋯).
- Xóa dữ liệu duyệt web là mất luôn công việc, nên thỉnh thoảng hãy xuất file sao lưu (menu ⋯ ghi lần sao lưu gần nhất).
- Trên iPhone/iPad nên chọn "Thêm vào MH chính": Safari có thể xóa dữ liệu của trang web không mở trong 7 ngày, nhưng không xóa của app đã thêm vào màn hình chính.
- Muốn nhiều bảng riêng trên cùng trình duyệt (việc nhà, việc công ty…): thêm `?ns=ten-bang` vào cuối đường link, ví dụ `…/quan-ly-cong-viec/?ns=nha`.

## Chạy trên máy

Không cần build. Mở thẳng `index.html` là chạy được; muốn có chế độ offline thì chạy qua một web server:

```bash
python3 -m http.server 8000    # rồi mở http://localhost:8000
```

## Kiểm thử

Test chạy trong Chrome headless, không cần Node:

```bash
tests/run.sh           # test logic (assets/core.js) + test end-to-end trên giao diện thật
tests/run.sh core      # chỉ test logic
BASE_URL=https://huynhdangnghia.github.io/quan-ly-cong-viec tests/run.sh    # chạy trên bản đã deploy
```

Test end-to-end dùng bảng riêng `?ns=e2e`, không đụng tới dữ liệu thật.

## Cấu trúc

```
index.html          khung giao diện
assets/core.js      logic thuần: cú pháp nhập nhanh, ngày tháng, lọc, sắp xếp, nhập/xuất (không đụng DOM)
assets/app.js       hiển thị, sự kiện, kéo thả, phím tắt, lưu trữ
assets/style.css    giao diện sáng/tối, responsive
assets/theme.js     áp giao diện sáng/tối trước khi trang hiện ra
sw.js               chạy offline: ưu tiên mạng, mất mạng thì dùng bản đã lưu
tests/              test chạy trong trình duyệt và tests/run.sh
```
