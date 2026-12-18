import { useApi } from '../api.js';
import { UsageSection } from './shared.jsx';
import { AuditTable } from './Audit.jsx';

export default function MyUsage() {
  const [d] = useApi('/api/me/overview');
  const [audit] = useApi('/api/me/audit');
  return (
    <div>
      <h1>Thống kê sử dụng</h1>
      <div className="card"><UsageSection base="/api/me/usage" keys={d?.keys} /></div>
      <div className="card"><h3>Lịch sử thao tác</h3><AuditTable rows={audit} /></div>
    </div>
  );
}
