# Kế hoạch dự án Map Services

## 1. Mục tiêu

Cung cấp cho khách hàng 3 dịch vụ bản đồ qua **một API Gateway duy nhất**, mỗi khách một **API key** riêng:

| Dịch vụ | Công nghệ | Đường dẫn qua Gateway |
|---|---|---|
| Tile map (vector + raster) | Planetiler (OpenMapTiles schema) + TileServer GL | `/tiles/...` |
| Geocoding / Reverse geocoding | Nominatim 4.5 | `/geocoding/search`, `/geocoding/reverse` |
| Routing cho xe | Valhalla | `/routing/route`, `/routing/isochrone`, ... |
| Gateway + Console | Kong Gateway OSS 3.9 + Kong Manager | `:8000` (proxy), `:8002` (console) |
| Portal khách hàng | React + MapLibre GL | `:3000` |

## 2. Nguồn dữ liệu: Geofabrik

Tile, geocoding và routing đều dựng từ **cùng một file `.osm.pbf`** (`data/osm/region.osm.pbf`). Cấu hình bằng `DATA_SOURCE` trong `.env`:

| Chế độ | Khi nào dùng | Cách lấy dữ liệu |
|---|---|---|
| `geofabrik` (mặc định) | Phủ toàn Việt Nam, cập nhật hằng ngày | Tải `vietnam-latest.osm.pbf` từ Geofabrik |
| `url` | Muốn dùng file PBF khác (extract tự cắt, bản dump riêng) | Đặt `PBF_URL` trỏ tới file |

## 3. Các giai đoạn

| # | Giai đoạn | Đầu ra | Trạng thái |
|---|---|---|---|
| 0 | Khảo sát nguồn dữ liệu, môi trường | Mục 2 ở trên | Xong |
| 1 | Hạ tầng: Docker Compose cho toàn stack | `docker-compose.yml`, `.env.example` | Xong |
| 2 | Data pipeline: tải/trích xuất PBF | `scripts/download-data.sh` | Xong |
| 3 | Tile service: build mbtiles + style + font tiếng Việt | `tiles/`, service `planetiler`, `tileserver` | Xong |
| 4 | Geocoding: Nominatim import PBF | service `nominatim` | Xong |
| 5 | Routing: Valhalla build graph (ô tô, xe máy, xe tải, ...) | service `valhalla` | Xong |
| 6 | Gateway: Kong + key-auth + rate-limit + CORS + cache tile | `scripts/kong-setup.mjs` | Xong |
| 7 | Quản lý khách hàng / API key | Kong Manager + `scripts/customer.mjs` | Xong |
| 8 | Portal khách: tìm kiếm, reverse, chỉ đường theo loại xe | `portal/` | Xong |
| 9 | Kiểm thử end-to-end | `scripts/smoke-test.mjs` | Xong |
| 10 | Production hardening | Mục 5 | Việc tiếp theo |

## 4. Thời gian build dữ liệu ước tính (toàn Việt Nam, ~300 MB PBF, 16 luồng, 32 GB RAM)

| Bước | Thời gian | Dung lượng |
|---|---|---|
| Tải PBF | 1–3 phút | ~300 MB |
| Planetiler → `vietnam.mbtiles` | 3–8 phút (lần đầu tải thêm ~1 GB water polygons) | ~0.6–1 GB |
| Valhalla build tiles | 5–15 phút | ~1 GB |
| Nominatim import | 40–90 phút | ~15–25 GB |

## 5. Production hardening (giai đoạn 10)

1. **Dữ liệu**: cập nhật Nominatim bằng replication diff của Geofabrik/OSM. Build lại Valhalla và tile hằng đêm theo kiểu blue/green.
2. **Ranh giới quốc gia**: kiểm tra hiển thị Hoàng Sa, Trường Sa theo quy định pháp luật VN. Bổ sung layer chủ quyền vào style nếu dữ liệu nguồn chưa có.
3. **Gateway**: bật HTTPS (Kong + cert), chuyển rate-limiting sang `redis` khi chạy nhiều node Kong, giới hạn Admin API/Kong Manager bằng VPN hoặc RBAC (bản Enterprise hoặc reverse proxy có auth).
4. **Quota và billing**: Prometheus plugin trên Kong cộng Grafana, thống kê theo consumer.
5. **Scale**: tileserver và valhalla là stateless nên scale ngang được. Nominatim scale bằng read-replica Postgres. Đặt CDN trước `/tiles`.
6. **Bảo mật key**: key gửi qua header `apikey` hoặc query. Phía web nên giới hạn key theo domain (plugin `acl` cộng kiểm tra `Origin`, hoặc custom plugin).
