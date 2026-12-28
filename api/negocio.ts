import { hojaLlamadaScript } from './_lib/hoja-llamada.js'
import { createClient } from '@supabase/supabase-js';
import { opcionesConPlazo } from './_lib/db-plazo.js'
import { correctButtonHtml } from './_lib/correct-button.js';
import { bloqueProcedencia, paginaLd, ldScript, CATEGORIA_ENLACE_ES, procedenciaSello, fechaCortaAT } from './_lib/procedencia.js';
import { slugVivoPara } from './_lib/redirect-archivada.js';
import { fueRemovidoAPeticion, responderRemovidoNegocio } from './_lib/removido.js';
import { rutaDeRecord, destinoRegistro } from './_lib/rutas-salud.js';
import { etiquetaSub, agrupaHorario, parrafos } from './_lib/etiquetas.js';
import { salaDe, salaHtml, SALA_CSS, SALA_LETRA } from './_lib/sala-emergencias.js';

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || '',
  process.env.VITE_SUPABASE_ANON_KEY || '',
  opcionesConPlazo(8000),
);

async function logApiCall(endpoint: string, method: string | null, query: string | null, userAgent: string | null, ip: string | null, responseCount: number | null, referrer?: string | null) {
  try {
    await supabase.from('api_logs').insert({
      endpoint,
      method,
      query,
      user_agent: (userAgent || '').substring(0, 500),
      ip: (ip || '').substring(0, 45),
      response_count: responseCount,
      referrer: (referrer || '').substring(0, 500) || null
    });
  } catch {} // fire-and-forget, never block the response
}

function esc(str: string | null | undefined): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// `opening_hours.structured` ships as an ARRAY of {day:0-6, open, close, isClosed}
// (day 0 = domingo) on 938 of 938 rows that carry hours — it is what the Google
// Places import writes. Every consumer here read it as an object keyed by Spanish
// day name, which no row has ever used. Consequences, all confirmed live on
// 2026-08-17 at /negocio/banco-popular-…: the schedule rendered as "0: 08:00 –
// 16:00" (the array index printed as the day), the JSON-LD emitted the invalid
// `openingHours: ["0 08:00-16:00", …]` so Google could not build an hours rich
// result, and isOpenNow's day-name lookup could never hit, so all 923 published
// businesses with real hours displayed "Cerrado ahora" around the clock.
// Normalize once, here, and accept both shapes.
const DAY_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const DAY_ABBR = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY_INDEX: Record<string, number> = {
  domingo: 0, lunes: 1, martes: 2, miercoles: 3, 'miércoles': 3, jueves: 4, viernes: 5, sabado: 6, 'sábado': 6,
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};

// → { 0..6: {open, close} }, only days that actually open.
function normalizeHours(opening_hours: any): Record<number, { open: string; close: string }> | null {
  const s = opening_hours?.structured;
  if (!s || typeof s !== 'object') return null;
  const out: Record<number, { open: string; close: string }> = {};
  const entries: Array<[string, any]> = Array.isArray(s)
    ? s.map((v: any) => [String(v?.day ?? ''), v])
    : Object.entries(s);
  for (const [key, val] of entries) {
    if (!val || typeof val !== 'object' || val.isClosed === true || !val.open) continue;
    const idx = /^[0-6]$/.test(key) ? Number(key) : DAY_INDEX[key.toLowerCase()];
    if (idx === undefined) continue;
    out[idx] = { open: String(val.open), close: String(val.close || val.open) };
  }
  return Object.keys(out).length ? out : null;
}

// 'always_open' y '24_7' conviven en la data (1 fila y 12 al 17 ago 2026) porque
// entraron por importadores distintos. Este archivo solo miraba la primera, asi
// que los 12 negocios de 24 horas se renderizaban como si no tuvieran horario.
function esSiempreAbierto(opening_hours: any): boolean {
  const t = opening_hours?.type;
  return t === 'always_open' || t === '24_7' || opening_hours?.always_open === true;
}

// 24-dic-2026: los días iguales se juntan ("Lunes a viernes: 8 AM a 5 PM"). Devuelve líneas ya
// escapadas; vacío = no se sabe.
function formatHours(opening_hours: any): string[] {
  if (!opening_hours) return [];
  if (opening_hours.note) return [esc(opening_hours.note)];
  if (esSiempreAbierto(opening_hours)) return ['Abierto 24 horas'];
  const norm = normalizeHours(opening_hours);
  if (!norm) return [];
  const porDia: Record<number, string> = {};
  for (const [i, h] of Object.entries(norm)) porDia[Number(i)] = `${h.open} – ${h.close}`;
  const s = opening_hours.structured;
  if (Array.isArray(s)) for (const v of s) if (v?.isClosed === true && /^[0-6]$/.test(String(v.day)) && !porDia[v.day]) porDia[v.day] = 'cerrado';
  return agrupaHorario(porDia).map(esc);
}

// 14-oct-2026: 775 fichas publicadas traen en la columna de texto `hours` el horario de
// Google como JSON ({"monday": "8:30 AM – 5:00 PM", "saturday": "Closed"}) y la ficha lo
// imprimía crudo, con llaves y comillas en inglés. Si `hours` es ese JSON, se escribe en
// español (lunes primero); si no, se respeta el texto libre ("Por cita", "Lun a Vie 8am").
function horasTexto(hours: string): string[] {
  const t = hours.trim();
  if (!t.startsWith('{')) return t ? [esc(t)] : [];
  let o: Record<string, unknown>;
  try { o = JSON.parse(t); } catch { return [esc(t)]; }
  if (!o || typeof o !== 'object') return [esc(t)];
  const porDia: Record<number, string> = {};
  for (const [k, v] of Object.entries(o)) {
    const idx = DAY_INDEX[k.toLowerCase()];
    if (idx === undefined || typeof v !== 'string' || !v.trim()) continue;
    porDia[idx] = v.trim();
  }
  return agrupaHorario(porDia).map(esc);
}

// Cuarentena visible (2026-08-21). El bot ya avisaba al proximo que TEXTEA
// (search.ts usa caveatTelReportado), pero mapadecaborojo.com no leia
// places.dato_reportado: cero referencias en todo el repo. O sea que el vecino
// corregia el directorio, el Veci le daba las gracias, y la ficha le seguia
// dando el numero malo al proximo que llegaba por Google, que es justo donde
// estan los clics. Esto cierra esa milla.
//
// Reglas de la nota (no negociables):
//  - Se atribuye y se fecha. Es "un vecino reporto el DD/MM/AAAA", nunca
//    "este telefono no sirve". Un reporte no es una verificacion nuestra.
//  - El derecho a replica NO usa keyword. "CORREGIR" existe en el router
//    (handler.ts ~L2503) pero escribe a loquehayhoy_corrections, que es el
//    tablero de loquehayhoy.com, no el directorio: mandaria al dueno al carril
//    equivocado. Un numero pelado siempre llega. Regla: una keyword en un CTA
//    se verifica contra intent.ts antes de publicarla, o no se publica.
//  - Lleva derecho a replica en la misma linea: publicamos un senalamiento
//    sobre un negocio con nombre, asi que el dueno tiene como responder ahi
//    mismo, sin buscar a nadie.
//  - Caduca sola: se cae si alguien verifica la ficha despues del reporte
//    (last_verified_at > dato_reportado.at) o a los 90 dias. Nadie limpia la
//    columna hoy, asi que la nota tiene que saber morirse.
//  - Reversible a mano tambien:
//    UPDATE places SET dato_reportado = NULL WHERE id = '<uuid>';
//  - No toca el JSON-LD telephone. Un reporte sin confirmar no borra el dato
//    de un negocio: le pone fecha y contexto.
const REPORTE_FRASE: Record<string, string> = {
  tel_no_sirve: 'que este número no está en servicio',
  nadie_contesta: 'que nadie contesta en este número',
  tel_equivocado: 'que este número está equivocado',
  cerro: 'que el negocio ya no está operando',
};

function avisoDatoReportado(dr: any, lastVerifiedAt?: string | null): { texto: string; esTel: boolean } | null {
  if (!dr || typeof dr !== 'object') return null;
  const tipo = String(dr.tipo || '');
  const frase = REPORTE_FRASE[tipo];
  if (!frase) return null;
  const reportadoEn = new Date(dr.at).getTime();
  // Nada limpia places.dato_reportado hoy: la columna es de solo escritura
  // (verificado 2026-08-21, cero UPDATE a NULL en todo el repo del bot). Sin
  // estas 2 puertas de salida, un negocio cargaria una advertencia publica para
  // siempre aunque el telefono ya estuviera bueno. La nota tiene que poder
  // caducar sola, porque el que la puso no la va a quitar.
  if (!isNaN(reportadoEn)) {
    // (1) Alguien verifico la ficha DESPUES del reporte. Ese es el unico
    //     evento que significa "ya lo chequeamos": la nota se cae.
    const verificadoEn = lastVerifiedAt ? new Date(lastVerifiedAt).getTime() : NaN;
    if (!isNaN(verificadoEn) && verificadoEn > reportadoEn) return null;
    // (2) Caducidad de 90 dias. Un reporte sin confirmar no se queda de por
    //     vida encima del nombre de un negocio.
    if (Date.now() - reportadoEn > 90 * 24 * 60 * 60 * 1000) return null;
  }
  let fecha = '';
  try {
    const d = new Date(dr.at);
    if (!isNaN(d.getTime())) {
      fecha = ` el ${fechaCortaAT(dr.at)}`;
    }
  } catch { /* sin fecha, la nota igual vale */ }
  return { texto: `Un vecino nos reportó${fecha} ${frase}. Todavía no lo hemos confirmado.`, esTel: tipo !== 'cerro' };
}

// The DB stores phones in E.164 (+17875551234). Showing that raw reads like a
// database dump to the business owner looking at their own listing. Display it
// the way a boricua writes it; the tel: href keeps the raw value.
function formatPhone(raw: string): string {
  const d = (raw || '').replace(/\D/g, '');
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  if (ten.length !== 10) return raw;
  return `${ten.slice(0, 3)}-${ten.slice(3, 6)}-${ten.slice(6)}`;
}

// Meta descriptions were built with esc() first and slice(0,160) after, so a hard
// cut could land inside an HTML entity (&amp; -> &am) or mid-word ("… · Datos").
// Cut the RAW text at a word boundary, then escape. Never the other way around.
function cutAtWord(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const i = cut.lastIndexOf(' ');
  return (i > 0 ? cut.slice(0, i) : cut)
    .replace(/[\s·,;:-]+$/, '')
    .replace(/\s+(y|e|o|u|de|del|en|el|la|los|las|con|para)$/i, '');
}

// `category` is an internal English enum. It was rendering verbatim on a
// Spanish-language page ("ACTIVITY" on a fishing charter).
const CATEGORY_LABELS: Record<string, string> = {
  FOOD: 'Comida', SERVICE: 'Servicio', SHOPPING: 'Tiendas', HEALTH: 'Salud',
  SIGHTS: 'Qué ver', BEAUTY: 'Belleza', CULTURE: 'Cultura', AUTO: 'Autos',
  ACTIVITY: 'Actividad', EDUCATION: 'Educación', LODGING: 'Hospedaje',
  NIGHTLIFE: 'Vida nocturna', BEACH: 'Playa', LOGISTICS: 'Náutico',
  GOVERNMENT: 'Gobierno', EMERGENCY: 'Emergencia', HISTORY: 'Historia',
  PROJECT: 'Proyecto',
};
function categoryLabel(place: any): string {
  if (place.subcategory) return etiquetaSub(place.subcategory);
  const key = (place.category || '').toUpperCase();
  return CATEGORY_LABELS[key] || 'Negocio';
}

function formatAmenity(amenities: any, key: string): string {
  if (!amenities || typeof amenities !== 'object') return 'No especificado';
  const val = amenities[key];
  if (val === true || val === 'yes' || val === 'Sí' || val === 'si') return 'Sí';
  if (val === false || val === 'no' || val === 'No') return 'No';
  if (typeof val === 'string') return esc(val);
  return 'No especificado';
}

// Real "abierto ahora": structured hours vs current time in Puerto Rico (AST, no DST).
// Returns null when hours are unknown (fall back to the status flag).
function isOpenNow(opening_hours: any): boolean | null {
  if (!opening_hours) return null;
  if (esSiempreAbierto(opening_hours)) return true;
  const norm = normalizeHours(opening_hours);
  if (!norm) return null;
  const now = new Date(Date.now() - 4 * 3600 * 1000); // UTC-4
  const today = norm[now.getUTCDay()];
  if (!today) return false;
  const toMin = (t: string) => {
    const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(t.trim());
    if (!m) return null;
    let h = parseInt(m[1], 10);
    if (m[3]) { const pm = m[3].toUpperCase() === 'PM'; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    return h * 60 + parseInt(m[2], 10);
  };
  const open = toMin((today as any).open), close = toMin((today as any).close);
  if (open === null || close === null) return null;
  const cur = now.getUTCHours() * 60 + now.getUTCMinutes();
  return close > open ? cur >= open && cur < close : cur >= open || cur < close; // handles overnight
}

// ── Promise only what the row can answer ─────────────────────────────────────
// The <title> used to read "· Teléfono, Horario y Dirección" on every listing,
// unconditionally. On 2026-08-17 that promise was false on 34,758 of 35,756
// published pages (opening_hours = '{}') and 2,208 had no phone either. The
// searcher clicks looking for the hours, finds none, and bounces: that is the
// 0.2%-CTR-at-position-5 we keep paying for. Worse, the snippet also claimed
// "datos verificados" on 29,236 rows with last_verified_at NULL — and the
// dated verification stamp IS the product, so a fake one costs more than a
// missing one. Both strings are now built from the columns that exist.
function hasRealHours(place: any): boolean {
  const oh = place.opening_hours;
  if (oh && typeof oh === 'object') {
    if (esSiempreAbierto(oh)) return true;
    const s = oh.structured;
    if (s && typeof s === 'object' && Object.values(s).some((h: any) => h && typeof h === 'object' && h.open)) return true;
  }
  return typeof place.hours === 'string' && place.hours.trim() !== '';
}

// "a, b y c" — Spanish list, no Oxford comma, no dangling "y".
function joinEs(items: string[]): string {
  if (items.length <= 1) return items[0] || '';
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

// Builds the strongest title the data can back, shrinking the promise (never
// the business name) until it fits the ~60 chars Google renders.
// 2026-11-16: si el nombre ya trae el pueblo ("Farmacia Caridad Cabo Rojo"), no se
// le pega "en <pueblo>" otra vez. Comparacion sin acentos ni mayusculas.
function nombreYaTienePueblo(name: string, muni: string): boolean {
  const norm = (x: string) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const m = norm(muni).trim();
  return !!m && norm(name).includes(m);
}

function honestTitle(place: any, name: string, muni: string): string {
  const facts: string[] = [];
  if (place.phone) facts.push('Teléfono');
  if (hasRealHours(place)) facts.push('Horario');
  if (place.address) facts.push('Dirección');
  const base = nombreYaTienePueblo(name, muni) ? name : `${name} en ${muni}`;
  if (!facts.length) return cutAtWord(`${base} · ${categoryLabel(place)}`, 60);
  for (let n = facts.length; n >= 1; n--) {
    const candidate = `${base} · ${joinEs(facts.slice(0, n))}`;
    if (candidate.length <= 60) return candidate;
  }
  return cutAtWord(`${base} · ${facts[0]}`, 60);
}

// "Verificado a mano el 06/08/2026" is a claim with a receipt. Absent a date,
// the snippet says nothing about verification rather than inventing it.
function verifiedTail(place: any): string {
  const raw = place.last_verified_at || place.verified_at;
  if (!raw) return '';
  const fecha = fechaCortaAT(raw);
  if (!fecha) return '';
  // Tener fecha no es tener testigo: NPPES tambien escribe last_verified_at. Este
  // rabito sale en el snippet de Google, asi que "a mano" solo se dice cuando lo
  // miro una persona. Lo importado no reclama nada en el SERP: un sello falso en
  // 6,284 fichas cuesta mas que el CTR que gana.
  switch (procedenciaSello(place)) {
    case 'persona': return ` · Verificado a mano el ${fecha}.`;
    case 'fuente':  return ` · Confirmado el ${fecha}.`;
    default:        return '';
  }
}

// schema.org openingHours wants "Mo 08:00-16:00". It was emitting "0 08:00-16:00"
// (the array index, unmapped), which is not a valid day token, so Google dropped
// the hours instead of showing them in the result.
function jsonLdOpeningHours(opening_hours: any): string[] {
  if (esSiempreAbierto(opening_hours)) return ['Mo-Su 00:00-23:59'];
  const norm = normalizeHours(opening_hours);
  if (!norm) return [];
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order
    .filter((i) => norm[i])
    .map((i) => `${DAY_ABBR[i]} ${to24h(norm[i].open)}-${to24h(norm[i].close)}`);
}

// "8:00 AM" → "08:00". Values already in 24h pass through untouched.
function to24h(t: string): string {
  const m = /^(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(t).trim());
  if (!m) return String(t);
  let h = parseInt(m[1], 10);
  if (m[3]) { const pm = m[3].toUpperCase() === 'PM'; if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

export default async function handler(req: any, res: any) {
  const slug = req.query.slug as string;

  if (!slug) {
    res.status(400).send('<h1>400 – Slug requerido</h1>');
    return;
  }

  // El dueño pidió salir: 410 antes de buscar la ficha y antes de slugVivoPara.
  if (await fueRemovidoAPeticion(slug)) {
    responderRemovidoNegocio(res, String(req.headers?.host || ''));
    return;
  }

  let place: any = null;

  // Try by slug first
  const { data: bySlug } = await supabase
    .from('places')
    .select('*')
    .eq('slug', slug)
    .single();

  if (bySlug) {
    place = bySlug;
  } else {
    // Try by id
    const { data: byId } = await supabase
      .from('places')
      .select('*')
      .eq('id', slug)
      .single();
    if (byId) {
      place = byId;
      // 2026-11-16: ficha encontrada por id (UUID) que ya tiene slug -> 301 a la URL
      // buena, con el query string intacto. Sin slug, sigue como antes.
      if (byId.slug && String(byId.slug) !== slug) {
        const qs = new URLSearchParams();
        for (const [k, v] of Object.entries(req.query || {})) {
          if (k === 'slug') continue;
          for (const x of Array.isArray(v) ? v : [v]) qs.append(k, String(x));
        }
        const q = qs.toString();
        res.writeHead(301, { Location: `https://www.mapadecaborojo.com/negocio/${encodeURIComponent(String(byId.slug))}${q ? `?${q}` : ''}` });
        return res.end();
      }
    }
  }

  if (!place) {
    // Antes de dar 404: la ficha puede estar archivada con un gemelo vivo. RLS no
    // deja al anon key ver las archivadas, así que la única forma de saberlo es
    // `place_redirects`, que solo tiene los casos inequívocos.
    const vivo = await slugVivoPara(supabase, slug);
    if (vivo) {
      res.writeHead(301, { Location: `https://www.mapadecaborojo.com/negocio/${vivo}` });
      return res.end();
    }
    res.status(404).send(`<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Negocio no encontrado | MapaDeCaboRojo.com</title></head>
<body><h1>404 – Negocio no encontrado</h1><p><a href="https://www.mapadecaborojo.com">Ver todos los negocios</a></p></body>
</html>`);
    return;
  }

  // 28 dic 2026: la ficha médica que también vive en el Registro se va allá (por mitades, ver
  // MODO_301_REGISTRO en _lib/rutas-salud.ts). Va antes del salto entre rutas del Mapa: 1 solo 301.
  const alRegistro = destinoRegistro(place);
  if (alRegistro) {
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.writeHead(301, { Location: alRegistro });
    return res.end();
  }

  // Redirect HEALTH businesses to their enriched route (schema Dentist, Pharmacy, etc.)
  // El mapa vivía copiado aquí, en api/farmacia.ts y en api/sitemap.ts, y las 3
  // copias decían ser "espejo EXACTO" de las otras sin serlo. Ahora sale de
  // api/_lib/rutas-salud.ts. Dos cosas cambiaron al unificarlo (1 sep 2026):
  // esta copia no conocía `fisiatra` (259 fichas con dos casas) y ninguna
  // normalizaba acentos, así que 621 'quiropráctico' y 11 'óptica' CON tilde
  // nunca llegaban a su ruta y se quedaban auto-canonicalizados en /negocio/,
  // compitiendo contra su propia página en registromedicopr.com.
  const rutaSalud = rutaDeRecord(place.category, place.subcategory);
  if (rutaSalud !== 'negocio') {
    const healthSlug = place.slug || place.id;
    res.writeHead(301, { Location: `https://www.mapadecaborojo.com/${rutaSalud}/${healthSlug}` });
    return res.end();
  }

  const baseUrl = 'https://www.mapadecaborojo.com';
  const pageUrl = `${baseUrl}/negocio/${esc(place.slug || place.id)}`;
  // Use the business's REAL municipality (was hardcoded "Cabo Rojo" — hurt CTR + local
  // relevance for every business outside CR, e.g. "penfed mayaguez" showing "| Cabo Rojo").
  const muniRaw = place.municipality || 'Cabo Rojo';
  // 2026-09-10 · compuerta de recuperación tras el spam update (18-21 ago 2026): 4,061 de las
  // 4,988 fichas publicadas están fuera de Cabo Rojo y ~2,300 no traen ni teléfono ni
  // descripción propia. A ojos de Google son doorway pages. Con MAPA_NOINDEX_SIN_DATO=1
  // (Vercel env) esas fichas salen con noindex,follow; siguen sirviendo al Veci y al mapa.
  // Apagada por defecto: la decisión es de Angel (fechas.mapa-spam-update-recuperacion).
  const noindexSinDato = process.env.MAPA_NOINDEX_SIN_DATO === '1'
    && muniRaw !== 'Cabo Rojo'
    && !place.phone
    && (!place.description || String(place.description).trim().length < 40);
  const muni = esc(muniRaw);
  // 2026-11-16: los enlaces tel: ahora miden. Mismo evento y parametros que la ficha del Registro
  // (api/mapa-pages.ts, click_to_call con specialty y region). Si gtag no existe, no rompe.
  const evtLimpio = (x: any) => String(x || '').replace(/[^0-9A-Za-zÀ-ÿ .-]/g, '').slice(0, 60);
  const telClick = `onclick="try{gtag('event','click_to_call',{specialty:'${evtLimpio(place.subcategory || place.category)}',region:'${evtLimpio(muniRaw)}'})}catch(e){}"`;
  // CTR formula: name + pueblo + what the searcher actually wants (phone/hours/address).
  // seo_title/seo_description are overrides written by the fabrica-seo nightly engine.
  const title = place.seo_title
    ? esc(place.seo_title)
    : esc(honestTitle(place, String(place.name || ''), muniRaw));
  // The phone goes in the SERP snippet, so it has to read like a boricua writes it.
  // It was printing the raw E.164 ("Tel. +17874761253") on every listing without a
  // seo_description override — 32k pages showing a database dump where the searcher
  // was looking for a phone number. That is the 1% CTR at position 3.
  const descParts = [nombreYaTienePueblo(String(place.name || ''), muniRaw) ? `${place.name}, Puerto Rico` : `${place.name} en ${muniRaw}, Puerto Rico`];
  if (place.phone) descParts.push(`Tel. ${formatPhone(place.phone)}`);
  if (place.address) descParts.push(String(place.address));
  // The trust line is appended only when it fits whole. Pushing it into the array and
  // cutting afterwards left a dangling "· Horario" on every listing with a long address.
  const descCore = descParts.join(' · ');
  // The tail is a dated claim or nothing at all. It used to say "datos
  // verificados" on any row, verified or not (29,236 of them).
  const tailFull = verifiedTail(place);
  const descTail = tailFull && descCore.length + tailFull.length <= 158 ? tailFull : '';
  const description = esc(place.seo_description
    ? cutAtWord(String(place.seo_description), 158)
    : descCore.length > 158 ? cutAtWord(descCore, 158) : descCore + descTail);
  // Sin foto propia -> tarjeta de marca generada (nombre + categoría), no un default genérico.
  const ogCard = `${baseUrl}/api/og?t=${encodeURIComponent(place.name)}&k=${encodeURIComponent(etiquetaSub(place.subcategory) || place.category || 'Cabo Rojo')}`;
  const image = place.image_url || ogCard;
  // `opening_hours` (jsonb) is the structured source, but many places only carry
  // the free-text `hours` column ("Por cita", "Lun a Vie 8am"). Falling back to it
  // beats printing "No disponible" at a business that told us its schedule.
  const structuredHours = formatHours(place.opening_hours);
  const horasLineas = structuredHours.length
    ? structuredHours
    : (place.hours ? horasTexto(String(place.hours)) : []);
  const hoursKnown = horasLineas.length > 0;
  const hoursText = horasLineas.join('. ');
  const openNow = isOpenNow(place.opening_hours);
  // openNow (computed from hours) wins over the coarse status flag when available
  const isOpen = openNow !== null ? openNow : place.status === 'open';
  // Cuarentena consultable: la reporta el vecino por el *7711, la lee la ficha.
  const avisoTel = avisoDatoReportado((place as any).dato_reportado, (place as any).last_verified_at);
  const openLabel = openNow === null
    ? (isOpen ? 'Abierto' : 'Cerrado')
    : (openNow ? 'Abierto ahora' : 'Cerrado ahora');
  // La página vive hasta 24 horas en caché, así que "Abierto ahora" calculado en el servidor
  // podía salir a las 2 AM. Con horario conocido, el sello se recalcula en el navegador con la
  // hora de Puerto Rico (UTC-4 todo el año); sin JavaScript queda el del servidor.
  const normSello = openNow !== null && !esSiempreAbierto(place.opening_hours) ? normalizeHours(place.opening_hours) : null;
  const horasSello = normSello
    ? Object.fromEntries(Object.entries(normSello).map(([i, h]) => [i, [to24h(h.open), to24h(h.close)]]))
    : null;
  const sello = `<span class="badge ${isOpen ? 'status-open' : 'status-closed'}"${horasSello ? ` id="sello" data-h="${esc(JSON.stringify(horasSello))}"` : ''}>${openLabel}</span>`;
  const selloScript = horasSello ? `<script>(function(){var s=document.getElementById('sello');if(!s)return;var h=JSON.parse(s.getAttribute('data-h'));function m(t){var p=t.split(':');return p[0]*60+ +p[1]}function v(){var n=new Date(Date.now()-144e5),d=n.getUTCDay(),c=n.getUTCHours()*60+n.getUTCMinutes(),a=false,x=h[d],y=h[(d+6)%7];if(x){var o=m(x[0]),e=m(x[1]);a=e>o?(c>=o&&c<e):c>=o}if(!a&&y&&m(y[1])<=m(y[0]))a=c<m(y[1]);s.textContent=a?'Abierto ahora':'Cerrado ahora';s.className='badge '+(a?'status-open':'status-closed')}v();setInterval(v,6e4)})();</script>` : '';
  const sala = salaDe(place.slug);
  const parking = formatAmenity(place.amenities, 'parking');
  const petFriendly = formatAmenity(place.amenities, 'pet_friendly');
  const wifi = formatAmenity(place.amenities, 'wifi');
  const ldHours = jsonLdOpeningHours(place.opening_hours);

  // LA SEÑAL en la ficha (EL SALTO v2 · 2026-08-19): cuántas búsquedas reales tuvo
  // esta categoría por El Veci en 28 días. La ficha es la superficie que los bots de
  // IA más leen (10K lecturas/mes) y este dato no lo tiene nadie más. Reglas: solo
  // con 3+ búsquedas, solo agregado, y en cualquier error la ficha sale sin el bloque.
  // demand_signals_real exige service role; sin esa env el bloque simplemente no sale.
  let senalFicha = '';
  try {
    const subRaw = String(place.subcategory || '').trim();
    const svcKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    if (subRaw && svcKey && !/[,()]/.test(subRaw)) {
      const svc = createClient(process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co', svcKey);
      const subPlain = subRaw.normalize('NFD').replace(/[̀-ͯ]/g, '');
      const { count } = await svc.from('demand_signals_real')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', new Date(Date.now() - 28 * 86400000).toISOString())
        .or(`category.ilike.${subRaw},category.ilike.${subPlain}`);
      if ((count || 0) >= 3) {
        senalFicha = `<div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 12px; padding: 1rem 1.25rem; margin-bottom: 1rem;">
      <p style="margin: 0; color: #134e4a; font-size: 1rem;"><strong>📡 ${count} búsquedas</strong> por texto de ${esc(etiquetaSub(subRaw))} en los últimos 28 días. <a href="https://www.mapadecaborojo.com/demanda" style="color: #0f766e; font-weight: 600;">Lo que Cabo Rojo está buscando →</a></p>
    </div>`;
      }
    }
  } catch { /* sin señal no se rompe la ficha */ }

  const jsonLd: any = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: place.name,
    description: place.description || undefined,
    image: place.image_url || undefined,
    telephone: place.phone || undefined,
    url: place.website || pageUrl,
    address: {
      '@type': 'PostalAddress',
      streetAddress: place.address || undefined,
      addressLocality: muniRaw,
      addressRegion: 'Puerto Rico',
      addressCountry: 'PR',
    },
    geo: place.lat && place.lon ? {
      '@type': 'GeoCoordinates',
      latitude: place.lat,
      longitude: place.lon,
    } : undefined,
    openingHours: ldHours.length > 0 ? ldHours : undefined,
    // 2026-09-08: sin aggregateRating. El rating venia copiado de Google con ratingCount: 1,
    // y las guias de datos estructurados de Google solo permiten ratings de resenas
    // recogidas en el propio sitio. 3,227 fichas lo llevaban cuando el spam update del
    // 18-21 ago 2026 sacó al Mapa del índice (impresiones -95% el 22 ago). El Registro,
    // que nunca lo llevó, creció esa misma semana. El ⭐ visible se queda; el JSON-LD no.
    hasMap: place.gmaps_url || undefined,
  };

  // Remove undefined keys
  const cleanJsonLd = JSON.parse(JSON.stringify(jsonLd));

  // FAQPage schema mirroring the visible FAQ block (AI/LLM citability + rich results)
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [
      {
        '@type': 'Question',
        name: `¿Dónde queda ${place.name}?`,
        acceptedAnswer: { '@type': 'Answer', text: place.address
          ? `${place.name} está ubicado en ${place.address}, ${muniRaw}, Puerto Rico.`
          : `${place.name} está ubicado en ${muniRaw}, Puerto Rico.` },
      },
      {
        '@type': 'Question',
        name: `¿Está abierto ${place.name} hoy?`,
        acceptedAnswer: { '@type': 'Answer', text: isOpen
          ? `${place.name} aparece como abierto.${hoursKnown ? ` Horario: ${hoursText}.` : ''}`
          : `${place.name} aparece como cerrado actualmente. ${place.phone ? `Comunícate al ${formatPhone(place.phone)} para confirmar.` : ''}`.trim() },
      },
      {
        '@type': 'Question',
        name: `¿Cuál es el teléfono de ${place.name}?`,
        acceptedAnswer: { '@type': 'Answer', text: place.phone
          ? `El teléfono de ${place.name} es ${formatPhone(place.phone)}.${avisoTel ? ` ${avisoTel.texto}` : ''}`
          : `Todavía no tenemos su teléfono.` },
      },
    ],
  };

  // ═══ La otra mitad de esta oficina: su ficha en el Registro Médico ═══
  // Espejo del enlace que vive en mapa-pages.ts. NO se funden las 2 fichas: aquí se publica
  // el NEGOCIO (horario, reseñas, qué vende) y allá la PERSONA (NPI, planes, si coge
  // pacientes). Son 2 preguntas distintas sobre la misma puerta.
  //
  // ⚠️ El teléfono solo NO alcanza: por teléfono, una ambulancia enlazaba a una funeraria y
  // un laboratorio a un hospital psiquiátrico, porque son centrales compartidas. Se exige
  // mismo pueblo y al menos una palabra de verdad compartida entre los 2 nombres.
  const PALABRA_VACIA = new Set(['DR', 'DRA', 'INC', 'CORP', 'LLC', 'PSC', 'CSP', 'CABO', 'ROJO',
    'CLINICA', 'CENTRO', 'HEALTH', 'MEDICAL', 'SERVICES', 'GROUP', 'PUERTO', 'RICO', 'SAN', 'DE', 'LA']);
  const palabrasNom = (t: string) => new Set(
    (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
      .split(/[^A-Z]+/).filter(w => w.length >= 4 && !PALABRA_VACIA.has(w)));
  let fichaRegistro: { slug: string; name: string; sub: string | null } | null = null;
  if (!place.npi && place.phone) {
    const { data: cands } = await supabase.from('places')
      .select('slug,name,subcategory').eq('phone', place.phone).not('npi', 'is', null)
      .eq('visibility', 'published').eq('status', 'open')
      .eq('municipality', place.municipality).not('slug', 'is', null).limit(5);
    const mias = palabrasNom(place.name);
    const m = (cands || []).find((c: any) => [...palabrasNom(c.name)].some(w => mias.has(w)));
    if (m) fichaRegistro = { slug: m.slug, name: m.name, sub: m.subcategory };
  }
  // 21 nov 2026: la ficha enseña el video del negocio. `places.video_url` existía (9 fichas con YouTube,
  // p. ej. Taller Richie) y la página no lo usaba: ni reproductor ni VideoObject. Solo YouTube. Si el
  // video está en clips_publicados y todavía no sale (programado), no se enseña: daría "Video no disponible".
  // VideoObject solo cuando se sabe la fecha de salida (Google la exige); si no, solo el reproductor.
  let videoHtml = '';
  const ytId = (String(place.video_url || '').match(/(?:youtu\.be\/|[?&]v=|shorts\/|embed\/)([A-Za-z0-9_-]{11})/) || [])[1] || null;
  if (ytId) {
    let sale: string | null = null, titulo: string | null = null, durS: number | null = null;
    try {
      const svcKeyV = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
      if (svcKeyV) {
        const svcV = createClient(process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co', svcKeyV);
        const { data: cpv } = await svcV.from('clips_publicados').select('yt_publish_at,titulo,duracion_s').eq('yt_id', ytId).limit(1);
        if (cpv && cpv[0]) { sale = cpv[0].yt_publish_at || null; titulo = cpv[0].titulo || null; durS = cpv[0].duracion_s || null; }
      }
    } catch { /* sin fecha: reproductor sin VideoObject */ }
    const programado = !!sale && new Date(sale).getTime() > Date.now();
    if (!programado) {
      const nombreV = titulo || `${place.name} en video`;
      videoHtml = `<div class="info-card">
      <h2>En video</h2>
      <div style="position:relative;width:100%;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:10px">
        <iframe src="https://www.youtube-nocookie.com/embed/${ytId}" title="${esc(nombreV)}" loading="lazy" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
      </div>
      <p style="margin:.6rem 0 0;font-size:1rem"><a href="https://youtu.be/${ytId}" target="_blank" rel="noopener" style="color:#0f766e;font-weight:600">Míralo en YouTube →</a></p>
    </div>`;
      if (sale) {
        cleanJsonLd.subjectOf = {
          '@type': 'VideoObject',
          name: nombreV,
          description: place.description ? cutAtWord(String(place.description), 200) : nombreV,
          thumbnailUrl: [`https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`],
          uploadDate: new Date(sale).toISOString(),
          ...(durS ? { duration: `PT${Math.floor(durS / 60)}M${Math.round(durS % 60)}S` } : {}),
          embedUrl: `https://www.youtube.com/embed/${ytId}`,
          contentUrl: `https://www.youtube.com/watch?v=${ytId}`,
        };
      }
    }
  }
  const registroHtml = !fichaRegistro ? '' : `<div class="info-card">
      <h2>En el Registro Médico</h2>
      <p style="font-size:1rem;color:#475569;margin:0 0 .5rem">Esta oficina también tiene ficha de proveedor de salud, con su número federal NPI, los planes que aceptan y la fecha en que se confirmó.</p>
      <p style="margin:0"><a href="https://registromedicopr.com/especialista/${encodeURIComponent(fichaRegistro.slug)}" style="color:#0f766e;font-weight:600">${esc(fichaRegistro.name)}${fichaRegistro.sub ? ` · ${esc(fichaRegistro.sub)}` : ''} →</a></p>
    </div>`;

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=G-6KBMV0LKQ4"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', 'G-6KBMV0LKQ4');
  </script>
  <title>${title}</title>
  <meta name="description" content="${description}">
  <link rel="canonical" href="${pageUrl}">
  ${noindexSinDato ? '<meta name="robots" content="noindex, follow">' : ''}

  <!-- Open Graph -->
  <meta property="og:type" content="business.business">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${description}">
  <meta property="og:image" content="${esc(image)}">
  <meta property="og:url" content="${pageUrl}">
  <meta property="og:site_name" content="MapaDeCaboRojo.com">
  <meta property="og:locale" content="es_PR">

  <!-- Twitter Card -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${description}">
  <meta name="twitter:image" content="${esc(image)}">

  <!-- JSON-LD -->
  <script type="application/ld+json">${JSON.stringify(cleanJsonLd)}</script>
  <!-- FAQPage schema retirado 2026-09-08: 3 preguntas plantilla identicas en ~5,000 fichas es
       el patron exacto de "scaled content" que Google marca; el bloque visible se queda. -->
  ${ldScript(paginaLd({ url: pageUrl, nombreNegocio: place.name, fechaIso: place.last_verified_at || place.verified_at, nivel: procedenciaSello(place) }))}

  ${sala ? SALA_LETRA : ''}
  <style>
    /* 29 sep 2026 (orden de Angel): mayores primero. Nada de menos de 16px, contraste 4.5+, botones de 48px o más, teléfono como botón grande. */
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #f8fafc; color: #1e293b; line-height: 1.6; font-size: 18px; }
    .container { max-width: 720px; margin: 0 auto; padding: 1rem; }
    .back { display: inline-flex; align-items: center; min-height: 48px; margin-bottom: 0.5rem; color: #0f766e; text-decoration: none; font-size: 1.05rem; font-weight: 600; }
    .back:hover { text-decoration: underline; }
    .hero { background: white; border-radius: 12px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); margin-bottom: 1.5rem; }
    .hero-img { width: 100%; height: 220px; object-fit: cover; background: linear-gradient(135deg, #0f766e 0%, #f97316 100%); display: block; }
    .hero-img-placeholder { width: 100%; height: 220px; background: linear-gradient(135deg, #0f766e 0%, #f97316 100%); display: flex; align-items: center; justify-content: center; color: white; font-size: 3rem; }
    .hero-body { padding: 1.5rem; }
    .badge { display: inline-block; background: #0f766e; color: white; font-size: 1rem; padding: 0.25rem 0.75rem; border-radius: 999px; margin: 0 0.25rem 0.75rem 0; }
    .status-open { background: #047857; }
    .status-closed { background: #b91c1c; }
    h1 { font-size: 1.75rem; font-weight: 700; color: #0f172a; margin-bottom: 0.5rem; }
    .rating { color: #1e293b; font-size: 1.1rem; font-weight: 600; margin-bottom: 0.75rem; }
    .description { color: #334155; font-size: 1.05rem; }
    .description + .description { margin-top: 0.75rem; }
    .llamar { display: flex; align-items: center; justify-content: center; gap: 0.5rem; margin-top: 1rem; min-height: 56px; background: #0f766e; color: #fff; font-size: 1.2rem; font-weight: 700; border-radius: 10px; text-decoration: none; padding: 0.75rem 1rem; }
    .info-card { background: white; border-radius: 12px; padding: 1.25rem 1.5rem; box-shadow: 0 2px 8px rgba(0,0,0,0.08); margin-bottom: 1rem; }
    .info-card h2 { font-size: 1.15rem; font-weight: 700; color: #0f766e; margin-bottom: 0.75rem; border-bottom: 1px solid #e2e8f0; padding-bottom: 0.5rem; }
    .info-row { display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; padding: 0.6rem 0; border-bottom: 1px solid #f1f5f9; font-size: 1.05rem; }
    .info-row:last-child { border-bottom: none; }
    .info-label { color: #475569; min-width: 110px; font-weight: 600; }
    .info-value { color: #1e293b; }
    .info-value a { color: #0f766e; text-decoration: underline; display: inline-block; padding: 0.4rem 0; min-height: 44px; font-weight: 600; }
    .info-value a:hover { text-decoration: underline; }
    .cta { background: linear-gradient(135deg, #0f766e, #0f766e); border-radius: 12px; padding: 1.5rem; text-align: center; margin-bottom: 1rem; }
    .cta p { color: #ffffff; margin-bottom: 0.75rem; font-size: 1.05rem; }
    .cta a { display: inline-block; background: #9a3412; color: white; text-decoration: none; padding: 0.9rem 1.75rem; min-height: 52px; border-radius: 8px; font-weight: 700; font-size: 1.1rem; }
    .cta a:hover { background: #ea6c10; }
    .cta p.cta-nota { font-size: 1rem; margin: 0.9rem 0 0; color: #e6fffa; }
    .faq { background: white; border-radius: 12px; padding: 1.25rem 1.5rem; box-shadow: 0 2px 8px rgba(0,0,0,0.08); margin-bottom: 1rem; }
    .faq h2 { font-size: 1.15rem; font-weight: 700; color: #0f766e; margin-bottom: 0.75rem; }
    .faq-item { margin-bottom: 1rem; }
    .faq-item h3 { font-size: 1.05rem; font-weight: 600; color: #0f172a; margin-bottom: 0.25rem; }
    .faq-item p { font-size: 1.05rem; color: #334155; }
    .map-link { text-align: center; padding: 0.75rem; }
    .map-link a { color: #0f766e; text-decoration: underline; font-size: 1.05rem; display: inline-block; min-height: 48px; padding: 0.6rem 0; font-weight: 600; }
    .map-link a:hover { text-decoration: underline; }
    footer { text-align: center; padding: 1.5rem 0; color: #475569; font-size: 1rem; }
    @media (max-width: 480px) { h1 { font-size: 1.4rem; } .hero-img, .hero-img-placeholder { height: 160px; } }
    ${sala ? SALA_CSS : ''}
  </style>
</head>
<body>
  <div class="container">
    <a class="back" href="${baseUrl}">← Volver al mapa</a>

    ${sala ? salaHtml(sala, {
      foto: place.image_url || null, sello, direccion: String(place.address || ''),
      telefono: String(place.phone || '').replace(/\D/g, '').slice(-10), telClick, esc,
      comoLlegar: place.gmaps_url || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(String(place.address || ''))}`,
    }) : `
    <div class="hero">
      ${place.image_url
        ? `<img class="hero-img" src="${esc(place.image_url)}" alt="${esc(place.name)}" loading="lazy">`
        : `<div class="hero-img-placeholder">📍</div>`}
      <div class="hero-body">
        <div>
          <span class="badge">${esc(categoryLabel(place))}</span>
          ${sello}
        </div>
        <h1>${esc(place.name)}</h1>
        ${place.google_rating ? `<div class="rating">⭐ ${place.google_rating}/5</div>` : ''}
        ${place.description ? `${parrafos(place.description).map((x) => `<p class="description">${esc(x)}</p>`).join('')}` : ''}
        ${place.phone ? `<a class="llamar" href="tel:${esc(place.phone)}" ${telClick}>📞 Llamar al ${esc(formatPhone(place.phone))}</a>` : ''}
      </div>
    </div>

    <div class="info-card">
      <h2>Información</h2>
      ${place.address ? `<div class="info-row"><span class="info-label">📍 Dirección</span><span class="info-value">${esc(place.address)}</span></div>` : ''}
      ${place.phone ? `<div class="info-row"><span class="info-label">📞 Teléfono</span><span class="info-value"><a href="tel:${esc(place.phone)}" ${telClick}>${esc(formatPhone(place.phone))}</a>${avisoTel ? `<div style="margin-top:6px;font-size:1rem;line-height:1.45;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:8px 10px"><strong>⚠️ Dato reportado.</strong> ${esc(avisoTel.texto)} Si es tu negocio y el número está bien, usa <a href="#cb-root" onclick="var b=document.getElementById('cb-open');if(b){b.click();return false;}">“Avísanos”</a> al final de la página y lo corregimos.</div>` : ''}</span></div>` : ''}
      ${hoursKnown ? `<div class="info-row"><span class="info-label">🕐 Horario</span><span class="info-value">${horasLineas.map((x) => `<div>${x}</div>`).join('')}</span></div>` : ''}
      ${place.website ? `<div class="info-row"><span class="info-label">🌐 Web</span><span class="info-value"><a href="${esc(place.website)}" target="_blank" rel="noopener">${esc(place.website)}</a></span></div>` : ''}
      ${place.gmaps_url ? `<div class="info-row"><span class="info-label">🗺️ Google Maps</span><span class="info-value"><a href="${esc(place.gmaps_url)}" target="_blank" rel="noopener">Ver en Maps</a></span></div>` : ''}
    </div>

    ${videoHtml}

    ${registroHtml}

    ${(parking !== 'No especificado' || petFriendly !== 'No especificado' || wifi !== 'No especificado') ? `<div class="info-card">
      <h2>Amenidades</h2>
      ${parking !== 'No especificado' ? `<div class="info-row"><span class="info-label">🅿️ Estacionamiento</span><span class="info-value">${parking}</span></div>` : ''}
      ${petFriendly !== 'No especificado' ? `<div class="info-row"><span class="info-label">🐾 Pet-friendly</span><span class="info-value">${petFriendly}</span></div>` : ''}
      ${wifi !== 'No especificado' ? `<div class="info-row"><span class="info-label">📶 WiFi</span><span class="info-value">${wifi}</span></div>` : ''}
    </div>` : ''}

    <div class="faq">
      <h2>Preguntas frecuentes</h2>
      <div class="faq-item">
        <h3>¿Dónde queda ${esc(place.name)}?</h3>
        <p>${place.address ? `${esc(place.name)} está ubicado en ${esc(place.address)}, Cabo Rojo, Puerto Rico.` : `${esc(place.name)} está ubicado en Cabo Rojo, Puerto Rico.`}${place.gmaps_url ? ` <a href="${esc(place.gmaps_url)}" target="_blank" rel="noopener">Ver en Google Maps</a>.` : ''}</p>
      </div>
      <div class="faq-item">
        <h3>¿Está abierto ${esc(place.name)} hoy?</h3>
        <p>${openNow !== null && hoursKnown
          ? `Horario: ${hoursText}. Verifica directamente antes de visitar${place.phone ? `, al ${esc(formatPhone(place.phone))}` : ''}.`
          : isOpen
          ? `${esc(place.name)} aparece como abierto.${hoursKnown ? ` Horario: ${hoursText}.` : ''} Verifica directamente antes de visitar${place.phone ? `, al ${esc(formatPhone(place.phone))}` : ''}.`
          : `${esc(place.name)} aparece como cerrado actualmente.${place.phone ? ` Comunícate al ${esc(formatPhone(place.phone))} para confirmar.` : ''}`}</p>
      </div>
      <div class="faq-item">
        <h3>¿Cuál es el teléfono de ${esc(place.name)}?</h3>
        <p>${place.phone
          ? `El teléfono de ${esc(place.name)} es <a href="tel:${esc(place.phone)}" ${telClick}>${esc(formatPhone(place.phone))}</a>.${avisoTel ? ` ${esc(avisoTel.texto)}` : ''}`
          : `Todavía no tenemos su teléfono.`}</p>
      </div>
      ${parking !== 'No especificado' ? `<div class="faq-item">
        <h3>¿Tiene estacionamiento ${esc(place.name)}?</h3>
        <p>Estacionamiento: ${parking}.</p>
      </div>` : ''}
    </div>

    <div class="map-link">
      <a href="${baseUrl}/?place=${esc(place.slug || place.id)}">Ver ${esc(place.name)} en el mapa interactivo →</a>
    </div>

    ${(place.plan && place.plan !== 'free')
      ? `<div style="background: linear-gradient(135deg, #0f766e 0%, #f97316 100%); border-radius: 12px; padding: 1.75rem 1.5rem; text-align: center; margin-bottom: 1rem;">
      <h2 style="color: white; font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">★ Eres parte de La Vitrina</h2>
      <p style="color: rgba(255,255,255,0.95); font-size: 1rem; margin-bottom: 1.25rem;">Para actualizar tu información, fotos u horarios, escríbenos a angel@angelanderson.com.</p>
      <a href="mailto:angel@angelanderson.com?subject=Actualizar%20mi%20negocio%3A%20${encodeURIComponent(place.name)}" style="display: inline-block; background: white; color: #0f766e; text-decoration: none; padding: 0.75rem 1.75rem; border-radius: 8px; font-weight: 700; font-size: 1rem;">Actualizar mi información</a>
    </div>`
      : `<div style="background: linear-gradient(135deg, #0f766e 0%, #f97316 100%); border-radius: 12px; padding: 1.75rem 1.5rem; text-align: center; margin-bottom: 1rem;">
      <h2 style="color: white; font-size: 1.4rem; font-weight: 700; margin-bottom: 0.5rem;">¿Es tu negocio?</h2>
      <p style="color: rgba(255,255,255,0.9); font-size: 1rem; margin-bottom: 1.25rem;">Verifica tu información y actualiza tus horarios.</p>
      <a href="#cb-root" onclick="var b=document.getElementById('cb-open');if(b){b.click();return false;}" style="display: inline-block; background: white; color: #0f766e; text-decoration: none; padding: 0.75rem 1.75rem; border-radius: 8px; font-weight: 700; font-size: 1rem; margin-bottom: 1rem;">Verificar mi información</a>
      <br>
      <a href="https://caborojo.com/vitrina" style="color: rgba(255,255,255,0.9); font-size: 1rem; text-decoration: underline;">Mira La Vitrina en caborojo.com/vitrina →</a>
    </div>`}

    ${senalFicha}`}

    ${sala ? '' : bloqueProcedencia(place, {
      categoriaUrl: CATEGORIA_ENLACE_ES[(place.category || '').toUpperCase()] ? `/categoria/${(place.category || '').toLowerCase()}` : null,
      categoriaNombre: CATEGORIA_ENLACE_ES[(place.category || '').toUpperCase()] || null,
    })}

    <footer style="margin-top: 48px; padding: 24px 0; border-top: 1px solid #e2e8f0; text-align: center;">
      <p style="color: #475569; font-size: 1rem; margin: 0;">
        Hecho con orgullo en Cabo Rojo, Puerto Rico
      </p>
      <p style="color: #475569; font-size: 1rem; margin: 4px 0 0 0;">
        <a href="https://www.mapadecaborojo.com" style="color: #0f766e; text-decoration: none;">MapaDeCaboRojo.com</a>
        · Un proyecto de <a href="https://angelanderson.com" style="color: #0f766e; text-decoration: none;">Angel Anderson</a>
      </p>
    </footer>
  </div>
  ${correctButtonHtml({ pageType: 'negocio', placeId: place.id })}
${hojaLlamadaScript('directorio')}
${selloScript}
<script src="/pregunta.js" data-sitio="mapa" defer></script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
  if (noindexSinDato) res.setHeader('X-Robots-Tag', 'noindex, follow');
  logApiCall('negocio', null, slug, req.headers['user-agent'] as string, req.headers['x-forwarded-for'] as string, 1, req.headers['referer'] as string);
  return res.status(200).send(html);
}
