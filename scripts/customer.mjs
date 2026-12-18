#!/usr/bin/env node
// Quản lý khách hàng (Kong consumer) và API key – CÔNG CỤ KHẨN CẤP.
// Nguồn sự thật là Developer Console (console/, http://localhost:4000); khách tạo ở đây không hiện trong console.
//   node scripts/customer.mjs create <tên> [--tier free|basic|pro] [--key <key tự chọn>]
//   node scripts/customer.mjs list
//   node scripts/customer.mjs rotate <tên>       # cấp key mới, thu hồi key cũ
//   node scripts/customer.mjs tier <tên> <tier>  # đổi gói
//   node scripts/customer.mjs revoke <tên>       # thu hồi mọi key
//   node scripts/customer.mjs delete <tên>
import { SERVICES, TIERS, kong, listAll, upsertPlugin } from './lib/kong.mjs';

const [cmd, name, ...rest] = process.argv.slice(2);
const opt = (flag, def) => { const i = rest.indexOf(flag); return i >= 0 ? rest[i + 1] : def; };

function usage() {
  console.log('Dùng: node scripts/customer.mjs <create|list|rotate|tier|revoke|delete> [tên] [--tier basic] [--key ...]');
  process.exit(1);
}

async function applyTier(consumer, tier) {
  const quota = TIERS[tier];
  if (!quota) throw new Error(`Tier không hợp lệ: ${tier}. Có: ${Object.keys(TIERS).join(', ')}`);
  for (const svc of Object.keys(SERVICES)) {
    const s = await kong('GET', `/services/${svc}`);
    if (!s) throw new Error(`Chưa có service ${svc} – chạy node scripts/kong-setup.mjs trước`);
    await upsertPlugin('rate-limiting', {
      minute: quota[svc], policy: 'local', limit_by: 'consumer', hide_client_headers: false,
    }, { consumer: consumer.id, service: s.id });
  }
  const tags = (consumer.tags ?? []).filter((t) => !t.startsWith('tier-')).concat(`tier-${tier}`);
  await kong('PATCH', `/consumers/${consumer.id}`, { tags });
}

async function newKey(consumer, key) {
  return kong('POST', `/consumers/${consumer.id}/key-auth`, key ? { key } : {});
}

async function requireConsumer() {
  if (!name) usage();
  const c = await kong('GET', `/consumers/${encodeURIComponent(name)}`);
  if (!c) throw new Error(`Không tìm thấy khách hàng ${name}`);
  return c;
}

switch (cmd) {
  case 'create': {
    if (!name) usage();
    const tier = opt('--tier', 'basic');
    const consumer = await kong('PUT', `/consumers/${encodeURIComponent(name)}`, { tags: ['customer'] });
    await applyTier(consumer, tier);
    const existing = await listAll(`/consumers/${consumer.id}/key-auth`);
    const cred = existing.length && !opt('--key') ? existing[0] : await newKey(consumer, opt('--key'));
    console.log(`✓ Khách hàng: ${name}  (tier ${tier}: ${JSON.stringify(TIERS[tier])} req/phút)`);
    console.log(`API_KEY=${cred.key}`);
    break;
  }
  case 'list': {
    const consumers = await listAll('/consumers');
    for (const c of consumers) {
      const keys = await listAll(`/consumers/${c.id}/key-auth`);
      const tier = (c.tags ?? []).find((t) => t.startsWith('tier-'))?.slice(5) ?? '-';
      console.log(`${c.username.padEnd(20)} tier=${tier.padEnd(6)} keys=${keys.map((k) => k.key.slice(0, 6) + '…').join(', ') || '(không)'}`);
    }
    break;
  }
  case 'rotate': {
    const c = await requireConsumer();
    const old = await listAll(`/consumers/${c.id}/key-auth`);
    const cred = await newKey(c, opt('--key'));
    for (const k of old) await kong('DELETE', `/consumers/${c.id}/key-auth/${k.id}`);
    console.log(`✓ Đã cấp key mới cho ${name}, thu hồi ${old.length} key cũ`);
    console.log(`API_KEY=${cred.key}`);
    break;
  }
  case 'tier': {
    const c = await requireConsumer();
    await applyTier(c, rest[0]);
    console.log(`✓ ${name} → tier ${rest[0]}`);
    break;
  }
  case 'revoke': {
    const c = await requireConsumer();
    const keys = await listAll(`/consumers/${c.id}/key-auth`);
    for (const k of keys) await kong('DELETE', `/consumers/${c.id}/key-auth/${k.id}`);
    console.log(`✓ Đã thu hồi ${keys.length} key của ${name}`);
    break;
  }
  case 'delete': {
    const c = await requireConsumer();
    await kong('DELETE', `/consumers/${c.id}`);
    console.log(`✓ Đã xoá khách hàng ${name}`);
    break;
  }
  default:
    usage();
}
