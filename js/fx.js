// Exchange rates from the free, key-less currency API that My Gold already uses (fawazahmed0/currency-api).
// Only a currency code and a date are sent; no financial data leaves the device.
// Rates are returned as "1 unit = r AED". AED is pegged to USD at 3.6725.
import { CURRENCY_CODES } from './money.js';

const cache = new Map(); // date|'latest' → rates
const urls = (d) => [
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${d}/v1/currencies/aed.min.json`,
  `https://${d}.currency-api.pages.dev/v1/currencies/aed.min.json`,
];

async function fetchRates(d) {
  for (const u of urls(d)) {
    try {
      const r = await fetch(u, { cache: 'no-store' });
      if (!r.ok) continue;
      const j = await r.json(), per = j.aed || {};
      const out = { AED: 1 };
      for (const c of CURRENCY_CODES) { const v = per[c.toLowerCase()]; if (v > 0) out[c] = 1 / v; }
      out.USD = 3.6725; // official peg
      out._date = j.date || d;
      return out;
    } catch {}
  }
  return null;
}

/** Latest rates (cached for the session). Falls back to `fallback` (e.g. the copy saved in the vault). */
export async function latest(fallback = null) {
  if (cache.has('latest')) return cache.get('latest');
  const r = await fetchRates('latest') || fallback;
  if (r) cache.set('latest', r);
  return r;
}

/** Rates on a past date (for back-dated entries). */
export async function on(date) {
  if (cache.has(date)) return cache.get(date);
  const r = await fetchRates(date);
  if (r) cache.set(date, r);
  return r;
}

/** Just the rates for the currencies a transaction needs, to save with it. */
export const pick = (rates, codes) => Object.fromEntries([...new Set(['AED', 'INR', ...codes])].filter((c) => rates?.[c]).map((c) => [c, +rates[c].toPrecision(10)]));
