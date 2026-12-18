import { Code } from '../components/ui.jsx';
import { snippets } from '../components/snippets.js';

const SECTIONS = [['start', 'Bắt đầu'], ['auth', 'Xác thực & domain'], ['sdk', 'JavaScript SDK'], ['tiles', 'Bản đồ (tiles)'], ['geocoding', 'Tìm kiếm địa điểm'], ['routing', 'Chỉ đường'], ['errors', 'Mã lỗi'], ['limits', 'Hạn mức']];

export default function Docs({ config }) {
  const gw = config?.gateway ?? 'http://localhost:8000';
  const con = config?.console || location.origin;
  const s = snippets({ key: 'YOUR_API_KEY', gateway: gw, consoleUrl: con });
  const tiers = config?.tiers ?? {};
  return (
    <div className="docs">
      <nav className="toc">{SECTIONS.map(([id, l]) => <a key={id} href={`#${id}`}>{l}</a>)}</nav>
      <article>
        <h1>Tài liệu API Map Services</h1>
        <p className="muted">Gateway: <code>{gw}</code> · Ví dụ chạy được: <a href="/examples/basic.html" target="_blank" rel="noreferrer">/examples/basic.html?key=…</a></p>

        <h2 id="start">Bắt đầu</h2>
        <ol>
          <li>Đăng nhập console bằng tài khoản được cấp, vào <b>API keys</b> → <b>Tạo key</b>.</li>
          <li>Khai báo domain website sẽ dùng key (VD <code>https://app.congty.vn</code>, <code>*.congty.vn</code>, <code>http://localhost:5173</code> khi dev).</li>
          <li>Nhúng SDK và gọi API như ví dụ dưới.</li>
        </ol>
        <Code lang="html">{s.sdk}</Code>

        <h2 id="auth">Xác thực & giới hạn domain</h2>
        <p>Mọi request phải gửi API key bằng một trong hai cách:</p>
        <ul>
          <li>Header <code>x-api-key: YOUR_API_KEY</code> (khuyên dùng cho fetch/XHR).</li>
          <li>Query <code>?apikey=YOUR_API_KEY</code> (dùng cho URL tile/style của thư viện bản đồ).</li>
        </ul>
        <p>Nếu key có danh sách domain, gateway kiểm tra header <code>Origin</code> (hoặc <code>Referer</code>) của trình duyệt. Request từ domain khác hoặc không có Origin/Referer bị từ chối <code>403 ORIGIN_NOT_ALLOWED</code>. Mẫu hợp lệ:</p>
        <table><tbody>
          <tr><td><code>https://app.congty.vn</code></td><td>đúng một origin (giao thức + host + cổng)</td></tr>
          <tr><td><code>app.congty.vn</code></td><td>host này, mọi giao thức/cổng</td></tr>
          <tr><td><code>*.congty.vn</code></td><td>mọi subdomain và cả <code>congty.vn</code></td></tr>
          <tr><td><code>http://localhost:*</code></td><td>localhost mọi cổng (môi trường dev)</td></tr>
        </tbody></table>
        <p className="alert warn">Key không giới hạn domain chỉ nên dùng phía server (backend gọi backend). Đừng nhúng key đó vào website công khai.</p>

        <h2 id="sdk">JavaScript SDK</h2>
        <p>Nạp <code>{con}/sdk.js</code>. SDK tự tải MapLibre GL khi cần và tạo đối tượng toàn cục <code>MapServices</code>; mọi hàm trả về Promise.</p>
        <table><thead><tr><th>Hàm</th><th>Mô tả</th></tr></thead><tbody>
          <tr><td><code>init({'{'} apiKey, gateway?, language?, countrycodes? {'}'})</code></td><td>Khai báo key (bắt buộc gọi trước). Mặc định <code>countrycodes: 'vn'</code>.</td></tr>
          <tr><td><code>createMap(container, options?)</code></td><td>Tạo bản đồ MapLibre đã gắn key → <code>Promise&lt;maplibregl.Map&gt;</code> (resolve khi load xong). <code>options</code> như MapLibre (center <code>[lon, lat]</code>, zoom…), thêm <code>navigation: false</code> để ẩn nút zoom.</td></tr>
          <tr><td><code>geocode(query, {'{'} limit, countrycodes, viewbox, bounded, signal {'}'})</code></td><td>Tìm địa điểm → mảng <code>{'{'} name, address, lat, lon, type, category, osm_id, bbox, raw {'}'}</code>.</td></tr>
          <tr><td><code>reverse(lat, lon, {'{'} zoom {'}'})</code></td><td>Tra địa chỉ từ toạ độ → một địa điểm hoặc <code>null</code>.</td></tr>
          <tr><td><code>route(points, opts)</code></td><td>Chỉ đường qua ≥ 2 điểm (<code>{'{'}lat, lon{'}'}</code> hoặc <code>[lon, lat]</code>). <code>opts.vehicle</code>: <code>car</code>, <code>motorbike</code>, <code>truck</code>, <code>bus</code>, <code>bicycle</code>, <code>pedestrian</code>; <code>alternatives</code>, <code>avoidTolls</code>, <code>avoidHighways</code>, <code>truck: {'{'} height, width, length, weight, axle_load, hazmat {'}'}</code>. Trả về mảng tuyến <code>{'{'} distance_km, duration_s, geometry, steps, raw {'}'}</code> (phần tử đầu là tuyến chính).</td></tr>
          <tr><td><code>drawRoute(map, route, {'{'} color, width, fit {'}'})</code></td><td>Vẽ tuyến (đồng bộ), zoom vừa khung; trả về hàm xoá tuyến.</td></tr>
          <tr><td><code>formatDuration(sec)</code>, <code>decodePolyline6(str)</code>, <code>styleUrl()</code>, <code>tileUrl()</code></td><td>Tiện ích.</td></tr>
        </tbody></table>

        <h2 id="tiles">Bản đồ (tiles)</h2>
        <p>Style MapLibre: <code>GET {gw}/tiles/styles/streets/style.json?apikey=KEY</code>. Vector tile: <code>{gw}/tiles/data/openmaptiles/{'{z}/{x}/{y}'}.pbf?apikey=KEY</code>. Dùng trực tiếp với MapLibre:</p>
        <Code lang="js">{s.maplibre}</Code>

        <h2 id="geocoding">Tìm kiếm địa điểm (Nominatim)</h2>
        <ul>
          <li><code>GET {gw}/geocoding/search?q=Hồ Gươm&amp;format=jsonv2&amp;limit=5&amp;countrycodes=vn</code></li>
          <li><code>GET {gw}/geocoding/reverse?lat=21.0285&amp;lon=105.8542&amp;format=jsonv2</code></li>
          <li><code>GET {gw}/geocoding/lookup?osm_ids=W123&amp;format=jsonv2</code></li>
        </ul>
        <Code lang="js">{s.fetch}</Code>

        <h2 id="routing">Chỉ đường (Valhalla)</h2>
        <p><code>POST {gw}/routing/route</code> với body JSON theo chuẩn Valhalla. Hình học tuyến trả về dạng polyline độ chính xác 6 chữ số.</p>
        <Code lang="bash">{s.curl}</Code>
        <p>Các endpoint khác: <code>/routing/locate</code>, <code>/routing/sources_to_targets</code> (ma trận), <code>/routing/isochrone</code>. Xe tải: thêm <code>costing_options.truck</code> với <code>height</code>, <code>width</code>, <code>weight</code>, <code>axle_load</code>.</p>

        <h2 id="errors">Mã lỗi</h2>
        <table><thead><tr><th>HTTP</th><th>Ý nghĩa</th><th>Cách xử lý</th></tr></thead><tbody>
          <tr><td>401</td><td>Thiếu key hoặc key sai / đã thu hồi / đã xoay.</td><td>Kiểm tra key trong console.</td></tr>
          <tr><td>403 <code>ORIGIN_NOT_ALLOWED</code></td><td>Domain gọi không nằm trong danh sách của key.</td><td>Thêm domain vào key.</td></tr>
          <tr><td>403 <code>KEY_DISABLED</code></td><td>Key bị tạm khoá hoặc tài khoản bị tạm ngưng.</td><td>Bật lại key / liên hệ quản trị.</td></tr>
          <tr><td>413</td><td>Body chỉ đường quá lớn.</td><td>Giảm số điểm.</td></tr>
          <tr><td>429</td><td>Vượt hạn mức request/phút của gói.</td><td>Đợi theo header <code>Retry-After</code>, cache kết quả, hoặc nâng gói.</td></tr>
          <tr><td>5xx</td><td>Dịch vụ phía sau lỗi tạm thời.</td><td>Thử lại với backoff.</td></tr>
        </tbody></table>

        <h2 id="limits">Hạn mức theo gói (request/phút)</h2>
        <table><thead><tr><th>Gói</th><th className="r">Tiles</th><th className="r">Geocoding</th><th className="r">Routing</th></tr></thead><tbody>
          {Object.entries(tiers).map(([t, l]) => (
            <tr key={t}><td>{config.tierLabels?.[t] ?? t}</td><td className="r">{l.tiles}</td><td className="r">{l.geocoding}</td><td className="r">{l.routing}</td></tr>
          ))}
        </tbody></table>
        <p className="muted small">Header phản hồi <code>RateLimit-Remaining</code> / <code>X-RateLimit-Remaining-Minute</code> cho biết số request còn lại.</p>
      </article>
    </div>
  );
}
