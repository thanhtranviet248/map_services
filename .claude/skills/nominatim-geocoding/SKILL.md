---
name: nominatim-geocoding
description: Gọi Nominatim geocoding / reverse geocoding (search, reverse, lookup, status) qua gateway /geocoding, tối ưu cho địa chỉ Việt Nam. Dùng khi làm tìm kiếm địa điểm, autocomplete, tra địa chỉ từ toạ độ hoặc debug import Nominatim.
---

# Nominatim geocoding

Gateway: `GET {GW}/geocoding/<endpoint>` → `nominatim:8080/<endpoint>`.

## Search
`/geocoding/search?q=Hồ Hoàn Kiếm&format=jsonv2&countrycodes=vn&accept-language=vi&limit=8`
- Ưu tiên vùng: `viewbox=minLon,maxLat,maxLon,minLat` (thêm `bounded=1` để giới hạn cứng).
- Structured: `street=`, `city=`, `county=`, `state=`.
- `lat`/`lon` trả về là **chuỗi** → ép số.

## Reverse
`/geocoding/reverse?lat=21.0285&lon=105.8542&format=jsonv2&zoom=18&accept-language=vi`
- `zoom` 18 = số nhà/toà, 16 = đường, 10 = quận/huyện, 5 = tỉnh. Không có kết quả → `{"error": "Unable to geocode"}` (HTTP 200).

## Khác
`/lookup?osm_ids=N123,W456`, `/status?format=json`, `/details?place_id=`.

## Lưu ý Việt Nam
- Địa chỉ OSM ở VN thường thiếu `addr:housenumber`; reverse hay trả về tên đường/phường.
- Không hỗ trợ autocomplete tiền tố thực sự; portal debounce 350 ms và cần ≥ 2 ký tự. Nếu cần gõ-tới-đâu-gợi-ý-tới-đó tốt hơn, cân nhắc Photon (đọc DB Nominatim).
- Image `mediagis/nominatim:4.5`: `PBF_PATH`, `IMPORT_STYLE=full`, `THREADS`; import lại = xoá volume `nominatim-db`.
