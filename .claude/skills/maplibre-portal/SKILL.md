---
name: maplibre-portal
description: Phát triển portal khách hàng (Vite + React + TypeScript + MapLibre GL) trong thư mục portal/ – bản đồ vector tile qua gateway, tìm kiếm autocomplete, reverse khi bấm bản đồ, chỉ đường nhiều loại xe. Dùng khi sửa giao diện portal, thêm tính năng bản đồ, xử lý API key phía client.
---

# Portal MapLibre

- Chạy dev: `cd portal && npm install && npm run dev` (port 3000). Biến: `VITE_GATEWAY_URL`, `VITE_API_KEY` (tuỳ chọn; người dùng có thể nhập key trên UI, lưu localStorage).
- Build: `npm run build` (tsc + vite). Docker: `portal/Dockerfile` (node build → nginx).

## Cấu trúc
- `src/api.ts` – client gateway: `search`, `reverse`, `route` (Valhalla, decode polyline6), định dạng km/phút, danh sách xe.
- `src/App.tsx` – map, marker A/B kéo thả, popup reverse, vẽ tuyến (`routes` source; layer `route-alt`, `route-casing`, `route-main`).
- `src/components/SearchBox.tsx` – autocomplete debounce 350 ms, phím mũi tên/Enter/Esc.
- `src/components/RoutePanel.tsx` – chọn xe, tránh cao tốc/thu phí, tuyến thay thế, thông số xe tải, danh sách chỉ dẫn.

## API key cho tile
`transformRequest` gắn `?apikey=` vào mọi URL bắt đầu bằng `GATEWAY` (style, TileJSON, tile, glyph). TileServer GL được chạy với `--public_url {GW}/tiles/` để URL trong style.json trỏ về gateway.

## Quy ước
- UI tiếng Việt; `accept-language=vi`, `countrycodes=vn`, routing `language: vi-VN`.
- Toạ độ trong state: `{lat, lon}`; MapLibre dùng `[lon, lat]`.
- Không chèn chuỗi từ API vào innerHTML – dùng `textContent`.
