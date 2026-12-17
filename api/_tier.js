// Tingkatan akses: VIP (penuh + cepat) dan user biasa (scan soal manual dan tanya AI, diperlambat ±3 detik; tanpa Jalankan otomatis/OCR/auto scan/soal bergambar).
// Key HANYA ada di Vercel, tidak ada di kode/APK:
//   APP_VIP_KEY    = key VIP, mis. yasamdev   (boleh beberapa, pisahkan koma)
//   APP_ACCESS_KEY = key user biasa, mis. travzz (boleh beberapa, pisahkan koma)
// Jika kedua variabel kosong, gerbang key mati dan semua orang dianggap VIP (perilaku lama).
// Berkas berawalan "_" tidak dijadikan endpoint oleh Vercel.
import { createHash, timingSafeEqual } from 'node:crypto';

const sha = v => createHash('sha256').update(String(v)).digest();
const list = name => String(process.env[name] || '').split(',').map(s => s.trim()).filter(Boolean);

// Lama tunggu user biasa (detik), bisa diatur dari Vercel tanpa ubah kode:
//   USER_SCAN_DELAY_SEC (Scan soal manual, bawaan 3) dan USER_CHAT_DELAY_SEC (tanya AI, bawaan 5). Batas 0-20.
// USER_CACHE_DELAY_SEC (bawaan 5) = lama tunggu user biasa bila jawabannya diambil dari cache; VIP selalu langsung.
// Jeda ini dipaksa di server untuk SETIAP scan soal user biasa. Jalankan otomatis khusus VIP (plan.auto, ditolak di api/solve.js).
const sec = (name, def) => {
  const raw = process.env[name];
  const n = raw === undefined || String(raw).trim() === '' ? def : Number(raw);
  return Math.round(Math.min(20, Math.max(0, Number.isFinite(n) ? n : def)) * 1000);
};

// Pengaturan tiap tingkatan. Ubah di sini untuk menambah/mencabut fitur.
export const PLANS = {
  vip:  { solve: true, chat: true,  ocr: true,  auto: true,  delayMs: 0,   chatDelayMs: 0,    cacheDelayMs: 0, perMin: 120, reasoning: process.env.SOLVE_REASONING || 'medium' },
  user: { solve: true, chat: true,  ocr: false, auto: false, delayMs: sec('USER_SCAN_DELAY_SEC', 3), chatDelayMs: sec('USER_CHAT_DELAY_SEC', 5), cacheDelayMs: sec('USER_CACHE_DELAY_SEC', 5), perMin: 15,   reasoning: 'low' }
};

export function keysConfigured() {
  return list('APP_VIP_KEY').length + list('APP_ACCESS_KEY').length > 0;
}

// Mengembalikan 'vip', 'user', atau null (key salah/kosong).
export function tierOf(key) {
  const k = String(key || '').trim().slice(0, 200);
  if (!k) return null;
  const given = sha(k);
  for (const v of list('APP_VIP_KEY')) if (timingSafeEqual(given, sha(v))) return 'vip';
  for (const v of list('APP_ACCESS_KEY')) if (timingSafeEqual(given, sha(v))) return 'user';
  return null;
}

// Cek key di header X-Yasam-Key dan izin fitur. Jika ditolak, langsung membalas dan mengembalikan null.
export function authorize(req, res, feature) {
  if (!keysConfigured()) return { tier: 'vip', plan: PLANS.vip };
  const tier = tierOf(req.headers['x-yasam-key']);
  if (!tier) {
    res.status(401).json({ error: 'Key tidak valid. Tutup aplikasi, buka lagi, lalu masukkan key.' });
    return null;
  }
  const plan = PLANS[tier];
  if (feature && !plan[feature]) {
    res.status(403).json({ error: 'Fitur ini khusus VIP.' });
    return null;
  }
  return { tier, plan };
}

// Token & model AI. Variabel di Vercel (semua opsional, yang tidak diisi dilewati):
//   VIP      : GEMINI_API_KEY_VIP,  OPENAI_API_KEY_VIP   (+ GEMINI_MODEL_VIP,  OPENAI_MODEL_VIP)
//   USER     : GEMINI_API_KEY_USER, OPENAI_API_KEY_USER  (+ GEMINI_MODEL_USER, OPENAI_MODEL_USER)
//   CADANGAN : GEMINI_API_KEY,      OPENAI_API_KEY       (+ GEMINI_MODEL,      OPENAI_MODEL) dipakai bersama
//   AI_COOLDOWN_SEC = lama sebuah token yang kena limit dilewati dulu (bawaan 60, 0 = mati)
//
// Urutan percobaan. Pindah ke token berikutnya hanya bila token sekarang kena limit/kuota (429, 402)
// atau ditolak (401, 403). Di tiap kelompok, Gemini dicoba dulu, lalu GPT.
//   VIP : VIP -> CADANGAN -> USER   (VIP didahulukan, dan boleh memakai cadangan lebih dulu dari user)
//   USER: USER -> CADANGAN          (tidak pernah memakai token VIP)
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'];
const env = n => String(process.env[n] || '').trim();

// scope: 'VIP', 'USER', atau '' (cadangan bersama). Mengembalikan null bila token-nya tidak diisi.
function providerConfig(scope, useGemini) {
  const prefix = useGemini ? 'GEMINI' : 'OPENAI';
  const apiKey = env(`${prefix}_API_KEY${scope ? `_${scope}` : ''}`);
  if (!apiKey) return null;
  const picked = (scope && env(`${prefix}_MODEL_${scope}`)) || env(`${prefix}_MODEL`);
  const models = useGemini
    ? [...new Set([picked, ...GEMINI_FALLBACK_MODELS].filter(Boolean))]
    : [picked || 'gpt-4o-mini'];
  return {
    useGemini,
    apiKey,
    providerName: useGemini ? 'Gemini' : 'OpenAI',
    endpoint: useGemini ? GEMINI_URL : OPENAI_URL,
    models,
    scope: scope || 'CADANGAN'
  };
}

// Ada token AI apa pun (dipakai builder untuk memeriksa konfigurasi).
export function anyAiKey() {
  return ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY_VIP', 'OPENAI_API_KEY_VIP', 'GEMINI_API_KEY_USER', 'OPENAI_API_KEY_USER'].some(env);
}

// Urutan token yang dicoba untuk sebuah tingkatan (lihat penjelasan di atas). Token yang sama tidak dicoba dua kali.
export function aiChain(tier) {
  const out = [];
  const scopes = tier === 'vip' ? ['VIP', '', 'USER'] : ['USER', ''];
  for (const scope of scopes) {
    for (const useGemini of [true, false]) {
      const cfg = providerConfig(scope, useGemini);
      if (cfg && !out.some(o => o.apiKey === cfg.apiKey && o.useGemini === cfg.useGemini)) out.push(cfg);
    }
  }
  return out;
}

// Token pertama untuk sebuah tingkatan (tetap disediakan untuk kode lama).
export function aiConfig(tier) {
  return aiChain(tier)[0] || { useGemini: false, apiKey: '', providerName: 'OpenAI', endpoint: OPENAI_URL, models: [] };
}

// Token yang baru kena limit dilewati sementara supaya permintaan berikutnya tidak membuang waktu
// menabrak limit yang sama. Disimpan di memori instance (best-effort), token terakhir di rantai selalu dicoba.
const cooldownMs = () => {
  const raw = env('AI_COOLDOWN_SEC');
  const n = raw === '' ? 60 : Number(raw);
  return Math.round(Math.min(600, Math.max(0, Number.isFinite(n) ? n : 60)) * 1000);
};
const coolingUntil = new Map();
const isCooling = cfg => (coolingUntil.get(cfg.apiKey) || 0) > Date.now();
// Nama token untuk penanda log, mis. "VIP/Gemini" atau "CADANGAN/OpenAI". Isi token tidak pernah ditulis ke log.
const tag = cfg => `${cfg.scope}/${cfg.providerName}`;

// Info token yang dipakai untuk sebuah hasil callAi, dikirim ke aplikasi supaya label bisa ditampilkan.
// Hanya nama (VIP / USER / CADANGAN dan Gemini / OpenAI), tidak pernah isi token.
//   token    : kelompok token yang menjawab
//   provider : Gemini atau OpenAI
//   fallback : true bila ada token lain yang habis/limit/ditolak sebelumnya
//   failed   : daftar token yang gagal lebih dulu
export function aiSource(result) {
  if (!result || !result.cfg) return null;
  const failed = (result.failed || []).map(f => ({ token: f.token, provider: f.provider }));
  return { token: result.cfg.scope, provider: result.cfg.providerName, fallback: failed.length > 0, failed };
}

// Memanggil AI dengan rantai token di atas. makePayload(cfg, model) membuat isi permintaan.
export async function callAi(tier, makePayload, signal, label) {
  const chain = aiChain(tier);
  let last = null;
  const failed = []; // token yang habis/limit/ditolak/dilewati sebelum hasil akhir, untuk label di aplikasi
  for (let c = 0; c < chain.length; c++) {
    const cfg = chain[c];
    const isLast = c === chain.length - 1;
    if (!isLast && isCooling(cfg)) {
      console.warn(`[AI] LEWATI ${label} | tier=${tier} | token=${tag(cfg)} | masih cooldown (habis/limit)`);
      failed.push({ token: cfg.scope, provider: cfg.providerName });
      continue;
    }
    let upstream;
    let data = {};
    for (let i = 0; i < cfg.models.length; i++) {
      upstream = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(makePayload(cfg, cfg.models[i])),
        signal
      });
      data = await upstream.json().catch(() => ({}));
      if (upstream.ok) break;
      console.error(`${cfg.providerName} ${label} error`, cfg.models[i], upstream.status, JSON.stringify(data).slice(0, 500));
      const keyProblem = upstream.status === 401 || upstream.status === 403;
      if (keyProblem || i === cfg.models.length - 1) break;
    }
    last = { upstream, data, cfg, fellBack: c > 0, failed };
    if (upstream.ok) {
      const note = c > 0 ? ' | PAKAI TOKEN CADANGAN (token sebelumnya habis/limit)' : '';
      console.info(`[AI] OK ${label} | tier=${tier} | token=${tag(cfg)}${note}`);
      return last;
    }
    if (![401, 402, 403, 429].includes(upstream.status)) {
      console.error(`[AI] ERROR ${label} | tier=${tier} | token=${tag(cfg)} | status=${upstream.status} (bukan limit, tidak pindah token)`);
      return last;
    }
    failed.push({ token: cfg.scope, provider: cfg.providerName });
    const wait = cooldownMs();
    if (wait > 0) coolingUntil.set(cfg.apiKey, Date.now() + wait);
    const why = upstream.status === 401 || upstream.status === 403 ? 'DITOLAK (token salah/dicabut)' : 'HABIS/LIMIT';
    const next = chain[c + 1];
    console.warn(`[AI] ${why} ${label} | tier=${tier} | token=${tag(cfg)} | status=${upstream.status} | ${next ? `pindah ke ${tag(next)}` : 'tidak ada token lagi'}`);
  }
  if (chain.length) console.error(`[AI] SEMUA TOKEN HABIS ${label} | tier=${tier} | dicoba=${chain.map(tag).join(', ')}`);
  return last;
}
