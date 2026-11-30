(function () {
  var NAMES = ['onselectstart', 'oncopy', 'oncontextmenu'];
  var BLOCKED = { selectstart: 1, copy: 1, contextmenu: 1 };
  var CSS = 'html:not(#_w2a),html *:not(#_w2a),html *:not(#_w2a)::before,html *:not(#_w2a)::after{-webkit-user-select:text!important;user-select:text!important;}' +
            '::selection{background:rgba(66,133,244,.35)!important;}';

  function setup(win) {
    var doc;
    try {
      if (!win || win.__w2aUnlock) return;
      doc = win.document;
      if (!doc || !doc.documentElement) return;
      win.__w2aUnlock = true;
    } catch (e) { return; }

    // 1) Abaikan preventDefault() untuk event pemilihan/salin teks
    try {
      var proto = win.Event.prototype;
      var origPrevent = proto.preventDefault;
      proto.preventDefault = function () {
        if (this && BLOCKED[this.type]) return;
        return origPrevent.apply(this, arguments);
      };
      var rv = Object.getOwnPropertyDescriptor(proto, 'returnValue');
      if (rv && rv.set) {
        Object.defineProperty(proto, 'returnValue', {
          configurable: true,
          enumerable: rv.enumerable,
          get: rv.get,
          set: function (v) { if (this && BLOCKED[this.type]) return; rv.set.call(this, v); }
        });
      }
    } catch (e) {}

    // 2) Matikan handler yang sudah terpasang, lalu cegah dipasang lagi
    function nullHandlers(t) {
      NAMES.forEach(function (n) { try { t[n] = null; } catch (e) {} });
    }
    nullHandlers(doc);
    nullHandlers(doc.documentElement);
    nullHandlers(doc.body);
    nullHandlers(win);
    NAMES.forEach(function (n) {
      [win.Document && win.Document.prototype, win.HTMLElement && win.HTMLElement.prototype, win].forEach(function (t) {
        if (!t) return;
        try {
          Object.defineProperty(t, n, { configurable: true, get: function () { return null; }, set: function () {} });
        } catch (e) {}
      });
    });

    // 3) CSS: paksa semua elemen bisa dipilih teksnya
    function ensureStyle() {
      try {
        var s = doc.getElementById('__w2a_unlock_css');
        if (!s) {
          s = doc.createElement('style');
          s.id = '__w2a_unlock_css';
          s.textContent = CSS;
        }
        var host = doc.head || doc.documentElement;
        if (s.parentNode !== host) host.appendChild(s);
      } catch (e) {}
    }

    // 4) Style inline user-select:none (termasuk yang memakai !important)
    function fixInline() {
      try {
        var els = doc.querySelectorAll('[style*="select"]');
        for (var i = 0; i < els.length; i++) {
          var st = els[i].style;
          var a = st.getPropertyValue('-webkit-user-select');
          var b = st.getPropertyValue('user-select');
          if ((a && a !== 'text') || (b && b !== 'text')) {
            st.setProperty('-webkit-user-select', 'text', 'important');
            st.setProperty('user-select', 'text', 'important');
          }
        }
      } catch (e) {}
    }

    // 5) Atribut inline onselectstart / oncopy / oncontextmenu
    function cleanAttrs() {
      try {
        var list = doc.querySelectorAll('[onselectstart],[oncopy],[oncontextmenu]');
        for (var i = 0; i < list.length; i++) {
          for (var j = 0; j < NAMES.length; j++) list[i].removeAttribute(NAMES[j]);
        }
      } catch (e) {}
    }

    // 6) iframe satu origin
    function hookFrames() {
      try {
        var frames = doc.querySelectorAll('iframe,frame');
        for (var i = 0; i < frames.length; i++) {
          var f = frames[i];
          if (!f.__w2aHooked) {
            f.__w2aHooked = true;
            f.addEventListener('load', function () { try { setup(this.contentWindow); } catch (e) {} });
          }
          try { setup(f.contentWindow); } catch (e) {}
        }
      } catch (e) {}
    }

    function refresh() { ensureStyle(); cleanAttrs(); fixInline(); hookFrames(); }
    refresh();

    var timer = null;
    function schedule() {
      if (timer) return;
      timer = win.setTimeout(function () { timer = null; refresh(); }, 500);
    }
    try {
      new win.MutationObserver(schedule).observe(doc.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['onselectstart', 'oncopy', 'oncontextmenu']
      });
    } catch (e) {}
    doc.addEventListener('DOMContentLoaded', refresh);
    win.addEventListener('load', refresh);
  }

  setup(window);
})();
