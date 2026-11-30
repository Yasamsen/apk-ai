// OCR di server: menerima gambar dari APK (base64), mengembalikan teks yang terbaca.
// API key HANYA ada di Vercel (GEMINI_API_KEY / OPENAI_API_KEY), tidak pernah dimasukkan ke APK.

import { authorize } from './_tier.js';

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;          // permintaan per IP per menit (best-effort, per instance)
const MAX_IMAGE_CHARS = 4_000_000;  // ~3 MB data base64 (batas body Vercel 4,5 MB)
const hits = new Map();

const PROMPT =
  'Salin SEMUA teks yang terlihat pada gambar ini persis seperti aslinya (OCR). ' +
  'Pertahankan urutan baca dan baris baru. Jangan menerjemahkan, merangkum, atau menambah komentar. ' +
  'Jika tidak ada teks sama sekali, balas persis: [TIDAK ADA TEKS]';

function limited(ip) {
  const now = Date.now();
  if (hits.size > 2000) {
    for (const [key, list] of hits) if (!list.some(t => now - t < WINDOW_MS)) hits.delete(key);
  }
  const recent = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > MAX_PER_WINDOW;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Gunakan metode POST.' });
  }

  if (!authorize(req, res, 'ocr')) return;

  const useGemini = Boolean(process.env.GEMINI_API_KEY);
  const apiKey = useGemini ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY;
  const providerName = useGemini ? 'Gemini' : 'OpenAI';
  if (!apiKey) return res.status(500).json({ error: 'Layanan AI belum dikonfigurasi di server.' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  let image = typeof body?.image === 'string' ? body.image.trim() : '';
  if (image.startsWith('data:')) image = image.slice(image.indexOf(',') + 1);
  if (!/^[A-Za-z0-9+/=\s]+$/.test(image) || image.length < 100) {
    return res.status(400).json({ error: 'Gambar tidak valid.' });
  }
  if (image.length > MAX_IMAGE_CHARS) {
    return res.status(413).json({ error: 'Gambar terlalu besar.' });
  }
  const mime = ['image/png', 'image/webp'].includes(body?.mime) ? body.mime : 'image/jpeg';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);
  try {
    const endpoint = useGemini
      ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
    const models = useGemini
      ? [...new Set([process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'].filter(Boolean))]
      : [process.env.OPENAI_MODEL || 'gpt-4o-mini'];
    const messages = [{
      role: 'user',
      content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${image.replace(/\s+/g, '')}` } }
      ]
    }];

    let upstream;
    let data = {};
    for (let i = 0; i < models.length; i++) {
      const payload = useGemini
        ? { model: models[i], messages, max_tokens: 4000, reasoning_effort: 'low' }
        : { model: models[i], messages, max_completion_tokens: 3000 };
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      data = await upstream.json().catch(() => ({}));
      if (upstream.ok) break;
      console.error(`${providerName} ocr error`, models[i], upstream.status, JSON.stringify(data).slice(0, 500));
      const keyProblem = upstream.status === 401 || upstream.status === 403;
      if (keyProblem || i === models.length - 1) break;
    }
    if (!upstream.ok) {
      const msg = upstream.status === 429
        ? `Kuota/batas permintaan ${providerName} tercapai. Coba lagi nanti.`
        : 'Layanan OCR sedang bermasalah. Coba lagi nanti.';
      return res.status(502).json({ error: msg });
    }
    let text = String(data?.choices?.[0]?.message?.content || '')
      .replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim();
    if (!text || text === '[TIDAK ADA TEKS]') return res.status(200).json({ text: '' });
    return res.status(200).json({ text });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.error('ocr failed', err);
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'OCR terlalu lama. Coba lagi.' : 'Gagal menghubungi layanan AI.' });
  } finally {
    clearTimeout(timer);
  }
}
