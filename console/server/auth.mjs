// Đăng nhập: mật khẩu bcrypt, phiên = cookie ký HMAC (httpOnly, 12h).
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { one, q } from './db.mjs';
import { HttpError } from './service.mjs';

const SECRET = process.env.CONSOLE_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const COOKIE = 'mc_session';
const TTL = 12 * 3600 * 1000;
const SECURE = process.env.CONSOLE_COOKIE_SECURE === 'true';

const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

export function issue(res, user) {
  const payload = Buffer.from(JSON.stringify({ uid: user.id, exp: Date.now() + TTL })).toString('base64url');
  res.cookie(COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true, sameSite: 'lax', secure: SECURE, maxAge: TTL, path: '/',
  });
}
export function clear(res) { res.clearCookie(COOKIE, { path: '/' }); }

function readCookie(req) {
  const raw = (req.headers.cookie ?? '').split(';').map((s) => s.trim()).find((s) => s.startsWith(COOKIE + '='));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}

export async function loadUser(req, _res, next) {
  const s = readCookie(req);
  req.user = s ? await one('SELECT id, email, name, role, customer_id, must_change_password FROM users WHERE id=$1', [s.uid]) : null;
  next();
}

export const requireUser = (req, _res, next) => next(req.user ? undefined : new HttpError(401, 'Chưa đăng nhập'));
export const requireAdmin = (req, _res, next) =>
  next(req.user?.role === 'admin' ? undefined : new HttpError(req.user ? 403 : 401, 'Chỉ dành cho quản trị viên'));
export const requireCustomer = (req, _res, next) =>
  next(req.user?.role === 'customer' && req.user.customer_id ? undefined : new HttpError(req.user ? 403 : 401, 'Chỉ dành cho khách hàng'));

// Chống dò mật khẩu đơn giản: 10 lần sai / 15 phút / email+IP
const fails = new Map();
export async function login(req, email, password) {
  const k = `${String(email).toLowerCase()}|${req.ip}`;
  const f = fails.get(k);
  if (f && f.n >= 10 && Date.now() - f.t < 15 * 60e3) throw new HttpError(429, 'Sai mật khẩu quá nhiều lần, thử lại sau 15 phút');
  const u = await one('SELECT * FROM users WHERE lower(email)=lower($1)', [email ?? '']);
  if (!u || !(await bcrypt.compare(String(password ?? ''), u.password_hash))) {
    fails.set(k, { n: (f?.n ?? 0) + 1, t: Date.now() });
    throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
  }
  fails.delete(k);
  if (u.customer_id) {
    const c = await one('SELECT status FROM customers WHERE id=$1', [u.customer_id]);
    if (c?.status === 'suspended') throw new HttpError(403, 'Tài khoản khách hàng đang bị tạm ngưng – liên hệ quản trị viên');
  }
  await q('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  return u;
}

export const hash = (pw) => bcrypt.hash(pw, 10);
export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8) throw new HttpError(400, 'Mật khẩu tối thiểu 8 ký tự');
}
export const randomPassword = () => crypto.randomBytes(9).toString('base64url');

export async function ensureAdmin() {
  const email = process.env.CONSOLE_ADMIN_EMAIL || 'admin@local';
  const pw = process.env.CONSOLE_ADMIN_PASSWORD;
  const exists = await one(`SELECT id FROM users WHERE role='admin' LIMIT 1`);
  if (exists) return;
  const password = pw || randomPassword();
  await q(`INSERT INTO users (email, name, password_hash, role, must_change_password) VALUES ($1,'Quản trị viên',$2,'admin',$3)`,
    [email, await hash(password), !pw]);
  console.log(`[auth] Tạo tài khoản admin: ${email}${pw ? '' : ` / mật khẩu tạm: ${password}`}`);
}
