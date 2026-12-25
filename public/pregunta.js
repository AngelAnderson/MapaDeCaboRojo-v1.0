/* pregunta.js · 1 pregunta de 1 toque (25 dic 2026). Uso: <script src="https://www.mapadecaborojo.com/pregunta.js" data-sitio="registro|mapa|caborojo" defer></script>
   - La pregunta vive en la base (pregunta_al_pueblo): cambiarla o apagarla no toca el sitio. Sin pregunta activa, no pinta nada.
   - Va DENTRO de la página, en el primer hueco que queda debajo de la pantalla: nunca flota ni tapa un teléfono, y no mueve lo que la persona está leyendo.
   - No pide nombre ni teléfono. Guarda la opción y un número al azar para no contar 2 veces al mismo teléfono.
   - Textos con textContent, nunca innerHTML. ?pregunta=prueba marca el voto como prueba y no cuenta. */
(function () {
  'use strict';
  var yo = document.currentScript || document.querySelector('script[data-sitio][src*="pregunta.js"]'), sitio = yo && yo.getAttribute('data-sitio');
  if (!sitio || !window.fetch || document.getElementById('p1t')) return;
  var API = new URL(yo.src).origin + '/api/pages?page=pregunta', prueba = /[?&]pregunta=prueba/.test(location.search);
  function lee(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function pon(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  if (!pon('p1t-ok', '1')) return; // sin memoria saldría en cada página: mejor no salir
  function persona() {
    var p = lee('p1t-id');
    if (!p) { var a = new Uint8Array(16); crypto.getRandomValues(a); p = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); pon('p1t-id', p); }
    return p;
  }
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x) e.textContent = x; return e; }
  function evento(n, d) { try { window.gtag('event', n, d); } catch (e) {} }
  /* El primer hueco entre 2 bloques que empieza debajo de la pantalla. Si un bloque es larguísimo (una lista), busca dentro. */
  function hueco(caja, hondo) {
    var h = window.innerHeight, hijos = caja.children, i, r, d, s;
    for (i = 0; i < hijos.length; i++) {
      d = hijos[i]; if (/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(d.tagName)) continue;
      r = d.getBoundingClientRect(); if (!r.height) continue;
      if (i && r.top >= h) return !/^H[1-6]$/.test((hijos[i - 1] || {}).tagName || '') ? d : (hijos[i + 1] ? hueco2(hijos, i + 1) : null);
      s = getComputedStyle(d).display;
      if (hondo && r.bottom > h * 2 && /^(DIV|SECTION|MAIN|ARTICLE|TABLE|TBODY)$/.test(d.tagName) && /block|grid|flow|table/.test(s)) { r = hueco(d, hondo - 1); if (r) return r; }
    }
    return null;
  }
  function hueco2(hijos, i) { for (; i < hijos.length; i++) if (!/^(SCRIPT|STYLE)$/.test(hijos[i].tagName) && !/^H[1-6]$/.test(hijos[i - 1].tagName)) return hijos[i]; return null; }
  function pinta(q) {
    var K = 'p1t-' + q.slug; if (lee(K) && !prueba) return;
    var caja = document.querySelector({ registro: 'main', mapa: '.container', caborojo: 'main .entry-content, main' }[sitio] || 'main'); if (!caja) return;
    var antes = hueco(caja, 4); if (!antes) return;
    var st = el('style'); st.textContent = '#p1t{box-sizing:border-box;grid-column:1/-1;position:relative;clear:both;width:100%;max-width:640px;margin:28px auto!important;padding:20px 18px 18px!important;background:#fff;border:2px solid #0f5c57;border-radius:16px;color:#1f2933;font-size:18px;line-height:1.4;text-align:left}' +
      '#p1t *{box-sizing:border-box}#p1t .p1t-q{margin:0 48px 14px 0;font-size:21px;line-height:1.3;font-weight:700;color:#0b3f3c}#p1t .p1t-o{display:grid;grid-template-columns:1fr;gap:10px}@media(min-width:560px){#p1t .p1t-o{grid-template-columns:1fr 1fr}}' +
      '#p1t button{font-family:inherit;cursor:pointer}#p1t .p1t-b{min-height:52px;width:100%;padding:10px 14px;border:2px solid #0f5c57;border-radius:12px;background:#fff;color:#0b3f3c;font-size:18px;font-weight:600;text-align:left}' +
      '#p1t .p1t-b:hover,#p1t .p1t-b:focus-visible{background:#0f5c57;color:#fff}#p1t .p1t-b[disabled]{opacity:.6}#p1t .p1t-x{position:absolute;top:6px;right:6px;width:48px;height:48px;border:0;background:transparent;color:#1f2933;font-size:28px;line-height:1}' +
      '#p1t .p1t-g{margin:0;font-size:18px;font-weight:600;color:#0b3f3c}#p1t .p1t-e{margin:12px 0 0;font-size:18px;color:#8a1c1c}';
    document.head.appendChild(st);
    var c = el('section'); c.id = 'p1t'; c.className = 'not-prose'; c.setAttribute('aria-labelledby', 'p1t-q');
    var t = el('div', 'p1t-q', q.pregunta); t.id = 'p1t-q'; c.appendChild(t);
    var x = el('button', 'p1t-x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Cerrar la pregunta');
    x.onclick = function () { pon(K, 'cerrada'); (c.closest('tr') || c).remove(); evento('pregunta_sitio_cerrada', { pregunta: q.slug }); }; c.appendChild(x);
    var g = el('div', 'p1t-o'); c.appendChild(g);
    var aviso = el('div', 'p1t-e'); aviso.setAttribute('role', 'status'); aviso.hidden = true; c.appendChild(aviso);
    q.opciones.forEach(function (op, i) {
      var b = el('button', 'p1t-b', op); b.type = 'button';
      b.onclick = function () {
        var bs = g.querySelectorAll('button'); bs.forEach(function (z) { z.disabled = true; }); aviso.hidden = true;
        fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ slug: q.slug, opcion: i + 1, persona: persona(), prueba: prueba }) })
          .then(function (r) { if (!r.ok) throw 0; return r.json(); })
          .then(function () { pon(K, 'contestada'); g.remove(); x.remove(); var gr = el('div', 'p1t-g', 'Gracias. Con esto mejoramos la página.'); gr.setAttribute('role', 'status'); c.appendChild(gr); evento('pregunta_sitio', { pregunta: q.slug, opcion: op }); })
          .catch(function () { bs.forEach(function (z) { z.disabled = false; }); aviso.textContent = 'No se guardó. Toca otra vez.'; aviso.hidden = false; });
      };
      g.appendChild(b);
    });
    var pone = c; if (antes.tagName === 'TR') { pone = el('tr'); var td = el('td'); td.colSpan = 99; var fila = getComputedStyle(antes).display === 'table-row'; if (!fila) pone.style.cssText = 'display:block;padding:0 10px'; td.style.cssText = fila ? 'padding:0 10px' : 'display:block;width:100%;padding:0'; td.appendChild(c); pone.appendChild(td); }
    antes.parentNode.insertBefore(pone, antes);
    if (window.IntersectionObserver) { var o = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { o.disconnect(); evento('pregunta_sitio_vista', { pregunta: q.slug }); } }, { threshold: 0.6 }); o.observe(c); }
  }
  function va() { fetch(API + '&sitio=' + encodeURIComponent(sitio)).then(function (r) { return r.ok ? r.json() : null; }).then(function (q) { if (q && q.slug && q.opciones && q.opciones.length > 1) pinta(q); }).catch(function () {}); }
  if (document.readyState === 'complete') va(); else window.addEventListener('load', va);
})();
