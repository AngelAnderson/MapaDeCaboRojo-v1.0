// smoke.mjs — la prueba que le faltaba al sitio.
//
// POR QUÉ EXISTE (2026-07-27): el bot tiene 51 archivos de prueba. El sitio tenía
// cero. En una sola semana se rompieron, en producción y en silencio: el mapa sin
// un solo pin, "El Pulso del Pueblo" vacío por meses, eventos de junio en pleno
// julio, la búsqueda fallando 1 de cada 4 veces, y 918 KB de basura en cada carga.
// Ninguno lo agarró un sistema. Todos los agarró Angel abriendo el teléfono.
//
// El detector no puede ser un humano mirando.
//
// Corre:  npm run smoke                    (contra producción)
//         SMOKE_URL=http://localhost:3000 npm run smoke
//
// El mapa se prueba en un navegador DE VERDAD, sin ventana, con WebGL por
// software (swiftshader). Sin esos flags Chromium no da WebGL, MapLibre cae al
// fallback "necesita un navegador más nuevo" y la prueba pasaría con el mapa roto.
// Ese fue exactamente el agujero que dejó salir el bug del 27 de julio.
import { createRequire } from 'node:module';

const BASE = (process.env.SMOKE_URL || 'https://www.mapadecaborojo.com').replace(/\/$/, '');
// La prueba mide si el sitio está bien, no si el CDN cachea bien. Sin esto, un
// live3d guardado hace 39 minutos hacía fallar la prueba de coordenadas de
// eventos que en la base ya estaban resueltas.
const sinCache = (u) => u + (u.includes('?') ? '&' : '?') + '_sc=' + Date.now();
const CR = { lonMin: -67.30, lonMax: -66.95, latMin: 17.90, latMax: 18.20 };

let fallos = 0, pasadas = 0, saltadas = 0;
const ok   = (m) => { pasadas++; console.log(`  ✓ ${m}`); };
const fail = (m, d) => { fallos++; console.log(`  ✗ ${m}${d ? `\n      → ${d}` : ''}`); };
const skip = (m) => { saltadas++; console.log(`  · ${m} (saltada)`); };

function check(nombre, cond, detalle) { cond ? ok(nombre) : fail(nombre, detalle); }

// ── Capa 1: HTTP. Sin dependencias, corre donde sea. ─────────────────────────
async function capaHttp() {
  console.log('\nHTTP');

  const r = await fetch(BASE + '/');
  const html = await r.text();
  const kb = Math.round(Buffer.byteLength(html) / 1024);
  check('la portada responde 200', r.status === 200, `dio ${r.status}`);
  // La portada pesaba 1,124 KB cuando era el mapa. Si vuelve a pasar de 50, algo
  // se volvió a hornear dentro del HTML.
  check(`la portada pesa menos de 50 KB (${kb} KB)`, kb < 50, `pesa ${kb} KB`);
  check('la portada enlaza "pon tu negocio"', html.includes('/pon-tu-negocio-en-el-mapa'),
        'la página que hace dinero volvió a quedar sin puerta');
  check('la portada tiene el buscador', html.includes('id="q"'));

  const rb = await fetch(sinCache(`${BASE}/api/public?action=buscar&q=plomero&limit=5`));
  const b = await rb.json().catch(() => ({}));
  const res = b.results || [];
  check('buscar "plomero" devuelve resultados', res.length > 0, 'devolvió 0');
  check('el primer resultado es de Cabo Rojo', res[0]?.alcance === 'cabo_rojo',
        `salió ${res[0]?.municipality || 'nada'} de primero`);

  const rv = await fetch(`${BASE}/api/public?action=buscar&q=pruebasmoke${Date.now()}`);
  check('una búsqueda sin resultado no revienta', rv.status === 200, `dio ${rv.status}`);

  const rl = await fetch(sinCache(BASE + '/api/public?action=live3d'));
  const l3 = await rl.json().catch(() => ({}));
  const l3kb = Math.round(Buffer.byteLength(JSON.stringify(l3)) / 1024);
  // Esto mandaba los 27,107 slugs de la tabla completa: 918 KB en cada carga.
  check(`live3d pesa menos de 20 KB (${l3kb} KB)`, l3kb < 20, `pesa ${l3kb} KB`);
  check('el Pulso trae términos', (l3.demand || []).length > 0,
        'vacío: el cron pulso-cache-refresh puede estar caído');
  check('los conteos son números vivos', Number(l3.conteos?.cabo_rojo) > 0);
  const evViejos = (l3.eventos || []).filter(e => Date.parse(e.d) < Date.now());
  check('ningún evento publicado ya pasó', evViejos.length === 0,
        `${evViejos.length} vencidos, el primero: ${evViejos[0]?.n}`);
  // Un evento sin coordenadas no es un fallo: sale en la lista aunque no tenga
  // pin, y a veces el sitio de verdad no está en el directorio. Lo que SÍ es
  // fallo es que el resolver automático deje de resolver la mayoría.
  const ev = l3.eventos || [];
  const conPunto = ev.filter(e => e.lat != null).length;
  const pct = ev.length ? Math.round(100 * conPunto / ev.length) : 100;
  // La pista vieja decía "el trigger events_resolver_coords puede estar caído" y
  // mandaba a cazar un fantasma. Verificado el 1 sep 2026: el trigger está activo
  // y funciona. Resuelve por coincidencia de `location_name` contra el nombre de un
  // place publicado, así que cuando falla es porque **el local no está en el
  // directorio**, no porque el trigger esté roto. Los 5 sin pin de ese día eran
  // Teatro Sol, Club Leones AVA, Plaza Recreo Juan Ramírez Ortiz, 122 Avenida del
  // Veterano y un evento sin local ("San Germán, Puerto Rico") — y 4 de los 5 son
  // de San Germán, no de Cabo Rojo (el ", Cabo Rojo" del final es basura de
  // captura). Dar de alta esos locales es decisión de Angel, no del sistema.
  check(`la mayoría de los eventos salen como pin (${conPunto}/${ev.length}, ${pct}%)`, pct >= 70,
        'el local del evento no está en `places` (el trigger resuelve por nombre). ' +
        'Consulta para ver cuáles: events publicados con lat IS NULL, cruzados contra places por location_name');

  console.log('\nRutas');
  for (const ruta of ['/3d', '/clasico', '/pon-tu-negocio-en-el-mapa', '/tienda',
                      '/barrios', '/negocio/tano-plumbing', '/llms.txt',
                      '/donde-comer-hoy', '/ruta-joyuda']) {
    const rr = await fetch(BASE + ruta, { redirect: 'manual' });
    check(`${ruta} responde 200`, rr.status === 200, `dio ${rr.status}`);
  }
  // /registro dejó de renderizar en el dominio del Mapa el 30 jul ("un récord, un
  // dominio"): su canónica es registromedicopr.com y desde aquí DEBE dar 301 allá.
  // Este check esperaba 200 desde el 27 jul y llevaba 3 semanas contradiciendo el diseño.
  {
    const rr = await fetch(BASE + '/registro', { redirect: 'manual' });
    const loc = rr.headers.get('location') || '';
    check('/registro redirige a su canónica registromedicopr.com',
          rr.status === 301 && loc.startsWith('https://registromedicopr.com'),
          `dio ${rr.status} -> ${loc}`);
    const rr2 = await fetch('https://registromedicopr.com/', { redirect: 'manual' });
    check('registromedicopr.com responde 200', rr2.status === 200, `dio ${rr2.status}`);
    // 25 nov 2026: rutas reales de especialidad dan 200 y los alias comunes dan 301 a la real.
    for (const real of ['urgent-care', 'laboratorio-clinico', 'radiologia']) {
      const r = await fetch('https://registromedicopr.com/registro/' + real, { redirect: 'manual' });
      check(`registromedicopr.com/registro/${real} responde 200`, r.status === 200, `dio ${r.status}`);
    }
    for (const [alias, real] of [['/urgencias', '/registro/urgent-care'], ['/laboratorios', '/registro/laboratorio-clinico'], ['/imagenes', '/registro/radiologia'],
                                 ['/registro/urgencias', '/registro/urgent-care'], ['/registro/laboratorios', '/registro/laboratorio-clinico'], ['/registro/laboratorio', '/registro/laboratorio-clinico'], ['/registro/imagenes', '/registro/radiologia'],
                                 ['/registro/urgencias/cabo-rojo', '/registro/urgent-care/cabo-rojo']]) {
      const r = await fetch('https://registromedicopr.com' + alias + '?v=smoke', { redirect: 'manual' });
      const l = (r.headers.get('location') || '').replace(/^https:\/\/registromedicopr\.com/, '').split('?')[0];
      check(`registromedicopr.com${alias} da 301/308 a ${real}`, (r.status === 301 || r.status === 308) && l === real, `dio ${r.status} -> ${l}`);
    }
  }
  // Las podadas tienen que redirigir, no caer al catch-all del SPA.
  // /pueblo-en-numeros salió de esta lista el 3 sep 2026: se podó el 27 jul y se
  // revivió el 23 ago (commit 3ec6ae2, vercel.json la reescribe a api/pages otra
  // vez y 8 páginas la enlazan). La prueba siguió esperando el redirect 11 días y
  // cada deploy decía "NO DEPLOYES" por una ruta que estaba bien. Ahora se prueba
  // que responde 200 con su título.
  for (const ruta of ['/moonshots']) {
    const rr = await fetch(BASE + ruta, { redirect: 'manual' });
    check(`${ruta} redirige (podada)`, rr.status === 301 || rr.status === 308, `dio ${rr.status}`);
  }
  {
    const rp = await fetch(sinCache(BASE + '/pueblo-en-numeros'));
    const tp = await rp.text().catch(() => '');
    check('/pueblo-en-numeros responde 200 (revivida 23 ago)', rp.status === 200 && /Cabo Rojo en N/.test(tp), `dio ${rp.status}`);
  }
  // 7 dic 2026: "¿Cuántos médicos tienes cerca?" vive SOLO detrás de ?previa=1 hasta el ok de Angel
  // (decision-registro-cuantos-cerca). La pública no lo enseña; la previa sí, sin caché y noindex.
  {
    const pub = await fetch(sinCache('https://registromedicopr.com/pueblo/cabo-rojo')).then(r => r.text()).catch(() => '');
    check('/pueblo/cabo-rojo pública sin el bloque nuevo', pub.includes('El acceso médico en Cabo Rojo') && !pub.includes('id="h-cuantos"'), 'la pública cambió');
    const rv = await fetch('https://registromedicopr.com/pueblo/cabo-rojo?previa=1');
    const tv = await rv.text().catch(() => '');
    check('/pueblo/cabo-rojo?previa=1 trae el bloque, no-store y noindex',
      rv.status === 200 && tv.includes('id="h-cuantos"') && /no-store/.test(rv.headers.get('cache-control') || '') && /noindex/.test(rv.headers.get('x-robots-tag') || ''),
      `dio ${rv.status}, cache ${rv.headers.get('cache-control')}`);
  }

  // Un récord, una ruta (2026-09-01). api/farmacia.ts sacaba el @type de schema.org
  // del PREFIJO del URL, no del récord, y cada prefijo se auto-canonicalizaba. O sea
  // el mismo dermatólogo existía a la vez como Pharmacy, Dentist, Hospital y
  // VeterinaryCare, cada uno con su propia canónica. Google ya lo había indexado:
  // 12 URLs mal tipadas con 2,407 impresiones en 28 días, entre ellas un dermatólogo
  // de Cabo Rojo servido como farmacia y un cardiólogo servido como gimnasio.
  // El sitemap SIEMPRE anunció la ruta correcta; el que mentía era el handler.
  console.log('\nUn récord, una ruta');
  const RUTA_MAL = [
    // [prefijo pedido, slug, ruta canónica que el sitemap ya anuncia]
    ['farmacia',  'dr-yovin-vargas-llavona---dermatologo',                                     'negocio'],
    ['farmacia',  'dermis-clinica-dermatologica-dra-hilda-justiniano',                          'negocio'],
    ['farmacia',  'hospital-metropolitano-psiquiatrico-de-cabo-rojo',                           'negocio'],
    ['dentista',  'dr-yovin-vargas-llavona---dermatologo',                                      'negocio'],
    ['hospital',  'dr-yovin-vargas-llavona---dermatologo',                                      'negocio'],
  ];
  for (const [pedido, slug, canonica] of RUTA_MAL) {
    const rr = await fetch(`${BASE}/${pedido}/${slug}`, { redirect: 'manual' });
    const loc = rr.headers.get('location') || '';
    check(`/${pedido}/${slug.slice(0, 34)}… redirige a /${canonica}/`,
          rr.status === 301 && loc.endsWith(`/${canonica}/${slug}`),
          `dio ${rr.status} -> ${loc || '(sin Location)'}`);
  }
  // Y la ruta que SÍ le toca al récord tiene que seguir sirviendo 200 con su tipo.
  for (const [ruta, slug, tipo] of [['farmacia', 'farmacia-caridad-cabo-rojo', 'Pharmacy']]) {
    const rr = await fetch(`${BASE}/${ruta}/${slug}`, { redirect: 'manual' });
    const html = rr.status === 200 ? await rr.text() : '';
    check(`/${ruta}/${slug} sigue en 200 con @type ${tipo}`,
          rr.status === 200 && html.includes(`"@type":"${tipo}"`),
          `dio ${rr.status}${rr.status === 200 ? ' pero sin el @type' : ''}`);
  }

  // El acento desarmaba una guardia que YA estaba escrita. api/sitemap.ts se salta
  // a propósito a los proveedores con NPI en ruta de especialista, porque su
  // canónica vive en registromedicopr.com. Como HEALTH_ROUTES['quiropráctico'] daba
  // undefined, la guardia nunca disparaba y 874 proveedores con NPI se anunciaban
  // igual bajo /negocio/, auto-canonicalizados, compitiendo contra su propia página
  // en el otro dominio. Los 3 mapas copiados viven ahora en _lib/rutas-salud.ts.
  for (const [slug, ruta] of [
    ['david-wittig-san-juan-9376',    'quiropractico'], // 'quiropráctico' CON tilde
    ['dr-luis-del-cabo-rojo',         'optica'],        // 'óptica' CON tilde
    ['minette-colon-carolina-4951',   'fisiatra'],      // faltaba en 2 de los 3 mapas
  ]) {
    const rr = await fetch(`${BASE}/negocio/${slug}`, { redirect: 'manual' });
    const loc = rr.headers.get('location') || '';
    check(`/negocio/${slug.slice(0, 30)}… redirige a /${ruta}/`,
          rr.status === 301 && loc.endsWith(`/${ruta}/${slug}`),
          `dio ${rr.status} -> ${loc || '(sin Location)'}`);
  }
  // 28 dic 2026: la mitad (penúltimo dígito del NPI par) de las fichas médicas de fuera de Cabo Rojo
  // va con 301 al Registro. MODO_301_REGISTRO en api/_lib/rutas-salud.ts.
  {
    const destino = 'https://registromedicopr.com/especialista/ana-moreira-bou-san-juan-8606';
    for (const ruta of ['negocio', 'quiropractico']) {
      const rr = await fetch(sinCache(`${BASE}/${ruta}/ana-moreira-bou-san-juan-8606`), { redirect: 'manual' });
      check(`/${ruta}/ana-moreira… va al Registro en 1 solo 301`, rr.status === 301 && rr.headers.get('location') === destino,
            `dio ${rr.status} -> ${rr.headers.get('location') || '(sin Location)'}`);
    }
    const fin = await fetch(sinCache(destino), { redirect: 'manual' });
    check('la ficha de destino en el Registro abre con 200', fin.status === 200, `dio ${fin.status}`);
  }
  // San Juan decía "80 dentistas" porque la consulta cortaba en 80. Son 386 al 28 dic 2026.
  {
    const h = await fetch(sinCache('https://registromedicopr.com/registro/dentista/san-juan')).then(r => r.text());
    const n = Number((h.match(/<title>(\d+) dentistas en San Juan/) || [])[1] || 0);
    const filas = new Set(h.match(/href="\/especialista\/[^"?]+/g) || []).size;
    check(`San Juan enseña todos sus dentistas (${n})`, n > 80 && filas >= n, `título dice ${n}, enlaces ${filas}`);
  }
  // Un récord, un dominio: con NPI, la canónica es del Registro.
  {
    const rr = await fetch(`${BASE}/quiropractico/david-wittig-san-juan-9376`);
    const html = await rr.text();
    check('un especialista con NPI canoniza a registromedicopr.com',
          rr.status === 200 && html.includes('<link rel="canonical" href="https://registromedicopr.com/especialista/'),
          `dio ${rr.status}`);
  }
  // A/B del título de la ficha (12 oct 2026): NPI par = nombre primero, impar = control.
  // Si alguien "arregla" el título para todas antes del cobro (26 oct), el experimento muere.
  // CERRADO el 7 dic 2026: nombre primero perdió (3.54% contra 4.31% de CTR, 9 nov a 6 dic). Todas
  // las fichas llevan la especialidad primero. Si el nombre vuelve al frente en una mitad, se
  // mezcla con la prueba del historial, que usa la misma mitad par/impar hasta el 18 ene 2027.
  for (const [slug, nombre] of [
    ['mediko-imaging-inc-humacao-8514',  'Mediko Imaging'],    // NPI ...8514, par
    ['clinica-yaguez-inc-mayaguez-6651', 'Clinica Yaguez'],    // NPI ...6651, impar
  ]) {
    const rr = await fetch(sinCache(`https://registromedicopr.com/especialista/${slug}`));
    const t = ((await rr.text()).match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    check(`título de ${slug.slice(0, 20)}… lleva la especialidad primero, no el nombre`,
          rr.status === 200 && !!t && !t.toLowerCase().startsWith(nombre.toLowerCase()) && t.includes(' · '), `dio ${rr.status}: ${t}`);
  }
  // "Lo que ha cambiado en esta ficha" (7 dic 2026): sale en NPI par con dato y NO en impar
  // (se mide par contra impar; cobro 18 ene 2027). Mediko Imaging lleva en el Plan Vital de
  // First Medical desde la edición de feb 2024 (fmvital_directorio_v2, visto el 7 dic 2026).
  {
    const par = await fetch(sinCache('https://registromedicopr.com/especialista/mediko-imaging-inc-humacao-8514')).then(r => r.text());
    check('ficha par enseña su historial, con el Plan Vital desde febrero de 2024',
          par.includes('id="historial"') && par.includes('Lo que ha cambiado en esta ficha') && par.includes('desde la edición de febrero de 2024'),
          'no salió el bloque o le falta el renglón');
    const bloque = (par.split('id="historial"')[1] || '').split('</section>')[0];
    check('el historial no dice "verificado", "acepta" ni enseña un teléfono',
          !!bloque && !/verificad|acepta|\d{3}[-\s.)]*\d{3}[-\s.]*\d{4}/i.test(bloque.replace(/<[^>]+>/g, ' ')),
          'el bloque rompe una regla del Registro');
    const md = await fetch(sinCache('https://registromedicopr.com/especialista/mediko-imaging-inc-humacao-8514?md=1')).then(r => r.text());
    check('la versión ?md=1 trae el mismo historial', md.includes('Lo que ha cambiado en esta ficha'), 'la gemela de agentes no lo trae');
    const impar = await fetch(sinCache('https://registromedicopr.com/especialista/clinica-yaguez-inc-mayaguez-6651')).then(r => r.text());
    check('ficha impar NO enseña el historial (control del experimento)', !impar.includes('id="historial"'), 'salió en el control');
  }
  // Y el sitemap no puede anunciar bajo /negocio/ lo que tiene ruta de salud: esa
  // URL redirige, y un sitemap que anuncia redirecciones se gasta el presupuesto de
  // rastreo. Eran 21 (medido el 1 sep): 11 ópticas, 6 fisiatras, 4 quiroprácticos,
  // todos colados por el acento o por el `fisiatra` que faltaba en 2 de los 3 mapas.
  // 19 de los 21 NO tienen NPI, así que se quedan en el Mapa: solo cambian de ruta.
  {
    const sm = await fetch(sinCache(BASE + '/sitemap.xml')).then(r => r.text());
    const colados = [
      'optima-chiropractic-dr-carlos-a-vega', 'centro-quiropractico-de-cabo-rojo',
      'dr-luis-del-cabo-rojo', 'optika-dra-joshara-cabo-rojo', 'optica-perichi',
      'dr-roberto-garcia-rivera-fisiatra', 'quinones-fisiatra-san-german',
    ].filter(s => sm.includes(`/negocio/${s}<`));
    check('el sitemap no anuncia bajo /negocio/ lo que tiene ruta de salud',
          colados.length === 0, `${colados.length} colados: ${colados.join(', ')}`);
    // …y sí tiene que anunciarlos en su ruta buena (los 19 sin NPI son del Mapa).
    check('las ópticas y quiroprácticos locales siguen anunciados, en su ruta',
          sm.includes('/optica/dr-luis-del-cabo-rojo<') &&
          sm.includes('/quiropractico/centro-quiropractico-de-cabo-rojo<'),
          'se cayeron del sitemap en vez de moverse');
  }

  // Protección del 8 oct 2026: los rastreadores tumbaron la base. El Crawl-delay: 10
  // de robots.txt (api/sitemap.ts, robotsFor) es lo que los frena. Si alguien lo
  // quita en una "limpieza" de robots, este cotejo falla.
  for (const host of ['https://www.mapadecaborojo.com', 'https://registromedicopr.com']) {
    const rr = await fetch(sinCache(host + '/robots.txt'));
    const txt = rr.status === 200 ? await rr.text() : '';
    check(`robots.txt de ${host.replace('https://', '')} sigue trayendo Crawl-delay: 10`,
          rr.status === 200 && /^Crawl-delay:\s*10\s*$/mi.test(txt),
          `dio ${rr.status}${rr.status === 200 ? ' pero sin la línea Crawl-delay: 10' : ''}`);
  }
  // 16 nov 2026: sin AggregateRating en el JSON-LD (el rating viene copiado de Google;
  // misma regla del 8 sep 2026 de api/negocio.ts). Lo visible en pantalla no se mide aquí.
  {
    const rr = await fetch(sinCache(BASE + '/categoria/salud'));
    const html = rr.status === 200 ? await rr.text() : '';
    const n = (html.match(/AggregateRating/g) || []).length;
    check('/categoria/salud trae 0 apariciones de AggregateRating',
          rr.status === 200 && n === 0, `dio ${rr.status}, ${n} apariciones`);
  }
  // 16 nov 2026: el sitemap no anuncia feeds ni llms*.txt (no son páginas para el índice).
  {
    const sm = await fetch(sinCache(BASE + '/sitemap.xml')).then(r => r.text());
    const malos = ['/api/feed<', '/api/feed.json<', '/llms.txt<', '/llms-full.txt<']
      .filter(u => sm.includes(u));
    check('el sitemap no trae /api/feed, /api/feed.json, /llms.txt ni /llms-full.txt',
          malos.length === 0, `trae: ${malos.join(', ')}`);
  }
  await sinVeciNiNumero();
}

// 23 dic 2026 (Angel: "quita el Veci y el 787-417-7711 del Mapa y del Registro… Todo"):
// 1 página de cada plantilla de los 2 mapas de sitio, más las que no salen en ellos. Mira el
// HTML entero: texto, título, descripción, JSON-LD y etiquetas de compartir. Antes: 78 de 79.
const VECI = /\bVeci\b|417[-. ·)]*7711|\*7711/;
async function sinVeciNiNumero() {
  console.log('\nSin El Veci ni el 7711');
  const REG = 'https://registromedicopr.com', PSF = 'https://puertoricosinfiltros.com';
  const urls = [BASE, REG, PSF].flatMap(h => ['/', '/llms.txt', '/robots.txt'].map(r => h + r))
    .concat(['/3d', '/clasico', '/privacidad', '/nevera', '/facil', '/ia', '/llms-full.txt'].map(r => BASE + r))
    .concat(['/privacidad', '/remover', '/telefonos-muertos', '/demanda'].map(r => REG + r));
  for (const host of [BASE, REG]) {
    const sm = await fetch(sinCache(host + '/sitemap.xml')).then(r => r.text()).catch(() => '');
    const plantillas = new Map();
    for (const [, u] of sm.matchAll(/<loc>([^<]+)<\/loc>/g)) {
      const p = new URL(u).pathname.split('/').filter(Boolean);
      const k = `${p[0] || ''}#${p.length}`;
      if (!plantillas.has(k)) plantillas.set(k, u);
    }
    check(`el mapa de sitio de ${host.replace(/https?:\/\//, '')} trae plantillas (${plantillas.size})`, plantillas.size > 10);
    urls.push(...plantillas.values());
  }
  const con = [], caidas = [];
  const cola = [...new Set(urls)];
  const total = cola.length;
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let u; (u = cola.shift());) {
      try {
        const r = await fetch(sinCache(u), { signal: AbortSignal.timeout(30000) });
        const m = (await r.text()).match(VECI);
        if (r.status >= 500) caidas.push(`${u} dio ${r.status}`);
        else if (m) con.push(`${u} ("${m[0]}")`);
      } catch (e) { caidas.push(`${u}: ${e.message}`); }
    }
  }));
  check(`0 de ${total} páginas nombran a El Veci o el 7711`, con.length === 0, `${con.length}: ${con.slice(0, 8).join(' · ')}`);
  check('todas esas páginas respondieron', caidas.length === 0, caidas.slice(0, 5).join(' · '));
}

// ── Capa 2: el mapa, en un navegador de verdad. ──────────────────────────────
function buscarPlaywright() {
  const req = createRequire(import.meta.url);
  for (const p of ['playwright',
                   '/Users/angelfanderson/.claude/skills/gstack/node_modules/playwright']) {
    try { return req(p); } catch { /* siguiente */ }
  }
  return null;
}

async function capaMapa() {
  console.log('\nMapa 3D (navegador real, WebGL por software)');
  const pw = buscarPlaywright();
  if (!pw) {
    skip('no encontré playwright, el mapa no se probó');
    console.log('      → instala con: npm i -D playwright && npx playwright install chromium');
    return;
  }

  const browser = await pw.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errores = [];
    page.on('console', m => { if (m.type() === 'error') errores.push(m.text()); });
    page.on('pageerror', e => errores.push(String(e.message)));

    await page.goto(`${BASE}/3d`, { waitUntil: 'load', timeout: 45000 });

    const vivo = await page.evaluate(() => typeof map !== 'undefined' && !!map).catch(() => false);
    if (!vivo) {
      // Si cayó al fallback de "navegador viejo", el WebGL falló y la prueba
      // no probó nada. Eso es un fallo, no un skip: es el agujero de siempre.
      const txt = await page.textContent('body').catch(() => '');
      fail('el mapa arrancó', txt.includes('navegador más nuevo')
        ? 'cayó al fallback sin WebGL: la prueba no pudo mirar el mapa'
        : 'window.map no existe, el script murió antes');
      return;
    }

    await page.waitForFunction(() => typeof map !== 'undefined' && map.isStyleLoaded(), { timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(9000);   // que termine el vuelo a Cabo Rojo

    const est = await page.evaluate(() => {
      const capas = map.getStyle().layers.map(l => l.id);
      let pines = 0;
      try { pines = map.queryRenderedFeatures({ layers: ['dots'] }).length; } catch (e) {}
      const c = map.getCenter();
      return {
        capas: ['heat', 'glow', 'dots'].filter(id => capas.includes(id)),
        pines, lon: c.lng, lat: c.lat, zoom: map.getZoom(),
        tiempo: Array.from(document.querySelectorAll('.t-op')).map(b => b.textContent.trim()),
        inicio: /location\.href='\/'/.test(document.body.innerHTML) ||
                !!Array.from(document.querySelectorAll('button')).find(b => /Inicio/.test(b.textContent)),
        abiertosAhora: (typeof FEATS !== 'undefined' ? FEATS : []).filter(f => f.properties._op === 1).length,
      };
    });

    // El bug del 27 de julio: 'right' en addControl mató setupLayers() y el mapa
    // cargó sin una sola capa de datos. Esta línea sola lo habría agarrado.
    check('las capas de datos están montadas', est.capas.length === 3,
          `solo ${est.capas.join(', ') || 'ninguna'}`);
    check(`el mapa dibuja pines (${est.pines})`, est.pines > 100,
          `solo ${est.pines}: el mapa cargó vacío`);
    check('la cámara está sobre Cabo Rojo', est.lon > CR.lonMin && est.lon < CR.lonMax &&
          est.lat > CR.latMin && est.lat < CR.latMax,
          `quedó en ${est.lon.toFixed(3)},${est.lat.toFixed(3)} zoom ${est.zoom.toFixed(1)}`);
    check('el control de tiempo tiene sus 3 momentos', est.tiempo.length === 3,
          `encontré: ${est.tiempo.join(' / ') || 'ninguno'}`);
    check('hay camino de vuelta al inicio', est.inicio,
          'desde el mapa no se llega a la portada');

    // El 4D de verdad: cambiar el momento tiene que cambiar quién está abierto.
    const finde = await page.evaluate(async () => {
      const b = document.querySelector('.t-op[data-momento="finde"]');
      if (!b) return null;
      b.click();
      await new Promise(r => setTimeout(r, 1200));
      return (typeof FEATS !== 'undefined' ? FEATS : []).filter(f => f.properties._op === 1).length;
    });
    check('mover el mapa en el tiempo cambia lo que está abierto',
          finde !== null && finde !== est.abiertosAhora,
          `ahora ${est.abiertosAhora}, el finde ${finde}: el 4D no está moviendo nada`);

    const graves = errores.filter(e => !/favicon|Failed to load resource/i.test(e));
    check('la consola del mapa está limpia', graves.length === 0, graves.slice(0, 2).join(' | '));
  } finally {
    await browser.close();
  }
}

// ── ─────────────────────────────────────────────────────────────────────────
console.log(`\nPrueba de humo · ${BASE}`);
try {
  await capaHttp();
  await capaMapa();
} catch (e) {
  fail('la prueba se cayó sola', e.message);
}

console.log(`\n${pasadas} pasaron · ${fallos} fallaron · ${saltadas} saltadas`);
if (fallos) {
  console.log('\nNO DEPLOYES. Arregla lo de arriba primero.\n');
  process.exit(1);
}
console.log('\nTodo bien.\n');
