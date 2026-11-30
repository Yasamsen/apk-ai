// Proxy ke OpenAI untuk asisten AI melayang di dalam APK.
// API key HANYA ada di Vercel (env OPENAI_API_KEY), tidak pernah dimasukkan ke APK.

import { authorize } from './_tier.js';

const WINDOW_MS = 60_000;
const MAX_MESSAGES = 12;        // riwayat percakapan yang dikirim
const MAX_CHARS = 2000;         // panjang maksimal tiap pesan
const hits = new Map();

const SYSTEM_PROMPT =
  'Kamu adalah Yasam AI, asisten AI buatan YasamDev di dalam aplikasi Android. Jika ditanya siapa kamu, ' +
  'jawab bahwa kamu Yasam AI dari YasamDev. Jawab dalam bahasa yang dipakai pengguna ' +
  '(utamakan Bahasa Indonesia), singkat, jelas, dan akurat. Jika tidak yakin atau tidak tahu, ' +
  'katakan terus terang daripada menebak. Untuk soal hitungan atau logika, tunjukkan langkah ringkas ' +
  'lalu berikan jawaban akhir. Tulis teks biasa tanpa markdown: jangan memakai tanda bintang, pagar, ' +
  'atau backtick; untuk daftar pakai nomor atau tanda hubung sederhana.';

// Tampilan di aplikasi adalah teks biasa, jadi hapus sisa format markdown dari jawaban AI.
function stripMarkdown(t) {
  return String(t || '')
    .replace(/```[a-z]*\n?/gi, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[*-]\s+/gm, '• ')
    .replace(/(\*{1,3}|_{2,3})(\S(?:[^\n]*?\S)?)\1/g, '$2')
    .replace(/\*{2,}/g, '')
    .replace(/`/g, '')
    .trim();
}

function limited(ip, max) {
  const now = Date.now();
  if (hits.size > 2000) {
    for (const [key, list] of hits) if (!list.some(t => now - t < WINDOW_MS)) hits.delete(key);
  }
  const recent = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > max;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Gunakan metode POST.' });
  }

  const auth = authorize(req, res, 'chat');
  if (!auth) return;

  const useGemini = Boolean(process.env.GEMINI_API_KEY);
  const apiKey = useGemini ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY;
  const providerName = useGemini ? 'Gemini' : 'OpenAI';
  if (!apiKey) {
    return res.status(500).json({ error: 'Layanan AI belum dikonfigurasi di server.' });
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(`${auth.tier}:${ip}`, auth.plan.perMin)) {
    return res.status(429).json({ error: 'Terlalu banyak permintaan. Coba lagi sebentar.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const incoming = Array.isArray(body?.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  const messages = incoming
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map(m => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Pertanyaan kosong.' });
  }

  // User biasa menunggu antrean beberapa detik; VIP langsung diproses.
  const delay = auth.plan.chatDelayMs || 0;
  if (delay > 0) await new Promise(r => setTimeout(r, delay));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 28_000 - delay);
  try {
    const endpoint = useGemini
      ? 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
    // Gemini: coba beberapa model berurutan jika satu model sibuk (503) atau kena batas.
    const models = useGemini
      ? [...new Set([process.env.GEMINI_MODEL, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-flash-latest'].filter(Boolean))]
      : [process.env.OPENAI_MODEL || 'gpt-4o-mini'];
    const base = [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];

    let upstream;
    let data = {};
    for (let i = 0; i < models.length; i++) {
      const payload = useGemini
        ? { model: models[i], messages: base, max_tokens: 1500, reasoning_effort: 'low' }
        : { model: models[i], messages: base, max_completion_tokens: 800 };
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      data = await upstream.json().catch(() => ({}));
      if (upstream.ok) break;
      console.error(`${providerName} error`, models[i], upstream.status, JSON.stringify(data).slice(0, 500));
      const keyProblem = upstream.status === 401 || upstream.status === 403;
      if (keyProblem || i === models.length - 1) break;
    }
    if (!upstream.ok) {
      const msg = upstream.status === 429
        ? `Kuota/batas permintaan ${providerName} tercapai. Coba lagi nanti.`
        : 'Layanan AI sedang bermasalah. Coba lagi nanti.';
      return res.status(502).json({ error: msg });
    }
    const reply = stripMarkdown(data?.choices?.[0]?.message?.content);
    if (!reply) return res.status(502).json({ error: 'AI tidak mengirim jawaban. Coba lagi.' });
    return res.status(200).json({ reply });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.error('chat failed', err);
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'AI terlalu lama menjawab. Coba lagi.' : 'Gagal menghubungi layanan AI.' });
  } finally {
    clearTimeout(timer);
  }
}
