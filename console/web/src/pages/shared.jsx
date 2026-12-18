import { useState } from 'react';
import { useApi, num, SERVICE_LABEL } from '../api.js';
import UsageChart, { ServiceTable, RangePicker } from '../components/UsageChart.jsx';

export function keyUsageMap(rows) {
  const m = {};
  for (const r of rows ?? []) (m[r.key_id] ??= {})[r.service] = Number(r.total);
  return m;
}

export function LimitsTable({ limits, monthToDate }) {
  const mtd = Object.fromEntries((monthToDate ?? []).map((r) => [r.service, Number(r.total)]));
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Dịch vụ</th><th className="r">Hạn mức</th><th className="r">Đã dùng tháng này</th></tr></thead>
      <tbody>{['tiles', 'geocoding', 'routing'].map((s) => (
        <tr key={s}><td><i className={`sw s-${s}`} />{SERVICE_LABEL[s]}</td>
          <td className="r">{num(limits?.[s])} req/phút</td><td className="r">{num(mtd[s])}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

/** Biểu đồ + bảng sử dụng có bộ lọc thời gian và key */
export function UsageSection({ base, keys }) {
  const [days, setDays] = useState(7);
  const [keyId, setKeyId] = useState('');
  const [data, err] = useApi(`${base}?days=${days}${keyId ? `&key_id=${keyId}` : ''}`);
  return (
    <>
      <div className="row between filters">
        <select value={keyId} onChange={(e) => setKeyId(e.target.value)} aria-label="Lọc theo key">
          <option value="">Tất cả API key</option>
          {(keys ?? []).map((k) => <option key={k.id} value={k.id}>{k.label || k.key_masked}{k.status === 'revoked' ? ' (đã thu hồi)' : ''}</option>)}
        </select>
        <RangePicker value={days} onChange={setDays} />
      </div>
      {err && <div className="alert err">{err.message}</div>}
      <UsageChart data={data} />
      <h4>Chi tiết theo dịch vụ</h4>
      <ServiceTable byService={data?.byService} />
    </>
  );
}
