'use strict';

/**
 * Affiliate adapters are deliberately server-side. A network adapter may normalize
 * an authorized feed, declare its approved URL hosts, and opt into permitted
 * first-party click events. No adapter may rewrite or cloak links by default.
 */
const adapters = new Map();

function registerAffiliateAdapter(adapter) {
  if (!adapter || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(adapter.key || '')) throw new Error('Adapter key must be a URL-safe identifier.');
  if (adapters.has(adapter.key)) throw new Error('Affiliate adapter is already registered.');
  adapters.set(adapter.key, Object.freeze({ ...adapter }));
  return adapters.get(adapter.key);
}

function getAffiliateAdapter(key) {
  return adapters.get(String(key || '')) || null;
}

registerAffiliateAdapter({
  key: 'manual-import',
  name: 'Manual authorized feed',
  importFormats: ['csv', 'json'],
  trackingModes: ['none', 'first_party_event'],
  normalize: input => input
});

module.exports = { getAffiliateAdapter, registerAffiliateAdapter };
