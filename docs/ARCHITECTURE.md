# Kiến trúc và luồng xử lý

## 1. Tổng quan

```mermaid
flowchart LR
  subgraph Client["Phía khách"]
    P[Portal React + MapLibre<br/>:3000]
    A[Ứng dụng khách khác<br/>mobile / backend]
  end

  subgraph GW["Kong Gateway :8000"]
    K{key-auth<br/>rate-limit<br/>CORS}
  end

  subgraph Svc["Mạng nội bộ Docker"]
    T[TileServer GL<br/>vector + raster]
    N[Nominatim<br/>geocode / reverse]
    V[Valhalla<br/>routing]
  end

  subgraph Admin["Quản trị"]
    C[Developer Console :4000<br/>admin + khách tự phục vụ]
    KM[Kong Manager :8002]
  end

  P -- apikey --> K
  A -- apikey --> K
  K -- /tiles --> T
  K -- /geocoding --> N
  K -- /routing --> V
  C -- Admin API :8001<br/>consumer, key, plugin --> K
  K -- http-log usage --> C
  KM -- Admin API :8001 --> K
```

Chỉ Kong (`8000`), Console (`4000`) và Portal (`3000`) mở ra ngoài. Admin API (`8001`) và Kong Manager (`8002`) chỉ bind `127.0.0.1`. Ba service lõi không publish port.

## 2. Luồng dữ liệu (build-time)

```mermaid
flowchart TD
  S2[(Geofabrik<br/>vietnam-latest)] -- download-data.sh --> PBF
  S3[(PBF bất kỳ<br/>PBF_URL)] -- download-data.sh --> PBF
  PBF[data/osm/region.osm.pbf]
  PBF --> PL[Planetiler<br/>OpenMapTiles schema] --> MB[data/tiles/region.mbtiles] --> T[TileServer GL]
  PBF --> NI[Nominatim import<br/>osm2pgsql → PostGIS] --> N[Nominatim API]
  PBF --> VB[valhalla_build_tiles<br/>+ admins + timezones] --> V[Valhalla API]
```

Cả ba service dùng **chung một file PBF**. Nhờ vậy tên đường trên bản đồ, kết quả tìm kiếm và đường đi luôn khớp nhau.

## 3. Luồng cấp API key cho khách (Developer Console)

Console (`console/`) lưu khách hàng, tài khoản, key, domain và thống kê trong DB `console` (trên `kong-db`), đồng bộ xuống Kong qua Admin API. Mỗi khách hàng tương ứng một Kong consumer. Mỗi key là một credential `key-auth` gắn tag `map-console`, `key-<id>`, `origin:<pattern>`, và `disabled` khi bị tắt.

```mermaid
sequenceDiagram
  actor Admin
  participant C as Console :4000
  participant Kong as Kong Admin API
  actor Khách
  participant KP as Portal của khách

  Admin->>C: Tạo khách hàng (tên, gói, email)
  C->>Kong: PUT consumer + rate-limiting theo gói
  C->>Kong: POST key-auth (tags)
  C-->>Admin: mật khẩu đăng nhập + API key
  Admin-->>Khách: gửi thông tin đăng nhập
  Khách->>C: Đăng nhập → tạo key, khai báo domain (*.khachhang.vn)
  C->>Kong: cập nhật tags origin:*
  Khách->>C: Copy đoạn code (sdk.js + key)
  KP->>Kong: gọi API với key, Origin = app.khachhang.vn
  Kong-->>KP: 200 (sai domain → 403)
  Kong->>C: http-log → thống kê usage theo giờ
```

| Tier | Tiles | Geocoding | Routing |
|---|---|---|---|
| `free` | 600/phút | 30/phút | 20/phút |
| `basic` | 3000/phút | 120/phút | 60/phút |
| `pro` | 20000/phút | 600/phút | 300/phút |

Thao tác với key: **tắt/mở** (tag `disabled` → 403 `KEY_DISABLED`), **xoay** (key mới, key cũ trả 401 ngay), **thu hồi** (xoá credential). Mọi thao tác được ghi vào audit log. `scripts/customer.mjs` chỉ còn dùng cho thao tác khẩn trực tiếp trên Kong.

**Kiểm tra domain** do plugin `post-function` (origin guard) thực hiện sau `key-auth`. Plugin đọc tag `origin:*` của credential, so với `Origin` hoặc với host của `Referer`. Nếu không khớp, hoặc request không có cả hai header, gateway trả `403 ORIGIN_NOT_ALLOWED`. Mẫu `*.domain` khớp cả domain gốc. Key không khai báo domain thì không bị giới hạn, phù hợp cho gọi từ backend.

**Thống kê:** plugin `http-log` gửi mỗi request về `/internal/kong-log` (kèm `x-log-token`). Console gom dữ liệu trong bộ nhớ và ghi vào `usage_hourly` mỗi 10 giây.

## 4. Luồng request lúc chạy

```mermaid
sequenceDiagram
  participant U as Portal
  participant K as Kong
  participant T as TileServer
  participant N as Nominatim
  participant V as Valhalla

  U->>K: GET /tiles/styles/streets/style.json?apikey=…
  K->>K: key-auth → consumer, rate-limit (consumer×tiles)
  K->>T: GET /styles/streets/style.json (bỏ apikey)
  T-->>U: style (URL nguồn trỏ về http://gateway/tiles/…)
  U->>K: GET /tiles/data/openmaptiles/{z}/{x}/{y}.pbf (transformRequest gắn apikey)
  K-->>U: vector tile

  U->>K: GET /geocoding/search?q=Hồ Gươm&countrycodes=vn
  K->>N: /search?...
  N-->>U: danh sách địa điểm

  U->>K: POST /routing/route {locations, costing: motor_scooter|auto|truck…}
  K->>V: /route
  V-->>U: trips (polyline6, maneuvers, summary)
```

Các plugin Kong đã áp dụng:

| Plugin | Phạm vi | Mục đích |
|---|---|---|
| `key-auth` | global | Nhận key qua `apikey` hoặc `x-api-key` (header hoặc query), `hide_credentials=true` |
| `cors` | global | Cho portal và web khách gọi trực tiếp |
| `rate-limiting` | consumer × service | Quota theo tier |
| `post-function` (origin guard) | global | Giới hạn domain theo key, chặn key bị tắt |
| `http-log` | global | Gửi usage về Console |
| `request-size-limiting` | service routing | Chặn payload lớn |
| `correlation-id` | global | Header `X-Request-ID` để truy vết |

> Không dùng `proxy-cache`. Khi cache HIT, plugin này trả response trước khi origin guard chạy, nên một domain lạ có thể lấy được tile đã cache. Muốn cache thì đặt ở tầng sau gateway (TileServer, CDN có kiểm tra key).

## 5. Loại xe (Valhalla costing)

| Portal | Costing | Ghi chú VN |
|---|---|---|
| Ô tô | `auto` | Tuỳ chọn tránh cao tốc, tránh trạm thu phí |
| Xe máy | `motor_scooter` | Mặc định không đi cao tốc (đúng luật VN), `top_speed` 50 |
| Xe tải | `truck` | Chiều cao, rộng, dài, tải trọng, tải trục, hàng nguy hiểm |
| Xe khách | `bus` | |
| Xe đạp | `bicycle` | |

## 6. Cấu trúc thư mục

```
docker-compose.yml       Toàn bộ stack
.env.example             Cấu hình (nguồn dữ liệu, region, port)
scripts/
  download-data.sh       Tải PBF (geofabrik | url) + font
  kong-setup.mjs         Tạo services/routes/plugins trên Kong (idempotent)
  customer.mjs           Tạo/list/thu hồi khách hàng + API key
  smoke-test.mjs         Kiểm thử end-to-end qua gateway
tiles/                   Cấu hình TileServer GL, style, font
portal/                  Portal khách (Vite + React + MapLibre)
.claude/skills/          Skill cho Claude Code khi làm việc với dự án
```
