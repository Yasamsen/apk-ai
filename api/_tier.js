// Tingkatan akses: VIP (penuh + cepat) dan user biasa (scan manual + tanya AI, keduanya diperlambat; tanpa OCR/auto).
// Key HANYA ada di Vercel, tidak ada di kode/APK:
//   APP_VIP_KEY    = key VIP, mis. yasamdev   (boleh beberapa, pisahkan koma)
//   APP_ACCESS_KEY = key user biasa, mis. travzz (boleh beberapa, pisahkan koma)
// Jika kedua variabel kosong, gerbang key mati dan semua orang dianggap VIP (perilaku lama).
// Berkas berawalan "_" tidak dijadikan endpoint oleh Vercel.
import { createHash, timingSafeEqual } from 'node:crypto';

const sha = v => createHash('sha256').update(String(v)).digest();
const list = name => String(process.env[name] || '').split(',').map(s => s.trim()).filter(Boolean);

// Lama tunggu user biasa (detik), bisa diatur dari Vercel tanpa ubah kode:
//   USER_SCAN_DELAY_SEC (Scan soal, bawaan 5) dan USER_CHAT_DELAY_SEC (tanya AI, bawaan 5). Batas 0-20.
const sec = (name, def) => {
  const raw = process.env[name];
  const n = raw === undefined || String(raw).trim() === '' ? def : Number(raw);
  return Math.round(Math.min(20, Math.max(0, Number.isFinite(n) ? n : def)) * 1000);
};

// Pengaturan tiap tingkatan. Ubah di sini untuk menambah/mencabut fitur.
export const PLANS = {
  vip:  { solve: true, chat: true,  ocr: true,  delayMs: 0,    chatDelayMs: 0,    perMin: 120, reasoning: process.env.SOLVE_REASONING || 'medium' },
  user: { solve: true, chat: true,  ocr: false, delayMs: sec('USER_SCAN_DELAY_SEC', 5), chatDelayMs: sec('USER_CHAT_DELAY_SEC', 5), perMin: 6,   reasoning: 'low' }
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

// Token & model AI dipisah per tingkatan. Variabel di Vercel (semua opsional, yang tidak diisi memakai cadangan):
//   VIP : GEMINI_API_KEY_VIP, OPENAI_API_KEY_VIP, GEMINI_MODEL_VIP, OPENAI_MODEL_VIP
//   USER: GEMINI_API_KEY_USER, OPENAI_API_KEY_USER, GEMINI_MODEL_USER, OPENAI_MODEL_USER
//   Cadangan (dipakai kedua tingkatan bila versi khususnya kosong): GEMINI_API_KEY, OPENAI_API_KEY, GEMINI_MODEL, OPENAI_MODEL
// Token khusus tingkatan menang atas token umum; bila tingkatan punya token Gemini dan GPT sekaligus, Gemini dipakai.
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const env = n => String(process.env[n] || '').trim();

export function aiConfig(tier) {
  const T = tier === 'vip' ? 'VIP' : 'USER';
  let useGemini, apiKey;
  if (env(`GEMINI_API_KEY_${T}`)) { useGemini = true; apiKey = env(`GEMINI_API_KEY_${T}`); }
  else if (env(`OPENAI_API_KEY_${T}`)) { useGemini = false; apiKey = env(`OPENAI_API_KEY_${T}`); }
  else if (env('GEMINI_API_KEY')) { useGemini = true; apiKey = env('GEMINI_API_KEY'); }
  else { useGemini = false; apiKey = env('OPENAI_API_KEY'); }
  const models = useGemini
    ? [...new Set([env(`GEMINI_MODEL_${T}`) || env('GEMINI_MODEL'), 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'].filter(Boolean))]
    : [env(`OPENAI_MODEL_${T}`) || env('OPENAI_MODEL') || 'gpt-4o-mini'];
  return { useGemini, apiKey, providerName: useGemini ? 'Gemini' : 'OpenAI', endpoint: useGemini ? GEMINI_URL : OPENAI_URL, models };
}

// Ada token AI apa pun (dipakai builder untuk memeriksa konfigurasi).
export function anyAiKey() {
  return ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY_VIP', 'OPENAI_API_KEY_VIP', 'GEMINI_API_KEY_USER', 'OPENAI_API_KEY_USER'].some(env);
}

// Urutan token yang dicoba. VIP: token VIP dulu; bila habis/limit, otomatis pindah ke token user biasa.
// User biasa: hanya token user biasa (tidak pernah memakai token VIP).
export function aiChain(tier) {
  const out = [];
  const add = cfg => {
    if (cfg.apiKey && !out.some(o => o.apiKey === cfg.apiKey && o.useGemini === cfg.useGemini)) out.push(cfg);
  };
  if (tier === 'vip') add(aiConfig('vip'));
  add(aiConfig('user'));
  return out;
}

// Memanggil AI dengan rantai token di atas. makePayload(cfg, model) membuat isi permintaan.
// Pindah ke token berikutnya hanya bila token sekarang kena limit/kuota (429, 402) atau ditolak (401, 403).
export async function callAi(tier, makePayload, signal, label) {
  const chain = aiChain(tier);
  let last = null;
  for (let c = 0; c < chain.length; c++) {
    const cfg = chain[c];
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
    last = { upstream, data, cfg, fellBack: c > 0 };
    if (upstream.ok) return last;
    if (![401, 402, 403, 429].includes(upstream.status)) return last;
    if (c < chain.length - 1) console.warn(`${label}: token ${tier === 'vip' && c === 0 ? 'VIP' : 'ini'} limit/ditolak (${upstream.status}), pindah ke token berikutnya`);
  }
  return last;
}
