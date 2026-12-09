# Bước 8.1 — Thu thập logo và tài nguyên thương hiệu
## Phạm vi
Chỉ T1 và schema manifest tương thích ngược. Không sửa component, renderer, Export/Import, QC, hosting; không OpenAI API. Version ingestion 0.2.2 tự đổi input hash. Cần thu thập lại URL sau cập nhật. 
- Quan sát ảnh thực tế qua currentSrc, lazy-load native và cuộn; lấy data-src, data-lazy-src, data-original, data-srcset, data-bg và CSS background nhiều lớp/pseudo-element, các slide DOM đã tồn tại; không tự click hoặc thực thi hành động website.
- Phát hiện ứng viên logo qua marker logo/site-branding, link trang chủ, header/footer; ưu tiên trước banner và ảnh khác khi lưu. Không tự chọn icon làm logo. Chưa phải logo đã được người dùng xác nhận.
- SVG HTTP và inline SVG được raster hóa trong context Chromium offline (script bị tắt, chặn network, CSP), WebP lossless; inline không raster được thì crop phần đã render nếu đủ điều kiện, ghi rõ có thể dính nền. PNG/WebP có alpha giữ alpha. Ảnh thông thường WebP quality 85. Không lưu mã SVG thực thi vào assets.
- Tái dùng SHA-256, lưu asset observation theo trang và ứng viên brand.logoAssetId; trạng thái skipped có lý do. Giới hạn kích thước, dung lượng, số ảnh và request như cũ; retry URL quan sát tối đa 40/trang. Không vượt SSRF proxy, không bỏ chặn bot.
## Nghiệm thu
npm run test:ingestion; CI chạy hồi quy các bước trước. Fixture kiểm tra SVG logo, inline SVG, CSS logo, background banner/pseudo-element, native/custom lazy, data image, dedup, alpha/color, logo thiếu, ngân sách ảnh ưu tiên, cache. Dữ liệu test tổng hợp; kiểm thử website khách hàng thật trên Windows còn cần thực hiện, không bảo đảm lấy đủ mọi website. 
## Xem kết quả
clients/<slug>/ingestion/brand.json → logoAssetId. manifest.json → assets (id, file, width, height, bytes, SHA-256), pages[].assetObservations (role, kind, viewport, bbox, status, method, assetId/reason). File assets/<sha256>.webp. Bước 8.2 mới làm thư viện quản lý ảnh; 8.3 mới render logo. 

Fixture dùng div lồng nhau (không phụ thuộc main) và picture/srcset với nguồn riêng cho mobile.

Responsive asset response bodies are drained before navigation; missing observed responses retry via browser Image then bounded CORS fetch with cache reload (no direct network or authentication bypass). A failed source remains explicitly skipped.
