---
name: map-stack-ops
description: Vận hành stack map_services (docker compose: tileserver, nominatim, valhalla, kong, portal) – tải/cập nhật dữ liệu OSM (geofabrik/url), build tile Planetiler, khởi động, kiểm tra sức khoẻ, xem log, rebuild khi dữ liệu thay đổi. Dùng khi cần chạy, khởi động lại, debug hoặc cập nhật dữ liệu bản đồ.
---

# Vận hành stack bản đồ

## Thứ tự chạy lần đầu
1. `cp .env.example .env` – chỉnh `DATA_SOURCE` (geofabrik | url), mật khẩu.
2. `./scripts/download-data.sh` → `data/osm/region.osm.pbf` + fonts trong `tiles/fonts`.
3. `docker compose --profile build run --rm planetiler` → `data/tiles/map.mbtiles` (Việt Nam: ~10–20 phút, cần `PLANETILER_XMX` ≥ 4g).
4. `docker compose up -d` – Nominatim import lần đầu 1–3 giờ, Valhalla build tile 20–60 phút.
5. `node scripts/kong-setup.mjs` rồi `node scripts/customer.mjs create demo --tier basic`.
6. `node scripts/smoke-test.mjs <API_KEY>`.

## Kiểm tra
- `docker compose ps` – mọi service phải `healthy`.
- Log import: `docker compose logs -f nominatim valhalla`.
- Trực tiếp (bên trong mạng docker, bỏ qua gateway): `docker compose exec kong curl -s http://valhalla:8002/status`.

## Cập nhật dữ liệu
- Tải PBF mới → chạy lại planetiler → `docker compose restart tileserver`.
- Valhalla: `docker compose down valhalla && docker volume rm map-services_valhalla-data && docker compose up -d valhalla` (hoặc đặt `force_rebuild=True`).
- Nominatim: xoá volume `map-services_nominatim-db` để import lại (hoặc cấu hình replication diff).

## Lưu ý
- Tên file cố định: `data/osm/region.osm.pbf`, `data/tiles/map.mbtiles`.
- Windows: chạy shell script trong WSL/Git Bash; Docker Desktop cần ≥ 12 GB RAM cho Nominatim + Valhalla toàn VN.
