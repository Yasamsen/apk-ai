// Verifikasi key akses untuk APK dan tentukan tingkatannya (vip / user). Key HANYA ada di Vercel
// (APP_VIP_KEY untuk VIP, APP_ACCESS_KEY untuk user biasa), tidak pernah dimasukkan ke APK.
import { keysConfigured, tierOf } from './_tier.js';

const WINDOW_MS = 60_000;
const MAX_FAILS = 8;          // maksimal key salah per IP per menit (best-effort, per instance)
const hits = new Map();

function failedTooMuch(ip) {
  const now = Date.now();
  if (hits.size > 2000) {
    for (const [k, list] of hits) if (!list.some(t => now - t < WINDOW_MS)) hits.delete(k);
  }
  return (hits.get(ip) || []).filter(t => now - t < WINDOW_MS).length >= MAX_FAILS;
}

function recordFail(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Gunakan metode POST.' });
  }

  if (!keysConfigured()) {
    return res.status(503).json({ error: 'APP_ACCESS_KEY / APP_VIP_KEY belum diatur di Environment Variables Vercel.' });
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (failedTooMuch(ip)) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi sebentar.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const key = typeof body?.key === 'string' ? body.key.trim().slice(0, 200) : '';

  // tierOf membandingkan hash dengan waktu konstan; hasil: 'vip', 'user', atau null.
  const tier = tierOf(key);
  if (!tier) {
    recordFail(ip);
    return res.status(401).json({ ok: false, error: 'Key salah.' });
  }
  return res.status(200).json({ ok: true, tier });
}
