// Nghiệp vụ: khách hàng, key, domain – ghi DB + đồng bộ Kong.
import { q, one, many, audit } from './db.mjs';
import * as K from './kong.mjs';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const MAX_KEYS_PER_CUSTOMER = 20;

// ---------- Domain ----------
const ORIGIN_RE = /^(\*|(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?)$/;

export function normalizeOrigins(list) {
  if (!Array.isArray(list)) throw new HttpError(400, 'allowed_origins phải là mảng');
  const out = [];
  for (let raw of list) {
    let v = String(raw ?? '').trim().toLowerCase();
    if (!v) continue;
    v = v.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[/?#].*$/, '');
    if (!ORIGIN_RE.test(v)) throw new HttpError(400, `Domain không hợp lệ: "${raw}". Ví dụ hợp lệ: khachhang.vn, *.khachhang.vn, localhost:5173`);
    if (!out.includes(v)) out.push(v);
  }
  if (out.length > 30) throw new HttpError(400, 'Tối đa 30 domain cho một key');
  return out;
}

// ---------- Hiển thị ----------
export function maskKey(k) { return k.slice(0, 7) + '…' + k.slice(-4); }

export function publicKey(row, { reveal = true } = {}) {
  return {
    id: row.id,
    customer_id: row.customer_id,
    label: row.label,
    key: reveal && row.status !== 'revoked' ? row.key : null,
    key_masked: maskKey(row.key),
    allowed_origins: row.allowed_origins,
    status: row.status,
    created_at: row.created_at,
    rotated_at: row.rotated_at,
    revoked_at: row.revoked_at,
    last_used_at: row.last_used_at,
  };
}

// ---------- Khách hàng ----------
export function slugify(s) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'kh';
}

export async function getCustomer(id) {
  const c = await one('SELECT * FROM customers WHERE id=$1', [id]);
  if (!c) throw new HttpError(404, 'Không tìm thấy khách hàng');
  return c;
}

export async function createCustomer(actor, { name, company, contact_email, phone, tier = 'basic', notes, slug }) {
  if (!name?.trim()) throw new HttpError(400, 'Thiếu tên khách hàng');
  if (!K.TIERS[tier]) throw new HttpError(400, 'Gói không hợp lệ');
  let s = slugify(slug || name);
  for (let i = 2; await one('SELECT 1 FROM customers WHERE slug=$1', [s]); i++) s = `${slugify(slug || name)}-${i}`;
  const consumer = await K.ensureConsumer(s);
  await K.applyTier(consumer.id, tier);
  const c = await one(`INSERT INTO customers (slug, name, company, contact_email, phone, tier, notes, kong_consumer_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
  [s, name.trim(), company ?? null, contact_email ?? null, phone ?? null, tier, notes ?? null, consumer.id]);
  await audit(actor, c.id, 'customer.create', { name: c.name, tier });
  return c;
}

export async function updateCustomer(actor, id, patch) {
  const c = await getCustomer(id);
  const fields = ['name', 'company', 'contact_email', 'phone', 'notes'];
  const next = { ...c };
  for (const f of fields) if (f in patch) next[f] = patch[f];
  if (patch.tier && patch.tier !== c.tier) {
    if (!K.TIERS[patch.tier]) throw new HttpError(400, 'Gói không hợp lệ');
    await K.applyTier(c.kong_consumer_id, patch.tier);
    next.tier = patch.tier;
    await audit(actor, id, 'customer.tier', { from: c.tier, to: patch.tier });
  }
  if (patch.status && patch.status !== c.status) {
    if (!['active', 'suspended'].includes(patch.status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
    next.status = patch.status;
    await audit(actor, id, patch.status === 'suspended' ? 'customer.suspend' : 'customer.activate', {});
  }
  const r = await one(`UPDATE customers SET name=$2, company=$3, contact_email=$4, phone=$5, notes=$6, tier=$7, status=$8
    WHERE id=$1 RETURNING *`, [id, next.name, next.company, next.contact_email, next.phone, next.notes, next.tier, next.status]);
  if (patch.status && patch.status !== c.status) await resyncKeys(r);
  return r;
}

export async function deleteCustomer(actor, id) {
  const c = await getCustomer(id);
  if (c.kong_consumer_id) await K.kong('DELETE', `/consumers/${c.kong_consumer_id}`);
  await q('DELETE FROM customers WHERE id=$1', [id]);
  await audit(actor, null, 'customer.delete', { id, name: c.name, slug: c.slug });
}

async function resyncKeys(customer) {
  const keys = await many(`SELECT * FROM api_keys WHERE customer_id=$1 AND status<>'revoked'`, [customer.id]);
  for (const k of keys) await K.updateCredentialTags(customer.kong_consumer_id, k.kong_credential_id, K.credentialTags(k, customer));
}

// ---------- API key ----------
export async function getKey(id, customerId) {
  const k = await one('SELECT * FROM api_keys WHERE id=$1', [id]);
  if (!k || (customerId != null && k.customer_id !== customerId)) throw new HttpError(404, 'Không tìm thấy API key');
  return k;
}

export async function createKey(actor, customerId, { label, allowed_origins = [] }) {
  const c = await getCustomer(customerId);
  const { n } = await one(`SELECT count(*)::int n FROM api_keys WHERE customer_id=$1 AND status<>'revoked'`, [customerId]);
  if (n >= MAX_KEYS_PER_CUSTOMER) throw new HttpError(400, `Tối đa ${MAX_KEYS_PER_CUSTOMER} key đang hoạt động`);
  const origins = normalizeOrigins(allowed_origins);
  const value = K.generateKey();
  const k = await one(`INSERT INTO api_keys (customer_id, label, key, allowed_origins) VALUES ($1,$2,$3,$4) RETURNING *`,
    [customerId, (label ?? '').trim() || 'API key', value, origins]);
  try {
    const cred = await K.createCredential(c.kong_consumer_id, value, K.credentialTags(k, c));
    await q('UPDATE api_keys SET kong_credential_id=$2 WHERE id=$1', [k.id, cred.id]);
    k.kong_credential_id = cred.id;
  } catch (e) {
    await q('DELETE FROM api_keys WHERE id=$1', [k.id]);
    throw e;
  }
  await audit(actor, customerId, 'key.create', { key_id: k.id, label: k.label, origins });
  return k;
}

export async function updateKey(actor, key, { label, allowed_origins, status }) {
  if (key.status === 'revoked') throw new HttpError(400, 'Key đã bị thu hồi');
  const c = await getCustomer(key.customer_id);
  const next = { ...key };
  if (label !== undefined) next.label = String(label).trim() || key.label;
  if (allowed_origins !== undefined) next.allowed_origins = normalizeOrigins(allowed_origins);
  if (status !== undefined) {
    if (!['active', 'disabled'].includes(status)) throw new HttpError(400, 'Trạng thái không hợp lệ');
    next.status = status;
  }
  await K.updateCredentialTags(c.kong_consumer_id, key.kong_credential_id, K.credentialTags(next, c));
  const r = await one('UPDATE api_keys SET label=$2, allowed_origins=$3, status=$4 WHERE id=$1 RETURNING *',
    [key.id, next.label, next.allowed_origins, next.status]);
  const changes = {};
  for (const f of ['label', 'allowed_origins', 'status']) {
    if (JSON.stringify(key[f]) !== JSON.stringify(next[f])) changes[f] = { from: key[f], to: next[f] };
  }
  if (Object.keys(changes).length) await audit(actor, key.customer_id, 'key.update', { key_id: key.id, ...changes });
  return r;
}

export async function rotateKey(actor, key) {
  if (key.status === 'revoked') throw new HttpError(400, 'Key đã bị thu hồi');
  const c = await getCustomer(key.customer_id);
  const value = K.generateKey();
  const cred = await K.createCredential(c.kong_consumer_id, value, K.credentialTags(key, c));
  await K.deleteCredential(c.kong_consumer_id, key.kong_credential_id);
  const r = await one('UPDATE api_keys SET key=$2, kong_credential_id=$3, rotated_at=now() WHERE id=$1 RETURNING *',
    [key.id, value, cred.id]);
  await audit(actor, key.customer_id, 'key.rotate', { key_id: key.id });
  return r;
}

export async function revokeKey(actor, key) {
  if (key.status === 'revoked') return key;
  const c = await getCustomer(key.customer_id);
  if (key.kong_credential_id) await K.deleteCredential(c.kong_consumer_id, key.kong_credential_id);
  const r = await one(`UPDATE api_keys SET status='revoked', revoked_at=now(), kong_credential_id=NULL WHERE id=$1 RETURNING *`, [key.id]);
  await audit(actor, key.customer_id, 'key.revoke', { key_id: key.id, label: key.label });
  return r;
}

// ---------- Đồng bộ ban đầu: nhập consumer đã tạo bằng CLI (scripts/customer.mjs) ----------
export async function importFromKong() {
  const consumers = await K.listAll('/consumers');
  let imported = 0;
  for (const con of consumers) {
    if (!con.username) continue;
    let c = await one('SELECT * FROM customers WHERE slug=$1', [con.username]);
    if (!c) {
      const tier = (con.tags ?? []).find((t) => t.startsWith('tier-'))?.slice(5) ?? 'basic';
      c = await one(`INSERT INTO customers (slug, name, tier, kong_consumer_id, notes) VALUES ($1,$1,$2,$3,$4) RETURNING *`,
        [con.username, K.TIERS[tier] ? tier : 'basic', con.id, 'Nhập tự động từ Kong']);
      imported++;
    } else if (c.kong_consumer_id !== con.id) {
      await q('UPDATE customers SET kong_consumer_id=$2 WHERE id=$1', [c.id, con.id]);
    }
    const creds = await K.listAll(`/consumers/${con.id}/key-auth`);
    for (const cr of creds) {
      if (await one('SELECT 1 FROM api_keys WHERE kong_credential_id=$1', [cr.id])) continue;
      const k = await one(`INSERT INTO api_keys (customer_id, label, key, kong_credential_id, created_at)
        VALUES ($1,$2,$3,$4,to_timestamp($5)) RETURNING *`, [c.id, 'Key nhập từ Kong', cr.key, cr.id, cr.created_at]);
      await K.updateCredentialTags(con.id, cr.id, K.credentialTags(k, c));
    }
  }
  return imported;
}
