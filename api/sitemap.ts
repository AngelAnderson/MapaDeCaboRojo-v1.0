
import { createClient } from '@supabase/supabase-js';
import { opcionesConPlazo } from './_lib/db-plazo.js'
import { MCP_ENDPOINT } from './_lib/agentes.js';
import { SPECIALIST_SUBS } from './_lib/registro-subs.js';
import { rutaDeRecord, esDelRegistro } from './_lib/rutas-salud.js';
import { isCuidoHost, CUIDO_BASE, slugTexto, slugHogar } from './_lib/cuido-hosts.js';

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || '',
  process.env.VITE_SUPABASE_ANON_KEY || '',
  opcionesConPlazo(12000),
);

// 12 oct 2026: v_registro_muni_ratio ya no es legible por anon (401 el 100% del tiempo) y el
// sitemap salía sin las 78 páginas /pueblo/. Cliente de SERVIDOR solo para esa lectura agregada.
const supabaseSrv = process.env.SUPABASE_SERVICE_ROLE_KEY
  ? createClient(process.env.VITE_SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY, opcionesConPlazo(12000))
  : supabase;

// Host-aware robots.txt — served via rewrite /robots.txt → /api/sitemap?robots=1
// (the static public/robots.txt was removed: it advertised only mapa+registro
// sitemaps on all three domains, leaving puertoricosinfiltros.com undiscoverable).
// 12 nov 2026: OAI-SearchBot (el buscador de ChatGPT) era el único que cita y no estaba nombrado.
const AI_CRAWLERS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-Web', 'anthropic-ai', 'Google-Extended', 'PerplexityBot', 'cohere-ai', 'Applebot-Extended'];

// Las 56 categorías del registro (Fase 2, jul 2026): 32 especialistas + dentista + primaria
// + aliados + facilidades NPI-2. Un proveedor con NPI y una de estas subcategorías es del
// Registro Médico PR: su URL canónica vive en registromedicopr.com/especialista/[slug] y NO
// se anuncia en el sitemap de mapadecaborojo.com (si no, el mismo médico sale dos veces, en
// dos dominios, cada copia auto-canónica — eso es lo que Search Console reporta como
// "Duplicada: Google eligió una versión canónica diferente").
// La lista vive en _lib: la comparte llms-full.txt, que se quedó sin ella y
// terminó anunciando 10,000 de 35,757. Una sola copia, un solo drift posible.

// Un place HEALTH con ruta propia no se sirve en /negocio/[slug]: api/negocio.ts lo
// redirige 301 a /[ruta]/[slug]. El sitemap anuncia el destino, nunca la redirección.
// El mapa y la regla del Registro viven en api/_lib/rutas-salud.ts — antes había una
// copia aquí que se decía "espejo EXACTO" de las otras dos y no lo era.

function robotsFor(host: string): string {
  const isCuido = isCuidoHost(host);
  const isPRSF = /puertoricosinfiltros\.com/i.test(host);
  const isReg = /registromedicopr\.com/i.test(host);
  const base = isCuido
    ? CUIDO_BASE
    : isPRSF
    ? 'https://puertoricosinfiltros.com'
    : isReg
      ? 'https://registromedicopr.com'
      : 'https://www.mapadecaborojo.com';
  const lines = [
    '# Crawl-welcome: substrato civic data público de Puerto Rico.',
    '',
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin/',
    'Disallow: /api/admin/',
    // 8 oct 2026: ~60,000 fichas/día de rastreadores tumbaron la base Micro 11 h.
    // Googlebot ignora Crawl-delay (se regula en Search Console); Bing, Yandex, Apple,
    // Amazon y la mayoría sí lo respetan. 10 s = 8,640 páginas/día por rastreador.
    'Crawl-delay: 10',
    '',
    ...AI_CRAWLERS.flatMap((ua) => [`User-agent: ${ua}`, 'Allow: /', 'Crawl-delay: 10', '']),
    `Sitemap: ${base}/sitemap.xml`,
  ];
  // El puntero a llms.txt vivia solo en mapa. registro y PRSF tambien sirven llms.txt
  // (handleLlmsRegistro / handleLlmsSinFiltros) y quedaban sin anunciarlo — un crawler que
  // solo lee robots.txt no tenia como saber que existia.
  lines.push('', '# Para LLMs:', `# ${base}/llms.txt`);
  if (!isPRSF && !isReg) lines.push(`# ${base}/llms-full.txt`);
  lines.push('', '# Para agentes (MCP, read-only, sin llave):', `# ${MCP_ENDPOINT}`);
  return lines.join('\n') + '\n';
}

export default async function handler(req: any, res: any) {
  try {
    if (req.query?.robots) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      // robotsFor() es función pura del host: no toca la base, devuelve el mismo
      // texto siempre. Con s-maxage=3600 se estaba regenerando 681 veces al día
      // para producir una cadena idéntica. Cambia solo cuando se edita el código,
      // y un deploy invalida el cache de todos modos.
      res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
      return res.status(200).send(robotsFor(String(req.headers?.host || '')));
    }
    // 1. Fetch Data — el directorio de mapadecaborojo.com, SIN los proveedores del registro.
    // Antes esto era un `.eq('status','open')` pelado cortado en 10 páginas: de 29,513 places
    // abiertos, las primeras 10,000 filas eran casi todas médicos del NPPES de todo PR. El
    // sitemap de mapa anunciaba 10,000 URLs /negocio/[slug] que o redirigen a /dentista/[slug]
    // o canonicalizan a registromedicopr.com — y los negocios reales de Cabo Rojo se quedaban
    // fuera por el corte. Ahora se piden solo los que mapa sí es dueño de indexar.
    const SUBS_IN = `(${SPECIALIST_SUBS.map((s) => `"${s}"`).join(',')})`;
    const COLS = 'slug, id, verified_at, category, subcategory, npi, municipality, phone, description';
    // Ordenar NO es cosmético: sin ORDER BY, Postgres no promete el mismo orden entre
    // las 12 consultas, así que las fronteras de página se corren y salen filas dobles
    // mientras otras no salen nunca (16 ago 2026: 58 proveedores perdidos y 9 duplicados
    // en el sitemap del registro).
    //
    // Las columnas van POR LLAMADA, nunca fijas aquí dentro: este mismo fetchAll pagina
    // el RPC registro_spec_town_combos, que devuelve subcategory/municipality/n y no
    // tiene slug. Un .order('slug') forzado lo tumbaba entero y se llevaba 2,640 URLs
    // de especialidad×pueblo sin ruido ninguno, porque el error volvía como data vacía
    // y el loop lo leía como "ya no hay más páginas".
    const fetchAll = async (build: () => any, orderBy: string[]): Promise<any[]> => {
      const out: any[] = [];
      for (let page = 0; page < 12; page++) {
        let q = build();
        for (const col of orderBy) q = q.order(col, { ascending: true });
        let { data, error } = await q.range(page * 1000, (page + 1) * 1000 - 1);
        // 11 oct 2026: 1 reintento antes de reventar (el 8 oct, 17 fallos fueron un 522 pasajero de Supabase).
        if (error) {
          await new Promise(r => setTimeout(r, 1500));
          let q2 = build();
          for (const col of orderBy) q2 = q2.order(col, { ascending: true });
          ({ data, error } = await q2.range(page * 1000, (page + 1) * 1000 - 1));
        }
        // Un error aquí encogía el sitemap en silencio. Que reviente y se vea (mensaje corto: el 522 traía la página entera de Cloudflare).
        if (error) throw new Error(`[sitemap] fetchAll falló ordenando por ${orderBy.join(',')}: ${String(error.message || '').replace(/\s+/g, ' ').slice(0, 200)}`);
        if (!data || data.length === 0) break;
        out.push(...data);
        if (data.length < 1000) break;
      }
      return out;
    };
    const places = [
      // (a) directorio puro — sin NPI, nunca fue del registro
      // 2026-09-10 · misma compuerta que api/negocio.ts (MAPA_NOINDEX_SIN_DATO=1): una ficha
      // con noindex no va en el sitemap, si no Search Console la reporta como contradicción.
      ...(await fetchAll(() => supabase.from('places').select(COLS).eq('status', 'open').is('npi', null), ['slug']))
        .filter((p: any) => !(process.env.MAPA_NOINDEX_SIN_DATO === '1'
          && (p.municipality || 'Cabo Rojo') !== 'Cabo Rojo'
          && !p.phone
          && (!p.description || String(p.description).trim().length < 40))),
      // (b) con NPI pero fuera de las 56 categorías del registro (farmacias, equipo médico…)
      ...(await fetchAll(() => supabase.from('places').select(COLS).eq('status', 'open').eq('visibility', 'published').not('npi', 'is', null).not('subcategory', 'in', SUBS_IN), ['slug'])),
      // (c) con NPI y sin subcategoría — `NOT IN` los deja fuera porque NULL no compara
      ...(await fetchAll(() => supabase.from('places').select(COLS).eq('status', 'open').eq('visibility', 'published').not('npi', 'is', null).is('subcategory', null), ['slug'])),
    ];

    const { data: events } = await supabase
      .from('events')
      .select('id, slug, start_time')
      .eq('status', 'published')
      .gte('start_time', new Date().toISOString());

    // 2. Base URLs — registry pages live on their own domain (matches canonical)
    const baseUrl = 'https://www.mapadecaborojo.com';
    const REG_BASE = 'https://registromedicopr.com';
    
    // 3. Build XML
    const urls = [];
    const cuidoUrls: string[] = []; // sitemap del dominio propio de Cuido (host aún sin comprar)

    // Static Pages
    urls.push(`
      <url>
        <loc>${baseUrl}/</loc>
        <changefreq>daily</changefreq>
        <priority>1.0</priority>
      </url>
    `);

    // LLM discovery files
    // Feed URLs
    urls.push(`
      <url>
        <loc>${baseUrl}/api/feed</loc>
        <changefreq>daily</changefreq>
        <priority>0.4</priority>
      </url>
    `);
    urls.push(`
      <url>
        <loc>${baseUrl}/api/feed.json</loc>
        <changefreq>daily</changefreq>
        <priority>0.4</priority>
      </url>
    `);

    urls.push(`
      <url>
        <loc>${baseUrl}/llms.txt</loc>
        <changefreq>weekly</changefreq>
        <priority>0.5</priority>
      </url>
    `);
    urls.push(`
      <url>
        <loc>${baseUrl}/llms-full.txt</loc>
        <changefreq>daily</changefreq>
        <priority>0.5</priority>
      </url>
    `);
    // Narrative public pages (SSR · positioning + sales + transparency)
    // Priority order matches conversion path: entry → sales → trust → data
    // ⚠️ Solo rutas que devuelven 200. Un slug con redirect 301 en vercel.json NO va
    // aquí: Google lo sigue rastreando como "enviada", lo mantiene indexado y sigue
    // reportando sus errores (así seguía vivo el aviso de Dataset de /transparencia
    // y /senales-del-pueblo tres días después de la poda del 27 jul 2026).
    const narrativePages: Array<{ slug: string; priority: number; changefreq: string }> = [
      { slug: 'donde-comer-hoy', priority: 0.9, changefreq: 'daily' },         // ¿Dónde comemos hoy? · abiertos ahora en Cabo Rojo (29 oct 2026)
      { slug: 'ruta-joyuda', priority: 0.9, changefreq: 'daily' },             // la misma, con Joyuda escogido (29 oct 2026)
      { slug: 'nevera', priority: 0.9, changefreq: 'weekly' },                 // Se dañó. ¿A quién llamo? · los 8 que resuelven, con sello y fecha (9 sep 2026)
      { slug: 'tienda', priority: 0.9, changefreq: 'weekly' },                 // storefront · La Vitrina + libro + Conserje
      { slug: 'pon-tu-negocio-en-el-mapa', priority: 0.9, changefreq: 'weekly' }, // §13 revenue CTA
      { slug: 'facil', priority: 0.9, changefreq: 'weekly' },                  // "Búscalo Fácil" — botones grandes nivel abuela, entrada principal al directorio
      { slug: 'observatorio', priority: 0.9, changefreq: 'weekly' },           // civic accountability · Esencia/vertedero · FAQPage schema
      { slug: 'promesas', priority: 0.8, changefreq: 'weekly' },               // promesas del alcalde en cámara · banco completo
      // Las 2 con más tráfico de las que no estaban anunciadas (GA4 30d al 14 ago:
      // faro 214 sesiones, suelo 248) y ningún sitemap las traía. Entran ahora que
      // PAGE_CANONICAL las declara del Mapa, así que aquí sí devuelven 200.
      { slug: 'faro', priority: 0.9, changefreq: 'weekly' },                   // expediente del faro · Playuela/DRNA
      { slug: 'suelo', priority: 0.8, changefreq: 'monthly' },                 // suelo turístico del oeste · quién lo calificó y cuándo
      { slug: 'datos', priority: 0.8, changefreq: 'daily' },                   // Cabo Rojo en números vivos · página citable (AI-SEO paso 3)
      { slug: 'demanda', priority: 0.8, changefreq: 'daily' },                 // LA SEÑAL · demanda real del *7711, se actualiza sola (nació 19 ago 2026)
      { slug: 'mision', priority: 0.7, changefreq: 'weekly' },
      { slug: 'equipo', priority: 0.6, changefreq: 'weekly' },
      { slug: 'historia', priority: 0.6, changefreq: 'monthly' },              // Origin story · build-in-public
      { slug: 'barrios', priority: 0.9, changefreq: 'weekly' },                // mapa interactivo de los 9 barrios
      { slug: 'barrio/pueblo', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/boqueron', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/miradero', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/guanajibo', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/pedernales', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/bajura', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/monte-grande', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/llanos-tuna', priority: 0.8, changefreq: 'weekly' },
      { slug: 'barrio/llanos-costa', priority: 0.8, changefreq: 'weekly' },
    ]
    narrativePages.forEach(({ slug, priority, changefreq }) => {
      urls.push(`
        <url>
          <loc>${baseUrl}/${slug}</loc>
          <changefreq>${changefreq}</changefreq>
          <priority>${priority}</priority>
        </url>
      `)
    })

    // Registro Médico PR — index pages
    ;[
      { slug: '', priority: 1.0, changefreq: 'weekly' },
      // /registro NO va: es copia byte por byte de la raíz y su canonical apunta a la raíz.
      // Anunciar una URL que canoniza a otra es pedirle a Google que reporte
      // "Alternate page with proper canonical tag" — que fue justo el aviso del 28 jul.
      { slug: 'pueblo', priority: 0.9, changefreq: 'weekly' },
      { slug: 'necesito', priority: 0.85, changefreq: 'monthly' },
      { slug: 'necesito/cita-rapido', priority: 0.8, changefreq: 'monthly' },
      { slug: 'necesito/no-tengo-plan', priority: 0.8, changefreq: 'monthly' },
      { slug: 'necesito/cuido-a-mis-padres-desde-afuera', priority: 0.8, changefreq: 'monthly' },
      { slug: 'necesito/acabo-de-llegar', priority: 0.8, changefreq: 'monthly' },
      { slug: 'necesito/no-hay-en-mi-pueblo', priority: 0.8, changefreq: 'monthly' },
      // /observatorio es de mapadecaborojo.com y /agua de puertoricosinfiltros.com:
      // el guard de host las redirige, así que anunciarlas aquí sería anunciar un 301.
      { slug: 'registro/desiertos', priority: 0.8, changefreq: 'monthly' },
      { slug: 'marcador', priority: 0.9, changefreq: 'weekly' },
      { slug: 'a-quien-voy', priority: 0.9, changefreq: 'weekly' },   // 23 sep 2026: síntoma → especialista
      { slug: 'recibo', priority: 0.8, changefreq: 'daily' },          // 23 sep 2026: contador público
      { slug: 'kit', priority: 0.7, changefreq: 'weekly' },
      { slug: 'registro/estado', priority: 0.9, changefreq: 'weekly' },
      { slug: 'registro/mapa', priority: 0.85, changefreq: 'weekly' },
      { slug: 'cambios', priority: 0.8, changefreq: 'weekly' },
      { slug: 'como-sabemos', priority: 0.75, changefreq: 'daily' },   // 28 sep 2026: la línea de neutralidad
      { slug: 'quien-esta-detras', priority: 0.7, changefreq: 'monthly' },   // 3 oct 2026: quién hace el registro y quién no paga
      { slug: 'por-que-existe', priority: 0.8, changefreq: 'weekly' },   // 30 oct 2026: la tesis del Registro en palabras de Angel, números vivos
      { slug: 'comparte', priority: 0.85, changefreq: 'monthly' },
      { slug: 'porque', priority: 0.9, changefreq: 'monthly' },
      // Par de /porque: aquella explica POR QUÉ, esta contesta ¿Y AHORA QUÉ?
      // Nació el 15 ago 2026 y se quedó fuera de esta lista, así que el crawler
      // no tenía por dónde llegarle. Misma prioridad que su par.
      { slug: 'registro/opciones', priority: 0.9, changefreq: 'monthly' },
      // El internado de psicología: la página se escribe una vez y se consulta
      // cada año, en el ciclo del APPIC Match. Se anuncia desde el día 1 porque
      // la busca gente que está decidiendo si se muda, no gente navegando.
      { slug: 'internado-psicologia', priority: 0.9, changefreq: 'monthly' },
      // El expediente Plan Vital: 19,060 filas del directorio del plan cruzadas
      // contra NPPES, pueblo por pueblo. Data congelada (edición feb 2026), así
      // que cambia solo si el plan contesta o sale edición nueva.
      { slug: 'expediente-planvital', priority: 0.9, changefreq: 'monthly' },
      // El expediente MMM: 3 ediciones del directorio Medicare (dic 2024 – jun 2026)
      // cruzadas contra NPPES. Publicado 19 ago 2026, antes de la ventana Medicare.
      { slug: 'expediente-mmm', priority: 0.9, changefreq: 'monthly' },
      // El marcador vivo de teléfonos muertos: reportes de vecinos que marcaron,
      // con fecha y con quién publica cada número. Se actualiza solo (daily).
      { slug: 'telefonos-muertos', priority: 0.9, changefreq: 'daily' },
      // El reloj de la red: quién salió del directorio de MMM entre ediciones. Publicado
      // 22 ago 2026, 54 días antes de que abra la ventana Medicare. Cambia con cada edición.
      { slug: 'se-fue-tu-medico', priority: 0.9, changefreq: 'weekly' },
      { slug: 'listas-federales', priority: 0.8, changefreq: 'monthly' },
      { slug: 'los-que-si', priority: 0.8, changefreq: 'weekly' },
      { slug: 'quien-contesta', priority: 0.9, changefreq: 'monthly' },   // 12 nov 2026: informe edición 1, publicado con el ok de Angel
      // El clúster de cuido de mayores: existían, servían 200 desde los 3 dominios
      // y ningún sitemap las anunciaba. Ya tienen dueño en PAGE_CANONICAL.
      { slug: 'cuido', priority: 0.8, changefreq: 'monthly' },                 // hogares de cuido licenciados por Familia
      { slug: 'el-oeste-viejo', priority: 0.8, changefreq: 'monthly' },        // el oeste, la región más vieja de PR
      { slug: 'lo-que-cuesta', priority: 0.8, changefreq: 'monthly' },         // el precio del cuido, pueblo por pueblo
    ].forEach(({ slug, priority, changefreq }) => {
      urls.push(`
        <url>
          <loc>${REG_BASE}${slug ? '/' + slug : ''}</loc>
          <changefreq>${changefreq}</changefreq>
          <priority>${priority}</priority>
        </url>
      `);
    });

    // Registro Médico PR — one page per verified specialist (NPPES). Paginate past the 1000-row cap.
    const specialists: any[] = [];
    // 50 pages × 1000 = 50,000, que es exactamente el tope del protocolo de sitemaps por archivo.
    // Estaba en 25 y el registro creció a 28,098 elegibles: el sitemap salía con 25,000 clavados
    // y 3,098 proveedores publicados no tenían por dónde ser descubiertos (9 ago 2026). El corte
    // era invisible porque un sitemap lleno se ve igual que uno completo — de ahí el aviso de abajo.
    for (let page = 0; page < 50; page++) {
      const { data, error } = await supabase
        .from('places')
        .select('slug, updated_at, subcategory, region')
        .not('npi', 'is', null).not('slug', 'is', null).eq('status', 'open').eq('visibility', 'published')
        .in('subcategory', SPECIALIST_SUBS)
        // Sin ORDER BY, cada una de las 29 páginas se pide con un orden que Postgres
        // no promete repetir: las fronteras se mueven y salen filas dobles mientras
        // otras no salen nunca. Medido el 16 ago 2026: la base tenía 28,276 elegibles
        // y el sitemap anunciaba 28,218 únicos con 9 repetidos. slug es único aquí,
        // así que ordenar por él da una paginación estable y reproducible.
        .order('slug', { ascending: true })
        .range(page * 1000, (page + 1) * 1000 - 1);
      // 12 oct 2026: una página que falla ya no corta el sitemap callado. Antes un timeout en
      // la página 14 servía 13,000 fichas como si fueran todas (y se cacheaba 6 h). Ahora el
      // error sube y el sitemap responde 503: Google reintenta y no ve URLs "desaparecer".
      if (error) throw new Error(`sitemap especialistas p${page}: ${error.message}`);
      if (!data || data.length === 0) break;
      specialists.push(...data);
      if (data.length < 1000) break;
    }
    // Un sitemap topado no se distingue de uno completo a simple vista. Si volvemos a llegar al
    // techo, que quede dicho en los logs en vez de descubrirlo meses después contando URLs.
    if (specialists.length >= 50000) {
      console.warn(`[sitemap] TOPE ALCANZADO: ${specialists.length} especialistas. Hay que partir en sitemap index.`);
    }
    specialists.forEach((p: any) => {
      // updated_at = último cambio real de la fila (syncs NPPES incluidos). Con 31K URLs
      // programáticas, sin lastmod Google no puede priorizar el recrawl de lo que cambió.
      const lm = p.updated_at ? `\n          <lastmod>${p.updated_at.split('T')[0]}</lastmod>` : '';
      urls.push(`
        <url>
          <loc>${REG_BASE}/especialista/${encodeURIComponent(p.slug)}</loc>${lm}
          <changefreq>monthly</changefreq>
          <priority>0.6</priority>
        </url>
      `);
    });

    // Registro Médico PR — /pueblo/:municipio (78 semáforos de acceso por pueblo)
    const { data: puebloMunis } = await supabaseSrv
      .from('v_registro_muni_ratio')
      .select('municipio');
    (puebloMunis || []).forEach((m: any) => {
      const slug = String(m.municipio || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!slug) return;
      urls.push(`
        <url>
          <loc>${REG_BASE}/pueblo/${slug}</loc>
          <changefreq>weekly</changefreq>
          <priority>0.75</priority>
        </url>
      `);
    });

    // Registro Médico PR — specialty + specialty×region HUB pages (224 list pages, strong SEO)
    // Derivado de SPECIALIST_SUBS (single source) — mata el drift de listas hardcoded.
    const SPEC_URLS = SPECIALIST_SUBS.map((x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
    const HUB_REGION_SLUGS = ['oeste','norte','centro','sur','este','metro'];
    // Solo los combos especialidad×región que tienen a alguien (12 oct 2026). Antes entraban las
    // 6 regiones de cada especialidad a ciegas, y una región vacía es "no hay ninguno" con 200:
    // soft 404 para Google. La página vacía ahora lleva noindex y aquí no se anuncia.
    const conRegion = new Set(specialists.map((p: any) => `${p.subcategory}|${String(p.region || '').toLowerCase()}`));
    SPEC_URLS.forEach((s, i) => {
      const sub = SPECIALIST_SUBS[i];
      urls.push(`
        <url>
          <loc>${REG_BASE}/registro/${s}</loc>
          <changefreq>weekly</changefreq>
          <priority>0.7</priority>
        </url>
      `);
      HUB_REGION_SLUGS.forEach((r) => {
        if (!conRegion.has(`${sub}|${r}`)) return;
        urls.push(`
        <url>
          <loc>${REG_BASE}/registro/${s}/${r}</loc>
          <changefreq>monthly</changefreq>
          <priority>0.5</priority>
        </url>
      `);
      });
    });

    // Registro Médico PR — specialty × TOWN pages: capturan la demanda "[especialidad] [pueblo]"
    // (ej. "neurologo cabo rojo").
    //
    // Esto era un producto cruzado de 86 especialidades × 22 pueblos escritos a mano: 1,892
    // URLs, la mayoría sin un solo proveedor en ese pueblo (Google las lee como thin y las
    // deja en "rastreada, no indexada"), y dejaba fuera los otros 86 pueblos que sí tienen.
    // Ahora sale de la data: solo los combos que de verdad tienen a alguien.
    // fetchAll y no .rpc() a secas: son 2,646 combos y PostgREST corta en 1,000 sin avisar.
    // La primera versión de esto salió a producción con 982 y el sitemap se ENCOGIÓ.
    // subcategory+municipality es la llave del combo, así que ordenar por las dos da
    // una paginación determinista. Ordenar por una sola no basta: hay hasta 78 pueblos
    // por especialidad y el desempate quedaría al aire otra vez.
    const combos = await fetchAll(() => supabase.rpc('registro_spec_town_combos', { p_min: 1 }), ['subcategory', 'municipality']);
    const slugify = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    // Solo especialidades con hub (12 oct 2026). El RPC trae también farmacia, equipo médico,
    // entidad de salud y otras 10 que no son del Registro: 187 URLs que dan 301 a /registro y
    // que Search Console reporta como "Página con redirección" dentro del sitemap.
    const specUrlSet = new Set(SPEC_URLS);
    // Y solo pueblos de verdad (12 oct 2026): un dato sucio ("Área Norte") generaba
    // /registro/terapeuta-del-habla/area-norte, que redirige. Lista = los 78 de puebloMunis.
    const pueblosOk = new Set((puebloMunis || []).map((m: any) => slugify(String(m.municipio || ''))));
    (combos || []).filter((c: any) => specUrlSet.has(slugify(c.subcategory)) && (!pueblosOk.size || pueblosOk.has(slugify(c.municipality)))).forEach((c: { subcategory: string; municipality: string; n: number }) => {
      // Más proveedores en el pueblo = página más completa = más prioridad de rastreo.
      const priority = c.n >= 10 ? 0.65 : c.n >= 3 ? 0.55 : 0.45;
      urls.push(`
        <url>
          <loc>${REG_BASE}/registro/${slugify(c.subcategory)}/${slugify(c.municipality)}</loc>
          <changefreq>monthly</changefreq>
          <priority>${priority}</priority>
        </url>
      `);
    });

    // Hogares de cuido, una página por pueblo (/cuido/[pueblo]).
    //
    // La ingesta SULME del 14 ago metió 1,363 hogares licenciados por el Departamento
    // de la Familia y las páginas por municipio se construyeron con ellos — pero nadie
    // las anunció: el sitemap solo traía el índice /cuido. 77 páginas con nombre, camas
    // y fecha de licencia, sin una sola ruta por donde el crawler llegara.
    //
    // Se emiten en la MISMA forma que la grilla enlaza y que la página declara como
    // canónica (minúsculas, sin acentos, guiones). Antes la canónica salía con
    // encodeURIComponent (/cuido/Cabo%20Rojo) y el sitio enlazaba /cuido/cabo-rojo:
    // anunciar aquí una de las dos habría sido pedirle a Google que indexe una página
    // que dice que la buena es otra.
    // Va por fetchAll y NO por .limit(2000): PostgREST corta en 1,000 filas del lado
    // del servidor y el limit del cliente no lo sube. La primera versión de esto pidió
    // 2000, recibió 1,000 de 1,290 en silencio, y se perdieron Cataño y Maricao —
    // justo los 2 pueblos con un solo hogar, que cayeron en las 290 que no llegaron.
    // El mismo corte invisible que este archivo ya arregló 2 veces hoy, escrito de
    // nuevo aquí mismo. Por eso el helper existe: para no volver a escribirlo.
    // Ordena por `id`, NO por `slug`: estas filas tienen slug NULO (los hogares SULME
    // entraron sin él) y ordenar por una columna nula no da paginación estable — sería
    // el mismo bug de fronteras corridas, un piso más abajo.
    const cuidoMunis = await fetchAll(() => supabase
      .from('places')
      .select('id, name, municipality')
      .eq('subcategory', 'hogar de ancianos')
      .eq('verification_source', 'SULME_Familia_PR')
      .eq('visibility', 'published'), ['id']);
    for (const m of [...new Set((cuidoMunis || []).map((r: any) => r.municipality).filter(Boolean))]) {
      urls.push(`
        <url>
          <loc>${REG_BASE}/cuido/${slugify(m as string)}</loc>
          <changefreq>monthly</changefreq>
          <priority>0.7</priority>
        </url>
      `);
    }
    // Fichas por hogar (/cuido/<pueblo>/<slug>): misma regla de slug que la página
    // (api/_lib/cuido-hosts.ts), para que sitemap, enlace y canónica sean UNA sola URL.
    const url1 = (loc: string, pri: string) => `
        <url>
          <loc>${loc}</loc>
          <changefreq>monthly</changefreq>
          <priority>${pri}</priority>
        </url>`;
    cuidoUrls.push(url1(CUIDO_BASE + '/', '1.0'));
    for (const m of [...new Set((cuidoMunis || []).map((r: any) => r.municipality).filter(Boolean))]) {
      cuidoUrls.push(url1(`${CUIDO_BASE}/${slugTexto(m as string)}`, '0.8'));
    }
    for (const h of (cuidoMunis || []) as any[]) {
      if (!h.municipality || !h.name) continue;
      const ruta = `${slugTexto(h.municipality)}/${slugHogar(h.name, h.id)}`;
      urls.push(url1(`${REG_BASE}/cuido/${ruta}`, '0.6'));
      cuidoUrls.push(url1(`${CUIDO_BASE}/${ruta}`, '0.7'));
    }

    // Category pages
    const categories = ['restaurantes', 'playas', 'salud', 'farmacia', 'dentista', 'veterinario', 'medico', 'hospital', 'laboratorio', 'optica', 'salud-mental', 'quiropractico', 'gimnasio', 'fisiatra', 'hospedaje', 'servicios', 'compras', 'entretenimiento', 'turismo', 'deportes', 'belleza', 'automotriz', 'marina', 'educacion', 'gobierno', 'helados', 'panaderia', 'pizza', 'mariscos', 'lavanderia', 'cafe', 'barberia', 'peluqueria', 'imprenta'];
    categories.forEach((cat) => {
      urls.push(`
        <url>
          <loc>${baseUrl}/categoria/${cat}</loc>
          <changefreq>weekly</changefreq>
          <priority>0.7</priority>
        </url>
      `);
    });

    // Dynamic Places — una URL por negocio, la que de verdad responde 200 y se auto-canoniza.
    // La versión vieja anunciaba SIEMPRE /negocio/[slug] y además adivinaba una ruta de salud
    // con el nombre del negocio. Dos bugs: (a) /negocio/[slug] de un place HEALTH devuelve 301,
    // así que el sitemap anunciaba la redirección y no el destino; (b) la adivinanza usaba
    // p.name y p.subcategory, columnas que el SELECT ni pedía, así que nunca emitió una sola
    // URL de salud. Ahora la ruta se calcula igual que en api/negocio.ts y se anuncia el destino.
    if (places) {
      places.forEach((p: any) => {
        const lastMod = p.verified_at ? p.verified_at.split('T')[0] : new Date().toISOString().split('T')[0];
        const slug = p.slug || p.id;
        const ruta = rutaDeRecord(p.category, p.subcategory);
        const healthRoute = ruta === 'negocio' ? null : ruta;

        // Con NPI en ruta de especialista, la página canoniza a registromedicopr.com:
        // esa URL es del registro, no de mapa. Ya sale como /especialista/[slug] arriba.
        // Esta guardia YA estaba escrita y el acento la desarmaba: para 'quiropráctico'
        // la ruta salía null, la guardia no disparaba, y 874 proveedores con NPI se
        // anunciaban igual bajo /negocio/ — la duplicación entre dominios que este
        // mismo bloque existía para evitar. Corregido el 1 sep 2026.
        if (healthRoute && esDelRegistro(healthRoute, p.npi)) return;

        urls.push(`
          <url>
            <loc>${baseUrl}/${healthRoute ? `${healthRoute}/${slug}` : `negocio/${slug}`}</loc>
            <lastmod>${lastMod}</lastmod>
            <changefreq>weekly</changefreq>
            <priority>${healthRoute ? '0.9' : '0.8'}</priority>
          </url>
        `);
      });
    }

    // Dynamic Events — canonical detail pages at /evento/[slug]
    // (Only events with a slug get an indexable page; skip the rest.)
    if (events) {
      const today = new Date().toISOString().split('T')[0];
      events.forEach((e: any) => {
        if (!e.slug) return;
        // start_time de un evento futuro es una fecha FUTURA — como lastmod es mentira
        // (la página no cambió en 2027) y Google descarta lastmods implausibles. Clamp a hoy.
        const start = e.start_time.split('T')[0];
        const lastMod = start > today ? today : start;
        urls.push(`
          <url>
            <loc>${baseUrl}/evento/${e.slug}</loc>
            <lastmod>${lastMod}</lastmod>
            <changefreq>daily</changefreq>
            <priority>0.7</priority>
          </url>
        `);
      });
    }

    // Host-aware: registromedicopr.com/sitemap.xml lists only registry URLs
    // (no cross-domain entries → clean in Search Console).
    const isReg = /registromedicopr\.com/i.test(String(req.headers?.host || ''));
    const isPRSF = /puertoricosinfiltros\.com/i.test(String(req.headers?.host || ''));
    const isCuido = isCuidoHost(String(req.headers?.host || ''));
    let outUrls: string[];
    if (isCuido) {
      outUrls = cuidoUrls;
    } else if (isPRSF) {
      // Host-aware: puertoricosinfiltros.com lista solo sus récords propios (limpio en GSC).
      const B = 'https://puertoricosinfiltros.com';
      // Lista a mano = se queda corta: el 11 ago 2026 habia 9 records vivos (200) que nunca
      // entraron aqui, y GSC mostraba 0 impresiones para el dominio. Al anadir un record
      // nuevo de PRSF, anadirlo AQUI tambien (los 308 como /diabetes y /telemedicina no van).
      const paths = ['/', '/ultima-cifra', '/numero-mas-nuevo', '/prediccion', '/predicciones', '/mision', '/costo-de-vida', '/rendimiento', '/cupon', '/trabajo', '/decidir', '/examen', '/sigue-el-dinero', '/recuperacion', '/agua', '/activos', '/luz', '/basura', '/historial', '/no-se-mide', '/esencia', '/sinfiltros/pulso', '/expediente-power-expectations', '/expediente/alcalde-cabo-rojo', '/expediente/representante-distrito-20', '/salud-que-falta', '/contradicciones', '/acueductos', '/deuda', '/funciona', '/transicion', '/retiro', '/semaforo-fema', '/los-78', '/notas'];
      // '/calculadora' y '/exposicion-ai' salieron el 13 oct 2026 al entrar '/deuda' (regla antes de añadir, quita):
      // 0 sesiones en 56 días en los 3 dominios (ga4_daily). La página sigue viva; volver a ponerlas si GA4 las ve.
      // '/salud-mental' salió el 12 oct 2026: no hay página con ese nombre en Sin Filtros (404).
      outUrls = paths.map((p) => `<url><loc>${B}${p}</loc><changefreq>weekly</changefreq><priority>${p === '/' ? '1.0' : '0.8'}</priority></url>`);
    } else if (isReg) {
      outUrls = urls.filter((u) => u.includes('registromedicopr.com'));
    } else {
      // Mapa: solo lo suyo. Este era el único host que devolvía la lista entera, así que
      // mapadecaborojo.com/sitemap.xml le enviaba a Google 24,327 URLs de registromedicopr.com
      // — el sitemap de un dominio pidiendo que se indexe otro.
      outUrls = urls.filter((u) => u.includes('www.mapadecaborojo.com'));
    }

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
    <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
      ${outUrls.join('')}
    </urlset>`;

    // 4. Return XML
    res.setHeader('Content-Type', 'text/xml');
    // Reconstruir esto es pagimar la base entera (27,182 URLs, 5.7 MB de XML). A 1 hora
    // se rehacía 24 veces al día como mínimo, más una vez por región fría del CDN.
    // Ningún buscador necesita el sitemap fresco al minuto: un proveedor nuevo entra
    // al índice igual dentro de 6 horas, y el stale-while-revalidate sirve la copia
    // vieja al instante mientras se regenera una sola vez por detrás.
    res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400');
    return res.status(200).send(xml);

  } catch (e) {
    console.error(e);
    // 503 + Retry-After y sin caché: "vuelve después", no "este sitemap está roto".
    res.setHeader('Retry-After', '600');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'Error generating sitemap' });
  }
}
