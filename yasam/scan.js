(function () {
  if (window.__w2aScanLoaded) return;
  window.__w2aScanLoaded = true;

  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function stripKey(s) { return norm(s).replace(/^\(?[a-e][\.\)\:]\s*/, ''); }

  // ===== Rumus matematika =====
  // Situs kuis sering menampilkan rumus lewat KaTeX / MathJax / MathML. Teks mentahnya rusak
  // (mis. pangkat "x2" ganda, pecahan "12"), jadi rumus diganti ke bentuk LaTeX \( ... \) yang bisa dibaca AI.
  var MATH_ALL = '.katex,mjx-container,.MathJax,math,.MathJax_Preview';

  function mmlText(n) {
    if (n.nodeType === 3) return n.nodeValue;
    if (n.nodeType !== 1) return '';
    var tag = String(n.localName || n.tagName || '').toLowerCase();
    var kids = [].slice.call(n.childNodes).filter(function (c) { return c.nodeType === 1 || (c.nodeType === 3 && /\S/.test(c.nodeValue)); });
    function k(i) { return kids[i] ? mmlText(kids[i]) : ''; }
    function wrap(s) { s = s.trim(); return s.length > 1 ? '(' + s + ')' : s; }
    function all() { return kids.map(mmlText).join(''); }
    switch (tag) {
      case 'annotation': case 'annotation-xml': return '';
      case 'semantics': return k(0);
      case 'mfrac': return '(' + k(0) + ')/(' + k(1) + ')';
      case 'msup': return k(0) + '^' + wrap(k(1));
      case 'msub': return k(0) + '_' + wrap(k(1));
      case 'msubsup': return k(0) + '_' + wrap(k(1)) + '^' + wrap(k(2));
      case 'msqrt': return '\u221a(' + all() + ')';
      case 'mroot': return 'root(' + k(0) + ', ' + k(1) + ')';
      case 'mtd': return all() + ' ';
      case 'mtr': return kids.map(mmlText).join(', ') + '; ';
      case 'mi': case 'mn': case 'mo': case 'mtext': return (n.textContent || '').trim();
      default: return all();
    }
  }

  // LaTeX / teks linear untuk satu penampung rumus; '' bila tidak bisa dibaca.
  function texOf(el) {
    try {
      var a = el.querySelector && el.querySelector('annotation[encoding="application/x-tex"]');
      if (a && a.textContent.trim()) return '\\(' + a.textContent.trim() + '\\)';
      var isMath = String(el.localName || '').toLowerCase() === 'math';
      var m = isMath ? el : (el.querySelector && el.querySelector('math'));
      if (m) {
        var s = mmlText(m).replace(/\s+/g, ' ').trim();
        if (s) return '\\(' + s + '\\)';
      }
      if (el.classList && el.classList.contains('MathJax')) {
        var sib = el.nextElementSibling;
        if (sib && sib.tagName === 'SCRIPT' && /^math\/tex/.test(sib.type || '')) {
          var s2 = (sib.textContent || '').trim();
          if (s2) return '\\(' + s2 + '\\)';
        }
      }
    } catch (e) {}
    return '';
  }

  // Penampung rumus terluar yang memuat el (atau el sendiri); null bila bukan rumus.
  function mathNodeOf(el) {
    var m = null;
    for (var p = el; p && p !== document.documentElement; p = p.parentElement) {
      if (p.matches && p.matches(MATH_ALL)) m = p;
    }
    return m;
  }

  // {node, tex} bila el bagian dari rumus yang bisa diganti; tex '' berarti sisa pratinjau MathJax (dibuang).
  function mathInfo(el) {
    var m = mathNodeOf(el);
    if (!m) return null;
    var tex = texOf(m);
    if (!tex && !(m.classList && m.classList.contains('MathJax_Preview'))) return null;
    return { node: m, tex: tex };
  }

  // Teks sebuah elemen dengan rumus dan pangkat/indeks ditulis linear (tanpa mengubah halaman).
  function withMath(el) {
    var out = '';
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) { out += c.nodeValue; continue; }
        if (c.nodeType !== 1) continue;
        var tg = c.tagName;
        if (tg === 'SCRIPT' || tg === 'STYLE') continue;
        if (c.matches && c.matches(MATH_ALL)) { var mi = mathInfo(c); if (mi) { out += mi.tex; continue; } }
        if (tg === 'SUP' || tg === 'SUB') {
          var s = withMath(c).trim();
          out += (tg === 'SUP' ? '^' : '_') + (s.length > 1 ? '(' + s + ')' : s);
          continue;
        }
        walk(c);
      }
    })(el);
    return out;
  }

  // Ganti rumus & pangkat pada teks innerText halaman (urutannya sama dengan urutan elemen di dokumen).
  function mathPatch(t) {
    try {
      var els = document.body.querySelectorAll(MATH_ALL + ',sup,sub');
      var cur = 0;
      for (var i = 0; i < els.length && i < 400; i++) {
        var el = els[i];
        var tg = el.tagName;
        var isSS = tg === 'SUP' || tg === 'SUB';
        var top = mathNodeOf(el);
        if (top && top !== el) continue;       // bagian dalam rumus yang sudah ditangani
        if (isSS) {
          var s = (el.innerText || '').replace(/\u00a0/g, ' ').trim();
          if (!s) continue;
          var pn = el.previousSibling, tail = '';
          while (pn && !tail) { tail = (pn.textContent || '').replace(/\s+$/, '').slice(-6); pn = pn.previousSibling; }
          if (!tail) continue;
          var rep = tail + (tg === 'SUP' ? '^' : '_') + (s.length > 1 ? '(' + s + ')' : s);
          var ix = t.indexOf(tail + s, cur);
          if (ix >= 0) { t = t.slice(0, ix) + rep + t.slice(ix + tail.length + s.length); cur = ix + rep.length; }
          continue;
        }
        var mi = mathInfo(el);
        if (!mi) continue;
        var rendered = (el.innerText || '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
        if (!rendered) continue;
        var j = t.indexOf(rendered, cur);
        if (j >= 0) { t = t.slice(0, j) + mi.tex + t.slice(j + rendered.length); cur = j + mi.tex.length; }
      }
    } catch (e) {}
    return t;
  }

  // ===== Gambar: soal bergambar & opsi berupa gambar =====
  // Mendeteksi elemen bergambar (<img>, <svg>, <canvas>, background-image), mengelompokkan opsi yang berupa gambar
  // (2-8 kotak berukuran mirip yang bisa diketuk), memberi tanda data-w2a-opt="A".."H" sesuai urutan baca
  // (kiri ke kanan, atas ke bawah), dan bisa menempelkan lencana huruf di layar sebelum layar dipotret.
  function hashStr(s) {
    var h = 5381;
    s = String(s || '');
    for (var j = 0; j < s.length && j < 3000; j++) h = ((h << 5) + h + s.charCodeAt(j)) | 0;
    return (h >>> 0).toString(36);
  }

  var BG_SEL = '[style*="background"],[class*="img"],[class*="image"],[class*="pic"],[class*="foto"],[class*="gambar"],[class*="opt"],[class*="choice"],[class*="answer"],[class*="jawab"],[class*="pilihan"],[class*="card"],[class*="item"]';
  var gfxCache = null, gfxAt = 0, badgeTimer = null, badgeAt = 0;

  // Elemen bergambar yang tampil. Hasil disimpan 250 ms agar scan beruntun tetap ringan.
  function visuals() {
    var now = Date.now();
    if (gfxCache && now - gfxAt < 250) return gfxCache;
    var out = [];
    var vw = window.innerWidth || 0, vh = window.innerHeight || 0;
    function visible(el) {
      try {
        var r = el.getBoundingClientRect();
        if (r.width < 40 || r.height < 40) return null;
        if (vw && (r.right <= 0 || r.left >= vw)) return null;
        var cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return null;
        return { r: r, cs: cs };
      } catch (e) { return null; }
    }
    try {
      var list = document.querySelectorAll('img,svg,canvas');
      for (var i = 0; i < list.length && i < 400; i++) {
        var el = list[i], tag = el.tagName.toLowerCase();
        if (tag === 'svg') {
          if (el.parentNode && el.parentNode.closest && el.parentNode.closest('svg')) continue;   // svg bersarang
          if (el.closest && el.closest('header,nav,footer')) continue;                              // ikon / logo
        }
        var v = visible(el);
        if (v) out.push({ el: el, r: v.r, kind: tag, bg: '' });
      }
      var bgs = document.querySelectorAll(BG_SEL);
      for (var j = 0; j < bgs.length && j < 300; j++) {
        var b = bgs[j];
        var br = b.getBoundingClientRect();
        if (br.width < 40 || br.height < 40) continue;
        if (br.width >= vw * 0.98 && br.height >= vh * 0.5) continue;   // latar halaman
        var bv = visible(b);
        if (!bv) continue;
        var bi = bv.cs.backgroundImage;
        if (!bi || bi.indexOf('url(') === -1) continue;
        if (b.querySelector('img,svg,canvas')) continue;
        out.push({ el: b, r: bv.r, kind: 'bg', bg: bi });
      }
    } catch (e) {}
    gfxCache = out; gfxAt = now;
    return out;
  }

  // Tanda pengenal sebuah gambar: berubah saat soal bergambar berganti, sehingga mode otomatis tahu halamannya sudah baru.
  function refOf(v) {
    try {
      var el = v.el;
      if (v.kind === 'img') return hashStr(el.currentSrc || el.src || '');
      if (v.kind === 'svg') return el.childNodes.length > 200 ? hashStr(el.childNodes.length + (el.getAttribute('viewBox') || '')) : hashStr(el.outerHTML.slice(0, 3000));
      if (v.kind === 'canvas') {
        if (el.width * el.height > 1500000) return hashStr(el.width + 'x' + el.height);
        return hashStr(el.toDataURL('image/jpeg', 0.1).slice(-1500));
      }
      return hashStr(v.bg);
    } catch (e) { return ''; }
  }

  // Apakah kotak u (berisi gambar vEl) tampak seperti pilihan yang bisa diketuk?
  function clickish(u, vEl) {
    try {
      var els = [u, vEl];
      for (var i = 0; i < els.length; i++) {
        var e = els[i];
        if (!e || !e.tagName) continue;
        if (/^(LABEL|BUTTON|A|LI)$/.test(e.tagName)) return true;
        var role = e.getAttribute && e.getAttribute('role');
        if (role && /^(radio|option|button|checkbox)$/.test(role)) return true;
        if (e.hasAttribute && (e.hasAttribute('onclick') || e.hasAttribute('tabindex'))) return true;
        if (window.getComputedStyle(e).cursor === 'pointer') return true;
      }
      if (u.querySelector && u.querySelector('input[type=radio],input[type=checkbox],[role=radio],[role=option],[onclick],[tabindex]')) return true;
      if (/(option|opsi|choice|answer|jawab|pilihan|select)/i.test(String(u.className || '') + ' ' + String(u.id || ''))) return true;
    } catch (e) {}
    return false;
  }

  // Opsi berupa gambar, urut baca (kiri ke kanan, atas ke bawah). [] bila tidak ada kelompok 2-8 opsi.
  function imageOptions() {
    try {
      var vs = visuals();
      if (vs.length < 2) return [];
      var vw = window.innerWidth || 1, vh = window.innerHeight || 1;
      var units = [], seen = [];
      for (var i = 0; i < vs.length; i++) {
        var v = vs[i], u = v.el;
        // Naik ke kotak terluar yang masih hanya memuat satu gambar ini.
        while (u.parentElement && u.parentElement !== document.body && u.parentElement !== document.documentElement) {
          var p = u.parentElement, c = 0;
          for (var k = 0; k < vs.length; k++) if (p.contains(vs[k].el)) c++;
          if (c !== 1) break;
          u = p;
        }
        if (seen.indexOf(u) !== -1) continue;
        seen.push(u);
        var r = u.getBoundingClientRect();
        if (r.width < 40 || r.height < 40) continue;
        if (r.width > vw * 0.7 && r.height > vh * 0.45) continue;   // gambar soal besar, bukan opsi
        if (!clickish(u, v.el)) continue;
        units.push({ el: u, r: r });
      }
      // Kelompok terbesar yang ukurannya mirip.
      var best = [];
      units.forEach(function (pv) {
        var cl = units.filter(function (x) {
          var rw = x.r.width / pv.r.width, rh = x.r.height / pv.r.height;
          return rw > 0.6 && rw < 1.67 && rh > 0.6 && rh < 1.67;
        });
        if (cl.length > best.length) best = cl;
      });
      if (best.length < 2 || best.length > 8) return [];
      // Urutan baca: baris dari atas ke bawah, di tiap baris dari kiri ke kanan.
      best.sort(function (a, b) { return a.r.top - b.r.top; });
      var rows = [];
      best.forEach(function (x) {
        for (var q = rows.length - 1; q >= 0; q--) {
          if (Math.abs(x.r.top - rows[q].top) < Math.min(x.r.height, rows[q].h) * 0.5) { rows[q].list.push(x); return; }
        }
        rows.push({ top: x.r.top, h: x.r.height, list: [x] });
      });
      var ordered = [];
      rows.forEach(function (row) {
        row.list.sort(function (a, b) { return a.r.left - b.r.left; });
        ordered = ordered.concat(row.list);
      });
      return ordered.map(function (x) { return x.el; });
    } catch (e) { return []; }
  }

  function tagOptions(units) {
    try {
      var old = document.querySelectorAll('[data-w2a-opt]');
      for (var i = 0; i < old.length; i++) old[i].removeAttribute('data-w2a-opt');
      for (var j = 0; j < units.length; j++) units[j].setAttribute('data-w2a-opt', 'ABCDEFGH'.charAt(j));
    } catch (e) {}
  }

  function clearBadges() {
    clearTimeout(badgeTimer);
    badgeAt = 0;
    try {
      var b = document.querySelectorAll('[data-w2a-badge]');
      for (var i = 0; i < b.length; i++) b[i].remove();
    } catch (e) {}
  }

  // Gulir agar opsi (dan gambar soal di atasnya) tampak di layar, lalu tempel lencana huruf A, B, C... di tiap opsi gambar.
  // Dipanggil lewat __w2aPick('[W2A:BADGE]') sebelum layar dipotret; dihapus lewat '[W2A:CLEAR]' (atau otomatis setelah 9 dtk).
  function showBadges() {
    clearBadges();
    var units = imageOptions();
    if (units.length < 2) return 'none';
    tagOptions(units);
    var vh = window.innerHeight || 0, vw = window.innerWidth || 0;
    try {
      var top = 1e9, bottom = -1e9, first = units[0];
      units.forEach(function (u) {
        var r = u.getBoundingClientRect();
        if (r.top < top) top = r.top;
        if (r.bottom > bottom) bottom = r.bottom;
      });
      var groupTop = top;
      visuals().forEach(function (v) {
        if (v.r.width < 120 || v.r.height < 80) return;
        for (var i = 0; i < units.length; i++) if (units[i].contains(v.el)) return;
        if (v.r.bottom <= groupTop + 10 && groupTop - v.r.bottom < 700 && v.r.top < top) { top = v.r.top; first = v.el; }
      });
      if (top < 0 || bottom > vh) {
        var tgt = (bottom - top) <= vh * 0.95 ? first : units[0];
        try { tgt.scrollIntoView({ block: 'start', behavior: 'instant' }); } catch (e) { try { tgt.scrollIntoView(true); } catch (e2) {} }
        try { window.scrollBy(0, -Math.round(vh * 0.04)); } catch (e) {}
        gfxCache = null;
      }
    } catch (e) {}
    var made = 0, host = document.body || document.documentElement;
    units.forEach(function (u, i) {
      var r = u.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return;
      var b = document.createElement('div');
      b.setAttribute('data-w2a-badge', '1');
      b.textContent = 'ABCDEFGH'.charAt(i);
      var x = Math.max(2, Math.min(vw - 34, r.left + 4)), y = Math.max(2, Math.min(vh - 34, r.top + 4));
      b.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;box-sizing:border-box;left:' + x + 'px;top:' + y + 'px;width:30px;height:30px;' +
        'border-radius:50%;background:#ff5a00;color:#fff;border:2px solid #fff;box-shadow:0 0 0 2px #ff5a00,0 2px 6px rgba(0,0,0,.5);' +
        'font:700 17px/26px Arial,sans-serif;text-align:center;';
      host.appendChild(b);
      made++;
    });
    badgeAt = Date.now();
    badgeTimer = setTimeout(clearBadges, 9000);
    return 'ok:' + made;
  }

  // Gambar besar yang tampil tidak bisa dibaca sebagai teks; beri tahu AI supaya tidak menebak.
  // Mencakup <img>, <svg>, <canvas>, dan background-image.
  function imgNote() {
    try {
      var vs = visuals(), n = 0, alts = [], refs = [];
      for (var i = 0; i < vs.length; i++) {
        var v = vs[i];
        if (v.r.width < 90 || v.r.height < 40) continue;
        n++;
        if (v.kind === 'img') {
          var a = (v.el.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
          if (a && alts.length < 3) alts.push(a.slice(0, 80));
        }
        // Tanda pengenal gambar: berubah saat soal bergambar berganti, sehingga mode otomatis tahu halamannya sudah baru.
        if (refs.length < 4) refs.push(refOf(v));
      }
      return n ? '[GAMBAR: ' + n + ' gambar tampil di halaman, isinya tidak terbaca' + (alts.length ? '; alt: ' + alts.join(' | ') : '') + '; ref: ' + refs.join(',') + ']' : '';
    } catch (e) { return ''; }
  }
  // ===== Akhir gambar =====
  // ===== Akhir rumus matematika =====

  function pageText() {
    var t = (document.body && document.body.innerText) || '';
    t = t.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    t = mathPatch(t);
    return t.length > 7000 ? t.slice(0, 7000) : t;
  }

  // Heuristik lokal: hanya halaman yang tampak seperti soal yang dikirim ke AI.
  function looksLikeQuiz(t) {
    if (t.length < 25) return false;
    var optLines = (t.match(/(^|\n)\s*\(?[A-Ea-e][\.\)\:]\s*\S/g) || []).length;
    if (optLines >= 2) return true;
    // Kata penanda soal, termasuk soal bacaan ("Petunjuk A ... alinea terakhir ... sebanyak ...").
    var hasQ = /\?|soal|pertanyaan|question|pilih|pernyataan|statement|petunjuk|bacaan|alinea|paragraf|teks di atas|manakah|berapa|sebanyak|yang benar|yang tepat|\.\.\.|\u2026|hitung|tentukan|selesaikan|carilah|nilai dari|hasil dari|sederhanakan|faktorkan|diketahui|persamaan|calculate|solve|simplify|evaluate/i.test(t);
    // Soal isian hitungan: ada kolom isian dan ekspresi angka ("12 x 5 = ...", "x + 3 = 10").
    if (hasQ && (/\\\(/.test(t) || /(\d|\))\s*[+\u2212\u00d7\u00f7*\/^=]\s*(\d|\(|[a-z]\b)/i.test(t))) {
      var inputs = document.querySelectorAll('input[type=text],input[type=number],input:not([type]),textarea,[contenteditable=true]');
      for (var q = 0; q < inputs.length; q++) {
        var ir = inputs[q].getBoundingClientRect();
        if (ir.width > 0 && ir.height > 0) return true;
      }
    }
    var controls = document.querySelectorAll('input[type=radio],input[type=checkbox],[role=radio],[role=option]').length;
    if (controls >= 2 && hasQ) return true;
    // Opsi dari elemen biasa (tanpa radio / tanpa huruf A. B.): hitung elemen bergaya opsi yang terlihat.
    if (hasQ) {
      var cands = document.querySelectorAll('label,li,[class*=option],[class*=opsi],[class*=choice],[class*=answer],[class*=jawab],[class*=pilihan]');
      var seen = 0;
      for (var k = 0; k < cands.length && seen < 3; k++) {
        var c = cands[k], tx = (c.textContent || '').replace(/\s+/g, ' ').trim();
        if (!tx || tx.length > 250) continue;
        var r = c.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) seen++;
      }
      if (seen >= 3) return true;
    }
    var tf = (/\bbenar\b/i.test(t) && /\bsalah\b/i.test(t)) || (/\btrue\b/i.test(t) && /\bfalse\b/i.test(t));
    return tf && hasQ;
  }

  // Teks yang benar-benar tampil (bukan soal lain yang disembunyikan carousel/slide di luar layar,
  // opacity 0, display:none, atau aria-hidden). Arah vertikal tidak dibatasi agar soal yang
  // tersusun ke bawah tetap terbaca semua.
  function visibleText() {
    try {
      var cache = new Map();
      var vw = window.innerWidth || document.documentElement.clientWidth || 0;
      function shown(e) {
        if (!e || e === document.documentElement) return true;
        if (cache.has(e)) return cache.get(e);
        var ok = true;
        try {
          var cs = window.getComputedStyle(e);
          if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0 ||
              e.getAttribute('aria-hidden') === 'true') ok = false;
        } catch (er) {}
        if (ok) ok = shown(e.parentElement);
        cache.set(e, ok);
        return ok;
      }
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
      var out = '', prevTop = null, prevEl = null, n, count = 0, rg = document.createRange();
      var doneMath = new Set();
      while ((n = walker.nextNode()) && out.length < 7000 && count++ < 6000) {
        var v = n.nodeValue;
        if (!v || !/\S/.test(v)) continue;
        var el = n.parentElement;
        var tag = el && el.tagName;
        if (!el || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
        if (el.closest && el.closest('[data-w2a-badge]')) continue;   // lencana huruf buatan kita bukan isi soal
        // Rumus: ganti seluruh penampungnya dengan LaTeX satu kali, lewati teks mentah di dalamnya.
        var mi = mathInfo(el);
        if (mi) {
          if (!mi.tex || doneMath.has(mi.node) || !shown(mi.node)) continue;
          doneMath.add(mi.node);
          var mr = mi.node.getBoundingClientRect();
          if (mr.width === 0 && mr.height === 0) continue;
          if (vw && (mr.right <= 0 || mr.left >= vw)) continue;
          if (out) out += (prevEl !== mi.node && prevTop !== null && Math.abs(mr.top - prevTop) > 2) ? '\n' : ' ';
          out += mi.tex; prevTop = mr.top; prevEl = mi.node;
          continue;
        }
        if (!shown(el)) continue;
        rg.selectNodeContents(n);
        var r = rg.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (vw && (r.right <= 0 || r.left >= vw)) continue;
        var t = v.replace(/\s+/g, ' ').trim();
        if (!t) continue;
        // Pangkat / indeks biasa (<sup>, <sub>) ditempel ke teks sebelumnya.
        var ss = el.closest ? el.closest('sup,sub') : null;
        if (ss) {
          // prevTop/prevEl tidak diubah: teks sesudahnya tetap dibandingkan dengan baris dasarnya (bukan posisi pangkat).
          out += (ss.tagName === 'SUP' ? '^' : '_') + (t.length > 1 ? '(' + t + ')' : t);
          continue;
        }
        if (out) out += (prevEl !== el && prevTop !== null && Math.abs(r.top - prevTop) > 2) ? '\n' : ' ';
        out += t; prevTop = r.top; prevEl = el;
      }
      return out.replace(/\u00a0/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 7000);
    } catch (e) { return ''; }
  }

  // Tombol "lanjut" yang terlihat & aktif (null bila belum ada / masih nonaktif).
  function findNext() {
    var cands = document.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]');
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      var t = String(c.tagName === 'INPUT' ? c.value : c.textContent).replace(/\s+/g, ' ').trim();
      if (!t || t.length > 30) continue;
      if (c.disabled || c.getAttribute('aria-disabled') === 'true' || /(^|\s)disabled(\s|$)/.test(c.className || '')) continue;
      var r = c.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (/^(lanjut|lanjutkan|continue|>|>>|\u203a|\u00bb|\u2192)$/i.test(t) || /(next|selanjutnya|berikutnya)/i.test(t)) return c;
    }
    return null;
  }

  window.__w2aScan = function () {
    // Lencana yang tertinggal lebih dari 1,5 detik dibersihkan supaya tidak mengotori teks halaman.
    if (badgeAt && Date.now() - badgeAt > 1500) clearBadges();
    var t = pageText();
    var checked = document.querySelectorAll('input[type=radio]:checked,input[type=checkbox]:checked,[aria-checked=true]').length;
    var v = visibleText();
    var quiz = looksLikeQuiz(t), vq = v.length >= 25 && looksLikeQuiz(v);
    // Gambar yang tidak terbaca dicatat di akhir teks agar AI tidak menebak soal yang butuh gambar.
    var note = imgNote();
    if (note) { t = t.slice(0, 6800) + '\n' + note; v = v.slice(0, 6800) + '\n' + note; }
    // Opsi berupa gambar: ditandai (data-w2a-opt) sesuai urutan baca; imgQ = ada gambar besar di luar opsi (gambar soal).
    var units = imageOptions();
    tagOptions(units);
    var imgQ = false;
    try {
      imgQ = visuals().some(function (g) {
        return g.r.width >= 120 && g.r.height >= 80 && !units.some(function (u) { return u.contains(g.el); });
      });
    } catch (e) {}
    return { quiz: quiz, text: t, vis: v, vq: vq, nextReady: !!findNext(), checked: checked, imgOpts: units.length, imgQ: imgQ };
  };

  function findQuestionNode(qn) {
    if (!qn || !document.body) return null;
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      if (norm(n.nodeValue).indexOf(qn) !== -1) return n.parentElement;
    }
    return null;
  }

  function findOption(root, want) {
    var cands = root.querySelectorAll('label,li,button,a,div,span,p,td,input,[role=radio],[role=option],[role=button]');
    var hit = null, hitLen = 1e9;
    // Opsi berisi rumus/pangkat ditulis AI dalam bentuk LaTeX, jadi bandingkan dengan teks yang diubah sama.
    var needMath = /\\\(|[\^_]/.test(want);
    var mathSel = MATH_ALL + ',sup,sub';
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], raw;
      if (c.tagName === 'INPUT') {
        raw = (c.labels && c.labels[0]) ? c.labels[0].textContent : c.value;
        if (needMath && c.labels && c.labels[0] && c.labels[0].querySelector(mathSel)) raw = withMath(c.labels[0]);
      } else {
        raw = c.textContent;
        if (needMath && raw.length <= 600 && c.querySelector(mathSel)) raw = withMath(c);
      }
      var t = stripKey(raw);
      if (!t) continue;
      if (t === want || (want.length > 3 && t.length <= want.length + 6 && t.indexOf(want) !== -1)) {
        if (t.length < hitLen) { hit = c; hitLen = t.length; }
      }
    }
    return hit;
  }

  // Cari kontrol asli (radio/checkbox) untuk baris opsi; banyak situs memakai bulatan kustom.
  function controlFor(el) {
    if (el.tagName === 'INPUT') return el;
    var n = el;
    for (var i = 0; i < 4 && n; i++, n = n.parentElement) {
      var c = n.querySelectorAll('input[type=radio],input[type=checkbox],[role=radio],[role=checkbox]');
      if (c.length === 1) return c[0];
      if (c.length > 1) break;
    }
    return null;
  }

  function isChecked(c) {
    if (!c) return false;
    if (c.tagName === 'INPUT') return !!c.checked;
    return c.getAttribute('aria-checked') === 'true';
  }

  function fireClick(el) {
    var types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup'];
    for (var i = 0; i < types.length; i++) {
      try {
        var Ctor = (types[i].indexOf('pointer') === 0 && window.PointerEvent) ? PointerEvent : MouseEvent;
        el.dispatchEvent(new Ctor(types[i], { bubbles: true, cancelable: true, view: window }));
      } catch (e) {}
    }
    try { el.click(); } catch (e) {}
  }

  function activate(el) {
    try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) {}
    var ctl = controlFor(el);
    var target = ctl || el;
    if (!isChecked(ctl)) {
      fireClick(target);
      // Belum terpilih? coba lewat teks/baris opsinya.
      if (ctl && !isChecked(ctl) && target !== el) fireClick(el);
      // Pilihan terakhir untuk input asli: set langsung + beri tahu framework.
      if (ctl && ctl.tagName === 'INPUT' && !ctl.checked) {
        try {
          ctl.checked = true;
          ctl.dispatchEvent(new Event('input', { bubbles: true }));
          ctl.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) {}
      }
    }
    var old = el.style.outline;
    el.style.outline = '3px solid #57d3a5';
    setTimeout(function () { el.style.outline = old; }, 1600);
  }

  function inView(el) {
    try {
      var r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      var vw = window.innerWidth || 0, vh = window.innerHeight || 0;
      if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return false;
      var cs = window.getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) !== 0;
    } catch (e) { return false; }
  }

  // Opsi yang isinya ada di gambar (soal berupa gambar): cari penanda hurufnya (A, B, C...) yang tampil di layar,
  // atau, bila tidak ada, tombol pilihan ke-n yang tampil. Tidak mengklik apa pun bila tidak yakin letaknya.
  function pickByLetter(key) {
    var k = String(key || '');
    if (!/^[A-Ha-h]$/.test(k)) return false;
    var low = k.toLowerCase();
    var re = new RegExp('^\\(?' + low + '[\\.\\):]?$');
    var cands = document.querySelectorAll('label,li,button,a,div,span,p,td,[role=radio],[role=option],[role=button]');
    for (var i = 0; i < cands.length && i < 8000; i++) {
      var c = cands[i];
      var t = (c.textContent || '').trim();
      if (!t || t.length > 6 || !re.test(norm(t)) || !inView(c)) continue;
      activate(c);
      return true;
    }
    var ctl = [].filter.call(document.querySelectorAll('input[type=radio],input[type=checkbox],[role=radio]'), inView);
    var idx = 'abcdefgh'.indexOf(low);
    if (ctl.length >= 2 && ctl.length <= 8 && idx < ctl.length) { activate(ctl[idx]); return true; }
    return false;
  }

  // Opsi berupa gambar: pilih kotak yang bertanda data-w2a-opt sama dengan huruf lencana (A, B, C...).
  function pickByImage(key) {
    try {
      var k = String(key || '').toUpperCase();
      if (!/^[A-H]$/.test(k)) return false;
      var el = document.querySelector('[data-w2a-opt="' + k + '"]');
      if (!el || !document.documentElement.contains(el)) return false;
      if (controlFor(el)) { activate(el); return true; }
      try { el.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch (e) { try { el.scrollIntoView(); } catch (e2) {} }
      // Klik gambarnya: kejadian naik (bubble) ke kotak opsi dan leluhurnya, jadi pemroses klik di mana pun ikut terpanggil.
      fireClick(el.querySelector('img,svg,canvas,picture') || el);
      var old = el.style.outline;
      el.style.outline = '3px solid #57d3a5';
      setTimeout(function () { el.style.outline = old; }, 1600);
      return true;
    } catch (e) {}
    return false;
  }

  // Dipanggil saat pengguna mengetuk sebuah opsi di panel AI.
  // Perintah khusus dari panel: '[W2A:BADGE]' (tempel lencana huruf pada opsi gambar) dan '[W2A:CLEAR]' (hapus lencana).
  window.__w2aPick = function (q, optText, key) {
    try {
      if (q === '[W2A:BADGE]') return showBadges();
      if (q === '[W2A:CLEAR]') { clearBadges(); return 'ok'; }
      // Soal dari gambar ditandai "[GAMBAR] " oleh panel: opsi bisa berupa gambar, jadi coba kotak opsi gambar dulu,
      // lalu (bila opsinya hanya huruf) penanda huruf, baru teks opsi, dan terakhir lagi penanda huruf.
      var viaImg = false;
      if (/^\[GAMBAR\]\s*/.test(String(q || ''))) {
        q = String(q).replace(/^\[GAMBAR\]\s*/, '');
        if (pickByImage(key)) return 'ok';
        viaImg = true;
        if (/^\(?[A-Ha-h][\.\)]?$/.test(String(optText || '').trim()) && pickByLetter(key)) return 'ok';
      }
      var want = stripKey(optText);
      if (!want) return (viaImg && pickByLetter(key)) ? 'ok' : 'notfound';
      // Bagian rumus pada soal tidak ada sebagai teks biasa di halaman, jadi dibuang dari kunci pencarian.
      // Soal berrumus terpecah jadi beberapa teks di halaman, jadi pakai potongan teks polos terpanjang.
      var qn = '';
      String(q || '').split(/\\\(.*?\\\)/).forEach(function (seg) {
        seg = norm(seg).replace(/^\d+[\.\)]\s*/, '');
        if (seg.length > qn.length) qn = seg;
      });
      qn = qn.slice(0, 25);
      var hadTex = /\\\(/.test(String(q || ''));
      var start = ((!hadTex || qn.length >= 6) && findQuestionNode(qn)) || document.body;
      for (var node = start; node; node = node.parentElement) {
        var hit = findOption(node, want);
        if (hit) { activate(hit); return 'ok'; }
        if (node === document.body) break;
      }
      // Cadangan khusus opsi berrumus (teksnya bisa sedikit berbeda): pilih sesuai urutan huruf A, B, C...
      var kk = String(key || '');
      var idx = /^[A-Ha-h]$/.test(kk) ? 'abcdefgh'.indexOf(kk.toLowerCase()) : -1;
      if (idx >= 0 && /\\\(|[\^_]/.test(want) && start !== document.body) {
        for (var nd = start; nd; nd = nd.parentElement) {
          var ctl = nd.querySelectorAll('input[type=radio],input[type=checkbox],[role=radio]');
          if (ctl.length >= 2 && ctl.length <= 8) {
            if (idx < ctl.length) { activate(ctl[idx]); return 'ok'; }
            break;
          }
          if (nd === document.body) break;
        }
      }
      if (viaImg && pickByLetter(key)) return 'ok';
    } catch (e) {}
    return 'notfound';
  };

  // Dipanggil saat pengguna mengetuk "Soal berikutnya" di panel: menekan SATU tombol lanjut di halaman.
  window.__w2aNext = function () {
    try {
      var c = findNext();
      if (c) {
        try { c.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
        fireClick(c);
        return 'ok';
      }
    } catch (e) {}
    return 'notfound';
  };

  // Beri tahu aplikasi saat isi halaman berubah (soal berikutnya pada kuis satu-halaman).
  // Penambahan/penghapusan lencana huruf buatan kita diabaikan agar tidak memicu scan ulang.
  if (!window.__w2aObs) {
    window.__w2aObs = true;
    var timer = null;
    try {
      new MutationObserver(function (muts) {
        var real = false;
        for (var i = 0; i < muts.length && !real; i++) {
          var m = muts[i];
          if (m.type !== 'childList') { real = true; break; }
          var ns = [].slice.call(m.addedNodes).concat([].slice.call(m.removedNodes));
          if (!ns.length || !ns.every(function (n) { return n.nodeType === 1 && n.hasAttribute && n.hasAttribute('data-w2a-badge'); })) real = true;
        }
        if (!real) return;
        clearTimeout(timer);
        timer = setTimeout(function () {
          try { if (window.AndroidScan) window.AndroidScan.onContentChanged(); } catch (e) {}
        }, 1200);
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
  }
})();
