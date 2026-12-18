import { useState } from 'react';
import { api, useApi, dt, ago, go, Link, STATUS_LABEL } from '../api.js';
import { Modal, Badge, ErrorBox, Secret, CopyButton, Tabs } from '../components/ui.jsx';
import KeysPanel from '../components/KeysPanel.jsx';
import { AuditTable } from './Audit.jsx';
import { keyUsageMap, LimitsTable, UsageSection } from './shared.jsx';

function EditCustomer({ c, config, onClose, onSaved }) {
  const [f, setF] = useState({ name: c.name, company: c.company ?? '', contact_email: c.contact_email ?? '', phone: c.phone ?? '', notes: c.notes ?? '', tier: c.tier });
  const [err, setErr] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Sửa thông tin khách hàng" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        try { await api(`/api/admin/customers/${c.id}`, { method: 'PATCH', body: f }); onSaved(); }
        catch (x) { setErr(x.message); }
      }}>
        <label>Tên<input value={f.name} onChange={set('name')} required /></label>
        <label>Công ty<input value={f.company} onChange={set('company')} /></label>
        <label>Email liên hệ<input type="email" value={f.contact_email} onChange={set('contact_email')} /></label>
        <label>Điện thoại<input value={f.phone} onChange={set('phone')} /></label>
        <label>Gói<select value={f.tier} onChange={set('tier')}>{Object.keys(config.tiers).map((t) => <option key={t} value={t}>{config.tierLabels[t] ?? t}</option>)}</select></label>
        <label>Ghi chú<textarea rows={3} value={f.notes} onChange={set('notes')} /></label>
        {err && <div className="alert err">{err}</div>}
        <div className="row end"><button type="button" className="btn" onClick={onClose}>Huỷ</button><button className="btn primary">Lưu</button></div>
      </form>
    </Modal>
  );
}

function Users({ customerId, users, reload }) {
  const [adding, setAdding] = useState(false);
  const [email, setEmail] = useState('');
  const [secret, setSecret] = useState(null);
  const [err, setErr] = useState(null);
  const act = async (fn) => { setErr(null); try { await fn(); reload(); } catch (x) { setErr(x.message); } };
  return (
    <div>
      {err && <div className="alert err">{err}</div>}
      {users.length ? (
        <div className="table-wrap"><table>
          <thead><tr><th>Email</th><th>Đăng nhập gần nhất</th><th>Trạng thái</th><th /></tr></thead>
          <tbody>{users.map((u) => (
            <tr key={u.id}>
              <td>{u.email}</td><td>{ago(u.last_login_at)}</td>
              <td>{u.must_change_password ? <Badge status="disabled">Chờ đổi mật khẩu</Badge> : <Badge status="active">Hoạt động</Badge>}</td>
              <td className="r nowrap">
                <button className="btn sm" onClick={() => act(async () => setSecret(await api(`/api/admin/users/${u.id}/reset-password`, { method: 'POST' })))}>Đặt lại mật khẩu</button>{' '}
                <button className="btn sm danger" onClick={() => confirm(`Xoá tài khoản ${u.email}?`) && act(() => api(`/api/admin/users/${u.id}`, { method: 'DELETE' }))}>Xoá</button>
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      ) : <div className="empty">Khách chưa có tài khoản đăng nhập – họ chưa thể tự quản lý key.</div>}
      {adding ? (
        <form className="row" onSubmit={(e) => { e.preventDefault(); act(async () => { setSecret(await api(`/api/admin/customers/${customerId}/users`, { method: 'POST', body: { email } })); setAdding(false); setEmail(''); }); }}>
          <input type="email" placeholder="email@khachhang.vn" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          <button className="btn primary">Tạo</button><button type="button" className="btn" onClick={() => setAdding(false)}>Huỷ</button>
        </form>
      ) : <button className="btn" onClick={() => setAdding(true)}>+ Thêm tài khoản đăng nhập</button>}
      {secret && (
        <Secret title="Thông tin đăng nhập" onClose={() => setSecret(null)}>
          <div className="kv">
            <div>Console</div><div><code>{location.origin}</code></div>
            <div>Email</div><div><code>{secret.email}</code></div>
            <div>Mật khẩu tạm</div><div><code>{secret.password}</code></div>
          </div>
          <CopyButton className="btn" text={`Console: ${location.origin}\nEmail: ${secret.email}\nMật khẩu tạm: ${secret.password}`} label="Chép thông tin để gửi khách" />
        </Secret>
      )}
    </div>
  );
}

export default function CustomerDetail({ id, config }) {
  const [d, err, reload] = useApi(`/api/admin/customers/${id}`);
  const [tab, setTab] = useState('keys');
  const [editing, setEditing] = useState(false);
  if (err && !d) return <div><Link to="/customers">← Khách hàng</Link><ErrorBox error={err} /></div>;
  if (!d) return <div className="boot">Đang tải…</div>;
  const c = d.customer;
  const setStatus = async (status) => { await api(`/api/admin/customers/${c.id}`, { method: 'PATCH', body: { status } }); reload(); };
  return (
    <div>
      <Link to="/customers" className="muted small">← Khách hàng</Link>
      <div className="row between">
        <h1>{c.name} <Badge status={c.tier}>{config.tierLabels[c.tier] ?? c.tier}</Badge> <Badge status={c.status}>{STATUS_LABEL[c.status]}</Badge></h1>
        <div className="row">
          <button className="btn" onClick={() => setEditing(true)}>Sửa thông tin / gói</button>
          {c.status === 'active'
            ? <button className="btn" onClick={() => confirm('Tạm ngưng khách hàng? Mọi API key của họ sẽ bị chặn (403) và họ không đăng nhập được.') && setStatus('suspended')}>Tạm ngưng</button>
            : <button className="btn primary" onClick={() => setStatus('active')}>Kích hoạt lại</button>}
          <button className="btn danger" onClick={async () => {
            if (prompt(`Xoá vĩnh viễn khách hàng, tất cả key và tài khoản. Gõ "${c.slug}" để xác nhận:`) !== c.slug) return;
            await api(`/api/admin/customers/${c.id}`, { method: 'DELETE' }); go('/customers');
          }}>Xoá</button>
        </div>
      </div>
      <div className="grid2">
        <div className="card">
          <h3>Thông tin</h3>
          <div className="kv">
            <div>Mã (consumer Kong)</div><div><code>{c.slug}</code></div>
            <div>Công ty</div><div>{c.company || '—'}</div>
            <div>Email liên hệ</div><div>{c.contact_email || '—'}</div>
            <div>Điện thoại</div><div>{c.phone || '—'}</div>
            <div>Ngày tạo</div><div>{dt(c.created_at)}</div>
            {c.notes && <><div>Ghi chú</div><div className="pre">{c.notes}</div></>}
          </div>
        </div>
        <div className="card"><h3>Hạn mức gói {config.tierLabels[c.tier]}</h3><LimitsTable limits={d.limits} monthToDate={d.monthToDate} /></div>
      </div>
      <div className="card">
        <Tabs value={tab} onChange={setTab} tabs={[['keys', `API keys (${d.keys.filter((k) => k.status !== 'revoked').length})`], ['usage', 'Thống kê'], ['users', `Tài khoản (${d.users.length})`], ['audit', 'Nhật ký']]} />
        {tab === 'keys' && <KeysPanel keys={d.keys} base="/api/admin" createPath={`/api/admin/customers/${c.id}/keys`} reload={reload} config={config} usage={keyUsageMap(d.keyUsage)} />}
        {tab === 'usage' && <UsageSection base={`/api/admin/customers/${c.id}/usage`} keys={d.keys} />}
        {tab === 'users' && <Users customerId={c.id} users={d.users} reload={reload} />}
        {tab === 'audit' && <AuditTable rows={d.audit} />}
      </div>
      {editing && <EditCustomer c={c} config={config} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </div>
  );
}
