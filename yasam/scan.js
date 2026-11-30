(function () {
  if (window.__w2aScanLoaded) return;
  window.__w2aScanLoaded = true;

  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }
  function stripKey(s) { return norm(s).replace(/^\(?[a-e][\.\)\:]\s*/, ''); }

  function pageText() {
    var t = (document.body && document.body.innerText) || '';
    t = t.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    return t.length > 7000 ? t.slice(0, 7000) : t;
  }

  // Heuristik lokal: hanya halaman yang tampak seperti soal yang dikirim ke AI.
  function looksLikeQuiz(t) {
    if (t.length < 25) return false;
    var optLines = (t.match(/(^|\n)\s*\(?[A-Ea-e][\.\)\:]\s*\S/g) || []).length;
    if (optLines >= 2) return true;
    // Kata penanda soal, termasuk soal bacaan ("Petunjuk A ... alinea terakhir ... sebanyak ...").
    var hasQ = /\?|soal|pertanyaan|question|pilih|pernyataan|statement|petunjuk|bacaan|alinea|paragraf|teks di atas|manakah|berapa|sebanyak|yang benar|yang tepat|\.\.\.|\u2026/i.test(t);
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
      while ((n = walker.nextNode()) && out.length < 7000 && count++ < 6000) {
        var v = n.nodeValue;
        if (!v || !/\S/.test(v)) continue;
        var el = n.parentElement;
        var tag = el && el.tagName;
        if (!el || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || !shown(el)) continue;
        rg.selectNodeContents(n);
        var r = rg.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (vw && (r.right <= 0 || r.left >= vw)) continue;
        var t = v.replace(/\s+/g, ' ').trim();
        if (!t) continue;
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
    return { quiz: looksLikeQuiz(t), text: t, vis: v, vq: v.length >= 25 && looksLikeQuiz(v),
             nextReady: !!findNext(), checked: checked };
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
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], raw;
      if (c.tagName === 'INPUT') {
        raw = (c.labels && c.labels[0]) ? c.labels[0].textContent : c.value;
      } else {
        raw = c.textContent;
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

  // Dipanggil saat pengguna mengetuk sebuah opsi di panel AI.
  window.__w2aPick = function (q, optText, key) {
    try {
      var want = stripKey(optText);
      if (!want) return 'notfound';
      var qn = norm(q).replace(/^\d+[\.\)]\s*/, '').slice(0, 25);
      var start = findQuestionNode(qn) || document.body;
      for (var node = start; node; node = node.parentElement) {
        var hit = findOption(node, want);
        if (hit) { activate(hit); return 'ok'; }
        if (node === document.body) break;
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
