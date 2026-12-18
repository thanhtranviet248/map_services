// Thống kê sử dụng: Kong http-log → gộp trong bộ nhớ → upsert theo giờ.
import { q, many } from './db.mjs';

let keyIndex = new Map(); // kong_credential_id → {key_id, customer_id}
let consumerIndex = new Map(); // kong_consumer_id → customer_id (dự phòng khi credential vừa đổi)
export async function refreshKeyIndex() {
  const rows = await many('SELECT id, customer_id, kong_credential_id FROM api_keys WHERE kong_credential_id IS NOT NULL');
  // Gộp với bản cũ để log của credential vừa xoay/thu hồi (còn trong hàng đợi) vẫn được tính đúng key.
  keyIndex = new Map([...keyIndex, ...rows.map((r) => [r.kong_credential_id, { key_id: r.id, customer_id: r.customer_id }])]);
  const cs = await many('SELECT id, kong_consumer_id FROM customers WHERE kong_consumer_id IS NOT NULL');
  consumerIndex = new Map(cs.map((c) => [c.kong_consumer_id, c.id]));
}

const buf = new Map();
const lastUsed = new Map();

export function ingest(entries) {
  for (const e of Array.isArray(entries) ? entries : [entries]) {
    const service = e?.service?.name;
    if (!service) continue;
    const ref = keyIndex.get(e.authenticated_entity?.id)
      ?? { key_id: 0, customer_id: consumerIndex.get(e.consumer?.id) ?? 0 };
    const t = new Date(e.started_at ?? Date.now());
    t.setUTCMinutes(0, 0, 0);
    const status = e.response?.status ?? 0;
    const k = `${t.toISOString()}|${ref.key_id}|${ref.customer_id}|${service}|${status}`;
    const cur = buf.get(k) ?? { count: 0, latency: 0 };
    cur.count++;
    cur.latency += e.latencies?.request ?? 0;
    buf.set(k, cur);
    if (ref.key_id) lastUsed.set(ref.key_id, Math.max(lastUsed.get(ref.key_id) ?? 0, e.started_at ?? Date.now()));
  }
}

export async function flush() {
  if (!buf.size && !lastUsed.size) return;
  const rows = [...buf.entries()];
  buf.clear();
  const used = [...lastUsed.entries()];
  lastUsed.clear();
  for (const [k, v] of rows) {
    const [bucket, keyId, customerId, service, status] = k.split('|');
    await q(`INSERT INTO usage_hourly (bucket, key_id, customer_id, service, status, count, latency_ms)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (bucket, customer_id, key_id, service, status)
      DO UPDATE SET count = usage_hourly.count + EXCLUDED.count, latency_ms = usage_hourly.latency_ms + EXCLUDED.latency_ms`,
    [bucket, +keyId, +customerId, service, +status, v.count, Math.round(v.latency)]);
  }
  for (const [id, ts] of used) {
    await q('UPDATE api_keys SET last_used_at = GREATEST(coalesce(last_used_at, to_timestamp(0)), to_timestamp($2/1000.0)) WHERE id=$1', [id, ts]);
  }
}

// ---------- Truy vấn ----------
// filter: { customerId?, keyId? }, days: 1..90
function where(filter, params) {
  const cond = ['bucket >= now() - make_interval(days => $1)'];
  if (filter.customerId != null) { params.push(filter.customerId); cond.push(`customer_id = $${params.length}`); }
  if (filter.keyId != null) { params.push(filter.keyId); cond.push(`key_id = $${params.length}`); }
  return cond.join(' AND ');
}

export async function summary(filter = {}, days = 7) {
  days = Math.min(Math.max(+days || 7, 1), 90);
  const hourly = days <= 2;
  const params = [days];
  const w = where(filter, params);
  const unit = hourly ? 'hour' : 'day';
  const series = await many(`
    SELECT date_trunc('${unit}', bucket AT TIME ZONE 'Asia/Ho_Chi_Minh') AS t, service,
           sum(count)::int AS total,
           sum(count) FILTER (WHERE status BETWEEN 200 AND 399)::int AS ok,
           sum(count) FILTER (WHERE status >= 400)::int AS errors
    FROM usage_hourly WHERE ${w} GROUP BY 1, 2 ORDER BY 1`, params);
  const byService = await many(`
    SELECT service, sum(count)::int AS total,
           sum(count) FILTER (WHERE status BETWEEN 200 AND 399)::int AS ok,
           sum(count) FILTER (WHERE status = 401)::int AS unauthorized,
           sum(count) FILTER (WHERE status = 403)::int AS forbidden,
           sum(count) FILTER (WHERE status = 429)::int AS rate_limited,
           sum(count) FILTER (WHERE status >= 500)::int AS server_errors,
           round(sum(latency_ms)::numeric / nullif(sum(count),0))::int AS avg_latency_ms
    FROM usage_hourly WHERE ${w} GROUP BY 1 ORDER BY 1`, params);
  const byStatus = await many(`SELECT status, sum(count)::int AS total FROM usage_hourly WHERE ${w} GROUP BY 1 ORDER BY 2 DESC`, params);
  return { days, unit, series, byService, byStatus };
}

export async function byKey(customerId, days = 30) {
  return many(`SELECT key_id, service, sum(count)::int AS total,
      sum(count) FILTER (WHERE status >= 400)::int AS errors
    FROM usage_hourly WHERE customer_id=$1 AND bucket >= now() - make_interval(days => $2)
    GROUP BY 1, 2`, [customerId, days]);
}

export async function topCustomers(days = 7) {
  return many(`SELECT c.id, c.name, c.tier, sum(u.count)::int AS total,
      sum(u.count) FILTER (WHERE u.status >= 400)::int AS errors
    FROM usage_hourly u JOIN customers c ON c.id = u.customer_id
    WHERE u.bucket >= now() - make_interval(days => $1)
    GROUP BY 1, 2, 3 ORDER BY total DESC LIMIT 10`, [days]);
}

export async function monthToDate(customerId) {
  return many(`SELECT service, sum(count)::int AS total FROM usage_hourly
    WHERE customer_id=$1 AND bucket >= date_trunc('month', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'
    GROUP BY 1`, [customerId]);
}
