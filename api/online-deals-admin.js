'use strict';

const crypto = require('node:crypto');
const { CATEGORY_OPTIONS, normalizeDeal, parseImportPayload, text } = require('../lib/online-deals-core');
const { getAffiliateAdapter } = require('../lib/affiliate-networks');

const MAX_BODY_BYTES = 1_100_000;
const SESSION_SECONDS = 4 * 60 * 60;
const PROD_ORIGINS = new Set(['https://pricemarketpa.com', 'https://www.pricemarketpa.com']);
const json = (res, status, payload) => {
  res.statusCode = status;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
};
const header = (req, name) => req.headers?.[name] || req.headers?.[name.toLowerCase()] || '';

function approvedHost(host, env) {
  const value = String(host || '').toLowerCase();
  if (['pricemarketpa.com','www.pricemarketpa.com'].includes(value)) return true;
  if (env.VERCEL_ENV !== 'preview') return false;
  return [env.VERCEL_URL,env.VERCEL_BRANCH_URL].filter(Boolean).some(item => {
    const raw=String(item);
    const expected=raw.startsWith('http')?new URL(raw).host.toLowerCase():raw.toLowerCase();
    return expected===value;
  });
}
function approvedOrigin(req, env) {
  const origin = header(req, 'origin'), host = String(header(req, 'host')).toLowerCase();
  if (!origin || !host) return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  return parsed.protocol === 'https:' && parsed.host.toLowerCase() === host && approvedHost(host, env);
}

function cookieValue(req) {
  const raw = String(header(req, 'cookie') || '');
  const found = raw.split(';').map(part => part.trim()).find(part => part.startsWith('pm_online_admin='));
  if (!found) return '';
  try { return decodeURIComponent(found.slice('pm_online_admin='.length)); }
  catch { return ''; }
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left)), b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function makeSession(secret, now = Date.now()) {
  const payload = String(Math.floor(now / 1000) + SESSION_SECONDS) + '.' + crypto.randomUUID();
  return payload + '.' + sign(payload, secret);
}

function verifySession(token, secret, now = Date.now()) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return false;
  const payload = parts[0] + '.' + parts[1];
  const expires = Number(parts[0]);
  return Number.isFinite(expires) && expires > Math.floor(now / 1000) &&
    safeEqual(parts[2], sign(payload, secret));
}

function configured(env) {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY &&
    String(env.ONLINE_DEALS_ADMIN_PASSWORD || '').length >= 16 &&
    String(env.ONLINE_DEALS_SESSION_SECRET || '').length >= 32);
}

function validNetworkInput(input) {
  const slug = text(input.slug, 80, 'Network slug').toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Network slug must use lowercase letters, digits, and hyphens.');
  const name = text(input.name, 100, 'Network name');
  const adapterKey = text(input.adapterKey, 80, 'Adapter');
  const adapter = getAffiliateAdapter(adapterKey);
  if (!adapter) throw new Error('No server-side adapter is registered for this network.');
  const allowedHosts = String(input.allowedHosts || '').split(/[\s,]+/).map(value => value.trim().toLowerCase()).filter(Boolean);
  if (!allowedHosts.length || allowedHosts.length > 25 || allowedHosts.some(host => !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host))) {
    throw new Error('Enter 1–25 valid approved affiliate-link hostnames.');
  }
  const trackingMode = String(input.trackingMode || 'none');
  if (!adapter.trackingModes.includes(trackingMode)) throw new Error('Tracking mode is not supported by this adapter.');
  const maxDataAgeHours = Number(input.maxDataAgeHours || 24);
  if (!Number.isInteger(maxDataAgeHours) || maxDataAgeHours < 1 || maxDataAgeHours > 720) throw new Error('Data freshness limit must be between 1 and 720 hours.');
  if (input.termsVerified !== true) throw new Error('Confirm that publisher authorization and network terms have been reviewed.');
  return { slug, name, adapterKey, allowedHosts: [...new Set(allowedHosts)], trackingMode, maxDataAgeHours, termsVerified: true };
}

function createHandler({ env = process.env, fetchImpl = global.fetch, now = Date.now } = {}) {
  async function rpc(name, payload) {
    const base = String(env.SUPABASE_URL || '').replace(/\/$/, '');
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const response = await fetchImpl(base + '/rest/v1/rpc/' + name, {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!response.ok) throw new Error('Commerce data service returned HTTP ' + response.status + '.');
    return response.json();
  }
  return async function admin(req, res) {
    if (!['GET', 'POST'].includes(req.method)) return json(res, 405, { error: 'Method not allowed.' });
    if (!approvedOrigin(req, env)) {
      const sameOriginRead = req.method === 'GET' &&
        String(header(req,'sec-fetch-site')).toLowerCase() === 'same-origin' &&
        approvedHost(header(req,'host'),env);
      if (!sameOriginRead) return json(res, 403, { error: 'Request origin is not allowed.' });
    }
    if (!configured(env)) return json(res, 503, { error: 'Admin is not configured for this deployment.' });
    const url = new URL(req.url || '/', 'https://pricemarketpa.com');
    const action = String(req.method === 'GET' ? url.searchParams.get('action') || 'session' : req.body?.action || '');
    if (req.method === 'POST' && Buffer.byteLength(JSON.stringify(req.body || {}), 'utf8') > MAX_BODY_BYTES) return json(res, 413, { error: 'Request is too large.' });
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const secret = String(env.ONLINE_DEALS_SESSION_SECRET);
    if (action === 'login' && req.method === 'POST') {
      const ip = String(header(req, 'x-forwarded-for') || '').split(',')[0].trim();
      const ipHash = crypto.createHmac('sha256', secret).update(ip || 'unknown').digest('hex');
      if (!await rpc('pm_online_deals_login_limited', { p_ip_hash: ipHash, p_record_failure: false })) return json(res, 429, { error: 'Too many sign-in attempts. Try again later.' });
      if (!safeEqual(String(body.password || ''), String(env.ONLINE_DEALS_ADMIN_PASSWORD))) {
        await rpc('pm_online_deals_login_limited', { p_ip_hash: ipHash, p_record_failure: true }).catch(() => false);
        return json(res, 401, { error: 'Password is incorrect.' });
      }
      const session = makeSession(secret, now());
      const secure = env.VERCEL_ENV === 'development' ? '' : '; Secure';
      res.setHeader?.('Set-Cookie', 'pm_online_admin=' + encodeURIComponent(session) + '; Path=/api/online-deals-admin; HttpOnly; SameSite=Strict; Max-Age=' + SESSION_SECONDS + secure);
      return json(res, 200, { authenticated: true, expiresIn: SESSION_SECONDS });
    }
    if (action === 'logout' && req.method === 'POST') {
      res.setHeader?.('Set-Cookie', 'pm_online_admin=; Path=/api/online-deals-admin; HttpOnly; SameSite=Strict; Max-Age=0; Secure');
      return json(res, 200, { authenticated: false });
    }
    const token = cookieValue(req);
    if (!verifySession(token, secret, now())) return json(res, 401, { error: 'Sign in to continue.' });
    try {
      if (action === 'session' && req.method === 'GET') return json(res, 200, { authenticated: true });
      if (action === 'networks' && req.method === 'GET') return json(res, 200, { networks: await rpc('pm_admin_list_online_deal_networks', {}) });
      if (action === 'deals' && req.method === 'GET') {
        const status = ['pending', 'approved', 'rejected', 'published', 'expired'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : '';
        return json(res, 200, { deals: await rpc('pm_admin_list_online_deals', { p_status: status || null }) });
      }
      if (action === 'network-state' && req.method === 'POST') {
        const networkSlug = text(body.networkSlug, 80, 'Network slug').toLowerCase();
        if (body.enabled !== false) return json(res, 400, { error: 'Only disabling an affiliate source is available here.' });
        const result = await rpc('pm_disable_online_deal_network', { p_slug: networkSlug });
        return json(res, 200, { network: result });
      }
      if (action === 'network' && req.method === 'POST') {
        const network = validNetworkInput(body);
        const result = await rpc('pm_add_online_deal_network', {
          p_slug: network.slug, p_name: network.name, p_adapter_key: network.adapterKey,
          p_allowed_hosts: network.allowedHosts, p_tracking_mode: network.trackingMode,
          p_max_data_age_hours: network.maxDataAgeHours, p_terms_verified: network.termsVerified
        });
        return json(res, 201, { network: result });
      }
      if (action === 'import' && req.method === 'POST') {
        const items = parseImportPayload({ format: body.format, text: body.text, networkSlug: body.networkSlug });
        const networkResponse = await rpc('pm_get_online_deal_network', { p_slug: items[0] ? items[0].networkSlug : '' });
        const network = Array.isArray(networkResponse) ? networkResponse[0] : networkResponse;
        if (!network?.id || !network.enabled || !network.terms_verified) return json(res, 400, { error: 'That affiliate network is not enabled or its terms are not confirmed.' });
        const adapter = getAffiliateAdapter(network.adapter_key);
        if (!adapter || !adapter.importFormats.includes(String(body.format).toLowerCase())) return json(res, 400, { error: 'No import adapter supports this file format.' });
        const results = new Array(items.length);
        const validated = [];
        for (const [index, input] of items.entries()) {
          try {
            const normalized = normalizeDeal(adapter.normalize(input), network, { now: now() });
            validated.push({ inputIndex: index, offer: normalized });
          } catch (error) {
            results[index] = { title: String(input?.title || 'Untitled offer').slice(0, 160), result: 'rejected', error: error instanceof Error ? error.message : 'Invalid offer.' };
          }
        }
        if (validated.length) {
          // One bounded RPC avoids up to 100 sequential database round trips in a single serverless request.
          const saved = await rpc('pm_import_online_deals', { p_offers: validated.map(item => item.offer) });
          if (!Array.isArray(saved) || saved.length !== validated.length) throw new Error('Commerce import returned an incomplete result.');
          for (const row of saved) {
            const original = validated[Number(row.index)];
            if (!original) throw new Error('Commerce import returned an invalid row index.');
            results[original.inputIndex] = {
              title: original.offer.title,
              result: row.duplicate ? 'duplicate' : 'pending',
              id: row.id || null
            };
          }
        }
        return json(res, 200, { results, summary: { total: results.length, pending: results.filter(row => row?.result === 'pending').length, duplicates: results.filter(row => row?.result === 'duplicate').length, rejected: results.filter(row => row?.result === 'rejected').length } });
      }
      if (action === 'expire-due' && req.method === 'POST') {
        const expired = await rpc('pm_expire_online_deals', {});
        return json(res, 200, { expired: Number(expired) || 0 });
      }
      if (action === 'transition' && req.method === 'POST') {
        if (!/^[0-9a-f-]{36}$/i.test(String(body.dealId || ''))) return json(res, 400, { error: 'A valid deal ID is required.' });
        const allowed = ['approve', 'reject', 'publish', 'expire'];
        if (!allowed.includes(body.transition)) return json(res, 400, { error: 'Unsupported status transition.' });
        const note = text(body.note || '', 500, 'Review note', false);
        const result = await rpc('pm_transition_online_deal', { p_deal_id: body.dealId, p_action: body.transition, p_note: note });
        return json(res, 200, { deal: result });
      }
      return json(res, 404, { error: 'Unknown admin action.' });
    } catch (error) {
      return json(res, 400, { error: error instanceof Error ? error.message : 'Admin request failed.' });
    }
  };
}
module.exports = createHandler();
module.exports.createHandler = createHandler;
module.exports.approvedOrigin = approvedOrigin;
module.exports.makeSession = makeSession;
module.exports.verifySession = verifySession;
module.exports.validNetworkInput = validNetworkInput;
