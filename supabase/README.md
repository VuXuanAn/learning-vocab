# Supabase cho thư viện từ vựng

Frontend dùng trực tiếp các bảng `folders`, `folder_members`, `notes`, `card_templates`, `user_card_progress`, `review_logs` và `user_preferences`. Không đọc/ghi snapshot.

## SQL cần chạy

Grammar: run `migrations/013_grammar_library.sql` in the Supabase SQL Editor. Grammar automatically merges on startup, local folder/entry changes (including Reading assignments), online and window focus. Failed requests retry after 30 seconds; pending changes and deletions survive reloads. Automatic sync touches only Grammar tables and their acknowledgements. Grammar has no study status or FSRS schedule. Content notes and source highlights are preserved. Owner RLS and a composite folder-owner foreign key protect the two cloud tables.

Reading: chạy thêm `migrations/011_reading_library.sql` để tạo bảng thư mục/bài đọc, sau đó `migrations/012_reading_study_notes.sql` cho ghi chú học tập có loại (ngữ pháp/cấu trúc câu/cách diễn đạt/khác), với RLS theo tài khoản. Chi tiết lưu trữ, HTML và Detect vocab tại [READING.md](READING.md).

Writing: chạy `migrations/015_writing_library.sql` để tạo thư mục/bài viết riêng theo tài khoản. **Lưu bài** ghi tên, Bài làm và Bài chữa lên Supabase. Lần mở Writing đầu tiên chuyển bản nháp trình duyệt cũ bằng ID hiện có, giữ nguyên bài đã lưu trên Supabase.

Học từ qua ảnh: chạy `migrations/019_vocabulary_images.sql` trong SQL Editor để tạo bucket riêng tư, bảng ảnh và RPC lưu ghim. Khi mở thư viện bằng trình duyệt đã lưu ảnh cũ, ứng dụng đưa các ảnh đó lên Supabase cùng tên, ngày tải lên và ghim. Bản chờ trong trình duyệt chỉ được dọn sau khi Supabase xác nhận bản ghi. Sau đó, cùng tài khoản có thể xem thư viện trên thiết bị khác.

Mở Supabase Dashboard → SQL Editor bằng role postgres:

1. `migrations/002_user_preferences.sql`: cài đặt cá nhân.
2. `migrations/003_shared_vocabulary.sql`: các bảng nội dung và RLS. **Bỏ qua nếu đã chạy thành công; không chạy lại để tránh lỗi bảng đã tồn tại.**
3. `migrations/005_row_sync.sql`: bổ sung timestamp cho log và RPC `save_card_review` lưu tiến độ + lịch sử trong cùng transaction. Có thể chạy lại file 005.
4. `migrations/006_fix_folder_insert_rls.sql`: vá policy đọc folder để INSERT RETURNING không bị lỗi 42501. Chạy cho project đã dùng bản 003 cũ; có thể chạy lại.
5. `migrations/004_remove_vocab_snapshots.sql`: xóa bảng/hàm snapshot cũ nếu còn. Không cần nhập dữ liệu cũ. Dữ liệu ở các bảng mới không bị xóa.
6. `migrations/014_direct_vocabulary.sql`: tạo RPC ghi trực tiếp thẻ, thư mục, mẫu thẻ và nhập backup. Chạy trước khi dùng phiên bản mới.
7. `operations/verify_shared_vocabulary.sql`: kiểm tra các bảng, RLS và RPC mới.

File 005 cung cấp RPC lưu lịch ôn và lịch sử. File 014 dùng RLS và các quyền ghi từ 003.

## Cấu hình

Điền `.env` ở thư mục gốc:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_your_key
```

Hỗ trợ legacy `VITE_SUPABASE_ANON_KEY`. Frontend không dùng service_role/secret key. Gemini key tiếp tục đặt trong `server/.env`. Sau khi thay VITE_* cần khởi động lại frontend hoặc build lại production.

## Lưu trực tiếp từ vựng

- Khi mở ứng dụng, thư viện được tải từ Supabase. IndexedDB giữ cache riêng theo tài khoản để hiển thị và tìm kiếm.
- Thêm, sửa, xóa, nhập backup và trả lời thẻ được gửi ngay lên Supabase. Giao diện chỉ xác nhận lưu sau khi Supabase trả thành công. Các thao tác ghi cần mạng.
- Mỗi lượt ôn dùng RPC lưu cùng lúc lịch ôn và lịch sử. Xóa thư mục xóa các thẻ trực tiếp và chuyển thư mục con lên một cấp trong cùng giao dịch.
- Lần mở đầu sau cập nhật, ứng dụng chuyển các thay đổi còn chờ trong kho từ vựng cũ của tài khoản lên Supabase một lần.

## Cache và quyền truy cập

Cache mới có tên `vocab-rows-v1-account-<user_id>`, tách riêng tài khoản và không tự nhập dữ liệu từ database snapshot cũ. Dữ liệu cũ trên trình duyệt không tự tải lên lại. Cài đặt cá nhân được đồng bộ riêng qua `user_preferences`.

Mẫu thẻ cá nhân nằm trong `card_templates`; nội dung mẫu nhúng trong từng note giúp thành viên được chia sẻ hiển thị được thẻ. Owner quản lý folder/thành viên; editor sửa note; viewer chỉ xem và học với tiến độ riêng. Chia sẻ không tự áp dụng cho folder con. Giao diện quản lý lời mời/thành viên chưa được bổ sung; có thể thêm thành viên bằng SQL như trong `SHARED_VOCABULARY_MIGRATION.md`.

Giữ schema `vocab_private` ngoài API Exposed schemas. RLS kiểm tra phiên đăng nhập Supabase; không dựa vào quyền hiển thị trên frontend.

## Đăng nhập

Supabase Authentication → URL Configuration: thêm origin thực tế và redirect `/folders` cho Google OAuth, `/settings` nếu dùng xác nhận đăng ký email. Ví dụ `http://localhost:5173/folders`.

Bật Google provider trong Supabase, tạo OAuth Client ID Web application và dùng callback URL Supabase làm Authorized redirect URI. Client Secret chỉ đặt trong provider, không đưa vào frontend. Với OAuth Testing, thêm tài khoản vào Test users.

## Kiểm tra

```sh
npm run build
npm run lint
npm run test:server
```

Kiểm thử dùng IndexedDB/transport giả lập: ghi từng dòng, phân trang và cache metadata, offline/reopen, xóa mềm, thu hồi quyền, chỉnh sửa trong lúc gửi, hợp nhất trường và đồng bộ lịch ôn. Migration 005 được kiểm tra trên PostgreSQL nhúng về transaction, idempotency, revision và RLS; chưa xác minh project Supabase thật bằng phiên đăng nhập của bạn.

## Speaking và Google Drive

Sau đăng nhập, header có Speaking / Vocab / Reading. Vocab giữ folder, quản lý thẻ và ôn tập hiện tại; Reading là trang Sắp có. `/speaking` yêu cầu đăng nhập như Vocab.

### Thiết lập dịch vụ

1. Trong Google Cloud project đang chứa OAuth Client, mở APIs & Services → Library → Google Drive API → Enable. Có thể mở https://console.cloud.google.com/apis/library/drive.googleapis.com rồi chọn đúng project.
2. Google Auth Platform → Data Access → Add or remove scopes → thêm `https://www.googleapis.com/auth/drive.file`. Giữ email của bạn trong Audience → Test users nếu OAuth đang ở Testing. Không xin drive/drive.readonly toàn bộ Drive.
3. Supabase Authentication → URL Configuration → Redirect URLs: thêm `http://localhost:5173/speaking`, hoặc origin production thực tế + `/speaking`. Google OAuth Client vẫn dùng callback Supabase `https://<project-ref>.supabase.co/auth/v1/callback`; không thay callback đó bằng URL frontend.
4. Chạy toàn bộ `supabase/migrations/007_speaking_recordings.sql` trong SQL Editor. Bảng này chỉ chứa metadata và có RLS theo user_id. Không cần Google API key mới, Client Secret mới trong frontend hoặc public hóa file Drive.
5. Mở Speaking → Kết nối Google Drive → chọn cùng tài khoản Google và cấp quyền. Quyền được xin riêng khi bấm kết nối; đăng nhập thường không yêu cầu quyền Drive.

### Sử dụng

Dán đoạn văn, đặt tên bài, nghe mẫu bằng giọng đọc trình duyệt; ghi âm tối đa 5 phút rồi Dừng và lưu hoặc tải file audio tối đa 20 MB. Bản đã ghi xong được giữ trong IndexedDB riêng theo tài khoản. Nháp tên/đoạn văn giữ riêng trong localStorage để không mất khi redirect cấp quyền. Cần HTTPS hoặc localhost để truy cập micro. Đang ghi mà rời trang sẽ dừng micro; hãy Dừng và lưu trước khi rời trang.

Nghe lại bản local không cần Drive. Bấm Lưu lên Drive: tạo thư mục riêng tư `Vocab Library - Speaking`, dùng resumable upload, gắn appProperties/recordingId để retry có thể tìm file cũ. Sau khi Drive xác nhận file, giữ ID trên máy rồi lưu metadata vào Supabase. Nếu bước Supabase lỗi, bản âm thanh vẫn ở Drive và trên máy; bấm Lưu lịch sử để retry, không upload lại file. Các file không được chia sẻ công khai.

Lịch sử tải tối đa 500 bản gần nhất trên Supabase và hợp với bản local. Thiết bị khác đăng nhập cùng tài khoản, kết nối Drive rồi bấm Nghe lại: tải file bằng Drive API có Authorization, tạo blob URL tạm và phát bằng audio controls. Có nút Mở Drive để nghe bằng Google Drive trực tiếp. Phiên bản hiện tại dùng access token Google từ Supabase OAuth; khi token hết hạn/mất hoặc quyền bị từ chối cần Kết nối lại Drive. Không lưu provider token/refresh token vào bảng lịch sử; chưa có backend refresh token tự động.

CSP backend đã cho phép Google Drive API và phát blob audio. Bản ghi/metadata chưa tích hợp vào export JSON từ vựng hoặc row-sync Vocab; file âm thanh nằm ở Drive và bảng speaking_recordings riêng. Chưa có chức năng chấm điểm phát âm/Gemini/Azure trong tab này.

Kiểm tra tự động giả lập consent config, định dạng audio, resumable upload, file private, retry tránh trùng, lỗi quyền/token, chặn upload host lạ, phát file private và nâng schema DB không mất dữ liệu cũ. Chưa thực hiện OAuth/Drive thật hoặc ghi âm phần cứng trong môi trường kiểm thử.
