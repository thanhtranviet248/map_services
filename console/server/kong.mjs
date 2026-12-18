// Kong Admin API: console là nơi duy nhất ghi consumer / credential / plugin theo khách hàng.
import crypto from 'node:crypto';

export const ADMIN = (process.env.KONG_ADMIN_URL ?? 'http://kong:8001').replace(/\/$/, '');
export const SERVICES = ['tiles', 'geocoding', 'routing'];

// Hạn mức request/phút theo gói (đồng bộ với scripts/lib/kong.mjs)
export const TIERS = {
  free: { tiles: 600, geocoding: 30, routing: 20 },
  basic: { tiles: 3000, geocoding: 120, routing: 60 },
  pro: { tiles: 20000, geocoding: 600, routing: 300 },
};
export const TIER_LABELS = { free: 'Free', basic: 'Basic', pro: 'Pro' };

export async function kong(method, path, body) {
  const res = await fetch(ADMIN + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && method === 'GET') return null;
  if (res.status === 404 && method === 'DELETE') return null;
  const text = await res.text();
  if (!res.ok) throw new Error(`Kong ${method} ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

export async function listAll(path) {
  const out = [];
  let next = `${path}${path.includes('?') ? '&' : '?'}size=1000`;
  while (next) {
    const r = await kong('GET', next);
    if (!r) break;
    out.push(...r.data);
    next = r.next ? r.next.replace(/^https?:\/\/[^/]+/, '') : null;
  }
  return out;
}

export async function upsertPlugin(name, config, scope = {}) {
  const base = scope.consumer ? `/consumers/${scope.consumer}` : scope.service ? `/services/${scope.service}` : '';
  const all = await listAll(`${base}/plugins`);
  const found = all.find((p) => p.name === name
    && (p.service?.id ?? null) === (scope.service ?? null)
    && (p.consumer?.id ?? null) === (scope.consumer ?? null)
    && (p.route?.id ?? null) === null);
  const body = { name, config, tags: ['map-console'] };
  if (scope.service) body.service = { id: scope.service };
  if (scope.consumer) body.consumer = { id: scope.consumer };
  if (found) return kong('PATCH', `/plugins/${found.id}`, body);
  return kong('POST', '/plugins', body);
}

// ---------- Kiểm tra domain (Origin/Referer) cho từng key ----------
// Chạy sau key-auth (post-function, phase access). Đọc tag của credential:
//   origin:<pattern>  → danh sách domain cho phép (không có tag nào = không giới hạn)
//   disabled          → key bị tạm khoá
export const ORIGIN_GUARD_LUA = String.raw`
local function host_of(v)
  if not v or v == "" or v == "null" then return nil end
  local h = v:match("^%a[%w+.-]*://([^/?#]+)")
  if not h then return nil end
  h = h:gsub("^.*@", ""):lower()
  return h
end

local function match(p, hostport)
  if p == "*" then return true end
  local h = hostport
  if not p:find(":", 1, true) then h = hostport:gsub(":%d+$", "") end
  if p:sub(1, 2) == "*." then
    local base = p:sub(3)
    return h == base or (#h > #base + 1 and h:sub(-(#base + 1)) == "." .. base)
  end
  return h == p
end

return function()
  local cred = kong.client.get_credential()
  if not cred or not cred.tags then return end
  local pats = {}
  for _, t in ipairs(cred.tags) do
    if t == "disabled" then
      return kong.response.exit(403, { message = "API key đang bị tạm khoá", code = "KEY_DISABLED" })
    end
    if t:sub(1, 7) == "origin:" then pats[#pats + 1] = t:sub(8):lower() end
  end
  if #pats == 0 then return end
  local host = host_of(kong.request.get_header("origin")) or host_of(kong.request.get_header("referer"))
  if host then
    for _, p in ipairs(pats) do
      if match(p, host) then return end
    end
  end
  return kong.response.exit(403, {
    message = "Domain không được phép sử dụng API key này",
    code = "ORIGIN_NOT_ALLOWED",
    origin = host,
  })
end
`;

export async function ensureGatewayPlugins({ logUrl, logToken }) {
  await upsertPlugin('post-function', { access: [ORIGIN_GUARD_LUA] });
  // proxy-cache trả cache HIT trước khi origin-guard (post-function) chạy → bỏ qua kiểm tra domain.
  // Không dùng proxy-cache ở gateway; trình duyệt vẫn cache tile theo Cache-Control của tileserver.
  for (const p of await listAll('/plugins')) {
    if (p.name === 'proxy-cache') await kong('DELETE', `/plugins/${p.id}`);
  }
  await upsertPlugin('http-log', {
    http_endpoint: logUrl,
    method: 'POST',
    content_type: 'application/json',
    headers: { 'x-log-token': logToken },
    timeout: 5000,
    keepalive: 60000,
    queue: { max_batch_size: 500, max_coalescing_delay: 2 },
    // Không gửi header/query (chứa API key) sang console
    custom_fields_by_lua: {
      'request.headers': 'return nil',
      'request.querystring': 'return nil',
      'request.uri': 'return nil',
      'response.headers': 'return nil',
      'upstream_uri': 'return nil',
    },
  });
}

// ---------- Consumer & credential ----------
export async function ensureConsumer(slug) {
  return kong('PUT', `/consumers/${encodeURIComponent(slug)}`, { tags: ['customer', 'map-console'] });
}

export async function applyTier(consumerId, tier) {
  const quota = TIERS[tier];
  if (!quota) throw new Error(`Gói không hợp lệ: ${tier}`);
  for (const svc of SERVICES) {
    const s = await kong('GET', `/services/${svc}`);
    if (!s) throw new Error(`Chưa có service ${svc} trên Kong – chạy scripts/kong-setup.mjs`);
    await upsertPlugin('rate-limiting', {
      minute: quota[svc], policy: 'local', limit_by: 'consumer', hide_client_headers: false,
    }, { consumer: consumerId, service: s.id });
  }
  const c = await kong('GET', `/consumers/${consumerId}`);
  const tags = (c.tags ?? []).filter((t) => !t.startsWith('tier-')).concat(`tier-${tier}`);
  await kong('PATCH', `/consumers/${consumerId}`, { tags });
}

export const generateKey = () => 'mk_' + crypto.randomBytes(24).toString('base64url');

// Tag credential = trạng thái + domain cho phép
export function credentialTags(key, customer) {
  const tags = ['map-console', `key-${key.id}`];
  if (key.status !== 'active' || customer.status !== 'active') tags.push('disabled');
  for (const o of key.allowed_origins ?? []) tags.push(`origin:${o}`);
  return tags;
}

export async function createCredential(consumerId, keyValue, tags) {
  return kong('POST', `/consumers/${consumerId}/key-auth`, { key: keyValue, tags });
}
export async function updateCredentialTags(consumerId, credId, tags) {
  return kong('PATCH', `/consumers/${consumerId}/key-auth/${credId}`, { tags });
}
export async function deleteCredential(consumerId, credId) {
  return kong('DELETE', `/consumers/${consumerId}/key-auth/${credId}`);
}
