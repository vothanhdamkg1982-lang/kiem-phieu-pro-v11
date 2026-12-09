# KIỂM PHIẾU PRO V11.2.4 BETA – PHẦN MỀM KIỂM PHIẾU ĐA NĂNG
Tác giả: Võ Thanh Đậm. Một giao diện chung, lưu trên máy này hoặc đồng bộ nhiều máy.

## Nâng cấp từ V11.2.2 đã cài đặt
Đọc `HUONG-DAN-V11_2_3.md` trước khi cập nhật. Sao lưu cả hồ sơ trình duyệt; IndexedDB nâng lên v2, không thể mở bằng bản V11.2.2. Không chạy SQL.

## Hướng dẫn lịch sử: nâng cấp từ V11.2.1 đã cài đặt
Xem `HUONG-DAN-V11_2_2.md`. Không đổi cấu hình, không chạy SQL.

## Hướng dẫn lịch sử: nâng cấp từ V11.2 đã cài đặt
Xem `HUONG-DAN-V11_2_1.md`. Không chạy lại SQL khi đã nâng cấp V11.2; chỉ cập nhật mã báo cáo/giao diện.

## Hướng dẫn lịch sử: chỉ dùng khi nâng cấp từ V11.1 chưa có V11.2
1. Dừng kiểm phiếu trên tất cả máy. Đồng bộ hết hàng đợi; xuất JSON + nhật ký mỗi phòng. Sao lưu thư mục mã nguồn V11.1, đặc biệt `cloud-config.js`, và sao lưu dữ liệu cũ nếu cần. Không công khai bản sao lưu.
2. Giải nén bộ nâng cấp vào thư mục riêng, chép các tệp mới vào thư mục V11.1. Bản ZIP nâng cấp không chứa `cloud-config.js`. Nếu dùng ZIP đầy đủ, chép tệp cấu hình cũ vào trước khi chạy. Chỉ dùng project URL và publishable/anon key, tuyệt đối không dùng secret/service_role.
3. Trong đúng project KiemPhieuPro_V11 (`trvuomwpuqvtgqzvhcee`), chạy `supabase/VERIFY_V11_2.sql` (chỉ đọc). Kiểm tra V11.1=true, guest_guard=false, station_api=false, 7 bảng RLS. Ghi số phòng và phiếu đã lưu.
4. Chạy toàn bộ `supabase/UPGRADE_V11_2.sql` một lần. SQL dùng giao dịch, thêm 2 bảng và API trạm; không xóa phòng, phiếu, hay tài khoản. Nếu lỗi, dừng và gửi thông báo lỗi, không chạy lại từng phần. Sau đó chạy VERIFY và VERIFY_PERMISSIONS. Dự kiến 9 bảng RLS, guest_guard=true, station_api=true, anon_station_execute=false, authenticated_station_execute=true, số phòng/phiếu không đổi. Chưa thử SQL trên Supabase thật.
5. Chỉ sau khi kiểm tra quyền thành công, bật Anonymous Sign-Ins trong Authentication của Supabase. Không bật trước migration. Giữ giới hạn Auth/rate limit; trước khi public cần kiểm tra chống tạo tài khoản ồ ạt và cấu hình chống bot/CAPTCHA tương thích (bản này chưa tích hợp CAPTCHA). Không mở quyền bảng trực tiếp để khắc phục lỗi. Không thay đổi project khác.
6. Mở `index.html` với Live Server (Chrome/Edge; HTTPS hoặc localhost), Ctrl+F5. Trang tự chuyển đến giao diện chung `cloud.html`. Dùng tài khoản trưởng ban đang có. Kiểm thử bằng dữ liệu giả lập trước khi công bố. GitHub Pages cần repository mới hoặc bản sao dự phòng; giữ đường dẫn cloud.html nếu thay thế bản hiện tại. Chỉ đẩy mã nguồn, không đẩy dữ liệu, mật khẩu hay file sao lưu.

## Cách thiết lập
- Danh sách từ 1–500 ứng viên, số phát/thu về tự nhập; tối đa kỹ thuật hiện tại 10.000 phiếu/phòng. V11.2.2 đã thử 10.000 phiếu; V11.2.3 mới kiểm thử mô hình lưu trữ, chưa đo lại thực tế. Không phải số phiếu vô hạn. Có nút tạo danh sách mẫu, sửa tên theo từng dòng, hoặc cho phép chọn toàn bộ. Phân công căn cứ số phiếu thu về.
- Thông thường: số người cần bầu là giới hạn chọn trên phiếu; Bình chọn theo thứ hạng: giới hạn chọn, số được công nhận và ngưỡng tách riêng. VD 67 ứng viên, chọn tối đa 67, công nhận 13. Bằng phiếu ở ranh giới: chờ xử lý theo quy chế, không tự chọn người. Thể thức trong Đảng cần đúng quy chế thực tế, không mặc định lấy top K thay cho quy định.
- 1–9 ứng viên: nhập 13579 rồi Enter lưu; từ 10 ứng viên trở lên: nhập 1 5 12 36 67, Enter đánh dấu, F2 lưu. Xử lý trùng STT và ngoài phạm vi; phiếu vượt số chọn được ghi không hợp lệ khi xác nhận. Nút Chọn tất cả hỗ trợ phiếu có toàn bộ ứng viên. Sửa/xóa cần lý do; không tính phiếu đang chờ đồng bộ.

## Kiểm phiếu nhiều máy, không yêu cầu Gmail cho người kiểm
Trưởng ban đăng nhập -> tạo phòng -> Quản lý trạm bằng mã/QR -> điền tên trạm, vai trò và hạn mã -> tạo mã -> gửi riêng mã/link/QR. Mã là chuỗi ngẫu nhiên 32 ký tự hex, hiển thị khi tạo, lưu hash ở DB; mỗi mã dùng một lần. Máy khách mở cùng URL công khai, nhập mã hoặc mở link QR, bấm Gửi yêu cầu tham gia; không cần email/mật khẩu. Trưởng ban đối chiếu đúng người nhận, xác nhận trạm, rồi phân công khoảng phiếu. Chưa được duyệt không được vào phòng. Ví dụ máy trưởng ban 1–35, máy 02 36–70. Máy 02 chỉ sửa/nhập phần mình được giao. Giám sát chỉ đọc. Khi thay người, thu hồi quyền sau khi đối chiếu hàng đợi, cấp mã mới; phiếu đã kiểm giữ nguyên, phiếu chưa kiểm được giải phóng. Giữ tab để tiếp tục phiên khách; đóng tab/mất phiên cần mã mới. QR trên localhost không dùng được ở máy khác; dùng GitHub Pages/HTTPS. Cơ chế mã hạn 5–120 phút trước khi duyệt, giới hạn 5 lần thử/10 phút trên mỗi tài khoản khách; tài khoản ẩn danh vẫn được tạo tự động trong Supabase Auth. Trưởng ban không cần thao tác Supabase cho từng người.

## Lưu trên máy này
Cùng giao diện, không cần tài khoản cloud. Tạo phòng và nhập ngay; toàn bộ phiếu giao cho máy này. IndexedDB lưu theo origin/trình duyệt; hàng đợi lưu localStorage. Không đồng bộ tự động với cloud, không dùng cho máy không tin cậy. Chế độ local mới không có hệ thống đăng nhập/phân vai cục bộ V10; dùng quyền truy cập máy tính để bảo vệ. Dữ liệu cũ V10 không tự chuyển; sao lưu trước, bản cũ vẫn ở URL/thư mục cũ. File `legacy-recovery.html` giữ giao diện và code phục hồi dữ liệu V10; chỉ mở khi cần ở cùng origin/thư mục cũ, không phải giao diện chính, hoặc dùng bản gốc đã sao lưu. Nếu chuyển sang URL khác, dữ liệu trình duyệt cũ không đi theo. Chưa hỗ trợ nhập JSON phòng cloud vào chế độ local mới. Xuất JSON để lưu trữ/đối chiếu. Không xóa dữ liệu trình duyệt.

## Kiểm thử trước sử dụng
- Đọc `kiem-thu/KET-QUA-V11_2.txt`; test cục bộ dùng Chromium, backend/Auth/IndexedDB mô phỏng. Không thay thế thử trên DB và thiết bị thật.
- Dùng phòng giả lập 9 ứng viên và 67 ứng viên; Enter/F2, phiếu sai, sửa/xóa, bằng phiếu, in Word/Excel/PDF. Hai máy vật lý chia 35+35, tắt mạng một máy rồi nối lại, thử nhập trùng, thử mã hết hạn/dùng lại, khách chưa duyệt, sai phòng, thu hồi, xác minh RLS. Đối chiếu từng phiếu giấy, không khóa khi còn hàng đợi hoặc chưa đủ số phiếu. Không sử dụng dữ liệu thật nếu đơn vị chưa cho phép lưu trên dịch vụ đám mây; không liên kết số phiếu với danh tính người bỏ phiếu. Không phải hệ thống bỏ phiếu điện tử hoặc hệ thống đã được chứng nhận an toàn.

## Khôi phục khi gặp lỗi
Dừng thao tác, xuất JSON/hàng đợi, đối chiếu phiếu giấy. `ROLLBACK_V11_2_KEEP_DATA.sql` tắt API mã/QR, thu hồi khách, giữ bảng và lịch sử, giải phóng phiếu chưa kiểm. Không phải rollback schema đầy đủ; tắt Anonymous Sign-Ins. Chỉ chạy nếu đã nâng cấp và thật sự cần dừng chức năng. `RESUME_V11_2.sql` bật lại API, tạo mã mới; không khôi phục quyền cũ. Không dùng INSTALL.sql hoặc rollback V11.1 trên project đã nâng cấp. SQL lịch sử chỉ dành cho trường hợp được hướng dẫn riêng.
