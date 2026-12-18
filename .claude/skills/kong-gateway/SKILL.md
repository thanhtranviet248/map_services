---
name: kong-gateway
description: Quản trị Kong API Gateway của dự án – services/routes cho tiles/geocoding/routing, key-auth, rate-limiting theo tier, giới hạn domain (origin guard), Developer Console :4000 (quản lý khách hàng/key/usage/SDK), Kong Manager. Dùng khi thêm khách hàng, đổi gói, thêm service mới, debug 401/403/429.
---

# Kong gateway

- Proxy: `:8000` (public). Admin API: `127.0.0.1:8001`. Kong Manager (console): http://localhost:8002.
- Cấu hình idempotent: `node scripts/kong-setup.mjs` (PUT theo tên; chạy lại an toàn).

## Khách hàng & key – qua Developer Console (nguồn sự thật)
- http://localhost:4000. Admin là `admin@local`, mật khẩu là `CONSOLE_ADMIN_PASSWORD` trong `.env`. Khách đăng nhập để tự quản lý key.
- Mã nguồn ở `console/`: `server/kong.mjs` đồng bộ consumer, credential và plugin; `server/usage.mjs` thống kê.
- Credential mang các tag `map-console`, `key-<id>`, `origin:<pattern>` và `disabled` khi bị tắt.
- Khi khởi động, console tự upsert plugin `post-function` (origin guard) và `http-log` (gửi về `/internal/kong-log`), đồng thời **xoá mọi `proxy-cache`**. Lý do: cache HIT trả response trước khi guard chạy, làm lộ tile cho domain lạ.

CLI chỉ dùng khi cần thao tác khẩn (khách tạo bằng CLI không hiện trong console):
```
node scripts/customer.mjs create acme --tier basic   # in API_KEY=...
node scripts/customer.mjs list
node scripts/customer.mjs tier acme pro
node scripts/customer.mjs rotate acme
node scripts/customer.mjs revoke acme
```
Khách gửi key qua header `x-api-key`/`apikey` hoặc query `?apikey=` (tile cần query). `hide_credentials` xoá key trước khi tới upstream.

## Tier (request/phút) – sửa ở `scripts/lib/kong.mjs`
| tier | tiles | geocoding | routing |
|---|---|---|---|
| free | 600 | 30 | 20 |
| basic | 3000 | 120 | 60 |
| pro | 20000 | 600 | 300 |

Rate-limiting gắn theo cặp consumer × service, `policy: local` (nhiều node Kong → chuyển `redis`).

## Thêm service mới
Thêm vào `SERVICES` trong `scripts/lib/kong.mjs` (url, path, methods) + quota trong `TIERS`, chạy lại kong-setup và `customer.mjs tier <tên> <tier>` cho khách hiện có.

## Debug
- 401: thiếu/sai key. 403 `ORIGIN_NOT_ALLOWED`: Origin/Referer không nằm trong domain của key (hoặc thiếu header). 403 `KEY_DISABLED`: key bị tắt. 429: vượt quota (xem header `RateLimit-*`). 502/504: upstream chưa healthy.
- `curl -s localhost:8001/plugins | jq '.data[] | {name, service: .service.id, consumer: .consumer.id}'`.
- Usage không lên: xem log `docker compose logs console` (flush mỗi 10s, index key làm mới mỗi 60s).
