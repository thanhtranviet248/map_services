import { useEffect, useState, useCallback, createElement } from 'react';

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body } = {}) {
  const r = await fetch(path, {
    method, credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!r.ok) {
    if (r.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(r.status, data?.error ?? `HTTP ${r.status}`);
  }
  return data;
}

/** Tải dữ liệu, trả về [data, error, reload, loading] */
export function useApi(path, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const load = useCallback(() => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true }));
    api(path).then((data) => setState({ data, error: null, loading: false }),
      (error) => setState((s) => ({ data: s.data, error, loading: false })));
  }, [path]); // eslint-disable-line
  useEffect(load, [load, ...deps]);
  return [state.data, state.error, load, state.loading];
}

// ---------- Router tối giản ----------
export function usePath() {
  const [p, setP] = useState(location.pathname);
  useEffect(() => {
    const f = () => setP(location.pathname);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  return p;
}
export function go(to) {
  if (to === location.pathname + location.search) return;
  history.pushState(null, '', to);
  dispatchEvent(new PopStateEvent('popstate'));
  scrollTo(0, 0);
}
export function Link({ to, children, className, ...rest }) {
  return createElement('a', {
    href: to, className, ...rest,
    onClick: (e) => { if (e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); go(to); },
  }, children);
}

// ---------- Định dạng ----------
const nf = new Intl.NumberFormat('vi-VN');
export const num = (n) => nf.format(n ?? 0);
export const dt = (s) => (s ? new Date(s).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—');
export function ago(s) {
  if (!s) return 'chưa dùng';
  const d = (Date.now() - new Date(s)) / 1000;
  if (d < 60) return 'vừa xong';
  if (d < 3600) return `${Math.floor(d / 60)} phút trước`;
  if (d < 86400) return `${Math.floor(d / 3600)} giờ trước`;
  return `${Math.floor(d / 86400)} ngày trước`;
}
export const SERVICE_LABEL = { tiles: 'Bản đồ (tiles)', geocoding: 'Tìm kiếm (geocoding)', routing: 'Chỉ đường (routing)' };
export const STATUS_LABEL = { active: 'Đang hoạt động', disabled: 'Tạm khoá', revoked: 'Đã thu hồi', suspended: 'Tạm ngưng' };

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
}
