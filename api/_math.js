// Pembantu soal hitungan untuk /api/solve. Berkas berawalan "_" tidak dijadikan endpoint oleh Vercel.
//
// AI menjawab soal angka dan juga menuliskan ekspresi hitungannya (field "calc"). Server menghitung ulang
// ekspresi itu sendiri (pemeriksa aritmetika kecil, TANPA eval) lalu mencocokkan hasilnya dengan opsi:
//   - cocok dengan opsi yang dipilih AI  -> kepercayaan naik
//   - cocok dengan opsi LAIN (tepat satu) -> jawaban dikoreksi ke opsi itu
//   - tidak cocok dengan opsi mana pun    -> kepercayaan diturunkan supaya pengguna memeriksa ulang

const MAX_LEN = 200;

function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) return null;
      out.push({ n: parseFloat(m[1]) });
      i += m[1].length;
    } else if (s.startsWith('sqrt', i)) {
      out.push({ f: 'sqrt' });
      i += 4;
    } else if ('+-*/^()'.includes(c)) {
      out.push({ o: c });
      i++;
    } else {
      return null;
    }
  }
  return out;
}

// Menghitung ekspresi aritmetika murni: angka, + - * / ^ ( ) dan sqrt(...). NaN bila tidak valid.
export function safeEval(src) {
  let s = String(src ?? '').trim();
  if (!s || s.length > MAX_LEN) return NaN;
  s = s.replace(/[×·⋅]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/\*\*/g, '^').replace(/\s+/g, '');
  const tokens = tokenize(s);
  if (!tokens || !tokens.length) return NaN;
  let p = 0;
  let depth = 0;
  const isOp = o => tokens[p] && tokens[p].o === o;
  const fail = () => { throw new Error('bad'); };

  function expr() {
    let v = term();
    while (isOp('+') || isOp('-')) {
      const o = tokens[p++].o;
      const r = term();
      v = o === '+' ? v + r : v - r;
    }
    return v;
  }
  function term() {
    let v = unary();
    while (isOp('*') || isOp('/')) {
      const o = tokens[p++].o;
      const r = unary();
      v = o === '*' ? v * r : v / r;
    }
    return v;
  }
  function unary() {
    if (isOp('-')) { p++; return -unary(); }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power() {
    const b = primary();
    if (isOp('^')) {
      p++;
      const e = unary();
      if (!Number.isFinite(e) || Math.abs(e) > 1000) fail();
      return Math.pow(b, e);
    }
    return b;
  }
  function primary() {
    const t = tokens[p++];
    if (!t) fail();
    if ('n' in t) return t.n;
    if (t.f === 'sqrt') {
      if (!isOp('(')) fail();
      p++;
      if (++depth > 50) fail();
      const v = expr();
      if (!isOp(')')) fail();
      p++; depth--;
      return Math.sqrt(v);
    }
    if (t.o === '(') {
      if (++depth > 50) fail();
      const v = expr();
      if (!isOp(')')) fail();
      p++; depth--;
      return v;
    }
    return fail();
  }

  try {
    const v = expr();
    if (p !== tokens.length || !Number.isFinite(v)) return NaN;
    return v;
  } catch {
    return NaN;
  }
}

// Mengubah "1.250", "3,5", "1.250,75", "1,250,000" menjadi angka. Bentuk yang ambigu
// ("1.250" bisa 1250 atau 1,25) menghasilkan dua kemungkinan; format Indonesia didahulukan.
function parseLocale(str) {
  const s = String(str).replace(/\s+/g, '');
  const dec = x => { const i = x.indexOf('.'); return i < 0 ? 0 : x.length - i - 1; };
  const out = [];
  const add = x => { const v = parseFloat(x); if (Number.isFinite(v)) out.push({ v, dec: dec(x) }); };
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    const decSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const thou = decSep === '.' ? ',' : '.';
    add(s.split(thou).join('').replace(decSep, '.'));
  } else if (hasComma) {
    if ((s.match(/,/g) || []).length > 1) add(s.replace(/,/g, ''));
    else {
      add(s.replace(',', '.'));                          // 3,5 -> 3.5 (koma desimal Indonesia)
      if (/^\d{1,3},\d{3}$/.test(s)) add(s.replace(',', '')); // 1,250 bisa juga 1250
    }
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      add(s.replace(/\./g, ''));                         // 1.250 -> 1250 (titik ribuan Indonesia)
      if ((s.match(/\./g) || []).length === 1) add(s);   // atau 1.25 desimal
    } else add(s);
  } else {
    add(s);
  }
  return out;
}

// Nilai angka yang mungkin dari teks sebuah opsi/jawaban: "84", "1.250", "3,5 cm", "25%", "3/4", "\(\frac{3}{4}\)".
export function optionValues(text) {
  let s = String(text ?? '').trim().replace(/[−–]/g, '-').replace(/ /g, ' ');
  s = s.replace(/^\\\(/, '').replace(/\\\)$/, '').trim();
  const out = [];
  const fr = /^(-?)\s*(?:\\d?frac\{([\d.,]+)\}\{([\d.,]+)\}|(\d[\d.,]*)\s*\/\s*(\d[\d.,]*))/.exec(s);
  if (fr) {
    const sign = fr[1] ? -1 : 1;
    const a = parseLocale(fr[2] ?? fr[4]);
    const b = parseLocale(fr[3] ?? fr[5]);
    if (a.length && b.length && b[0].v !== 0) out.push({ v: sign * a[0].v / b[0].v, dec: null });
    return out;
  }
  const m = /^([-+]?)\s*(\d[\d.,]*)\s*(%?)/.exec(s);
  if (!m) return out;
  const sign = m[1] === '-' ? -1 : 1;
  for (const c of parseLocale(m[2].replace(/[.,]+$/, ''))) {
    out.push({ v: sign * c.v, dec: c.dec });
    if (m[3]) out.push({ v: sign * c.v / 100, dec: null });
  }
  return out;
}

function same(v, c) {
  const eps = 1e-9 * Math.max(1, Math.abs(c.v));
  if (Math.abs(v - c.v) <= eps) return true;
  // Pembulatan: hasil 3,14159 dianggap cocok dengan opsi "3,14" (hanya bila hasilnya bukan bilangan bulat).
  if (c.dec !== null && Math.abs(v - Math.round(v)) > 1e-9) {
    return Math.abs(v - c.v) <= 0.5 * Math.pow(10, -c.dec) + 1e-12;
  }
  return false;
}

const matches = (v, text) => optionValues(text).some(c => same(v, c));

export function fmt(v) {
  return String(Math.round(v * 1e8) / 1e8).replace('.', ',');
}

// Apakah halaman tampak berisi soal hitungan/angka (menentukan prompt dan anggaran berpikir).
export function isMathy(text) {
  return /\\\(|\d\s*[+\-−×÷*\/^=]\s*[\d(]|[\d)]\s*%|√|\^|hitung|tentukan|nilai|persamaan|luas|keliling|volume|jumlah|selisih|hasil|akar|pangkat|pecahan|persen|rata-rata|kecepatan|jarak|harga|rp\s?\d/i.test(String(text || ''));
}

const addNote = (it, s) => { it.note = (it.note ? it.note + ' ' : '') + s; };

// Cocokkan hasil hitung ulang server dengan jawaban AI. Mengubah dan mengembalikan item.
export function verifyItem(item) {
  const calc = String(item.calc || '').trim();
  if (!calc) return item;
  const v = safeEval(calc);
  if (!Number.isFinite(v)) return item;
  const conf = Number(item.confidence) || 0;

  if (item.type === 'mcq' && item.options.length) {
    const ans = String(item.answer || '').trim().toLowerCase();
    const chosen = item.options.find(o => o.key.toLowerCase() === ans) ||
                   item.options.find(o => o.text.trim().toLowerCase() === ans);
    const hits = item.options.filter(o => matches(v, o.text));
    if (hits.length === 1) {
      if (chosen === hits[0]) {
        item.confidence = Math.max(conf, 0.9);
        addNote(item, '✓ Cocok dengan hitung ulang (' + fmt(v) + ').');
      } else {
        item.answer = hits[0].key;
        item.confidence = Math.max(Math.min(conf, 0.8), 0.7);
        item.note = ''; // catatan lama AI membenarkan jawaban yang salah
        addNote(item, 'Dikoreksi: hitung ulang = ' + fmt(v) + ', cocok dengan opsi ' + hits[0].key + '.');
      }
    } else if (hits.length === 0) {
      item.confidence = Math.min(conf, 0.4);
      addNote(item, '⚠ Hasil hitung ulang (' + fmt(v) + ') tidak cocok dengan opsi mana pun, periksa lagi.');
    }
    return item;
  }

  if (item.type === 'short' && optionValues(item.answer).length) {
    if (matches(v, item.answer)) {
      item.confidence = Math.max(conf, 0.85);
      addNote(item, '✓ Cocok dengan hitung ulang.');
    } else {
      item.confidence = Math.min(conf, 0.4);
      addNote(item, '⚠ Hitung ulang menghasilkan ' + fmt(v) + ', berbeda dari jawaban. Periksa lagi.');
    }
  }
  return item;
}
