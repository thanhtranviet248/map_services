// Client gọi 3 service qua API Gateway (Kong). Key gửi qua header x-api-key (fetch) hoặc ?apikey= (tile).
import polyline from '@mapbox/polyline';

export const GATEWAY = (import.meta.env.VITE_GATEWAY_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:8000';
export const STYLE_URL = `${GATEWAY}/tiles/styles/streets/style.json`;

const KEY_STORAGE = 'map-portal.apikey';
export function getApiKey(): string {
  return localStorage.getItem(KEY_STORAGE) ?? (import.meta.env.VITE_API_KEY as string | undefined) ?? '';
}
export function setApiKey(key: string) {
  localStorage.setItem(KEY_STORAGE, key.trim());
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(GATEWAY + path, {
    ...init,
    headers: { ...(init.headers ?? {}), 'x-api-key': getApiKey() },
  });
  if (!res.ok) {
    let msg = `Lỗi ${res.status}`;
    if (res.status === 401) msg = 'API key không hợp lệ hoặc chưa nhập';
    else if (res.status === 429) msg = 'Vượt hạn mức request của gói – thử lại sau ít phút';
    else {
      try { const j = await res.json(); msg = j.error ?? j.message ?? msg; } catch { /* ignore */ }
    }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

// ---------------- Geocoding (Nominatim) ----------------
export interface Place {
  place_id: number;
  lat: number;
  lon: number;
  name: string;
  display_name: string;
  type: string;
  category?: string;
}

interface NominatimPlace { place_id: number; lat: string; lon: string; name?: string; display_name: string; type: string; category?: string }

const toPlace = (p: NominatimPlace): Place => ({
  place_id: p.place_id,
  lat: +p.lat,
  lon: +p.lon,
  name: p.name || p.display_name.split(',')[0],
  display_name: p.display_name,
  type: p.type,
  category: p.category,
});

export async function search(q: string, near?: { lat: number; lon: number }, signal?: AbortSignal): Promise<Place[]> {
  const params = new URLSearchParams({
    q, format: 'jsonv2', limit: '8', countrycodes: 'vn', 'accept-language': 'vi', addressdetails: '0',
  });
  if (near) {
    // Ưu tiên kết quả gần tâm bản đồ (không giới hạn cứng)
    const d = 0.5;
    params.set('viewbox', `${near.lon - d},${near.lat + d},${near.lon + d},${near.lat - d}`);
  }
  const r = await call<NominatimPlace[]>(`/geocoding/search?${params}`, { signal });
  return r.map(toPlace);
}

export async function reverse(lat: number, lon: number, zoom = 18): Promise<Place | null> {
  const params = new URLSearchParams({
    lat: String(lat), lon: String(lon), zoom: String(zoom), format: 'jsonv2', 'accept-language': 'vi',
  });
  const r = await call<NominatimPlace & { error?: string }>(`/geocoding/reverse?${params}`);
  return r.error ? null : toPlace(r);
}

// ---------------- Routing (Valhalla) ----------------
export type Vehicle = 'auto' | 'motor_scooter' | 'truck' | 'bus' | 'bicycle' | 'pedestrian';

export const VEHICLES: { id: Vehicle; label: string; icon: string }[] = [
  { id: 'motor_scooter', label: 'Xe máy', icon: '🛵' },
  { id: 'auto', label: 'Ô tô', icon: '🚗' },
  { id: 'truck', label: 'Xe tải', icon: '🚚' },
  { id: 'bus', label: 'Xe buýt', icon: '🚌' },
  { id: 'bicycle', label: 'Xe đạp', icon: '🚲' },
  { id: 'pedestrian', label: 'Đi bộ', icon: '🚶' },
];

export interface TruckSpec { height: number; width: number; length: number; weight: number; axle_load: number; hazmat: boolean }
export const DEFAULT_TRUCK: TruckSpec = { height: 4, width: 2.5, length: 12, weight: 15, axle_load: 9, hazmat: false };

export interface RouteOptions {
  vehicle: Vehicle;
  avoidHighways: boolean;
  avoidTolls: boolean;
  truck: TruckSpec;
  alternates: boolean;
}

export interface Maneuver { instruction: string; length: number; time: number; type: number; begin_shape_index: number }
export interface Route {
  coordinates: [number, number][]; // [lon, lat]
  length: number; // km
  time: number; // giây
  hasToll: boolean;
  hasHighway: boolean;
  maneuvers: Maneuver[];
}

interface ValhallaTrip {
  summary: { length: number; time: number; has_toll?: boolean; has_highway?: boolean };
  legs: { shape: string; maneuvers: Maneuver[]; summary: { length: number; time: number } }[];
}

function buildCosting(o: RouteOptions) {
  const c: Record<string, unknown> = {};
  if (['auto', 'truck', 'bus', 'motor_scooter'].includes(o.vehicle)) {
    if (o.avoidHighways) c.use_highways = 0;
    if (o.avoidTolls) c.use_tolls = 0;
  }
  if (o.vehicle === 'motor_scooter') {
    // Xe máy ở VN: không đi cao tốc, ưa đường chính
    c.use_primary = 0.8;
    c.use_highways = 0;
    c.top_speed = 60;
  }
  if (o.vehicle === 'truck') {
    const { hazmat, ...dims } = o.truck;
    Object.assign(c, dims, { hazmat });
  }
  return { [o.vehicle]: c };
}

function parseTrip(trip: ValhallaTrip): Route {
  const coordinates: [number, number][] = [];
  const maneuvers: Maneuver[] = [];
  for (const leg of trip.legs) {
    const offset = coordinates.length;
    for (const [lat, lon] of polyline.decode(leg.shape, 6)) coordinates.push([lon, lat]);
    for (const m of leg.maneuvers) maneuvers.push({ ...m, begin_shape_index: m.begin_shape_index + offset });
  }
  return {
    coordinates,
    maneuvers,
    length: trip.summary.length,
    time: trip.summary.time,
    hasToll: !!trip.summary.has_toll,
    hasHighway: !!trip.summary.has_highway,
  };
}

export async function route(points: { lat: number; lon: number }[], o: RouteOptions): Promise<Route[]> {
  const body = (language: string) => JSON.stringify({
    locations: points.map((p) => ({ lat: p.lat, lon: p.lon, type: 'break' })),
    costing: o.vehicle,
    costing_options: buildCosting(o),
    units: 'kilometers',
    language,
    alternates: o.alternates && points.length === 2 ? 2 : 0,
    directions_options: { units: 'kilometers' },
  });
  let r: { trip: ValhallaTrip; alternates?: { trip: ValhallaTrip }[] };
  try {
    r = await call('/routing/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: body('vi-VN') });
  } catch (e) {
    // Bản Valhalla cũ có thể chưa có locale vi-VN → thử lại bằng tiếng Anh
    if (e instanceof ApiError && e.status === 400 && /language|locale/i.test(e.message)) {
      r = await call('/routing/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: body('en-US') });
    } else throw e;
  }
  return [r.trip, ...(r.alternates ?? []).map((a) => a.trip)].map(parseTrip);
}

export function formatDistance(km: number) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}
export function formatDuration(sec: number) {
  const m = Math.round(sec / 60);
  if (m < 60) return `${m} phút`;
  return `${Math.floor(m / 60)} giờ ${m % 60} phút`;
}
