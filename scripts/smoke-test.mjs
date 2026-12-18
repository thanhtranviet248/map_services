#!/usr/bin/env node
// Kiểm tra end-to-end qua gateway.
//   API_KEY=xxx node scripts/smoke-test.mjs   (hoặc: node scripts/smoke-test.mjs <key>)
const GW = process.env.GATEWAY_URL ?? 'http://localhost:8000';
const KEY = process.argv[2] ?? process.env.API_KEY;
if (!KEY) { console.error('Thiếu API key: node scripts/smoke-test.mjs <key>'); process.exit(1); }

let failed = 0;
async function check(name, fn) {
  const t = Date.now();
  try {
    const info = await fn();
    console.log(`✓ ${name.padEnd(34)} ${String(Date.now() - t).padStart(5)}ms  ${info ?? ''}`);
  } catch (e) {
    failed++;
    console.log(`✗ ${name.padEnd(34)} ${e.message}`);
  }
}
async function get(path, opts = {}) {
  const res = await fetch(GW + path, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}
const q = (p) => `${p}${p.includes('?') ? '&' : '?'}apikey=${KEY}`;

await check('Không có key → 401', async () => {
  const res = await fetch(`${GW}/geocoding/status`);
  if (res.status !== 401) throw new Error(`mong đợi 401, nhận ${res.status}`);
});
await check('Tiles: style.json', async () => {
  const s = await (await get(q('/tiles/styles/streets/style.json'))).json();
  return `${s.layers.length} layers`;
});
await check('Tiles: TileJSON', async () => {
  const tj = await (await get(q('/tiles/data/openmaptiles.json'))).json();
  return `zoom ${tj.minzoom}-${tj.maxzoom}`;
});
await check('Tiles: vector tile z14 Hà Nội', async () => {
  const res = await get(q('/tiles/data/openmaptiles/14/13009/7212.pbf'));
  return `${(await res.arrayBuffer()).byteLength} bytes, cache=${res.headers.get('x-cache-status')}`;
});
await check('Tiles: raster tile z14 (header x-api-key)', async () => {
  const res = await get('/tiles/styles/streets/14/13009/7212.png', { headers: { 'x-api-key': KEY } });
  return `${(await res.arrayBuffer()).byteLength} bytes`;
});
await check('Geocoding: "Hồ Hoàn Kiếm"', async () => {
  const r = await (await get(q(`/geocoding/search?q=${encodeURIComponent('Hồ Hoàn Kiếm')}&format=jsonv2&countrycodes=vn&limit=3`))).json();
  if (!r.length) throw new Error('không có kết quả');
  return `${r[0].display_name.slice(0, 60)} (${(+r[0].lat).toFixed(4)},${(+r[0].lon).toFixed(4)})`;
});
await check('Reverse: 21.0285,105.8542', async () => {
  const r = await (await get(q('/geocoding/reverse?lat=21.0285&lon=105.8542&format=jsonv2&accept-language=vi'))).json();
  if (r.error) throw new Error(r.error);
  return r.display_name.slice(0, 70);
});
for (const costing of ['auto', 'motor_scooter', 'truck']) {
  await check(`Routing: ${costing}`, async () => {
    const res = await get(q('/routing/route'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        locations: [{ lat: 21.0285, lon: 105.8542 }, { lat: 21.0368, lon: 105.8346 }],
        costing, units: 'kilometers', language: 'vi-VN',
      }),
    });
    const r = await res.json();
    const s = r.trip.summary;
    return `${s.length.toFixed(2)} km, ${Math.round(s.time / 60)} phút, rate-remaining=${res.headers.get('x-ratelimit-remaining-minute')}`;
  });
}

console.log(failed ? `\n${failed} kiểm tra thất bại` : '\nTất cả kiểm tra đạt');
process.exit(failed ? 1 : 0);
