// Cache berdasarkan ISI SOAL, bukan seluruh teks halaman.
// Panel mengirim semua teks yang tampil (soal + opsi + jam, penghitung, nama, nomor, dst.). Kunci dari seluruh teks
// meleset begitu ada satu bagian halaman yang berbeda antar pengguna. Di sini yang dicocokkan hanya BLOK soal:
// baris pertanyaan sampai baris opsi terakhir, persis dan berurutan. Sisa halaman diabaikan.
//
// Cara kerja:
//  - Simpan : setelah AI menjawab, cari blok tiap soal di teks halaman asli (dari kalimat soal sampai opsi terakhir),
//             lalu simpan di indeks dengan kunci = baris pertama blok itu.
//  - Cari   : tiap baris halaman yang masuk dijadikan kandidat kunci (satu perintah MGET), lalu blok yang tersimpan
//             harus muncul UTUH dan berurutan di halaman. Kalau opsinya beda/urutannya diacak, tidak dianggap sama.
//  - Soal yang merujuk bacaan/gambar/tabel ("pada teks di atas", dst.) tidak diindeks: jawabannya bergantung pada
//    bagian halaman yang tidak ikut dicocokkan.
import { cacheKey, cacheGet, cacheSet, cacheMGet } from './_cache.js';

const LEAD = /^\s*(?:\(?\d{1,3}[.)]\s+|\(?[a-eA-E][.):]\s*)/;           // "5. ", "(3) ", "A.", "b)"
const REFERS = /(di atas|di bawah ini|bacaan|wacana|teks|tabel|grafik|diagram|paragraf|alinea|petunjuk|gambar|puisi|kutipan|dialog|denah|peta|ilustrasi)/i;
const MAX_ENTRIES = 8;       // entri per kunci (soal berbeda bisa diawali kalimat sama)
const MAX_BLOCK = 60;        // baris maksimal satu blok
const MAX_ANCHORS = 80;      // kandidat kunci per permintaan

export const sigOf = s => String(s || '').replace(LEAD, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// Tanda tiap baris halaman (baris kosong dan catatan [GAMBAR: ...] dibuang).
export function pageSigs(text) {
  return String(text || '').split('\n')
    .filter(l => !/^\s*\[GAMBAR:/.test(l))
    .map(sigOf)
    .filter(Boolean);
}

// Blok satu soal di dalam daftar tanda baris; null bila tidak bisa dipastikan letaknya.
function blockOf(sigs, item) {
  const qs = sigOf(item && item.q);
  if (qs.length < 8) return null;
  const pre = qs.slice(0, 30);
  const i = sigs.findIndex(s => s.includes(pre));
  if (i < 0) return null;
  let j = i;
  for (const o of Array.isArray(item.options) ? item.options : []) {
    const os = sigOf(o && o.text);
    if (!os) continue;
    let k = -1;
    for (let x = i; x < sigs.length && x <= i + 40; x++) {
      if (sigs[x] === os) { k = x; break; }
    }
    if (k < 0) for (let x = i; x < sigs.length && x <= i + 40; x++) {
      if (os.length >= 4 && sigs[x].includes(os)) { k = x; break; }
    }
    if (k < 0) return null;
    if (k > j) j = k;
  }
  const block = sigs.slice(i, j + 1);
  return block.length <= MAX_BLOCK ? block : null;
}

function hasRun(sigs, block) {
  outer: for (let s = 0; s + block.length <= sigs.length; s++) {
    for (let k = 0; k < block.length; k++) if (sigs[s + k] !== block[k]) continue outer;
    return true;
  }
  return false;
}

const anchorKey = sig => cacheKey('qidx', sig);

// Simpan jawaban ke indeks. Mengembalikan true bila tersimpan.
export async function qStore(text, items, tier) {
  if (!Array.isArray(items) || !items.length) return false;
  if (items.some(it => REFERS.test(String(it && it.q || '')))) return false;
  const sigs = pageSigs(text);
  const blocks = [];
  for (const it of items) {
    const b = blockOf(sigs, it);
    if (!b) return false;
    blocks.push(b);
  }
  const key = anchorKey(blocks[0][0]);
  const now = await cacheGet(key, { fresh: true });
  const list = Array.isArray(now) ? now : [];
  const same = JSON.stringify(blocks);
  const rest = list.filter(e => JSON.stringify(e.blocks) !== same || e.tier !== tier);
  await cacheSet(key, [{ blocks, items, tier, t: Date.now() }, ...rest].slice(0, MAX_ENTRIES));
  return true;
}

// Cari jawaban untuk halaman ini; null bila tidak ada blok yang cocok.
export async function qLookup(text) {
  const sigs = pageSigs(text);
  const anchors = [...new Set(sigs.filter(s => s.length >= 8))].slice(0, MAX_ANCHORS);
  if (!anchors.length) return null;
  const lists = await cacheMGet(anchors.map(anchorKey));
  let found = null;
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const e of list) {
      if (!e || !Array.isArray(e.blocks) || !e.blocks.every(b => hasRun(sigs, b))) continue;
      if (!found || (e.tier === 'vip' && found.tier !== 'vip')) found = e;   // jawaban VIP didahulukan
    }
  }
  return found ? found.items : null;
}
