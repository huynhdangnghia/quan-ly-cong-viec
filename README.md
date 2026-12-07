# Quản lý công việc

Ứng dụng quản lý công việc đơn giản, hiệu quả. Chỉ có HTML, CSS và JavaScript thuần: không cần máy chủ, không cần tài khoản, không tải thư viện ngoài.

**Dùng ngay:** https://huynhdangnghia.github.io/quan-ly-cong-viec/

## Tính năng

- **Bảng Kanban** 3 cột *Cần làm → Đang làm → Xong*. Kéo thả (hoặc `Alt + ↑ ↓`) để đổi cột hay tự sắp thứ tự; trên điện thoại dùng nút ▶ / ↩ và ô tick.
- **Danh sách theo hạn chót**: Quá hạn, Hôm nay, Ngày mai, 7 ngày tới, Sau này, Không có hạn, Đã xong.
- **Nhập nhanh một dòng**: gõ `Gửi báo cáo @mai !cao #dự-án` là có luôn hạn chót, ưu tiên và nhãn. Dòng "Hiểu là:" cho thấy app hiểu thế nào trước khi lưu.
- **Bộ lọc** Hôm nay · 7 ngày tới · Quá hạn · Ưu tiên cao · theo nhãn, và **tìm kiếm không cần gõ dấu** (`bao cao` tìm ra "báo cáo").
- **Chi tiết công việc**: ghi chú, các bước nhỏ (checklist), hạn chót, ưu tiên, nhãn (cách nhau bằng dấu phẩy, ví dụ `khách hàng, dự án`). Đóng bằng ✕, `Esc`, vuốt quay lại hay bấm ra ngoài vẫn giữ thay đổi (có Hoàn tác); chỉ nút **Hủy** mới bỏ thay đổi. Đang sửa dở mà chuyển sang app khác thì thay đổi được tự lưu ngay, phòng khi điện thoại đóng app.
- **Tổng quan**: tiến độ hôm nay, số việc quá hạn, đang làm, xong trong tuần; nhắc khi cột *Đang làm* có hơn 3 việc.
- **Hoàn tác** khi xóa, khi nhập file và khi đóng thẻ đang sửa; giao diện **sáng/tối**, **phím tắt**, dùng được **offline** và **cài lên điện thoại** như một app (PWA).
- **Sao lưu**: xuất/nhập file JSON. Khi nhập, dữ liệu được gộp; việc trùng nhau giữ bản sửa sau cùng.
- Đang bật bộ lọc *Hôm nay*, *Ưu tiên cao* hay một nhãn thì việc mới thêm cũng nhận hạn / ưu tiên / nhãn đó (dòng "Hiểu là:" có ghi rõ), để nó không biến mất khỏi màn hình.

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

`N` thêm việc · `/` tìm kiếm · `B` / `L` xem bảng / danh sách · `↑ ↓ ← →` di chuyển giữa các thẻ · `Alt + ↑ ↓` đưa thẻ lên / xuống ·
`Enter` mở thẻ · `X` xong / chưa xong · `S` bắt đầu / đưa về *Cần làm* · `Delete` xóa · `Ctrl + Z` hoàn tác · `Ctrl + Enter` lưu ·
`Esc` đóng (giữ thay đổi) · `?` trợ giúp

## Dữ liệu nằm ở đâu?

Toàn bộ dữ liệu lưu trong `localStorage` của trình duyệt đang dùng, không gửi đi đâu. Vì vậy:

- Mỗi trình duyệt, mỗi thiết bị có dữ liệu riêng. Muốn chuyển máy: **Xuất dữ liệu** ở máy cũ → **Nhập dữ liệu** ở máy mới (menu ⋯).
- Xóa dữ liệu duyệt web là mất luôn công việc, nên thỉnh thoảng hãy xuất file sao lưu (menu ⋯ ghi lần sao lưu gần nhất).
- Trên iPhone/iPad: Safari có thể xóa dữ liệu của trang không được mở trong 7 ngày, còn app đã "Thêm vào MH chính" thì không bị. Nên thêm vào màn hình chính ngay từ đầu và luôn mở từ biểu tượng đó. App trên màn hình chính có bộ nhớ **riêng**, không thấy việc đã nhập trong Safari: nếu đã dùng trong Safari, hãy **Xuất dữ liệu** ở Safari rồi **Nhập dữ liệu** trong app. Trong app, nút Xuất mở bảng Chia sẻ (chọn "Lưu vào Tệp").
- Trình duyệt không lưu được (bộ nhớ đầy hoặc bị chặn) thì app hiện một dòng báo đỏ cho tới khi lưu lại được.
- Mở cùng lúc nhiều tab thì các tab tự cập nhật theo nhau. Đóng một thẻ đang sửa chỉ ghi những ô đã sửa trong tab đó, không đè lên thay đổi của tab khác.
- Muốn nhiều bảng riêng trên cùng trình duyệt (việc nhà, việc công ty…): thêm `?ns=ten-bang` vào cuối đường link, ví dụ `…/quan-ly-cong-viec/?ns=việc-nhà` (không phân biệt hoa thường, dấu cách thành `-`). App đã cài lên điện thoại luôn mở bảng chính.
- Mọi trang trên `huynhdangnghia.github.io` dùng chung một vùng nhớ của trình duyệt: xóa dữ liệu của trang đó là mất luôn công việc, và đừng đặt script lạ lên các trang khác cùng tên miền.
- Dữ liệu gắn với tên miền của trang. Nếu sau này chuyển app sang tên miền riêng, bản ở tên miền mới sẽ trống, và GitHub chuyển hướng địa chỉ cũ sang địa chỉ mới nên không mở lại được bản cũ để lấy dữ liệu. Vì vậy **Xuất dữ liệu** trên mọi máy đang dùng *trước* khi đổi, rồi **Nhập dữ liệu** ở địa chỉ mới.

## Chạy trên máy

Không cần build. Mở thẳng `index.html` là chạy được; muốn có chế độ offline thì chạy qua một web server:

```bash
python3 -m http.server 8000    # rồi mở http://localhost:8000
```

## Kiểm thử

Test chạy trong Chrome headless, không cần Node:

```bash
tests/run.sh           # cả 3 bộ: logic (core), giao diện thật (e2e), chạy offline (sw); trước đó luôn kiểm tra dấu phiên bản
tests/run.sh core      # chỉ test logic (tương tự: e2e, sw)
BASE_URL=https://huynhdangnghia.github.io/quan-ly-cong-viec tests/run.sh    # chạy core + e2e trên bản đã deploy
```

Test end-to-end dùng bảng riêng `?ns=e2e`, không đụng tới dữ liệu thật. `tests/sw_test.py` dựng một máy chủ giống GitHub Pages (cho trình duyệt giữ file 10 phút) có thể giả lập mất mạng, lỗi 503, trang bị gỡ (404), mạng rất chậm và một lần deploy mới. Nó kiểm tra app vẫn mở được từ bản đã lưu, nhận ngay bản mới khi mạng tốt, và mỗi trang chỉ chạy file của **một** lần deploy, kể cả khi mạng chậm đúng lúc vừa deploy.

## Sửa code

Sau khi sửa `index.html`, `sw.js`, `manifest.webmanifest` hay bất kỳ file nào trong `assets/`, chạy trước khi commit:

```bash
python3 tools/stamp.py
```

Lệnh này đóng dấu phiên bản (`?v=…`, tính từ nội dung các file, kể cả `sw.js`) vào các file mà trang tải và vào `sw.js`. Nhờ vậy service worker giữ trọn bộ file của từng bản deploy, và một trang không bao giờ chạy lẫn file của hai bản. App đã cài chỉ nhận bản mới khi dấu đổi, nên một thay đổi commit mà quên đóng dấu sẽ không bao giờ tới được các máy đó.

Để git tự từ chối commit khi quên đóng dấu, bật hook đi kèm (một lần cho mỗi bản clone; hook kiểm tra đúng những gì sắp được commit):

```bash
git config core.hooksPath .githooks
```

`tests/run.sh` cũng báo lỗi nếu quên. Dấu được tính trên nội dung với kiểu xuống dòng Unix (`.gitattributes` giữ kiểu này), nên clone trên Windows cũng ra đúng dấu. Thêm file script mới vào trang thì phải thêm nó vào `VERSIONED` trong `sw.js`; `tools/stamp.py` báo rõ nếu thiếu.

## Cấu trúc

```
index.html          khung giao diện
assets/core.js      logic thuần: cú pháp nhập nhanh, ngày tháng, lọc, sắp xếp, nhập/xuất (không đụng DOM)
assets/app.js       hiển thị, sự kiện, kéo thả, phím tắt, lưu trữ
assets/style.css    giao diện sáng/tối, responsive
assets/theme.js     áp giao diện sáng/tối trước khi trang hiện ra
sw.js               chạy offline: trang lấy từ mạng trước (mất mạng, lỗi hay chậm quá 4 giây thì dùng bản đã lưu);
                    file của trang lấy từ bản đã lưu theo dấu phiên bản, nên không bao giờ lẫn hai bản deploy
tools/stamp.py      đóng dấu phiên bản cho file của trang (xem Sửa code)
.githooks/          hook pre-commit: từ chối commit khi quên đóng dấu
tests/              test chạy trong trình duyệt, tests/sw_test.py, tests/stamp_test.py và tests/run.sh
```
