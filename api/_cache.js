// Cache jawaban soal (teks) supaya soal yang sama tidak memanggil AI berulang-ulang.
//  - Selalu ada cache di memori instance (cepat, tanpa pengaturan; hilang saat instance mati).
//  - Bila Redis REST diisi di Vercel (Upstash / Vercel KV), cache dipakai bersama oleh semua instance dan bertahan 7 hari:
//      UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN   (atau KV_REST_API_URL + KV_REST_API_TOKEN)
//  - CACHE_OFF=1 mematikan cache. Naikkan CACHE_VERSION (mis. 2) untuk membuang semua jawaban lama sekaligus.
import { createHash } from 'node:crypto';

const MEM_MAX = 500;
const MEM_TTL_MS = 6 * 60 * 60 * 1000;
const REDIS_TTL_SEC = 7 * 24 * 60 * 60;
const mem = new Map();

const off = () => String(process.env.CACHE_OFF || '').trim() === '1';
const version = () => String(process.env.CACHE_VERSION || '1').trim() || '1';

// Nama baku dulu; bila tidak ada, terima juga nama berawalan yang dibuat Vercel Marketplace saat "custom prefix" diisi
// (mis. APK_AI_KV_REST_API_URL). Token read-only (..._READ_ONLY_TOKEN) dan produk Upstash lain (Search) sengaja tidak cocok.
function envByName(exact, suffixRe) {
  const direct = exact.map(n => String(process.env[n] || '').trim()).find(Boolean);
  if (direct) return direct;
  for (const k of Object.keys(process.env).sort()) {
    if (suffixRe.test(k) && String(process.env[k] || '').trim()) return String(process.env[k]).trim();
  }
  return '';
}

function redisCfg() {
  const url = envByName(['UPSTASH_REDIS_REST_URL', 'KV_REST_API_URL'], /(^|_)(UPSTASH_REDIS_REST_URL|KV_REST_API_URL)$/);
  const token = envByName(['UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_TOKEN'], /(^|_)(UPSTASH_REDIS_REST_TOKEN|KV_REST_API_TOKEN)$/);
  return url && token ? { url: url.replace(/\/+$/, ''), token } : null;
}

// Satu perintah Redis lewat REST; gagal/lambat dianggap tidak ada (cache hanyalah bonus, tidak boleh memperlambat jawaban).
async function redis(cmd, ms = 900) {
  const cfg = redisCfg();
  if (!cfg) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(cfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmd),
      signal: ctl.signal
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    return j && j.result !== undefined ? j.result : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Kunci dari teks halaman (spasi dirapikan agar tidak beda hanya karena format).
export function cacheKey(prefix, text) {
  const norm = String(text || '').replace(/\s+/g, ' ').trim();
  return `${prefix}:v${version()}:${createHash('sha256').update(norm).digest('hex').slice(0, 40)}`;
}

export async function cacheGet(key) {
  if (off() || !key) return null;
  const m = mem.get(key);
  if (m) {
    if (m.exp > Date.now()) { mem.delete(key); mem.set(key, m); return m.value; }
    mem.delete(key);
  }
  const raw = await redis(['GET', key]);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    mem.set(key, { value, exp: Date.now() + MEM_TTL_MS });
    return value;
  } catch {
    return null;
  }
}

// Beberapa permintaan untuk soal yang sama pada waktu bersamaan (mis. satu kelas membuka soal 1 serentak) cukup
// memanggil AI sekali per instance: yang lain menunggu hasil yang sama. Tanpa Redis ini tidak melintasi instance.
const inflight = new Map();
export function coalesce(key, fn) {
  if (off() || !key) return fn();
  let p = inflight.get(key);
  if (!p) {
    p = Promise.resolve().then(fn).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

export async function cacheSet(key, value) {
  if (off() || !key) return;
  mem.set(key, { value, exp: Date.now() + MEM_TTL_MS });
  while (mem.size > MEM_MAX) mem.delete(mem.keys().next().value);
  await redis(['SET', key, JSON.stringify(value), 'EX', REDIS_TTL_SEC]);
}
