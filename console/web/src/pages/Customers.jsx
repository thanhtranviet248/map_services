import { useState } from 'react';
import { api, useApi, num, ago, go, Link, STATUS_LABEL } from '../api.js';
import { Modal, Badge, ErrorBox, Secret, CopyButton } from '../components/ui.jsx';

function CreateCustomer({ config, onClose, onCreated }) {
  const [f, setF] = useState({ name: '', company: '', contact_email: '', phone: '', tier: 'basic', notes: '',
    createLogin: true, login_email: '', createKey: true, first_key_label: 'Production', origins: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <Modal title="Thêm khách hàng" onClose={onClose} wide>
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        const body = { name: f.name, company: f.company, contact_email: f.contact_email, phone: f.phone, tier: f.tier, notes: f.notes };
        if (f.createLogin) body.login_email = f.login_email || f.contact_email;
        if (f.createKey) { body.first_key_label = f.first_key_label; body.allowed_origins = f.origins.split(/[\s,;]+/).filter(Boolean); }
        try { onCreated(await api('/api/admin/customers', { method: 'POST', body })); }
        catch (x) { setErr(x.message); setBusy(false); }
      }}>
        <div className="grid2">
          <label>Tên khách hàng *<input value={f.name} onChange={set('name')} required /></label>
          <label>Công ty<input value={f.company} onChange={set('company')} /></label>
          <label>Email liên hệ<input type="email" value={f.contact_email} onChange={set('contact_email')} /></label>
          <label>Điện thoại<input value={f.phone} onChange={set('phone')} /></label>
        </div>
        <label>Gói dịch vụ
          <select value={f.tier} onChange={set('tier')}>
            {Object.entries(config.tiers).map(([t, l]) => (
              <option key={t} value={t}>{config.tierLabels[t] ?? t} – tiles {num(l.tiles)} / geocoding {num(l.geocoding)} / routing {num(l.routing)} req/phút</option>
            ))}
          </select>
        </label>
        <label>Ghi chú<textarea rows={2} value={f.notes} onChange={set('notes')} /></label>
        <fieldset>
          <label className="check"><input type="checkbox" checked={f.createLogin} onChange={set('createLogin')} /> Tạo tài khoản đăng nhập cho khách (tự quản lý key)</label>
          {f.createLogin && <label>Email đăng nhập<input type="email" value={f.login_email} onChange={set('login_email')} placeholder={f.contact_email || 'mặc định = email liên hệ'} required={!f.contact_email} /></label>}
        </fieldset>
        <fieldset>
          <label className="check"><input type="checkbox" checked={f.createKey} onChange={set('createKey')} /> Cấp API key đầu tiên</label>
          {f.createKey && (
            <div className="grid2">
              <label>Tên key<input value={f.first_key_label} onChange={set('first_key_label')} /></label>
              <label>Domain được phép (cách nhau bởi dấu phẩy)<input value={f.origins} onChange={set('origins')} placeholder="*.khachhang.vn, localhost:5173" /></label>
            </div>
          )}
        </fieldset>
        {err && <div className="alert err">{err}</div>}
        <div className="row end"><button type="button" className="btn" onClick={onClose}>Huỷ</button><button className="btn primary" disabled={busy}>Tạo khách hàng</button></div>
      </form>
    </Modal>
  );
}

export default function Customers({ config }) {
  const [rows, err, reload] = useApi('/api/admin/customers');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState(null);
  const [filter, setFilter] = useState('');
  const list = (rows ?? []).filter((c) => !filter || `${c.name} ${c.company ?? ''} ${c.slug} ${c.contact_email ?? ''}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div>
      <div className="row between">
        <h1>Khách hàng</h1>
        <div className="row">
          <input className="search" placeholder="Tìm khách hàng…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <button className="btn" onClick={async () => { const r = await api('/api/admin/sync', { method: 'POST' }); alert(`Đã nhập ${r.imported} key từ Kong`); reload(); }} title="Nhập consumer/key tạo bằng CLI">Đồng bộ từ Kong</button>
          <button className="btn primary" onClick={() => setCreating(true)}>+ Thêm khách hàng</button>
        </div>
      </div>
      <ErrorBox error={err} />
      <div className="card">
        {rows && !list.length ? <div className="empty">Chưa có khách hàng.</div> : (
          <div className="table-wrap"><table className="hover">
            <thead><tr><th>Khách hàng</th><th>Gói</th><th>Trạng thái</th><th className="r">Key</th><th className="r">Tài khoản</th><th className="r">Request 7 ngày</th><th>Dùng lần cuối</th></tr></thead>
            <tbody>{list.map((c) => (
              <tr key={c.id} onClick={() => go(`/customers/${c.id}`)}>
                <td><Link to={`/customers/${c.id}`}><strong>{c.name}</strong></Link><div className="muted small">{c.company || c.slug}</div></td>
                <td><Badge status={c.tier}>{config.tierLabels[c.tier] ?? c.tier}</Badge></td>
                <td><Badge status={c.status}>{STATUS_LABEL[c.status]}</Badge></td>
                <td className="r">{c.key_count}</td><td className="r">{c.user_count}</td>
                <td className="r">{num(c.requests_7d)}</td><td>{ago(c.last_used_at)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {creating && <CreateCustomer config={config} onClose={() => setCreating(false)} onCreated={(r) => { setCreating(false); setCreated(r); reload(); }} />}
      {created && (
        <Secret title={`Đã tạo khách hàng “${created.customer.name}”`} onClose={() => { const id = created.customer.id; setCreated(null); go(`/customers/${id}`); }}>
          {created.login && (
            <div className="kv">
              <div>Đăng nhập console</div><div><code>{location.origin}</code></div>
              <div>Email</div><div><code>{created.login.email}</code></div>
              <div>Mật khẩu tạm</div><div><code>{created.login.password}</code> <CopyButton text={`Console: ${location.origin}\nEmail: ${created.login.email}\nMật khẩu tạm: ${created.login.password}`} label="Chép thông tin đăng nhập" /></div>
            </div>
          )}
          {created.key && <div className="kv"><div>API key</div><div><code className="key">{created.key.key}</code> <CopyButton text={created.key.key} /></div></div>}
          {created.login && <p className="muted small">Khách sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên.</p>}
        </Secret>
      )}
    </div>
  );
}
