import { useState } from 'react';
import { api } from '../api.js';

export default function Account({ forced, onDone }) {
  const [f, setF] = useState({ current: '', password: '', confirm: '' });
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="narrow">
      <h1>{forced ? 'Đặt mật khẩu mới' : 'Tài khoản'}</h1>
      {forced && <div className="alert warn">Bạn đang dùng mật khẩu tạm. Hãy đặt mật khẩu mới để tiếp tục.</div>}
      <form className="card" onSubmit={async (e) => {
        e.preventDefault(); setErr(null); setMsg(null);
        if (f.password !== f.confirm) return setErr('Mật khẩu nhập lại không khớp');
        try {
          await api('/api/auth/password', { method: 'POST', body: { current: f.current, password: f.password } });
          setMsg('Đã đổi mật khẩu.'); setF({ current: '', password: '', confirm: '' });
          onDone?.();
        } catch (x) { setErr(x.message); }
      }}>
        <h3>Đổi mật khẩu</h3>
        <label>Mật khẩu hiện tại<input type="password" autoComplete="current-password" value={f.current} onChange={set('current')} required /></label>
        <label>Mật khẩu mới (tối thiểu 8 ký tự)<input type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={set('password')} required /></label>
        <label>Nhập lại mật khẩu mới<input type="password" autoComplete="new-password" value={f.confirm} onChange={set('confirm')} required /></label>
        {err && <div className="alert err">{err}</div>}
        {msg && <div className="alert ok">{msg}</div>}
        <div className="row end"><button className="btn primary">Lưu mật khẩu</button></div>
      </form>
    </div>
  );
}
