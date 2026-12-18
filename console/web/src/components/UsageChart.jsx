import { useMemo, useState } from 'react';
import { num, SERVICE_LABEL } from '../api.js';

const SERIES = ['tiles', 'geocoding', 'routing'];
const SHORT = { tiles: 'Tiles', geocoding: 'Geocoding', routing: 'Routing' };

/** Lấp đủ các mốc thời gian (giờ hoặc ngày) – series t là giờ VN biểu diễn dạng UTC */
function buckets(series, unit, days) {
  const step = unit === 'hour' ? 3600e3 : 86400e3;
  const map = new Map();
  for (const r of series) {
    const t = new Date(r.t).getTime();
    const b = map.get(t) ?? { t, tiles: 0, geocoding: 0, routing: 0, errors: 0 };
    b[r.service] = (b[r.service] ?? 0) + Number(r.total);
    b.errors += Number(r.errors ?? 0);
    map.set(t, b);
  }
  // "bây giờ" theo giờ VN, biểu diễn như UTC
  const nowVn = Date.now() + 7 * 3600e3;
  const end = Math.floor(nowVn / step) * step;
  const count = unit === 'hour' ? days * 24 : days;
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const t = end - i * step;
    out.push(map.get(t) ?? { t, tiles: 0, geocoding: 0, routing: 0, errors: 0 });
  }
  return out;
}

function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const fmtT = (t, unit) => new Date(t).toLocaleString('vi-VN', unit === 'hour'
  ? { timeZone: 'UTC', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }
  : { timeZone: 'UTC', day: '2-digit', month: '2-digit' });

export default function UsageChart({ data, height = 240 }) {
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const rows = useMemo(() => (data ? buckets(data.series, data.unit, data.days) : []), [data]);
  if (!data) return <div className="chart-skel" style={{ height }} />;

  const totals = rows.map((r) => r.tiles + r.geocoding + r.routing);
  const max = niceMax(Math.max(0, ...totals));
  const W = 760, H = height, padL = 44, padR = 8, padT = 10, padB = 24;
  const iw = W - padL - padR, ih = H - padT - padB;
  const bw = iw / rows.length;
  const barW = Math.max(2, Math.min(28, bw * 0.7));
  const y = (v) => padT + ih - (v / max) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * max);
  const labelEvery = Math.ceil(rows.length / 8);
  const sum = totals.reduce((a, b) => a + b, 0);

  return (
    <div className="chart">
      <div className="chart-head">
        <div className="legend">
          {SERIES.map((s) => <span key={s}><i className={`sw s-${s}`} />{SERVICE_LABEL[s]}</span>)}
        </div>
        <button className="btn sm ghost" onClick={() => setTable(!table)} aria-pressed={table}>{table ? 'Xem biểu đồ' : 'Xem bảng'}</button>
      </div>
      {table ? (
        <div className="table-wrap tall">
          <table>
            <thead><tr><th>Thời gian</th>{SERIES.map((s) => <th key={s} className="r">{SHORT[s]}</th>)}<th className="r">Lỗi</th><th className="r">Tổng</th></tr></thead>
            <tbody>
              {rows.slice().reverse().map((r, i) => (
                <tr key={r.t}><td>{fmtT(r.t, data.unit)}</td>{SERIES.map((s) => <td key={s} className="r">{num(r[s])}</td>)}
                  <td className="r">{num(r.errors)}</td><td className="r"><strong>{num(totals[rows.length - 1 - i])}</strong></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart-svg-wrap" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lượng request theo ${data.unit === 'hour' ? 'giờ' : 'ngày'}, tổng ${num(sum)}`}>
            {ticks.map((v) => (
              <g key={v}>
                <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} className={v === 0 ? 'axis' : 'grid'} />
                <text x={padL - 6} y={y(v)} className="tick" textAnchor="end" dominantBaseline="middle">{num(Math.round(v))}</text>
              </g>
            ))}
            {rows.map((r, i) => {
              const cx = padL + bw * i + bw / 2;
              let acc = 0;
              const segs = SERIES.filter((s) => r[s] > 0);
              return (
                <g key={r.t}>
                  {hover === i && <rect x={padL + bw * i} y={padT} width={bw} height={ih} className="hoverband" />}
                  {segs.map((s, si) => {
                    const y0 = y(acc), y1 = y(acc + r[s]);
                    acc += r[s];
                    const top = si === segs.length - 1;
                    const gap = si > 0 ? 2 : 0; // khe 2px giữa các đoạn
                    const h = Math.max(0, y0 - y1 - gap);
                    if (h <= 0) return null;
                    const rad = top ? Math.min(4, h, barW / 2) : 0;
                    const x0 = cx - barW / 2, yt = y1, yb = y1 + h;
                    const d = rad
                      ? `M${x0},${yb}V${yt + rad}Q${x0},${yt} ${x0 + rad},${yt}H${x0 + barW - rad}Q${x0 + barW},${yt} ${x0 + barW},${yt + rad}V${yb}Z`
                      : `M${x0},${yb}V${yt}H${x0 + barW}V${yb}Z`;
                    return <path key={s} d={d} className={`f-${s}`} />;
                  })}
                  {i % labelEvery === 0 && <text x={cx} y={H - 6} className="tick" textAnchor="middle">{fmtT(r.t, data.unit)}</text>}
                  <rect x={padL + bw * i} y={padT} width={bw} height={ih} fill="transparent" onMouseEnter={() => setHover(i)} />
                </g>
              );
            })}
          </svg>
          {hover != null && (
            <div className="tooltip" style={{ left: `${((padL + bw * hover + bw / 2) / W) * 100}%` }}>
              <div className="tt-title">{fmtT(rows[hover].t, data.unit)}</div>
              {SERIES.slice().reverse().map((s) => (
                <div key={s} className="tt-row"><i className={`sw s-${s}`} />{SHORT[s]}<b>{num(rows[hover][s])}</b></div>
              ))}
              <div className="tt-row tt-total">Tổng<b>{num(totals[hover])}</b></div>
              {rows[hover].errors > 0 && <div className="tt-row muted">Lỗi (4xx/5xx)<b>{num(rows[hover].errors)}</b></div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ServiceTable({ byService }) {
  if (!byService?.length) return <div className="empty">Chưa có request nào trong khoảng thời gian này.</div>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Dịch vụ</th><th className="r">Tổng</th><th className="r">Thành công</th><th className="r">401</th><th className="r">403</th><th className="r">429</th><th className="r">5xx</th><th className="r">Độ trễ TB</th></tr></thead>
        <tbody>
          {byService.map((s) => (
            <tr key={s.service}>
              <td><i className={`sw s-${s.service}`} />{SERVICE_LABEL[s.service] ?? s.service}</td>
              <td className="r"><strong>{num(s.total)}</strong></td><td className="r">{num(s.ok)}</td>
              <td className="r">{num(s.unauthorized)}</td><td className="r">{num(s.forbidden)}</td>
              <td className="r">{num(s.rate_limited)}</td><td className="r">{num(s.server_errors)}</td>
              <td className="r">{s.avg_latency_ms != null ? `${num(Math.round(s.avg_latency_ms))} ms` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RangePicker({ value, onChange }) {
  return (
    <div className="seg">
      {[[1, '24 giờ'], [7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày']].map(([d, l]) => (
        <button key={d} className={value === d ? 'on' : ''} onClick={() => onChange(d)}>{l}</button>
      ))}
    </div>
  );
}
