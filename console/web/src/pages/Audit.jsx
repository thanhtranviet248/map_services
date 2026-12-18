import { useApi, dt, Link } from '../api.js';
import { ErrorBox } from '../components/ui.jsx';

export const ACTION_LABEL = {
  'customer.create': 'Tạo khách hàng', 'customer.update': 'Cập nhật khách hàng', 'customer.tier': 'Đổi gói', 'customer.suspend': 'Tạm ngưng khách hàng', 'customer.activate': 'Kích hoạt khách hàng', 'customer.delete': 'Xoá khách hàng',
  'key.create': 'Tạo key', 'key.update': 'Sửa key', 'key.rotate': 'Xoay key', 'key.revoke': 'Thu hồi key',
  'user.create': 'Tạo tài khoản', 'user.delete': 'Xoá tài khoản', 'user.reset_password': 'Đặt lại mật khẩu',
  'user.password': 'Đổi mật khẩu', 'user.login': 'Đăng nhập', 'sync.import': 'Đồng bộ từ Kong',
};

export function AuditTable({ rows, showCustomer }) {
  if (!rows?.length) return <div className="empty">Chưa có hoạt động.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Thời gian</th>{showCustomer && <th>Khách hàng</th>}<th>Người thực hiện</th><th>Hành động</th><th>Chi tiết</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id ?? i}>
              <td className="nowrap">{dt(r.at)}</td>
              {showCustomer && <td>{r.customer_id ? <Link to={`/customers/${r.customer_id}`}>{r.customer_name ?? `#${r.customer_id}`}</Link> : '—'}</td>}
              <td>{r.user_email ?? 'hệ thống'}</td>
              <td>{ACTION_LABEL[r.action] ?? r.action}</td>
              <td className="detail"><code>{r.detail && Object.keys(r.detail).length ? JSON.stringify(r.detail) : ''}</code></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Audit() {
  const [rows, err] = useApi('/api/admin/audit?limit=300');
  return (
    <div>
      <h1>Nhật ký thao tác</h1>
      <ErrorBox error={err} />
      <div className="card"><AuditTable rows={rows} showCustomer /></div>
    </div>
  );
}
