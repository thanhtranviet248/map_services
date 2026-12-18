import { DEFAULT_TRUCK, Place, Route, RouteOptions, TruckSpec, VEHICLES, formatDistance, formatDuration } from '../api';
import SearchBox from './SearchBox';

interface Props {
  from: Place | null;
  to: Place | null;
  setFrom: (p: Place | null) => void;
  setTo: (p: Place | null) => void;
  options: RouteOptions;
  setOptions: (o: RouteOptions) => void;
  routes: Route[];
  selected: number;
  setSelected: (i: number) => void;
  loading: boolean;
  near: () => { lat: number; lon: number } | undefined;
  onError: (msg: string) => void;
  onManeuver: (coord: [number, number]) => void;
}

const TRUCK_FIELDS: { key: keyof Omit<TruckSpec, 'hazmat'>; label: string; unit: string; step: number }[] = [
  { key: 'height', label: 'Cao', unit: 'm', step: 0.1 },
  { key: 'width', label: 'Rộng', unit: 'm', step: 0.1 },
  { key: 'length', label: 'Dài', unit: 'm', step: 0.5 },
  { key: 'weight', label: 'Tải trọng', unit: 't', step: 0.5 },
  { key: 'axle_load', label: 'Tải trục', unit: 't', step: 0.5 },
];

export default function RoutePanel(p: Props) {
  const o = p.options;
  const set = (patch: Partial<RouteOptions>) => p.setOptions({ ...o, ...patch });
  const motorized = ['auto', 'truck', 'bus', 'motor_scooter'].includes(o.vehicle);
  const route = p.routes[p.selected];

  return (
    <div className="route-panel">
      <div className="vehicles">
        {VEHICLES.map((v) => (
          <button key={v.id} className={v.id === o.vehicle ? 'on' : ''} onClick={() => set({ vehicle: v.id })} title={v.label}>
            <span>{v.icon}</span>{v.label}
          </button>
        ))}
      </div>

      <div className="endpoints">
        <SearchBox badge="A" placeholder="Điểm đi (hoặc bấm bản đồ)" value={p.from} onSelect={p.setFrom} near={p.near} onError={p.onError} />
        <button className="swap" title="Đổi chiều" onClick={() => { p.setFrom(p.to); p.setTo(p.from); }}>⇅</button>
        <SearchBox badge="B" placeholder="Điểm đến" value={p.to} onSelect={p.setTo} near={p.near} onError={p.onError} />
      </div>

      <div className="options">
        {motorized && o.vehicle !== 'motor_scooter' && (
          <label><input type="checkbox" checked={o.avoidHighways} onChange={(e) => set({ avoidHighways: e.target.checked })} /> Tránh cao tốc</label>
        )}
        {motorized && (
          <label><input type="checkbox" checked={o.avoidTolls} onChange={(e) => set({ avoidTolls: e.target.checked })} /> Tránh trạm thu phí</label>
        )}
        <label><input type="checkbox" checked={o.alternates} onChange={(e) => set({ alternates: e.target.checked })} /> Tuyến thay thế</label>
        {o.vehicle === 'motor_scooter' && <p className="hint">Xe máy: tự động không đi đường cao tốc.</p>}
      </div>

      {o.vehicle === 'truck' && (
        <fieldset className="truck">
          <legend>Thông số xe tải</legend>
          {TRUCK_FIELDS.map((f) => (
            <label key={f.key}>
              {f.label}
              <span>
                <input type="number" min={0} step={f.step} value={o.truck[f.key]}
                  onChange={(e) => set({ truck: { ...o.truck, [f.key]: +e.target.value } })} /> {f.unit}
              </span>
            </label>
          ))}
          <label className="wide"><input type="checkbox" checked={o.truck.hazmat}
            onChange={(e) => set({ truck: { ...o.truck, hazmat: e.target.checked } })} /> Chở hàng nguy hiểm</label>
          <button className="link" onClick={() => set({ truck: DEFAULT_TRUCK })}>Mặc định</button>
        </fieldset>
      )}

      {p.loading && <div className="status">Đang tìm đường…</div>}
      {!p.loading && p.from && p.to && p.routes.length === 0 && <div className="status">Chưa có tuyến đường</div>}

      {p.routes.length > 0 && (
        <div className="routes">
          {p.routes.map((r, i) => (
            <button key={i} className={`route-card ${i === p.selected ? 'on' : ''}`} onClick={() => p.setSelected(i)}>
              <b>{formatDuration(r.time)}</b>
              <span>{formatDistance(r.length)}</span>
              <small>
                {i === 0 ? 'Nhanh nhất' : `Tuyến ${i + 1}`}
                {r.hasToll && ' · có thu phí'}
                {r.hasHighway && ' · có cao tốc'}
              </small>
            </button>
          ))}
        </div>
      )}

      {route && (
        <ol className="maneuvers">
          {route.maneuvers.map((m, i) => (
            <li key={i} onClick={() => p.onManeuver(route.coordinates[m.begin_shape_index])}>
              <span>{m.instruction}</span>
              {m.length > 0 && <small>{formatDistance(m.length)}</small>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
