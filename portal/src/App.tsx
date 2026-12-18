import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, { GeoJSONSource, LngLatBoundsLike, Map as MlMap, Marker, Popup } from 'maplibre-gl';
import {
  DEFAULT_TRUCK, GATEWAY, Place, Route, RouteOptions, STYLE_URL, getApiKey, reverse, route as fetchRoute, setApiKey,
} from './api';
import SearchBox from './components/SearchBox';
import RoutePanel from './components/RoutePanel';

type Mode = 'search' | 'route';
const VN_CENTER: [number, number] = [105.8542, 21.0285];

function marker(color: string, label?: string) {
  const el = document.createElement('div');
  el.className = 'pin';
  el.style.background = color;
  if (label) el.textContent = label;
  return new Marker({ element: el, anchor: 'bottom' });
}

export default function App() {
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const markers = useRef<{ place?: Marker; from?: Marker; to?: Marker }>({});
  const popup = useRef<Popup | null>(null);

  const [apiKey, setKey] = useState(getApiKey());
  const [keyDraft, setKeyDraft] = useState(apiKey);
  const [mode, setMode] = useState<Mode>('search');
  const [place, setPlace] = useState<Place | null>(null);
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [options, setOptions] = useState<RouteOptions>({
    vehicle: 'motor_scooter', avoidHighways: false, avoidTolls: false, alternates: true, truck: DEFAULT_TRUCK,
  });
  const [routes, setRoutes] = useState<Route[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Các handler dùng trong popup cần giá trị mới nhất
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const near = useCallback(() => {
    const c = map.current?.getCenter();
    return c ? { lat: c.lat, lon: c.lng } : undefined;
  }, []);

  // ---------- Khởi tạo bản đồ ----------
  useEffect(() => {
    if (!mapEl.current || !apiKey) return;
    const m = new maplibregl.Map({
      container: mapEl.current,
      style: STYLE_URL,
      center: VN_CENTER,
      zoom: 13,
      // Gắn API key vào mọi request tới gateway (style, tilejson, tile, glyph)
      transformRequest: (url) => {
        if (!url.startsWith(GATEWAY)) return { url };
        const u = new URL(url);
        u.searchParams.set('apikey', getApiKey());
        return { url: u.toString() };
      },
      attributionControl: { compact: true },
    });
    m.addControl(new maplibregl.NavigationControl(), 'bottom-right');
    m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), 'bottom-right');
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    m.on('error', (e) => {
      const status = (e.error as { status?: number })?.status;
      if (status === 401) setError('API key không hợp lệ – không tải được bản đồ');
      else if (status === 429) setError('Vượt hạn mức tải tile của gói');
    });

    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'route-alt', type: 'line', source: 'routes', filter: ['!=', ['get', 'selected'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#8a9bb0', 'line-width': 6, 'line-opacity': 0.8 },
      });
      m.addLayer({
        id: 'route-casing', type: 'line', source: 'routes', filter: ['==', ['get', 'selected'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#0b4fb3', 'line-width': 9 },
      });
      m.addLayer({
        id: 'route-main', type: 'line', source: 'routes', filter: ['==', ['get', 'selected'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#1a73e8', 'line-width': 6 },
      });
      m.on('click', 'route-alt', (e) => {
        const idx = e.features?.[0]?.properties?.index;
        if (typeof idx === 'number') setSelected(idx);
      });
      m.on('mouseenter', 'route-alt', () => { m.getCanvas().style.cursor = 'pointer'; });
      m.on('mouseleave', 'route-alt', () => { m.getCanvas().style.cursor = ''; });
    });

    // Bấm bản đồ → reverse geocoding
    m.on('click', async (e) => {
      if (m.queryRenderedFeatures(e.point, { layers: ['route-alt'] }).length) return;
      const { lat, lng } = e.lngLat;
      popup.current?.remove();
      const pop = new Popup({ closeButton: true, maxWidth: '300px' })
        .setLngLat(e.lngLat).setHTML('<div class="pop">Đang tra địa chỉ…</div>').addTo(m);
      popup.current = pop;
      try {
        const r = await reverse(lat, lng);
        const p: Place = r
          ? { ...r, lat, lon: lng }
          : { place_id: Date.now(), lat, lon: lng, name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, display_name: 'Không rõ địa chỉ', type: 'point' };
        const el = document.createElement('div');
        el.className = 'pop';
        el.innerHTML = `<b></b><small></small><code>${lat.toFixed(6)}, ${lng.toFixed(6)}</code><div class="pop-actions"></div>`;
        el.querySelector('b')!.textContent = p.name;
        el.querySelector('small')!.textContent = p.display_name;
        const actions = el.querySelector('.pop-actions')!;
        const btn = (label: string, fn: () => void) => {
          const b = document.createElement('button');
          b.textContent = label;
          b.onclick = () => { fn(); pop.remove(); };
          actions.appendChild(b);
        };
        btn('Đi từ đây', () => { setFrom(p); setMode('route'); });
        btn('Đến đây', () => { setTo(p); setMode('route'); });
        pop.setDOMContent(el);
      } catch (err) {
        pop.setHTML(`<div class="pop error">${(err as Error).message}</div>`);
      }
    });

    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, [apiKey]);

  // ---------- Marker địa điểm tìm kiếm ----------
  useEffect(() => {
    markers.current.place?.remove();
    markers.current.place = undefined;
    const m = map.current;
    if (!m || !place || mode !== 'search') return;
    const mk = marker('#d93025').setLngLat([place.lon, place.lat]).addTo(m);
    const el = document.createElement('div');
    el.className = 'pop';
    el.innerHTML = '<b></b><small></small><div class="pop-actions"><button>Chỉ đường tới đây</button></div>';
    el.querySelector('b')!.textContent = place.name;
    el.querySelector('small')!.textContent = place.display_name;
    el.querySelector('button')!.onclick = () => { setTo(place); setMode('route'); };
    mk.setPopup(new Popup({ offset: 30, maxWidth: '300px' }).setDOMContent(el)).togglePopup();
    markers.current.place = mk;
    m.flyTo({ center: [place.lon, place.lat], zoom: Math.max(m.getZoom(), 16) });
  }, [place, mode]);

  // ---------- Marker A/B ----------
  useEffect(() => {
    const m = map.current;
    for (const [k, p, color, label] of [['from', from, '#188038', 'A'], ['to', to, '#d93025', 'B']] as const) {
      markers.current[k]?.remove();
      markers.current[k] = undefined;
      if (m && p && mode === 'route') {
        const mk = marker(color, label).setLngLat([p.lon, p.lat]).setDraggable(true).addTo(m);
        mk.on('dragend', () => {
          const { lat, lng } = mk.getLngLat();
          const moved: Place = { ...p, lat, lon: lng, name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, display_name: '' };
          (k === 'from' ? setFrom : setTo)(moved);
          reverse(lat, lng).then((r) => r && (k === 'from' ? setFrom : setTo)({ ...r, lat, lon: lng })).catch(() => {});
        });
        markers.current[k] = mk;
      }
    }
  }, [from, to, mode]);

  // ---------- Tính tuyến ----------
  useEffect(() => {
    if (mode !== 'route' || !from || !to) { setRoutes([]); return; }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchRoute([from, to], options)
      .then((r) => {
        if (cancelled) return;
        setRoutes(r);
        setSelected(0);
        const m = map.current;
        if (m && r[0]) {
          const lons = r.flatMap((x) => x.coordinates.map((c) => c[0]));
          const lats = r.flatMap((x) => x.coordinates.map((c) => c[1]));
          const bounds: LngLatBoundsLike = [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
          m.fitBounds(bounds, { padding: { top: 60, bottom: 60, left: 420, right: 60 }, maxZoom: 16 });
        }
      })
      .catch((e) => { if (!cancelled) { setRoutes([]); setError((e as Error).message); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [from, to, options, mode]);

  // ---------- Vẽ tuyến ----------
  useEffect(() => {
    const m = map.current;
    const draw = () => {
      const src = m?.getSource('routes') as GeoJSONSource | undefined;
      src?.setData({
        type: 'FeatureCollection',
        features: (mode === 'route' ? routes : [])
          .map((r, i) => ({
            type: 'Feature' as const,
            properties: { index: i, selected: i === selected },
            geometry: { type: 'LineString' as const, coordinates: r.coordinates },
          }))
          .sort((a) => (a.properties.selected ? 1 : -1)),
      });
    };
    if (m?.isStyleLoaded()) draw(); else m?.once('load', draw);
  }, [routes, selected, mode]);

  // ---------- Giao diện ----------
  if (!apiKey) {
    return (
      <div className="keygate">
        <form onSubmit={(e) => { e.preventDefault(); setApiKey(keyDraft); setKey(keyDraft.trim()); }}>
          <h1>Bản đồ & Chỉ đường</h1>
          <p>Nhập API key được cấp để sử dụng dịch vụ bản đồ, tìm kiếm và chỉ đường.</p>
          <input autoFocus value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} placeholder="API key" />
          <button disabled={!keyDraft.trim()}>Bắt đầu</button>
        </form>
      </div>
    );
  }

  return (
    <div className="app">
      <div ref={mapEl} className="map" />
      <aside className="panel">
        <header>
          <div className="tabs">
            <button className={mode === 'search' ? 'on' : ''} onClick={() => setMode('search')}>🔍 Tìm kiếm</button>
            <button className={mode === 'route' ? 'on' : ''} onClick={() => setMode('route')}>🧭 Chỉ đường</button>
          </div>
          <button className="link" title="Đổi API key"
            onClick={() => { if (confirm('Đổi API key?')) { localStorage.removeItem('map-portal.apikey'); setKey(''); setKeyDraft(''); } }}>🔑</button>
        </header>

        {error && <div className="error" onClick={() => setError(null)}>{error}</div>}

        {mode === 'search' ? (
          <div className="search-panel">
            <SearchBox placeholder="Tìm địa điểm, địa chỉ…" value={place} onSelect={setPlace} near={near} onError={setError} />
            {place && (
              <div className="place-card">
                <h3>{place.name}</h3>
                <p>{place.display_name}</p>
                <code>{place.lat.toFixed(6)}, {place.lon.toFixed(6)}</code>
                <button onClick={() => { setTo(place); setMode('route'); }}>🧭 Chỉ đường tới đây</button>
              </div>
            )}
            <p className="hint">Mẹo: bấm vào bất kỳ điểm nào trên bản đồ để xem địa chỉ.</p>
          </div>
        ) : (
          <RoutePanel
            from={from} to={to} setFrom={setFrom} setTo={setTo}
            options={options} setOptions={setOptions}
            routes={routes} selected={selected} setSelected={setSelected}
            loading={loading} near={near} onError={setError}
            onManeuver={(c) => map.current?.flyTo({ center: c, zoom: 17 })}
          />
        )}
      </aside>
    </div>
  );
}
