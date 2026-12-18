import { useState } from 'react';
import { api, ago, dt, STATUS_LABEL } from '../api.js';
import { Modal, CopyButton, Code, Badge, Tabs, Secret } from './ui.jsx';
import { snippets } from './snippets.js';

const ORIGIN_HELP = (
  <ul className="help">
    <li><code>khachhang.vn</code> – đúng domain đó (mọi cổng)</li>
    <li><code>*.khachhang.vn</code> – domain gốc và mọi subdomain</li>
    <li><code>localhost:5173</code> – kèm cổng khi phát triển</li>
    <li><code>*</code> – không giới hạn (không khuyến nghị cho web công khai)</li>
    <li>Để trống = không giới hạn domain (dùng cho backend/server-to-server)</li>
  </ul>
);

function parseOrigins(text) {
  return text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
}

export function KeyForm({ initial, onSubmit, onCancel, submitLabel }) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [origins, setOrigins] = useState((initial?.allowed_origins ?? []).join('\n'));
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  return (
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { await onSubmit({ label: label.trim(), allowed_origins: parseOrigins(origins) }); }
      catch (x) { setErr(x.message); setBusy(false); }
    }}>
      <label>Tên gợi nhớ<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="VD: Website production" maxLength={80} /></label>
      <label>Domain được phép (mỗi dòng một domain)
        <textarea rows={5} value={origins} onChange={(e) => setOrigins(e.target.value)} placeholder={'*.khachhang.vn\nlocalhost:5173'} />
      </label>
      {ORIGIN_HELP}
      {err && <div className="alert err">{err}</div>}
      <div className="row end">
        <button type="button" className="btn" onClick={onCancel}>Huỷ</button>
        <button className="btn primary" disabled={busy}>{busy ? 'Đang lưu…' : submitLabel}</button>
      </div>
    </form>
  );
}

export function SnippetView({ apiKey, config }) {
  const [tab, setTab] = useState('sdk');
  const s = snippets({ key: apiKey, gateway: config.gateway, consoleUrl: config.console || location.origin });
  return (
    <>
      <Tabs value={tab} onChange={setTab} tabs={[['sdk', 'HTML + SDK'], ['fetch', 'JavaScript fetch'], ['maplibre', 'MapLibre'], ['curl', 'cURL']]} />
      <Code lang={tab === 'curl' ? 'bash' : tab === 'sdk' ? 'html' : 'javascript'}>{s[tab]}</Code>
      <p className="muted">Ví dụ chạy được: <a href={`/examples/basic.html?key=${encodeURIComponent(apiKey ?? '')}`} target="_blank" rel="noreferrer">/examples/basic.html</a> (cần cho phép domain <code>{location.host}</code> trên key này để thử).</p>
    </>
  );
}

function KeyValue({ k }) {
  const [show, setShow] = useState(false);
  if (!k.key) return <code className="key">{k.key_masked}</code>;
  return (
    <span className="key-wrap">
      <code className="key">{show ? k.key : k.key_masked}</code>
      <button className="btn sm ghost" onClick={() => setShow(!show)}>{show ? 'Ẩn' : 'Hiện'}</button>
      <CopyButton text={k.key} />
    </span>
  );
}

/**
 * Danh sách & thao tác API key – dùng chung cho admin và khách.
 * base: '/api/me' hoặc '/api/admin'; createPath: endpoint POST tạo key.
 */
export default function KeysPanel({ keys, base, createPath, reload, config, usage = {}, maxKeys }) {
  const [modal, setModal] = useState(null);
  const [showRevoked, setShowRevoked] = useState(false);
  const [err, setErr] = useState(null);
  const close = () => setModal(null);
  const act = async (fn) => { setErr(null); try { await fn(); reload(); } catch (e) { setErr(e.message); } };

  const visible = keys.filter((k) => showRevoked || k.status !== 'revoked');
  const revokedCount = keys.length - keys.filter((k) => k.status !== 'revoked').length;
  const activeCount = keys.filter((k) => k.status !== 'revoked').length;

  return (
    <div>
      <div className="row between">
        <div className="muted">{activeCount}{maxKeys ? `/${maxKeys}` : ''} key đang dùng{revokedCount ? ` · ${revokedCount} đã thu hồi` : ''}</div>
        <div className="row">
          {revokedCount > 0 && <label className="check"><input type="checkbox" checked={showRevoked} onChange={(e) => setShowRevoked(e.target.checked)} /> Hiện key đã thu hồi</label>}
          <button className="btn primary" onClick={() => setModal({ type: 'create' })}>+ Tạo API key</button>
        </div>
      </div>
      {err && <div className="alert err">{err}</div>}
      {visible.length === 0 && <div className="empty">Chưa có API key nào. Tạo key đầu tiên để bắt đầu tích hợp.</div>}
      <div className="keys">
        {visible.map((k) => (
          <div key={k.id} className={`keycard ${k.status}`}>
            <div className="row between">
              <div>
                <strong>{k.label || `Key #${k.id}`}</strong> <Badge status={k.status}>{STATUS_LABEL[k.status]}</Badge>
              </div>
              <div className="muted small">Tạo {dt(k.created_at)}{k.rotated_at ? ` · xoay ${dt(k.rotated_at)}` : ''} · dùng lần cuối: {ago(k.last_used_at)}</div>
            </div>
            <div className="row"><KeyValue k={k} /></div>
            <div className="origins">
              <span className="muted small">Domain được phép:</span>{' '}
              {k.allowed_origins?.length
                ? k.allowed_origins.map((o) => <span key={o} className="chip">{o}</span>)
                : <span className="chip warn" title="Key dùng được từ bất kỳ đâu">⚠ Không giới hạn</span>}
            </div>
            {usage[k.id] && <div className="muted small">30 ngày: {Object.entries(usage[k.id]).map(([s, n]) => `${s} ${n.toLocaleString('vi-VN')}`).join(' · ')}</div>}
            {k.status !== 'revoked' && (
              <div className="row actions">
                <button className="btn sm" onClick={() => setModal({ type: 'snippet', key: k })}>&lt;/&gt; Code tích hợp</button>
                <button className="btn sm" onClick={() => setModal({ type: 'edit', key: k })}>Sửa domain / tên</button>
                {k.status === 'active'
                  ? <button className="btn sm" onClick={() => act(() => api(`${base}/keys/${k.id}`, { method: 'PATCH', body: { status: 'disabled' } }))}>Tạm khoá</button>
                  : <button className="btn sm" onClick={() => act(() => api(`${base}/keys/${k.id}`, { method: 'PATCH', body: { status: 'active' } }))}>Mở khoá</button>}
                <button className="btn sm" onClick={() => setModal({ type: 'rotate', key: k })}>Xoay key</button>
                <button className="btn sm danger" onClick={() => setModal({ type: 'revoke', key: k })}>Thu hồi</button>
              </div>
            )}
          </div>
        ))}
      </div>

      {modal?.type === 'create' && (
        <Modal title="Tạo API key mới" onClose={close}>
          <KeyForm submitLabel="Tạo key" onCancel={close} onSubmit={async (body) => {
            const k = await api(createPath, { method: 'POST', body });
            reload();
            setModal({ type: 'created', key: k });
          }} />
        </Modal>
      )}
      {modal?.type === 'created' && (
        <Secret title="Đã tạo API key" onClose={close}>
          <p>Key: <code className="key big">{modal.key.key}</code> <CopyButton text={modal.key.key} /></p>
          <SnippetView apiKey={modal.key.key} config={config} />
        </Secret>
      )}
      {modal?.type === 'edit' && (
        <Modal title={`Sửa key “${modal.key.label || modal.key.key_masked}”`} onClose={close}>
          <KeyForm initial={modal.key} submitLabel="Lưu" onCancel={close} onSubmit={async (body) => {
            await api(`${base}/keys/${modal.key.id}`, { method: 'PATCH', body });
            reload(); close();
          }} />
        </Modal>
      )}
      {modal?.type === 'snippet' && (
        <Modal wide title={`Code tích hợp – ${modal.key.label || modal.key.key_masked}`} onClose={close}>
          <SnippetView apiKey={modal.key.key} config={config} />
        </Modal>
      )}
      {modal?.type === 'rotate' && (
        <Modal title="Xoay API key" onClose={close}>
          <p>Một key mới sẽ được sinh ra, <strong>key cũ ngừng hoạt động ngay lập tức</strong>. Domain và tên được giữ nguyên. Hãy cập nhật key mới vào ứng dụng của bạn.</p>
          <div className="row end">
            <button className="btn" onClick={close}>Huỷ</button>
            <button className="btn primary" onClick={() => act(async () => {
              const k = await api(`${base}/keys/${modal.key.id}/rotate`, { method: 'POST' });
              setModal({ type: 'created', key: k });
            })}>Xoay key</button>
          </div>
        </Modal>
      )}
      {modal?.type === 'revoke' && (
        <Modal title="Thu hồi API key" onClose={close}>
          <p>Key <code>{modal.key.key_masked}</code> sẽ bị xoá khỏi gateway vĩnh viễn – mọi request dùng key này sẽ nhận lỗi <strong>401</strong>. Không thể hoàn tác.</p>
          <div className="row end">
            <button className="btn" onClick={close}>Huỷ</button>
            <button className="btn danger solid" onClick={() => act(async () => {
              await api(`${base}/keys/${modal.key.id}`, { method: 'DELETE' }); close();
            })}>Thu hồi</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
