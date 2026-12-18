import { useApi, num, Link } from '../api.js';
import { Stat, ErrorBox } from '../components/ui.jsx';
import { SnippetView } from '../components/KeysPanel.jsx';
import { LimitsTable } from './shared.jsx';

export default function Overview({ config }) {
  const [d, err] = useApi('/api/me/overview');
  if (err && !d) return <ErrorBox error={err} />;
  if (!d) return <div className="boot">Đang tải…</div>;
  const active = d.keys.filter((k) => k.status === 'active');
  const unrestricted = active.filter((k) => !k.allowed_origins.length);
  const mtd = d.monthToDate.reduce((a, r) => a + Number(r.total), 0);
  const sample = active.find((k) => k.allowed_origins.length) ?? active[0];
  return (
    <div>
      <h1>Xin chào, {d.customer.name}</h1>
      <div className="stats">
        <Stat label="Gói dịch vụ" value={config.tierLabels[d.customer.tier] ?? d.customer.tier} />
        <Stat label="API key đang hoạt động" value={`${active.length}`} hint={<Link to="/keys">Quản lý key →</Link>} />
        <Stat label="Request tháng này" value={num(mtd)} hint={<Link to="/usage">Xem thống kê →</Link>} />
      </div>
      {unrestricted.length > 0 && (
        <div className="alert warn">⚠ {unrestricted.length} key chưa giới hạn domain – ai lấy được key đều dùng được. <Link to="/keys">Thêm domain cho key</Link> trước khi đưa lên web công khai.</div>
      )}
      <div className="grid2">
        <div className="card"><h3>Hạn mức</h3><LimitsTable limits={d.limits} monthToDate={d.monthToDate} />
          <p className="muted small">Vượt hạn mức/phút sẽ nhận lỗi 429. Liên hệ quản trị viên để nâng gói.</p></div>
        <div className="card">
          <h3>Bắt đầu nhanh</h3>
          <ol className="steps">
            <li><Link to="/keys">Tạo API key</Link> và khai báo domain website của bạn (VD <code>*.congty.vn</code>).</li>
            <li>Chép đoạn code tích hợp bên dưới vào trang web.</li>
            <li>Theo dõi lưu lượng ở mục <Link to="/usage">Thống kê</Link>. Chi tiết API xem <Link to="/docs">Tài liệu</Link>.</li>
          </ol>
        </div>
      </div>
      <div className="card">
        <h3>Code tích hợp {sample ? `– key “${sample.label || sample.key_masked}”` : ''}</h3>
        {sample ? <SnippetView apiKey={sample.key} config={config} /> : <div className="empty">Bạn chưa có key đang hoạt động. <Link to="/keys">Tạo key</Link>.</div>}
      </div>
    </div>
  );
}
