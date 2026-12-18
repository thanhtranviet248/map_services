// Map API Console: quản trị khách hàng / API key / domain / thống kê + SDK & tài liệu.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initDb, one, many, q, audit } from './db.mjs';
import * as K from './kong.mjs';
import * as S from './service.mjs';
import * as A from './auth.mjs';
import * as U from './usage.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = +(process.env.PORT ?? 4000);
const GATEWAY = (process.env.PUBLIC_GATEWAY_URL ?? 'http://localhost:8000').replace(/\/$/, '');
const CONSOLE_URL = (process.env.PUBLIC_CONSOLE_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const LOG_TOKEN = process.env.CONSOLE_LOG_TOKEN || crypto.randomBytes(16).toString('hex');
const LOG_URL = process.env.CONSOLE_INTERNAL_URL ?? `http://console:${PORT}/internal/kong-log`;

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- Log từ Kong (nội bộ) ----------
app.post('/internal/kong-log', express.json({ limit: '20mb' }), (req, res) => {
  if (req.get('x-log-token') !== LOG_TOKEN) return res.status(403).end();
  U.ingest(req.body);
  res.status(204).end();
});

app.use(express.json({ limit: '256kb' }));
app.use(wrap(A.loadUser));

// ---------- Công khai ----------
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/config', (_req, res) => res.json({
  gateway: GATEWAY, console: CONSOLE_URL, tiers: K.TIERS, tierLabels: K.TIER_LABELS, services: K.SERVICES,
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const u = await A.login(req, req.body.email, req.body.password);
  A.issue(res, u);
  res.json({ id: u.id, email: u.email, name: u.name, role: u.role, customer_id: u.customer_id, must_change_password: u.must_change_password });
}));
app.post('/api/auth/logout', (_req, res) => { A.clear(res); res.json({ ok: true }); });
app.get('/api/auth/me', A.requireUser, wrap(async (req, res) => {
  const customer = req.user.customer_id ? await one('SELECT id, name, company, tier, status FROM customers WHERE id=$1', [req.user.customer_id]) : null;
  res.json({ ...req.user, customer });
}));
app.post('/api/auth/password', A.requireUser, wrap(async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  const bcrypt = (await import('bcryptjs')).default;
  if (!(await bcrypt.compare(String(req.body.current ?? ''), u.password_hash))) throw new S.HttpError(400, 'Mật khẩu hiện tại không đúng');
  A.checkPassword(req.body.password);
  await q('UPDATE users SET password_hash=$2, must_change_password=false WHERE id=$1', [u.id, await A.hash(req.body.password)]);
  await audit(req.user, req.user.customer_id, 'user.password', {});
  res.json({ ok: true });
}));

// ---------- Admin ----------
const admin = express.Router();
admin.use(A.requireAdmin);

admin.get('/stats', wrap(async (req, res) => {
  const days = +req.query.days || 7;
  const [counts] = await many(`SELECT
      (SELECT count(*)::int FROM customers) AS customers,
      (SELECT count(*)::int FROM customers WHERE status='active') AS active_customers,
      (SELECT count(*)::int FROM api_keys WHERE status='active') AS active_keys,
      (SELECT count(*)::int FROM api_keys WHERE status='active' AND cardinality(allowed_origins)=0) AS unrestricted_keys`);
  res.json({ counts, usage: await U.summary({}, days), top: await U.topCustomers(days) });
}));

admin.get('/customers', wrap(async (_req, res) => {
  res.json(await many(`SELECT c.*,
      (SELECT count(*)::int FROM api_keys k WHERE k.customer_id=c.id AND k.status<>'revoked') AS key_count,
      (SELECT count(*)::int FROM users u WHERE u.customer_id=c.id) AS user_count,
      (SELECT coalesce(sum(count),0)::int FROM usage_hourly u WHERE u.customer_id=c.id AND u.bucket >= now() - interval '7 days') AS requests_7d,
      (SELECT max(last_used_at) FROM api_keys k WHERE k.customer_id=c.id) AS last_used_at
    FROM customers c ORDER BY c.created_at DESC`));
}));

admin.post('/customers', wrap(async (req, res) => {
  const { login_email, login_password, first_key_label, allowed_origins, ...data } = req.body;
  const c = await S.createCustomer(req.user, data);
  const out = { customer: c };
  try {
    if (login_email) out.login = await createLogin(req.user, c.id, { email: login_email, name: data.name, password: login_password });
    if (first_key_label !== undefined || allowed_origins) {
      out.key = S.publicKey(await S.createKey(req.user, c.id, { label: first_key_label, allowed_origins: allowed_origins ?? [] }));
    }
  } finally { await U.refreshKeyIndex(); }
  res.status(201).json(out);
}));

admin.get('/customers/:id', wrap(async (req, res) => {
  const c = await S.getCustomer(+req.params.id);
  const keys = await many('SELECT * FROM api_keys WHERE customer_id=$1 ORDER BY status=\'revoked\', created_at DESC', [c.id]);
  const users = await many('SELECT id, email, name, must_change_password, last_login_at, created_at FROM users WHERE customer_id=$1 ORDER BY id', [c.id]);
  const auditRows = await many('SELECT * FROM audit_log WHERE customer_id=$1 ORDER BY at DESC LIMIT 50', [c.id]);
  res.json({
    customer: c, limits: K.TIERS[c.tier], keys: keys.map((k) => S.publicKey(k)), users, audit: auditRows,
    keyUsage: await U.byKey(c.id, 30), monthToDate: await U.monthToDate(c.id),
  });
}));
admin.get('/customers/:id/usage', wrap(async (req, res) => {
  res.json(await U.summary({ customerId: +req.params.id, keyId: req.query.key_id ? +req.query.key_id : undefined }, req.query.days));
}));
admin.patch('/customers/:id', wrap(async (req, res) => res.json(await S.updateCustomer(req.user, +req.params.id, req.body))));
admin.delete('/customers/:id', wrap(async (req, res) => {
  await S.deleteCustomer(req.user, +req.params.id);
  await U.refreshKeyIndex();
  res.json({ ok: true });
}));

async function createLogin(actor, customerId, { email, name, password }) {
  if (!/^[^\s@]+@[^\s@]+$/.test(email ?? '')) throw new S.HttpError(400, 'Email đăng nhập không hợp lệ');
  if (await one('SELECT 1 FROM users WHERE lower(email)=lower($1)', [email])) throw new S.HttpError(409, 'Email đã được dùng');
  const temp = !password;
  const pw = password || A.randomPassword();
  if (!temp) A.checkPassword(pw);
  const u = await one(`INSERT INTO users (email, name, password_hash, role, customer_id, must_change_password)
    VALUES ($1,$2,$3,'customer',$4,$5) RETURNING id, email, name`, [email.trim(), name ?? null, await A.hash(pw), customerId, temp]);
  await audit(actor, customerId, 'user.create', { email: u.email });
  return { ...u, password: pw, temporary: temp };
}

admin.post('/customers/:id/users', wrap(async (req, res) => {
  await S.getCustomer(+req.params.id);
  res.status(201).json(await createLogin(req.user, +req.params.id, req.body));
}));
admin.post('/users/:id/reset-password', wrap(async (req, res) => {
  const u = await one(`SELECT * FROM users WHERE id=$1 AND role='customer'`, [+req.params.id]);
  if (!u) throw new S.HttpError(404, 'Không tìm thấy tài khoản');
  const pw = A.randomPassword();
  await q('UPDATE users SET password_hash=$2, must_change_password=true WHERE id=$1', [u.id, await A.hash(pw)]);
  await audit(req.user, u.customer_id, 'user.reset_password', { email: u.email });
  res.json({ email: u.email, password: pw, temporary: true });
}));
admin.delete('/users/:id', wrap(async (req, res) => {
  const u = await one(`DELETE FROM users WHERE id=$1 AND role='customer' RETURNING *`, [+req.params.id]);
  if (u) await audit(req.user, u.customer_id, 'user.delete', { email: u.email });
  res.json({ ok: true });
}));

admin.post('/customers/:id/keys', wrap(async (req, res) => {
  const k = await S.createKey(req.user, +req.params.id, req.body);
  await U.refreshKeyIndex();
  res.status(201).json(S.publicKey(k));
}));
admin.patch('/keys/:id', wrap(async (req, res) => res.json(S.publicKey(await S.updateKey(req.user, await S.getKey(+req.params.id), req.body)))));
admin.post('/keys/:id/rotate', wrap(async (req, res) => {
  const k = await S.rotateKey(req.user, await S.getKey(+req.params.id));
  await U.refreshKeyIndex();
  res.json(S.publicKey(k));
}));
admin.delete('/keys/:id', wrap(async (req, res) => res.json(S.publicKey(await S.revokeKey(req.user, await S.getKey(+req.params.id))))));
admin.get('/audit', wrap(async (req, res) => {
  res.json(await many(`SELECT a.*, c.name AS customer_name FROM audit_log a LEFT JOIN customers c ON c.id=a.customer_id
    ORDER BY a.at DESC LIMIT $1`, [Math.min(+req.query.limit || 100, 500)]));
}));
admin.post('/sync', wrap(async (_req, res) => {
  const imported = await S.importFromKong();
  await U.refreshKeyIndex();
  res.json({ imported });
}));
app.use('/api/admin', admin);

// ---------- Khách hàng tự phục vụ ----------
const me = express.Router();
me.use(A.requireCustomer);
me.use(wrap(async (req, _res, next) => {
  req.customer = await S.getCustomer(req.user.customer_id);
  if (req.customer.status !== 'active') throw new S.HttpError(403, 'Tài khoản đang bị tạm ngưng');
  next();
}));
const ownKey = (req) => S.getKey(+req.params.id, req.customer.id);

me.get('/overview', wrap(async (req, res) => {
  const c = req.customer;
  const keys = await many('SELECT * FROM api_keys WHERE customer_id=$1 ORDER BY status=\'revoked\', created_at DESC', [c.id]);
  res.json({
    customer: { id: c.id, name: c.name, company: c.company, tier: c.tier, status: c.status, created_at: c.created_at },
    limits: K.TIERS[c.tier], keys: keys.map((k) => S.publicKey(k)),
    monthToDate: await U.monthToDate(c.id), keyUsage: await U.byKey(c.id, 30), maxKeys: S.MAX_KEYS_PER_CUSTOMER,
  });
}));
me.get('/usage', wrap(async (req, res) => {
  res.json(await U.summary({ customerId: req.customer.id, keyId: req.query.key_id ? +req.query.key_id : undefined }, req.query.days));
}));
me.post('/keys', wrap(async (req, res) => {
  const k = await S.createKey(req.user, req.customer.id, { label: req.body.label, allowed_origins: req.body.allowed_origins ?? [] });
  await U.refreshKeyIndex();
  res.status(201).json(S.publicKey(k));
}));
me.patch('/keys/:id', wrap(async (req, res) => {
  const { label, allowed_origins, status } = req.body;
  res.json(S.publicKey(await S.updateKey(req.user, await ownKey(req), { label, allowed_origins, status })));
}));
me.post('/keys/:id/rotate', wrap(async (req, res) => {
  const k = await S.rotateKey(req.user, await ownKey(req));
  await U.refreshKeyIndex();
  res.json(S.publicKey(k));
}));
me.delete('/keys/:id', wrap(async (req, res) => res.json(S.publicKey(await S.revokeKey(req.user, await ownKey(req))))));
me.get('/audit', wrap(async (req, res) => {
  res.json(await many('SELECT at, user_email, action, detail FROM audit_log WHERE customer_id=$1 ORDER BY at DESC LIMIT 100', [req.customer.id]));
}));
app.use('/api/me', me);

app.use('/api', (_req, _res, next) => next(new S.HttpError(404, 'Không có API này')));

// ---------- SDK, ví dụ, giao diện ----------
const sdkSource = () => fs.readFileSync(path.join(ROOT, 'public/sdk.js'), 'utf8').replaceAll('__DEFAULT_GATEWAY__', GATEWAY);
app.get(['/sdk.js', '/sdk/v1.js'], (_req, res) => {
  res.type('application/javascript').set({ 'cache-control': 'public, max-age=300', 'access-control-allow-origin': '*' }).send(sdkSource());
});
app.use('/vendor', express.static(path.join(ROOT, 'vendor'), {
  maxAge: '7d', setHeaders: (res) => res.set('access-control-allow-origin', '*'),
}));
app.use('/examples', express.static(path.join(ROOT, 'public/examples')));
const WEB = path.join(ROOT, 'web/dist');
app.use(express.static(WEB, { index: false, maxAge: '1h' }));
app.get('*', (_req, res) => res.sendFile(path.join(WEB, 'index.html')));

// ---------- Lỗi ----------
app.use((err, _req, res, _next) => {
  const status = err.status ?? (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? `Lỗi hệ thống: ${err.message}` : err.message });
});

// ---------- Khởi động ----------
async function bootKong() {
  for (let i = 0; ; i++) {
    try {
      await K.ensureGatewayPlugins({ logUrl: LOG_URL, logToken: LOG_TOKEN });
      const n = await S.importFromKong();
      await U.refreshKeyIndex();
      console.log(`[kong] plugin origin-guard + http-log OK; nhập ${n} khách hàng từ Kong`);
      return;
    } catch (e) {
      if (i % 10 === 0) console.log(`[kong] chờ Kong Admin API… (${e.message})`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

await initDb();
await A.ensureAdmin();
app.listen(PORT, () => console.log(`[console] http://0.0.0.0:${PORT}  (gateway ${GATEWAY})`));
bootKong();
setInterval(() => U.flush().catch((e) => console.error('[usage]', e.message)), 10_000);
setInterval(() => U.refreshKeyIndex().catch(() => {}), 60_000);
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { await U.flush().catch(() => {}); process.exit(0); });
