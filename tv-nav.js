/* TV-Steuerung v1.1.0 (Fernbedienung: Pfeiltasten + OK) – nur auf Fernsehern aktiv.
   Aktiv bei Hisense/VIDAA, Fire TV (Maggie TV) oder mit ?tv in der Adresse. */
(function () {
  var UA = navigator.userAgent;
  var TV = /OMI\/|VIDAA|Hisense|HbbTV|SmartTV|MaggieTV|AFT[A-Z]/i.test(UA) || /[?&]tv\b/.test(location.search);
  if (!TV) return;
  document.documentElement.classList.add('tv-nav');
  var st = document.createElement('style');
  st.textContent = '.tv-nav :focus{outline:4px solid #4da3ff!important;outline-offset:3px!important;border-radius:10px;box-shadow:0 0 0 8px #4da3ff40!important}'
    + '.tv-nav{scroll-behavior:auto!important}';
  document.head.appendChild(st);
  var SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"]),[role=button],[role=tab],[onclick]';
  function sichtbar(el) {
    if (el.disabled || el.closest('[hidden],[inert]')) return null;
    var r = el.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return null;
    if (r.right <= 0 || r.left >= innerWidth || r.top + scrollY >= document.documentElement.scrollHeight) return null; // außerhalb (Nebenseiten, verborgene Bereiche)
    var s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) return null;
    return r;
  }
  // Elemente in festen/klebenden Leisten (Tab-Leiste oben, Leiste unten)
  function fest(el) { for (var e = el; e && e !== document.body; e = e.parentElement) { var p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; }
  function kandidaten() {
    var out = [], els = document.querySelectorAll(SEL);
    for (var i = 0; i < els.length; i++) { var r = sichtbar(els[i]); if (r) out.push({ el: els[i], r: r }); }
    return out;
  }
  function naechster(rt) {
    var akt = document.activeElement, liste = kandidaten(), H = innerHeight, W = innerWidth;
    if (!akt || akt === document.body) {
      var sichtb = liste.filter(function (k) { return k.r.bottom > 0 && k.r.top < H; });
      sichtb.sort(function (a, b) { return (a.r.top - b.r.top) * 3 + (a.r.left - b.r.left); });
      return sichtb[0] && sichtb[0].el;
    }
    var c = akt.getBoundingClientRect(), aktFest = fest(akt);
    if (!aktFest && (c.bottom < 0 || c.top > H)) { var yy = rt === 'u' ? H - 80 : 80; c = { left: c.left, right: c.right, width: c.width, height: 0, top: yy, bottom: yy }; } // weggescrollt: vom sichtbaren Rand aus
    var cx = c.left + c.width / 2, cy = c.top + c.height / 2, best = null, bw = Infinity;
    var festeOben = [], festeUnten = [];
    liste.forEach(function (k) {
      if (k.el === akt || k.el.contains(akt) || akt.contains(k.el)) return;
      var lst = document.getElementById('leiste'); // Reiterleiste erst am Seitenende, auch wenn der Fokus noch im Kopf steht
      if (rt === 'd' && lst && lst.contains(k.el) && !lst.contains(akt)) { festeUnten.push(k); return; }
      if ((!aktFest || (rt === 'u' && lst && lst.contains(akt))) && (rt === 'u' || rt === 'd') && fest(k.el)) { var ky = k.r.top + k.r.height / 2; if (rt === 'u' ? ky < cy - 4 : ky > cy + 4) (rt === 'u' ? festeOben : festeUnten).push(k); return; } // feste Leisten nur, wenn sonst nichts mehr kommt
      var r = k.r, x = r.left + r.width / 2, y = r.top + r.height / 2, haupt, quer;
      if (rt === 'r') { if (x <= cx + 4 || r.left < c.right - r.width * 0.5) return; haupt = Math.max(0, r.left - c.right); quer = Math.abs(y - cy); }
      else if (rt === 'l') { if (x >= cx - 4 || r.right > c.left + r.width * 0.5) return; haupt = Math.max(0, c.left - r.right); quer = Math.abs(y - cy); }
      else if (rt === 'u') { if (y >= cy - 4) return; haupt = Math.max(0, c.top - r.bottom); quer = (r.right < c.left || r.left > c.right) ? Math.abs(x - cx) : Math.abs(x - cx) * 0.1; }
      else { if (y <= cy + 4) return; haupt = Math.max(0, r.top - c.bottom); quer = (r.right < c.left || r.left > c.right) ? Math.abs(x - cx) : Math.abs(x - cx) * 0.1; }
      if ((rt === 'l' || rt === 'r') && (r.bottom < c.top - 2 || r.top > c.bottom + 2)) quer *= 3; // gleiche Zeile bevorzugen
      var w = haupt + quer * 2.5; if (w < bw) { bw = w; best = k.el; }
    });
    if (!best && rt === 'u' && festeOben.length && scrollY < 40) { festeOben.sort(function (a, b) { return Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx); }); best = festeOben[0].el; }
    if (!best && rt === 'd' && festeUnten.length && innerHeight + scrollY >= document.documentElement.scrollHeight - 8) { festeUnten.sort(function (a, b) { return (b.el.hasAttribute('aria-current') - a.el.hasAttribute('aria-current')) || Math.abs(a.r.left + a.r.width / 2 - cx) - Math.abs(b.r.left + b.r.width / 2 - cx); }); best = festeUnten[0].el; }
    return best;
  }
  function fokus(el) {
    el.focus({ preventScroll: true });
    var r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 70) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  var MAP = { ArrowRight: 'r', ArrowLeft: 'l', ArrowUp: 'u', ArrowDown: 'd' }, CODE = { 39: 'r', 37: 'l', 38: 'u', 40: 'd' };
  document.addEventListener('keydown', function (e) {
    var t = e.target, tipp = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && !/^(button|submit|checkbox|radio|range)$/.test(t.type);
    var rt = MAP[e.key] || CODE[e.keyCode];
    if (rt) {
      if (tipp && (rt === 'l' || rt === 'r')) return;
      e.preventDefault(); e.stopPropagation();
      // Reiterleiste: links/rechts nach Reihenfolge, unten bleibt stehen
      var leiste = document.getElementById('leiste'), reiter = leiste && !leiste.hasAttribute('inert') ? Array.prototype.slice.call(leiste.querySelectorAll('button')) : [];
      var hier = reiter.indexOf(document.activeElement), seitlich = rt === 'l' || rt === 'r', schritt = rt === 'r' ? 1 : -1;
      if (hier >= 0 && seitlich) { if (reiter[hier + schritt]) reiter[hier + schritt].focus({ preventScroll: true }); return; }
      if (hier >= 0 && rt === 'd') return;
      var z = naechster(rt);
      // Am Seitenrand links/rechts: nächsten Reiter öffnen
      if (!z && seitlich) {
        var i = reiter.findIndex(function (b) { return b.hasAttribute('aria-current'); });
        if (i >= 0 && reiter[i + schritt]) { reiter[i + schritt].click(); reiter[i + schritt].focus({ preventScroll: true }); }
        return;
      }
      // Weit entferntes Ziel: erst ein Stück scrollen, damit nichts übersprungen wird
      if (z && (rt === 'u' || rt === 'd')) {
        var zr = z.getBoundingClientRect();
        if (rt === 'd' ? zr.top > innerHeight * 1.6 : zr.bottom < -innerHeight * 0.6) { scrollBy(0, (rt === 'd' ? 1 : -1) * innerHeight * 0.6); return; }
      }
      if (z) return fokus(z);
      if (rt === 'd' || rt === 'u') scrollBy(0, (rt === 'd' ? 1 : -1) * innerHeight * 0.6);
    } else if ((e.key === 'Enter' || e.keyCode === 13) && !tipp && t !== document.body && !/^(BUTTON|A|SUMMARY)$/.test(t.tagName)) {
      e.preventDefault(); t.click();
    }
  }, true);
  addEventListener('load', function () { setTimeout(function () { if (!document.activeElement || document.activeElement === document.body) { var z = naechster('d'); if (z) fokus(z); } }, 400); });
})();
