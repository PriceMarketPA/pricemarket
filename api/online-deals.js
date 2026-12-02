'use strict';

const crypto = require('node:crypto');

const APPROVED_ORIGINS = new Set(['https://pricemarketpa.com', 'https://www.pricemarketpa.com']);
const json = (res, status, data) => {
  res.statusCode = status;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
};
const reqHeader = (req, key) => req.headers?.[key] || req.headers?.[key.toLowerCase()] || '';

function allowedOrigin(req, env) {
  const origin = reqHeader(req, 'origin');
  const host = reqHeader(req, 'host');
  if (!origin || !host) return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.host.toLowerCase() !== String(host).toLowerCase()) return false;
  if (APPROVED_ORIGINS.has(parsed.origin)) return true;
  if (env.VERCEL_ENV !== 'preview') return false;
  const trusted = [env.VERCEL_URL, env.VERCEL_BRANCH_URL].filter(Boolean).map(value => {
    const raw = String(value);
    return raw.startsWith('http') ? new URL(raw).host.toLowerCase() : raw.toLowerCase();
  });
  return trusted.includes(parsed.host.toLowerCase());
}

function createHandler({ env = process.env, fetchImpl = global.fetch, uuid = crypto.randomUUID } = {}) {
  return async function onlineDeals(req, res) {
    if (req.method === 'GET') {
      const base = String(env.SUPABASE_URL || '').replace(/\/$/, '');
      const key = env.SUPABASE_SERVICE_ROLE_KEY;
      if (!base || !key) return json(res, 503, { error: 'Online Deals are temporarily unavailable.' });
      try {
        const url = new URL(req.url || '/', 'https://pricemarketpa.com');
        const sort = ['newest', 'discount', 'price-low'].includes(url.searchParams.get('sort')) ? url.searchParams.get('sort') : 'newest';
        const response = await fetchImpl(base + '/rest/v1/rpc/pm_list_published_online_deals', {
          method: 'POST',
          headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            p_search: String(url.searchParams.get('q') || '').slice(0, 120),
            p_category: String(url.searchParams.get('category') || '').slice(0, 60),
            p_sort: sort,
            p_limit: 100
          })
        });
        if (!response.ok) return json(res, 503, { error: 'Online Deals are temporarily unavailable.' });
        const deals = await response.json();
        return json(res, 200, { deals: Array.isArray(deals) ? deals : [] });
      } catch {
        return json(res, 503, { error: 'Online Deals are temporarily unavailable.' });
      }
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed.' });
    if (!allowedOrigin(req, env)) return json(res, 403, { error: 'Request origin is not allowed.' });
    const base = String(env.SUPABASE_URL || '').replace(/\/$/, '');
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) return json(res, 503, { error: 'Online Deals are temporarily unavailable.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    if (body.action !== 'click' || !/^[0-9a-f-]{36}$/i.test(String(body.dealId || '')) || !/^[0-9a-f-]{36}$/i.test(String(body.eventId || ''))) {
      return json(res, 400, { error: 'Invalid click event.' });
    }
    const forwarded = String(reqHeader(req, 'x-forwarded-for') || '').split(',')[0].trim();
    const ipHash = crypto.createHmac('sha256', key).update(forwarded || 'unknown').digest('hex');
    try {
      const response = await fetchImpl(base + '/rest/v1/rpc/pm_record_online_deal_click', {
        method: 'POST',
        headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_deal_id: body.dealId, p_event_id: body.eventId, p_ip_hash: ipHash })
      });
      if (!response.ok) return json(res, 503, { error: 'Click could not be recorded.' });
      return json(res, 202, { recorded: Boolean(await response.json()) });
    } catch {
      return json(res, 503, { error: 'Click could not be recorded.' });
    }
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.allowedOrigin = allowedOrigin;
