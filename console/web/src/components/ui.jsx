import { useEffect, useState } from 'react';
import { copy } from '../api.js';

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const f = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head"><h3>{title}</h3><button className="icon" onClick={onClose} aria-label="Đóng">✕</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = 'Sao chép', className = 'btn sm' }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" className={className} onClick={async () => { await copy(text); setOk(true); setTimeout(() => setOk(false), 1400); }}>
      {ok ? '✓ Đã chép' : label}
    </button>
  );
}

export function Code({ children, lang }) {
  return (
    <div className="code">
      <div className="code-bar"><span>{lang}</span><CopyButton text={children} /></div>
      <pre><code>{children}</code></pre>
    </div>
  );
}

export function Badge({ status, children }) {
  return <span className={`badge b-${status}`}>{children}</span>;
}

export function Stat({ label, value, hint }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div className="alert err">{error.message ?? String(error)}</div>;
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export function Secret({ title, children, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="alert warn">Thông tin này chỉ hiển thị một lần ở đây – hãy lưu lại ngay.</div>
      {children}
      <div className="row end"><button className="btn primary" onClick={onClose}>Đã lưu, đóng</button></div>
    </Modal>
  );
}
