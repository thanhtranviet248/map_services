import { useState } from 'react';
import { useApi, num, Link } from '../api.js';
import { Stat, ErrorBox, Badge } from '../components/ui.jsx';
import UsageChart, { ServiceTable, RangePicker } from '../components/UsageChart.jsx';

export default function AdminDashboard() {
  const [days, setDays] = useState(7);
  const [data, err] = useApi(`/api/admin/stats?days=${days}`);
  const c = data?.counts ?? {};
  const total = data?.usage.byService.reduce((a, s) => a + Number(s.total), 0) ?? 0;
  const errors = data?.usage.byService.reduce((a, s) => a + Number(s.total) - Number(s.ok), 0) ?? 0;
  return (
    <div>
      <div className="row between"><h1>Dashboard</h1><RangePicker value={days} onChange={setDays} /></div>
      <ErrorBox error={err} />
      <div className="stats">
        <Stat label="Khách hàng" value={num(c.customers)} hint={`${num(c.active_customers)} đang hoạt động`} />
        <Stat label="API key đang dùng" value={num(c.active_keys)} hint={c.unrestricted_keys ? `⚠ ${num(c.unrestricted_keys)} key không giới hạn domain` : 'Tất cả đã giới hạn domain'} />
        <Stat label={`Request (${days === 1 ? '24 giờ' : `${days} ngày`})`} value={num(total)} />
        <Stat label="Tỉ lệ lỗi" value={total ? `${((errors / total) * 100).toFixed(1)}%` : '—'} hint={`${num(errors)} request 4xx/5xx`} />
      </div>
      <div className="card"><h3>Lưu lượng qua gateway</h3><UsageChart data={data?.usage} /></div>
      <div className="grid2">
        <div className="card"><h3>Theo dịch vụ</h3><ServiceTable byService={data?.usage.byService} /></div>
        <div className="card">
          <h3>Khách hàng dùng nhiều nhất</h3>
          {data?.top?.length ? (
            <div className="table-wrap"><table>
              <thead><tr><th>Khách hàng</th><th>Gói</th><th className="r">Request</th><th className="r">Lỗi</th></tr></thead>
              <tbody>{data.top.map((t) => (
                <tr key={t.id}><td><Link to={`/customers/${t.id}`}>{t.name}</Link></td><td><Badge status={t.tier}>{t.tier}</Badge></td>
                  <td className="r">{num(t.total)}</td><td className="r">{num(t.errors)}</td></tr>
              ))}</tbody>
            </table></div>
          ) : <div className="empty">Chưa có dữ liệu.</div>}
        </div>
      </div>
    </div>
  );
}
