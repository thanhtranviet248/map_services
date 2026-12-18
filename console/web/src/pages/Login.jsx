import { useState } from 'react';
import { api, Link } from '../api.js';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="login-wrap">
      <form className="card login" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await api('/api/auth/login', { method: 'POST', body: { email, password } }); await onLogin(); }
        catch (x) { setErr(x.message); setBusy(false); }
      }}>
        <div className="brand big"><span className="logo">◆</span> Map API Console</div>
        <p className="muted">Quản lý API key cho bản đồ, tìm kiếm địa chỉ và chỉ đường.</p>
        <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label>Mật khẩu<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {err && <div className="alert err">{err}</div>}
        <button className="btn primary block" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
        <p className="muted small center">Chưa có tài khoản? Liên hệ quản trị viên để được cấp. · <Link to="/docs">Tài liệu API</Link></p>
      </form>
    </div>
  );
}
