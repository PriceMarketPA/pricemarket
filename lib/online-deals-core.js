'use strict';

const crypto = require('node:crypto');

const CATEGORY_OPTIONS = Object.freeze([
  'Apparel', 'Automotive', 'Beauty & Personal Care', 'Electronics',
  'Grocery', 'Home & Kitchen', 'Office', 'Sports & Outdoors', 'Toys & Games', 'Other'
]);
const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_ROWS = 100;
const DISCLOSURE = 'Affiliate disclosure: Price Market may earn from qualifying purchases.';

function text(value, max = 180, field = 'field', required = true) {
  const result = String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/\s+/g, ' ');
  if (required && !result) throw new Error(field + ' is required.');
  if (result.length > max) throw new Error(field + ' must be ' + max + ' characters or fewer.');
  if (/[<>]/.test(result)) throw new Error(field + ' must be plain text.');
  return result;
}

function parsePrice(value, field) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(field + ' must be a number.');
    const amount = Number(value.toFixed(2));
    if (amount <= 0) throw new Error(field + ' must be greater than zero.');
    return amount;
  }
  const raw = String(value ?? '').trim().replace(/^\$/, '');
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw)) throw new Error(field + ' must be a positive price with up to two decimal places.');
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error(field + ' must be greater than zero.');
  return Number(amount.toFixed(2));
}

function parseDate(value, field) {
  const timestamp = Date.parse(String(value ?? ''));
  if (!Number.isFinite(timestamp)) throw new Error(field + ' must be a valid date/time.');
  return new Date(timestamp).toISOString();
}

function normalizeHttpsUrl(value, field, allowedHosts = null, optional = false) {
  const raw = String(value ?? '').trim();
  if (!raw && optional) return null;
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error(field + ' must be a valid HTTPS URL.'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
    throw new Error(field + ' must be a public HTTPS URL without credentials or a custom port.');
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (allowedHosts && !allowedHosts.some(domain => host === String(domain).toLowerCase().replace(/\.$/, ''))) {
    throw new Error(field + ' host is not allowlisted exactly for this affiliate network.');
  }
  return parsed.href;
}

function isVerifiedFlag(value) {
  return value === true || String(value ?? '').trim().toLowerCase() === 'true';
}

function normalizeDeal(input, network, options = {}) {
  const now = options.now == null ? Date.now() : Number(options.now);
  const maxAgeHours = Number(network?.max_data_age_hours ?? network?.maxDataAgeHours ?? 24);
  if (!network || network.enabled === false) throw new Error('Affiliate network is not enabled.');
  if (network.terms_verified === false || network.termsVerified === false) throw new Error('Affiliate network terms must be confirmed before importing.');
  const allowedHosts = (network.allowed_hosts || network.allowedHosts || []).map(value => String(value).toLowerCase().trim()).filter(Boolean);
  const category = text(input.category, 60, 'Category');
  if (!CATEGORY_OPTIONS.includes(category)) throw new Error('Category must match a supported category.');
  const title = text(input.title, 160, 'Title');
  const retailer = text(input.retailer, 100, 'Retailer');
  const currentPrice = parsePrice(input.currentPrice ?? input.current_price, 'Current price');
  const referencePrice = parsePrice(input.referencePrice ?? input.reference_price, 'Reference price');
  const referencePriceSource = text(input.referencePriceSource ?? input.reference_price_source, 180, 'Reference price source');
  if (!isVerifiedFlag(input.referencePriceVerified ?? input.reference_price_verified)) {
    throw new Error('Reference price must be verified from an authorized source.');
  }
  if (referencePrice <= currentPrice) throw new Error('Reference price must be higher than current price.');
  const verifiedAt = parseDate(input.verifiedAt ?? input.verified_at, 'Verified time');
  const verifiedMs = Date.parse(verifiedAt);
  if (verifiedMs > now + 120_000) throw new Error('Verified time cannot be in the future.');
  if (!Number.isFinite(maxAgeHours) || maxAgeHours < 1 || maxAgeHours > 720 || now - verifiedMs > maxAgeHours * 3_600_000) {
    throw new Error('Price verification is older than this network’s freshness limit.');
  }
  const expiresAt = parseDate(input.expiresAt ?? input.expires_at, 'Expiration');
  if (Date.parse(expiresAt) <= now) throw new Error('Expiration must be in the future.');
  const affiliateUrl = normalizeHttpsUrl(input.affiliateUrl ?? input.affiliate_url, 'Affiliate URL', allowedHosts);
  const retailerUrl = normalizeHttpsUrl(input.retailerUrl ?? input.retailer_url, 'Retailer URL', allowedHosts);
  const priceEvidenceUrl = normalizeHttpsUrl(input.priceEvidenceUrl ?? input.price_evidence_url, 'Price evidence URL', allowedHosts);
  const imageUrl = normalizeHttpsUrl(input.imageUrl ?? input.image_url, 'Image URL', allowedHosts, true);
  const description = text(input.description, 500, 'Description', false);
  const externalOfferId = text(input.externalOfferId ?? input.external_offer_id, 180, 'External offer ID', false);
  const currency = String(input.currency || 'USD').toUpperCase();
  if (currency !== 'USD') throw new Error('Only USD offers are currently supported.');
  const discountPercent = Number((((referencePrice - currentPrice) / referencePrice) * 100).toFixed(2));
  if (!Number.isFinite(discountPercent) || discountPercent <= 0 || discountPercent >= 100) throw new Error('Calculated discount is outside the supported range.');
  const dedupeSource = externalOfferId
    ? 'external:' + externalOfferId.toLowerCase()
    : 'title:' + retailer.toLowerCase() + '|' + title.toLowerCase();
  const dedupeKey = crypto.createHash('sha256')
    .update(String(network.slug || network.network_slug || '') + '|' + dedupeSource)
    .digest('hex');
  return {
    networkSlug: text(network.slug || network.network_slug, 80, 'Network slug'),
    externalOfferId: externalOfferId || null,
    dedupeKey,
    title,
    description,
    retailer,
    category,
    currentPrice,
    referencePrice,
    referencePriceSource,
    priceEvidenceUrl,
    referencePriceVerified: true,
    discountPercent,
    currency,
    verifiedAt,
    expiresAt,
    affiliateUrl,
    retailerUrl,
    imageUrl,
    disclosure: DISCLOSURE,
    sourcePayload: input
  };
}

function parseCsv(source) {
  if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > MAX_IMPORT_BYTES) throw new Error('Import file must be 1 MB or smaller.');
  const rows = [];
  let row = [], cell = '', quoted = false, afterQuote = false;
  const pushCell = () => { row.push(cell); cell = ''; afterQuote = false; };
  const pushRow = () => { pushCell(); rows.push(row); row = []; };
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; afterQuote = true; }
      else cell += char;
      continue;
    }
    if (afterQuote) {
      if (char === ',') pushCell();
      else if (char === '\n' || char === '\r') {
        if (char === '\r' && source[i + 1] === '\n') i++;
        pushRow();
      } else throw new Error('CSV has unexpected text after a quoted field.');
      continue;
    }
    if (char === ',') pushCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i++;
      pushRow();
    } else if (char === '"') {
      if (cell !== '') throw new Error('CSV quote must start at the beginning of a field.');
      quoted = true;
    } else cell += char;
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (cell || row.length || afterQuote) pushRow();
  const nonEmpty = rows.filter(value => value.some(item => item.trim() !== ''));
  if (nonEmpty.length < 2) throw new Error('CSV must include a header and at least one offer row.');
  const headers = nonEmpty.shift().map(value => value.trim().replace(/^\uFEFF/, ''));
  if (new Set(headers).size !== headers.length) throw new Error('CSV contains duplicate column names.');
  const required = ['title', 'retailer', 'category', 'currentPrice', 'referencePrice', 'referencePriceVerified', 'referencePriceSource', 'priceEvidenceUrl', 'verifiedAt', 'expiresAt', 'affiliateUrl', 'retailerUrl'];
  const missing = required.filter(name => !headers.includes(name));
  if (missing.length) throw new Error('CSV is missing columns: ' + missing.join(', ') + '.');
  const records = nonEmpty.map((values, index) => {
    if (values.length !== headers.length) throw new Error('CSV row ' + (index + 2) + ' has a different number of columns than the header.');
    return Object.fromEntries(headers.map((header, fieldIndex) => [header, values[fieldIndex] ?? '']));
  });
  if (records.length > MAX_IMPORT_ROWS) throw new Error('Import may contain at most ' + MAX_IMPORT_ROWS + ' offers.');
  return records;
}
function parseImportPayload({ format, text: source, networkSlug }) {
  if (typeof source !== 'string' || Buffer.byteLength(source, 'utf8') > MAX_IMPORT_BYTES) throw new Error('Import file must be 1 MB or smaller.');
  const type = String(format || '').toLowerCase();
  let items;
  if (type === 'csv') items = parseCsv(source);
  else if (type === 'json') {
    let parsed;
    try { parsed = JSON.parse(source); } catch { throw new Error('JSON file is not valid JSON.'); }
    items = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.items) ? parsed.items : null;
    if (!items) throw new Error('JSON must be an array of offers or an object with an items array.');
    if (items.length > MAX_IMPORT_ROWS) throw new Error('Import may contain at most ' + MAX_IMPORT_ROWS + ' offers.');
  } else throw new Error('Only CSV and JSON imports are supported.');
  if (!items.length) throw new Error('Import must contain at least one offer.');
  const slug = text(networkSlug, 80, 'Affiliate network');
  return items.map(item => ({ ...item, networkSlug: slug }));
}

module.exports = {
  CATEGORY_OPTIONS, DISCLOSURE, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS,
  normalizeDeal, normalizeHttpsUrl, parseCsv, parseImportPayload, parsePrice, text
};
