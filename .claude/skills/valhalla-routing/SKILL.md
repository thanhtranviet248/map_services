---
name: valhalla-routing
description: Kiến thức gọi Valhalla routing API (route, costing auto/motor_scooter/truck/bus/bicycle/pedestrian, costing_options, alternates, polyline6, locate, matrix, isochrone) qua gateway /routing. Dùng khi viết hoặc debug tính năng chỉ đường, tham số xe tải, tránh cao tốc/thu phí.
---

# Valhalla routing

Gateway: `POST {GW}/routing/route` (header `x-api-key`). Kong strip `/routing` → `valhalla:8002/route`.

## Request mẫu
```json
{
  "locations": [{"lat":21.0285,"lon":105.8542},{"lat":10.7769,"lon":106.7009}],
  "costing": "truck",
  "costing_options": {"truck": {"height":4,"width":2.5,"length":12,"weight":15,"axle_load":9,"hazmat":false,"use_tolls":0,"use_highways":0}},
  "units": "kilometers",
  "language": "vi-VN",
  "alternates": 2
}
```
- `trip.legs[].shape` là **polyline độ chính xác 6** → `polyline.decode(shape, 6)` trả `[lat, lon]`.
- `trip.summary.length` (km), `time` (giây), `has_toll`, `has_highway`.
- `alternates` chỉ hoạt động với đúng 2 điểm; kết quả ở `alternates[].trip`.
- Xe máy VN: `motor_scooter` với `use_highways: 0`, `use_primary` ~0.8, `top_speed` 60.
- `use_*` thang 0..1 (0 = tránh tối đa, không cấm tuyệt đối).
- Nếu `language` không hỗ trợ → 400; fallback `en-US`.

## Endpoint khác
`/locate`, `/sources_to_targets` (ma trận), `/isochrone`, `/optimized_route`, `/trace_route` (map-matching), `/status`.

## Lỗi thường gặp
- `171 No suitable edges near location` – điểm quá xa đường hoặc bị cấm với costing; thử `radius` trong location.
- `442 No path could be found` – ràng buộc xe tải quá chặt hoặc dữ liệu đứt.
