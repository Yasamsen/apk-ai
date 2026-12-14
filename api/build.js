import { anyAiKey } from './_tier.js';
import { buildTarget } from './_build.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Gunakan metode POST.' });
  }

  const { GH_TOKEN, GH_OWNER, GH_REPO } = process.env;
  if (!GH_TOKEN || !GH_OWNER || !GH_REPO) {
    return res.status(500).json({ error: 'Konfigurasi server belum lengkap. Periksa Environment Variables di Vercel.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const url = String(body?.url || '').trim();
  const appName = String(body?.appName || '').trim();
  const packageName = String(body?.packageName || '').trim();
  const iconUrl = String(body?.iconUrl || '').trim();
  const iconData = String(body?.iconData || '').trim();
  const aiEnabled = body?.aiEnabled === true;

  let parsed;
  try { parsed = new URL(url); } catch {
    return res.status(400).json({ error: 'Masukkan URL website yang valid.' });
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    return res.status(400).json({ error: 'Gunakan URL HTTPS yang valid tanpa username/password.' });
  }
  if (!appName || appName.length > 40 || /[<>\u0000-\u001f]/.test(appName)) {
    return res.status(400).json({ error: 'Nama aplikasi wajib diisi (maksimal 40 karakter).' });
  }
  if (packageName.length > 120 || !/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){1,6}$/.test(packageName)) {
    return res.status(400).json({ error: 'Package ID tidak valid. Contoh: com.namakamu.aplikasi' });
  }

  if (iconData && (iconData.length > 45000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(iconData))) {
    return res.status(400).json({ error: 'Data ikon tidak valid atau terlalu besar. Pilih PNG/JPG lain.' });
  }
  if (iconUrl) {
    let iconParsed;
    try { iconParsed = new URL(iconUrl); } catch { return res.status(400).json({ error: 'URL ikon tidak valid.' }); }
    if (iconParsed.protocol !== 'https:' || !iconParsed.hostname || iconParsed.username || iconParsed.password) {
      return res.status(400).json({ error: 'URL ikon harus HTTPS tanpa username/password.' });
    }
  }

  const target = buildTarget();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  let inputs;

  if (target.legacy) {
    // APK lama (build-apk.yml): AI & gerbang key ditanam di APK.
    let aiEndpoint = '';
    if (aiEnabled) {
      if (!anyAiKey()) {
        return res.status(400).json({ error: 'Asisten AI aktif, tetapi token AI (GEMINI_API_KEY / OPENAI_API_KEY, atau versi _VIP / _USER) belum diatur di Environment Variables Vercel.' });
      }
      aiEndpoint = process.env.AI_ENDPOINT || '';
      if (!aiEndpoint) {
        if (!/^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader)) {
          return res.status(500).json({ error: 'Tidak bisa menentukan alamat server AI. Atur AI_ENDPOINT di Vercel.' });
        }
        aiEndpoint = `https://${hostHeader}/api/chat`;
      }
    }
    let keyEndpoint = '';
    if (String(process.env.APP_ACCESS_KEY || '').trim() || String(process.env.APP_VIP_KEY || '').trim()) {
      keyEndpoint = process.env.KEY_ENDPOINT || '';
      if (!keyEndpoint) {
        if (!/^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader)) {
          return res.status(500).json({ error: 'Tidak bisa menentukan alamat verifikasi key. Atur KEY_ENDPOINT di Vercel.' });
        }
        keyEndpoint = `https://${hostHeader}/api/verify-key`;
      }
    }
    inputs = { website_url: url, app_name: appName, package_name: packageName, icon_url: iconData ? '' : iconUrl, icon_data: iconData, ai_endpoint: aiEndpoint, key_endpoint: keyEndpoint };
  } else {
    // APK cangkang server (build-apk-server.yml): tampilan & logika dimuat dari server ini saat aplikasi dibuka.
    let serverUrl = String(process.env.SERVER_URL || '').trim().replace(/\/+$/, '');
    if (!serverUrl) {
      if (!/^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader)) {
        return res.status(500).json({ error: 'Tidak bisa menentukan alamat server. Atur SERVER_URL di Vercel (mis. https://apk-ai-e9w41.vercel.app).' });
      }
      serverUrl = `https://${hostHeader}`;
    }
    let su;
    try { su = new URL(serverUrl); } catch { su = null; }
    if (!su || su.protocol !== 'https:' || !su.hostname || su.username || su.password) {
      return res.status(500).json({ error: 'SERVER_URL harus URL HTTPS yang valid.' });
    }
    inputs = { website_url: url, app_name: appName, package_name: packageName, server_url: `https://${su.host}`, icon_url: iconData ? '' : iconUrl, icon_data: iconData };
  }

  const api = `https://api.github.com/repos/${encodeURIComponent(GH_OWNER)}/${encodeURIComponent(GH_REPO)}/actions/workflows/${target.workflow}/dispatches`;
  const gh = await fetch(api, {
    method: 'POST',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${GH_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'web2apk-starter'
    },
    body: JSON.stringify({ ref: 'main', inputs })
  });
  if (gh.status !== 204) {
    const detail = await gh.text();
    console.error('GitHub dispatch failed', gh.status, detail.slice(0, 500));
    return res.status(502).json({ error: 'GitHub tidak menerima build. Pastikan nama branch main, workflow sudah diunggah, dan token punya izin Actions: Read and write.' });
  }

  return res.status(202).json({
    ok: true,
    actionsUrl: `https://github.com/${encodeURIComponent(GH_OWNER)}/${encodeURIComponent(GH_REPO)}/actions`,
    dispatchedAt: new Date().toISOString()
  });
}
