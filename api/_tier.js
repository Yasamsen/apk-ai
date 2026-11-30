// Tingkatan akses: VIP (penuh + cepat) dan user biasa (scan manual + tanya AI, keduanya diperlambat; tanpa OCR/auto).
// Key HANYA ada di Vercel, tidak ada di kode/APK:
//   APP_VIP_KEY    = key VIP, mis. yasamdev   (boleh beberapa, pisahkan koma)
//   APP_ACCESS_KEY = key user biasa, mis. travzz (boleh beberapa, pisahkan koma)
// Jika kedua variabel kosong, gerbang key mati dan semua orang dianggap VIP (perilaku lama).
// Berkas berawalan "_" tidak dijadikan endpoint oleh Vercel.
import { createHash, timingSafeEqual } from 'node:crypto';

const sha = v => createHash('sha256').update(String(v)).digest();
const list = name => String(process.env[name] || '').split(',').map(s => s.trim()).filter(Boolean);

// Pengaturan tiap tingkatan. Ubah di sini untuk menambah/mencabut fitur.
export const PLANS = {
  vip:  { solve: true, chat: true,  ocr: true,  delayMs: 0,    chatDelayMs: 0,    perMin: 120, reasoning: process.env.SOLVE_REASONING || 'medium' },
  user: { solve: true, chat: true,  ocr: false, delayMs: 5000, chatDelayMs: 7000, perMin: 6,   reasoning: 'low' }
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
