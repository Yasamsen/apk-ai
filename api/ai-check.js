// SEMENTARA: hanya untuk membuktikan tiap token AI berfungsi. JANGAN di-merge ke main.
// Dikunci hash rahasia sekali pakai dan kedaluwarsa otomatis. Isi token tidak pernah ditampilkan.
import { createHash, timingSafeEqual } from 'node:crypto';
import { aiChain } from './_tier.js';

const HASH = '79dd979d974f12855fc124cf5288cea7cc3bd0ad58f7257d5cfdea6976763585';
const EXPIRES = 1796118387026;

const messages = [{ role: 'user', content: 'Balas hanya dengan satu kata: OK' }];

async function probe(cfg) {
  const started = Date.now();
  let r = null;
  let data = {};
  let model = '';
  for (const m of cfg.models) {
    model = m;
    r = await fetch(cfg.endpoint, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg.useGemini
        ? { model: m, messages, max_tokens: 200, reasoning_effort: 'low' }
        : { model: m, messages, max_completion_tokens: 200 }),
      signal: AbortSignal.timeout(8000)
    }).catch(e => ({ ok: false, status: 0, json: async () => ({ error: { type: e?.name || 'fetch_error' } }) }));
    data = await r.json().catch(() => ({}));
    if (r.ok || r.status === 401 || r.status === 403) break;
  }
  const err = data?.error || (Array.isArray(data) ? data[0]?.error : null);
  return {
    token: cfg.scope,
    provider: cfg.providerName,
    model,
    ok: r.ok,
    status: r.status,
    ms: Date.now() - started,
    // Hanya kode/jenis error, bukan pesannya: pesan error penyedia kadang memuat potongan token.
    reply: r.ok ? String(data?.choices?.[0]?.message?.content || '').slice(0, 40) : undefined,
    error: r.ok ? undefined : String(err?.code || err?.type || err?.status || 'error').slice(0, 60)
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const given = createHash('sha256').update(String(req.query?.k || '')).digest();
  if (Date.now() > EXPIRES || !timingSafeEqual(given, Buffer.from(HASH, 'hex'))) {
    return res.status(404).json({ error: 'Not found' });
  }
  // Rantai VIP memuat semua kelompok token (VIP, CADANGAN, USER) tanpa duplikat.
  const chain = aiChain('vip');
  const results = await Promise.all(chain.map(probe));
  return res.status(200).json({ checkedAt: new Date().toISOString(), count: results.length, results });
}
