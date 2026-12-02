// Proxy ke OpenAI untuk asisten AI melayang di dalam APK.
// API key HANYA ada di Vercel (env OPENAI_API_KEY), tidak pernah dimasukkan ke APK.

import { authorize, aiChain, callAi, aiSource } from './_tier.js';

const WINDOW_MS = 60_000;
const MAX_MESSAGES = 12;        // riwayat percakapan yang dikirim
const MAX_CHARS = 2000;         // panjang maksimal tiap pesan
const hits = new Map();

const SYSTEM_PROMPT =
  'Kamu adalah Yasam AI, asisten AI buatan YasamDev di dalam aplikasi Android. Jika ditanya siapa kamu, ' +
  'jawab bahwa kamu Yasam AI dari YasamDev. Jawab dalam bahasa yang dipakai pengguna ' +
  '(utamakan Bahasa Indonesia), singkat, jelas, dan akurat. Jika tidak yakin atau tidak tahu, ' +
  'katakan terus terang daripada menebak. Untuk soal (hitungan, logika, pilihan ganda, atau pertanyaan pelajaran) ' +
  'SELALU beri jawaban terbaikmu sebisa dan sepengetahuanmu, jangan menolak atau menulis bahwa kamu bingung atau kurang yakin; ' +
  'tunjukkan langkah ringkas lalu berikan jawaban akhir. Tulis teks biasa tanpa markdown: jangan memakai tanda bintang, pagar, ' +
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

  if (!aiChain(auth.tier).length) {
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
    const base = [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];

    const result = await callAi(auth.tier, (cfg, model) => cfg.useGemini
      ? { model, messages: base, max_tokens: 1500, reasoning_effort: 'low' }
      : { model, messages: base, max_completion_tokens: 800 }, controller.signal, 'chat');
    const { upstream, data } = result;
    if (!upstream.ok) {
      const msg = [402, 429].includes(upstream.status)
        ? 'Semua token AI sedang habis/limit. Coba lagi beberapa saat lagi.'
        : 'Layanan AI sedang bermasalah. Coba lagi nanti.';
      return res.status(502).json({ error: msg });
    }
    const reply = stripMarkdown(data?.choices?.[0]?.message?.content);
    if (!reply) return res.status(502).json({ error: 'AI tidak mengirim jawaban. Coba lagi.' });
    return res.status(200).json({ reply, src: aiSource(result) });
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    console.error('chat failed', err);
    return res.status(timedOut ? 504 : 502).json({ error: timedOut ? 'AI terlalu lama menjawab. Coba lagi.' : 'Gagal menghubungi layanan AI.' });
  } finally {
    clearTimeout(timer);
  }
}
