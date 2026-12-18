// Helper gọi Kong Admin API (Node 18+ có sẵn fetch).
export const ADMIN = process.env.KONG_ADMIN_URL ?? 'http://localhost:8001';

export const SERVICES = {
  tiles: { url: 'http://tileserver:8080', path: '/tiles', methods: ['GET', 'HEAD', 'OPTIONS'] },
  geocoding: { url: 'http://nominatim:8080', path: '/geocoding', methods: ['GET', 'OPTIONS'] },
  routing: { url: 'http://valhalla:8002', path: '/routing', methods: ['GET', 'POST', 'OPTIONS'] },
};

// Quota theo tier: số request / phút cho từng service
export const TIERS = {
  free: { tiles: 600, geocoding: 30, routing: 20 },
  basic: { tiles: 3000, geocoding: 120, routing: 60 },
  pro: { tiles: 20000, geocoding: 600, routing: 300 },
};

export async function kong(method, path, body) {
  const res = await fetch(ADMIN + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok && !(method === 'GET' && res.status === 404)) {
    throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  }
  return res.status === 404 ? null : data;
}

export async function listAll(path) {
  const out = [];
  let next = path.includes('?') ? `${path}&size=1000` : `${path}?size=1000`;
  while (next) {
    const page = await kong('GET', next);
    out.push(...(page?.data ?? []));
    next = page?.next ? page.next.replace(/^https?:\/\/[^/]+/, '') : null;
  }
  return out;
}

/** Tạo hoặc cập nhật plugin theo (name, scope). scope: {service?, route?, consumer?} – id */
export async function upsertPlugin(name, config, scope = {}) {
  const base = scope.consumer ? `/consumers/${scope.consumer}/plugins`
    : scope.service ? `/services/${scope.service}/plugins` : '/plugins';
  const all = await listAll(base);
  const match = all.find((p) =>
    p.name === name &&
    (p.service?.id ?? null) === (scope.service ?? null) &&
    (p.route?.id ?? null) === (scope.route ?? null) &&
    (p.consumer?.id ?? null) === (scope.consumer ?? null));
  const body = { name, config, enabled: true };
  if (scope.service) body.service = { id: scope.service };
  if (scope.consumer) body.consumer = { id: scope.consumer };
  if (match) return kong('PATCH', `/plugins/${match.id}`, body);
  return kong('POST', '/plugins', body);
}
