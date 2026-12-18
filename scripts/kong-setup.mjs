#!/usr/bin/env node
// Cấu hình Kong: services, routes, plugins toàn cục. Chạy lại nhiều lần vẫn an toàn (idempotent).
//   node scripts/kong-setup.mjs
import { ADMIN, SERVICES, kong, upsertPlugin } from './lib/kong.mjs';

async function waitForKong() {
  for (let i = 0; i < 60; i++) {
    try { await kong('GET', '/status'); return; } catch { await new Promise((r) => setTimeout(r, 2000)); }
  }
  throw new Error(`Không kết nối được Kong Admin API tại ${ADMIN}`);
}

await waitForKong();
console.log(`Kong Admin: ${ADMIN}`);

const ids = {};
for (const [name, s] of Object.entries(SERVICES)) {
  const svc = await kong('PUT', `/services/${name}`, {
    url: s.url, connect_timeout: 10000, read_timeout: 120000, write_timeout: 60000, retries: 2,
    tags: ['map-services'],
  });
  ids[name] = svc.id;
  await kong('PUT', `/routes/${name}`, {
    service: { id: svc.id }, paths: [s.path], strip_path: true, methods: s.methods,
    protocols: ['http', 'https'], tags: ['map-services'],
  });
  console.log(`✓ service ${name.padEnd(10)} ${s.path.padEnd(11)} → ${s.url}`);
}

// --- Plugin toàn cục ---
await upsertPlugin('key-auth', {
  key_names: ['apikey', 'x-api-key'],
  key_in_header: true, key_in_query: true, key_in_body: false,
  hide_credentials: true,
  run_on_preflight: false,
});
await upsertPlugin('cors', {
  origins: ['*'],
  methods: ['GET', 'HEAD', 'POST', 'OPTIONS'],
  headers: ['Accept', 'Content-Type', 'apikey', 'x-api-key', 'X-Request-ID'],
  exposed_headers: ['X-Request-ID', 'X-RateLimit-Remaining-Minute', 'RateLimit-Remaining'],
  max_age: 3600,
  credentials: false,
});
await upsertPlugin('correlation-id', { header_name: 'X-Request-ID', generator: 'uuid', echo_downstream: true });
console.log('✓ plugin toàn cục: key-auth, cors, correlation-id');

// --- Plugin theo service ---
// Không bật proxy-cache: cache HIT sẽ trả về trước khi origin-guard của console kiểm tra domain.
await upsertPlugin('request-size-limiting', { allowed_payload_size: 1, size_unit: 'megabytes' }, { service: ids.routing });
console.log('✓ plugin service: request-size-limiting (routing)');

console.log('\nTạo khách hàng: node scripts/customer.mjs create <tên> --tier basic');
