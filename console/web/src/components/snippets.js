export function snippets({ key, gateway, consoleUrl }) {
  const k = key || 'YOUR_API_KEY';
  return {
    sdk: `<!-- 1. Nạp SDK -->
<script src="${consoleUrl}/sdk.js"></script>
<div id="map" style="height:480px"></div>
<script>
  // 2. Khởi tạo bằng API key (chỉ chạy trên domain đã khai báo)
  MapServices.init({ apiKey: '${k}' });

  // 3. Bản đồ
  MapServices.createMap('map', { center: [105.852, 21.028], zoom: 13 }).then(async (map) => {
    // 4. Tìm kiếm địa chỉ
    const [place] = await MapServices.geocode('Hồ Hoàn Kiếm');
    new maplibregl.Marker().setLngLat([place.lon, place.lat]).addTo(map);

    // 5. Chỉ đường (car | motorbike | truck | bicycle | pedestrian)
    const [route] = await MapServices.route(
      [[105.852, 21.028], [105.804, 21.035]],
      { vehicle: 'motorbike' }
    );
    MapServices.drawRoute(map, route);
    console.log(route.distance_km, 'km', MapServices.formatDuration(route.duration_s));
  });
</script>`,
    fetch: `const GATEWAY = '${gateway}';
const KEY = '${k}';
const headers = { 'x-api-key': KEY };

// Tìm kiếm (geocoding)
const places = await fetch(\`\${GATEWAY}/geocoding/search?q=\${encodeURIComponent('Hồ Gươm')}&format=jsonv2&countrycodes=vn\`, { headers })
  .then((r) => r.json());

// Toạ độ -> địa chỉ (reverse)
const addr = await fetch(\`\${GATEWAY}/geocoding/reverse?lat=21.028&lon=105.852&format=jsonv2\`, { headers })
  .then((r) => r.json());

// Chỉ đường (Valhalla)
const route = await fetch(\`\${GATEWAY}/routing/route\`, {
  method: 'POST',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify({
    locations: [{ lat: 21.028, lon: 105.852 }, { lat: 21.035, lon: 105.804 }],
    costing: 'motor_scooter',
    language: 'vi-VN',
  }),
}).then((r) => r.json());`,
    maplibre: `import maplibregl from 'maplibre-gl';

const KEY = '${k}';
const map = new maplibregl.Map({
  container: 'map',
  style: '${gateway}/tiles/styles/streets/style.json?apikey=' + KEY,
  center: [105.852, 21.028],
  zoom: 12,
  // Gắn key cho mọi request tile/font/sprite đi qua gateway
  transformRequest: (url) =>
    url.startsWith('${gateway}') && !url.includes('apikey=')
      ? { url: url + (url.includes('?') ? '&' : '?') + 'apikey=' + KEY }
      : { url },
});`,
    curl: `# Tìm kiếm
curl -H "x-api-key: ${k}" -H "Origin: https://ten-mien-cua-ban.vn" \\
  "${gateway}/geocoding/search?q=Ho+Guom&format=jsonv2"

# Chỉ đường
curl -X POST -H "x-api-key: ${k}" -H "Origin: https://ten-mien-cua-ban.vn" \\
  -H "content-type: application/json" "${gateway}/routing/route" \\
  -d '{"locations":[{"lat":21.028,"lon":105.852},{"lat":21.035,"lon":105.804}],"costing":"auto"}'

# Tile vector
curl -o tile.pbf "${gateway}/tiles/data/openmaptiles/12/3254/1793.pbf?apikey=${k}"`,
  };
}
