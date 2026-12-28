# 🗂️ Zalo Tải Ảnh & Tự Tạo Thư Mục (Theo Tên Viết Ngay Dưới Ảnh)

Công cụ tiện ích mở rộng (Chrome / Edge / Zalo Web App) chuyên dụng giúp tự động nhận diện **cụm ảnh gửi trong tin nhắn Zalo** + **tên viết ngay bên dưới cụm ảnh** (ví dụ: gửi 3 ảnh quạt tản nhiệt rồi nhắn `330-14` hoặc `GL552` ngay bên dưới), sau đó **tự động tạo thư mục đúng tên đó** và **tải xếp toàn bộ ảnh gốc Full HD** vào đúng thư mục.

---

## ✨ Tính năng nổi bật

1. **Ghép chuẩn xác theo thứ tự thị giác trên màn hình Zalo**:
   - Gom 1 ảnh lẻ hoặc cụm nhiều ảnh (`HD`) liên tiếp, bỏ qua các dòng phân cách hệ thống (*"Hôm nay"*, *"Tin nhắn chưa đọc"*, biểu tượng cảm xúc `👍`, giờ gửi), lấy đúng **tin nhắn chữ nằm ngay bên dưới cụm ảnh** làm tên thư mục.
   - Hỗ trợ cả trường hợp người gửi gõ tên trực tiếp vào phần chú thích (caption) dưới ảnh trong cùng một bong bóng tin nhắn.
2. **2 cách tải cực nhanh**:
   - **Tải 1 chạm ngay trên tin nhắn**: Ngay cạnh dòng chữ dưới ảnh (như `330-14`) sẽ tự hiện nút `📁 Tải vào "330-14" (3 ảnh)`. Bấm 1 lần là tự tạo thư mục `330-14` và lưu đủ 3 ảnh vào trong.
   - **Tải hàng loạt cả cuộc trò chuyện**: Mở bảng **`🗂️ Tải Ảnh Xếp Thư Mục`** ở góc phải trên → bấm **`⬆️ Cuộn gom tin cũ`** (5 / 10 / 25 / 50 trang màn hình) → bấm **`⬇️ Tải & Tự Tạo Thư Mục`** để lưu hàng chục mã hàng một lượt.
3. **Lưu trực tiếp vào mọi ổ đĩa (`C:\`, `D:\`, `E:\`...) không hiện hộp thoại hỏi từng file**:
   - Bấm **`📂 Chọn thư mục`** 1 lần duy nhất (ví dụ `D:\Anh_Linh_Kien`), tool sẽ nhớ cho các lần sau và tự tạo các thư mục con `330-14\330-14_01.jpg`, `GL552\GL552_01.jpg`...
4. **Bóc ảnh gốc Full HD sắc nét & Chống tải trùng thông minh**:
   - Tự đọc dữ liệu gốc từ React Fiber (`oriUrl` / `hdUrl`) xuyên CORS và tự động mở bóc ảnh HD thật nếu Zalo ẩn link, giữ chữ/mã QR trên tem linh kiện rõ nét nhất.
   - Tự chuyển ký tự cấm của Windows trong mã sản phẩm (ví dụ `X550/K550` → `X550-K550`) để không bao giờ lỗi tạo thư mục.
   - Kiểm tra mã băm **SHA-256** của file trong thư mục để không bao giờ tải đè hoặc nhân bản trùng ảnh cũ; nếu có ảnh mới cùng mã hàng thì tự đánh số nối tiếp (`_04`, `_05`...).

---

## 🚀 Cách cài đặt nhanh (10 giây)

Vì cửa sổ **Zalo** anh đang dùng là ứng dụng Zalo Web chạy trên nền Chrome (có biểu tượng mảnh ghép tiện ích `🧩` trên thanh tiêu đề):

1. Chạy file **`Cai_Dat_Nhanh.bat`** (đường dẫn thư mục `extension` sẽ tự động được copy sẵn vào bộ nhớ tạm).
2. Trên trình duyệt Chrome, mở địa chỉ: `chrome://extensions/`
3. Bật công tắc **Chế độ dành cho nhà phát triển (Developer mode)** ở góc trên bên phải.
4. Bấm nút **Tải tiện ích đã giải nén (Load unpacked)** ở góc trên bên trái → bấm **`Ctrl + V`** để dán đường dẫn thư mục `extension` → bấm **Select Folder**.
5. Quay lại cửa sổ **Zalo** đang mở, bấm **`F5`** (hoặc `Ctrl + R`) để tải lại trang 1 lần — nút **`🗂️ Tải Ảnh Xếp Thư Mục`** và các nút **`📁 Tải vào "..."`** ngay dưới từng cụm ảnh sẽ xuất hiện ngay lập tức!
