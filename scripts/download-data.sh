#!/usr/bin/env bash
# Chuẩn bị dữ liệu: PBF (theo DATA_SOURCE) + font glyphs cho TileServer GL.
#   ./scripts/download-data.sh            # dùng .env
#   DATA_SOURCE=url PBF_URL=... ./scripts/download-data.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
[ -f .env ] && set -a && . ./.env && set +a

DATA_SOURCE="${DATA_SOURCE:-geofabrik}"
OUT="data/osm/region.osm.pbf"
mkdir -p data/osm data/tiles tiles/fonts

fetch() { # url dest
  echo "→ Tải $1"
  if command -v aria2c >/dev/null; then
    # Geofabrik giới hạn ~130 KB/s mỗi kết nối → tải song song nhiều luồng
    aria2c -q -x 8 -s 8 -k 4M --max-tries=5 --allow-overwrite=true \
      -d "$(dirname "$2")" -o "$(basename "$2").part" "$1"
  else
    curl -fL --retry 3 --retry-delay 5 -o "$2.part" "$1"
  fi
  mv "$2.part" "$2"
}

case "$DATA_SOURCE" in
  geofabrik)
    fetch "${GEOFABRIK_URL:-https://download.geofabrik.de/asia/vietnam-latest.osm.pbf}" "$OUT" ;;
  url)
    [ -n "${PBF_URL:-}" ] || { echo "PBF_URL chưa được đặt"; exit 1; }
    fetch "$PBF_URL" "$OUT" ;;
  *) echo "DATA_SOURCE không hợp lệ: $DATA_SOURCE"; exit 1 ;;
esac
ls -lh "$OUT"

# Font glyphs (Noto Sans / Open Sans – hỗ trợ tiếng Việt)
if [ ! -d "tiles/fonts/Noto Sans Regular" ]; then
  TMP="$(mktemp -d)"
  fetch https://github.com/openmaptiles/fonts/releases/download/v2.0/v2.0.zip "$TMP/fonts.zip"
  (cd tiles/fonts && unzip -oq "$TMP/fonts.zip")
  rm -rf "$TMP"
fi
echo "✓ Fonts: $(ls tiles/fonts | tr '\n' ',' )"
echo "✓ Xong. Bước tiếp: docker compose --profile build run --rm planetiler"
