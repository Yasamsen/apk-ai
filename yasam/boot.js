// Elemen tambahan yang dipasang ke halaman situs oleh shell (diatur dari server).
// Saat ini: watermark kecil. Teksnya dari config.json (watermark); kosongkan untuk menghilangkan.
(function () {
  if (window.__w2aWMDone) return;
  var txt = window.__w2aWM;
  if (!txt) return;
  window.__w2aWMDone = true;
  function mount() {
    try {
      var host = document.createElement('div');
      host.setAttribute('style', 'position:fixed;right:6px;bottom:6px;z-index:2147483646;pointer-events:none;');
      // Shadow DOM tertutup: tidak ikut terbaca sebagai teks halaman oleh scan soal.
      var sh = host.attachShadow({ mode: 'closed' });
      var el = document.createElement('div');
      el.setAttribute('style', 'font:700 10px/1 Arial,sans-serif;letter-spacing:.08em;color:#fff;background:rgba(0,0,0,.6);padding:3px 8px;border-radius:10px;opacity:.55');
      el.textContent = String(txt);
      sh.appendChild(el);
      (document.documentElement || document.body).appendChild(host);
    } catch (e) {}
  }
  if (document.documentElement) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
