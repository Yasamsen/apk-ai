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

  // Gambar besar yang tampil tidak bisa dibaca sebagai teks; beri tahu AI supaya tidak menebak.
  function imgNote() {
    try {
      var imgs = document.images, n = 0, alts = [], refs = [], vw = window.innerWidth || 0;
      for (var i = 0; i < imgs.length && i < 200; i++) {
        var im = imgs[i], r = im.getBoundingClientRect();
        if (r.width < 90 || r.height < 40) continue;
        if (vw && (r.right <= 0 || r.left >= vw)) continue;
        var cs = window.getComputedStyle(im);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
        n++;
        var a = (im.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
        if (a && alts.length < 3) alts.push(a.slice(0, 80));
        // Tanda pengenal gambar: berubah saat soal bergambar berganti, sehingga mode otomatis tahu halamannya sudah baru.
        if (refs.length < 3) {
          var src = String(im.currentSrc || im.src || ''), h = 5381;
          for (var j = 0; j < src.length && j < 3000; j++) h = ((h << 5) + h + src.charCodeAt(j)) | 0;
          refs.push((h >>> 0).toString(36));
        }
      }
      return n ? '[GAMBAR: ' + n + ' gambar tampil di halaman, isinya tidak terbaca' + (alts.length ? '; alt: ' + alts.join(' | ') : '') + '; ref: ' + refs.join(',') + ']' : '';
    } catch (e) { return ''; }
  }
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
    var t = pageText();
    var checked = document.querySelectorAll('input[type=radio]:checked,input[type=checkbox]:checked,[aria-checked=true]').length;
    var v = visibleText();
    var quiz = looksLikeQuiz(t), vq = v.length >= 25 && looksLikeQuiz(v);
    // Gambar yang tidak terbaca dicatat di akhir teks agar AI tidak menebak soal yang butuh gambar.
    var note = imgNote();
    if (note) { t = t.slice(0, 6800) + '\n' + note; v = v.slice(0, 6800) + '\n' + note; }
    return { quiz: quiz, text: t, vis: v, vq: vq, nextReady: !!findNext(), checked: checked };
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

  // Dipanggil saat pengguna mengetuk sebuah opsi di panel AI.
  window.__w2aPick = function (q, optText, key) {
    try {
      // Soal dari gambar ditandai "[GAMBAR] " oleh panel: opsinya ada di gambar, jadi cocokkan lewat huruf dulu.
      if (/^\[GAMBAR\]\s*/.test(String(q || ''))) {
        q = String(q).replace(/^\[GAMBAR\]\s*/, '');
        if (pickByLetter(key)) return 'ok';
      }
      var want = stripKey(optText);
      if (!want) return 'notfound';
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
  if (!window.__w2aObs) {
    window.__w2aObs = true;
    var timer = null;
    try {
      new MutationObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(function () {
          try { if (window.AndroidScan) window.AndroidScan.onContentChanged(); } catch (e) {}
        }, 1200);
      }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    } catch (e) {}
  }
})();
