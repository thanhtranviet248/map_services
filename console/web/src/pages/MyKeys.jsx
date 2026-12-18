import { useApi } from '../api.js';
import { ErrorBox } from '../components/ui.jsx';
import KeysPanel from '../components/KeysPanel.jsx';
import { keyUsageMap } from './shared.jsx';

export default function MyKeys({ config }) {
  const [d, err, reload] = useApi('/api/me/overview');
  return (
    <div>
      <h1>API keys</h1>
      <p className="muted">Mỗi key là một “chìa khoá” để website/app của bạn gọi bản đồ, tìm kiếm và chỉ đường. Nên tạo key riêng cho từng môi trường (production, staging, dev) và luôn giới hạn domain.</p>
      <ErrorBox error={err} />
      <div className="card">{d ? <KeysPanel keys={d.keys} base="/api/me" createPath="/api/me/keys" reload={reload} config={config} usage={keyUsageMap(d.keyUsage)} maxKeys={d.maxKeys} /> : 'Đang tải…'}</div>
    </div>
  );
}
