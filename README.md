# Map Services – Tilemap · Geocoding · Routing + API Gateway + Portal

Một stack dịch vụ bản đồ tự host cho Việt Nam:

| Dịch vụ | Công nghệ | Đường dẫn qua gateway |
|---|---|---|
| Tilemap (vector + raster) | Planetiler → TileServer GL, dữ liệu OSM (Geofabrik) | `/tiles/...` |
| Geocoding / reverse | Nominatim 4.5 | `/geocoding/search`, `/geocoding/reverse` |
| Routing | Valhalla | `/routing/route` (POST) |
| API Gateway | Kong 3.9 OSS (+ Kong Manager nội bộ) | `:8000` proxy, `:8002` Kong Manager |
| **Developer Console** | Express + React: quản lý khách hàng, API key, domain, thống kê, SDK | `:4000` |
| Portal khách hàng | React + MapLibre GL | `:3000` |

Tài liệu: [docs/PLAN.md](docs/PLAN.md) (kế hoạch), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (thiết kế luồng).

## Yêu cầu
Docker + Docker Compose v2, Node ≥ 18, bash (Linux/macOS/WSL/Git Bash).
Toàn Việt Nam: ~16 GB RAM, ~60 GB đĩa trống.

## Chạy nhanh
```bash
cp .env.example .env                                   # chỉnh mật khẩu, DATA_SOURCE
./scripts/download-data.sh                             # PBF + fonts
docker compose --profile build run --rm planetiler     # build tile → data/tiles/map.mbtiles
docker compose up -d                                   # lần đầu: Nominatim import 1–3h, Valhalla 20–60'
docker compose ps                                      # chờ tất cả healthy
node scripts/kong-setup.mjs                            # services, routes, plugin
# Mở http://localhost:4000, đăng nhập admin (CONSOLE_ADMIN_EMAIL / CONSOLE_ADMIN_PASSWORD trong .env)
# → tạo khách hàng → nhận API key
node scripts/smoke-test.mjs <API_KEY>                  # kiểm tra end-to-end
```
Portal demo: http://localhost:3000. Kong Manager (chỉ đọc/debug): http://localhost:8002.

### Nguồn dữ liệu (`DATA_SOURCE`)
- `geofabrik` (mặc định): extract Việt Nam từ Geofabrik.
- `url`: file PBF bất kỳ (`PBF_URL`), ví dụ extract tự cắt hoặc bản dump riêng.

## Gọi API (cho khách hàng)
```bash
KEY=...; GW=http://localhost:8000
# Style cho MapLibre/Mapbox GL (thêm ?apikey= vào mọi request tile)
curl "$GW/tiles/styles/streets/style.json?apikey=$KEY"
# Raster tile
curl -o t.png "$GW/tiles/styles/streets/14/13009/7212.png?apikey=$KEY"
# Geocoding
curl -H "x-api-key: $KEY" "$GW/geocoding/search?q=Hồ+Hoàn+Kiếm&format=jsonv2&countrycodes=vn"
# Reverse
curl -H "x-api-key: $KEY" "$GW/geocoding/reverse?lat=21.0285&lon=105.8542&format=jsonv2"
# Routing (xe máy)
curl -H "x-api-key: $KEY" -H 'content-type: application/json' "$GW/routing/route" \
  -d '{"locations":[{"lat":21.0285,"lon":105.8542},{"lat":21.0368,"lon":105.8346}],"costing":"motor_scooter","language":"vi-VN"}'
```

## Developer Console (http://localhost:4000)
Console là **nguồn sự thật** cho khách hàng và API key (DB `console` trên kong-db, đồng bộ xuống Kong).

**Admin** (`admin@local`, mật khẩu = `CONSOLE_ADMIN_PASSWORD` trong `.env`):
tạo khách hàng (kèm tài khoản đăng nhập + key đầu tiên), đổi gói, khoá/mở, cấp – xoay – tắt – thu hồi key,
thống kê toàn hệ thống, nhật ký thao tác (audit).

**Khách hàng tự phục vụ** (đăng nhập bằng tài khoản admin cấp): xem/tạo key, giới hạn domain cho từng key,
xem lượng dùng theo dịch vụ/giờ, đổi mật khẩu, copy đoạn code tích hợp có sẵn key.

**Giới hạn domain:** mỗi key có danh sách domain (`app.khachhang.vn`, `*.khachhang.vn`, `localhost:5173`…).
Gateway kiểm tra header `Origin` (hoặc `Referer`); sai domain hoặc thiếu cả hai → `403 ORIGIN_NOT_ALLOWED`.
`*.khachhang.vn` khớp cả `khachhang.vn`. Key gọi từ backend (không có Origin) thì để trống danh sách domain.

**Tích hợp vào portal của khách:**
```html
<script src="http://localhost:4000/sdk.js"></script>
<div id="map" style="height:500px"></div>
<script>
  MapServices.init({ apiKey: 'KEY_CUA_BAN' });
  (async () => {
    const map = await MapServices.createMap('map', { center: [105.85, 21.03], zoom: 12 });
    console.log(await MapServices.geocode('Hồ Hoàn Kiếm'));
    const r = await MapServices.route([[105.8542, 21.0285], [105.8346, 21.0368]], { vehicle: 'motorbike' });
    MapServices.drawRoute(map, r);
  })();
</script>
```
Tài liệu API: http://localhost:4000/docs · ví dụ chạy được: http://localhost:4000/examples/basic.html?key=KEY.

`scripts/customer.mjs` vẫn dùng được cho thao tác khẩn trên Kong, nhưng khách tạo bằng CLI sẽ không hiện trong console.

Hạn mức (request/phút) – free 600/30/20, basic 3000/120/60, pro 20000/600/300 (tiles/geocoding/routing).

## Phát triển portal
```bash
cd portal && npm install
VITE_GATEWAY_URL=http://localhost:8000 npm run dev
```

## Cấu trúc
```
docker-compose.yml   .env.example
docs/                PLAN.md, ARCHITECTURE.md
console/             server/ (Express API), web/ (React), public/ (sdk.js, examples)
scripts/             download-data.sh, kong-setup.mjs, customer.mjs, smoke-test.mjs, lib/kong.mjs
tiles/               config.json, styles/streets/style.json, fonts/ (tải về)
portal/              Vite + React + MapLibre
.claude/skills/      map-stack-ops, valhalla-routing, nominatim-geocoding, kong-gateway, maplibre-portal
data/                osm/region.osm.pbf, tiles/map.mbtiles (sinh ra)
```
