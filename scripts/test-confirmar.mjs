// Uso: node scripts/test-confirmar.mjs            (Node 22.18+; no toca la base ni envía correos)
//      node scripts/test-confirmar.mjs --servir   (deja la página en http://localhost:4173 con una ficha inventada)
// Corre la ruta de verdad (handler de api/mapa-pages.ts) contra una base en memoria.
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'llave-de-prueba'
const BASE = { id: '11111111-1111-4111-8111-111111111111', slug: 'ana-prueba-cabo-rojo-0001', npi: '1000000001', name: 'Dr(a). Ana Prueba "Pérez" <b>', municipality: 'Cabo Rojo',
  phone: '(787) 555-0100', address: '1 Calle Ejemplo, 00623, PR', hours: null, accepted_plans: ['MMM Vital', 'MCS'], accepts_new_patients: null,
  category: 'HEALTH', visibility: 'published', status: 'open' }
let T, falla, correos
const reinicia = () => { falla = {}; correos = []; T = { places: [{ ...BASE }, { ...BASE, id: '22222222-2222-4222-8222-222222222222', slug: 'sin-correo-0002', npi: '1000000002' }],
  registro_provider_status: [], provider_claims: [{ id: 0, place_id: BASE.id, status: 'applied', claimant_role: 'oficina', contact_email: 'oficina@ejemplo.com', created_at: '2026-07-14' },
    { id: -1, place_id: BASE.id, status: 'pending', claimant_role: 'oficina', contact_email: 'intruso@ejemplo.com', created_at: '2026-12-01' }],
  remocion_solicitudes: [], mapa_rate_hits: [], registro_events: [] } }
function consulta(tabla) {
  let filas = null, op = 'select', dato, fil = [], limite, contar = false, uno = false
  const q = {
    select: (_c, o) => { contar = !!o?.count; return q }, insert: d => { op = 'insert'; dato = d; return q }, update: d => { op = 'update'; dato = d; return q },
    upsert: d => { op = 'upsert'; dato = d; return q },
    eq: (c, v) => { fil.push(r => r[c] === v); return q }, in: (c, v) => { fil.push(r => v.includes(r[c])); return q }, gte: (c, v) => { fil.push(r => String(r[c]) >= v); return q },
    not: c => { fil.push(r => r[c] != null); return q }, is: (c, v) => { fil.push(r => (r[c] ?? null) === v); return q },
    or: () => q, order: () => q, limit: n => { limite = n; return q }, maybeSingle: () => { uno = true; return q },
    then(ok) {
      if (falla[tabla] === op) return ok({ data: null, error: { message: 'falla de prueba' } })
      const t = (T[tabla] ||= []); filas = t.filter(r => fil.every(f => f(r)))
      if (op === 'insert') { t.push({ created_at: new Date().toISOString(), ...dato })
        // La base aplica horario y planes de una respuesta con ficha
        if (tabla === 'provider_claims' && dato.place_id) { const p = T.places.find(x => x.id === dato.place_id); if (dato.horario) p.hours = dato.horario; if (dato.accepted_plans?.length) p.accepted_plans = dato.accepted_plans } }
      if (op === 'update') filas.forEach(r => Object.assign(r, dato))
      if (op === 'upsert') { const e = t.find(r => r.place_slug === dato.place_slug); e ? Object.assign(e, dato) : t.push({ ...dato }) }
      return ok({ data: op === 'select' ? (uno ? filas[0] ?? null : filas.slice(0, limite)) : null, count: contar ? filas.length : null, error: null })
    },
  }
  return q
}
globalThis.__db = { from: consulta, rpc: async () => ({ data: null, error: null }) }
const redReal = globalThis.fetch
globalThis.fetch = async (u, o) => { if (/correo-relay/.test(String(u))) { correos.push(JSON.parse(o.body)); return new Response('{}', { status: falla.correo ? 500 : 200 }) } return redReal(u, o) }
registerHooks({
  resolve(s, ctx, next) {
    if (s === '@supabase/supabase-js') return { url: 'data:text/javascript,export const createClient=()=>globalThis.__db', shortCircuit: true }
    if (/^\.{1,2}\/.*\.js$/.test(s) && ctx.parentURL?.startsWith('file:')) { const ts = new URL(s.replace(/\.js$/, '.ts'), ctx.parentURL); if (existsSync(ts)) return { url: ts.href, shortCircuit: true } }
    return next(s, ctx)
  },
})
const ficha = await import('../api/_lib/confirmar.ts')
const handler = (await import('../api/mapa-pages.ts')).default
reinicia()
let nip = 0
async function pide(o = {}) {
  const r = { h: {}, status(c) { r.code = c; return r }, setHeader(k, v) { r.h[k.toLowerCase()] = v; return r }, send(b) { r.body = b; return r }, end() { return r } }
  await handler({ method: o.body ? 'POST' : 'GET', query: { page: 'confirmar', slug: o.slug || BASE.slug, ...(o.t ? { t: o.t } : {}) }, body: o.body,
    headers: { host: 'registromedicopr.com', 'content-type': o.ct || 'application/json', 'x-forwarded-for': o.ip || `10.0.0.${++nip}` } }, r)
  try { r.json = JSON.parse(r.body) } catch { /* html */ }
  return r
}
const S = 'llave-de-prueba', tok = (id = BASE.id, ahora) => ficha.firmarEnlace(S, id, ahora)

if (process.argv.includes('--servir')) {
  const t = tok(); console.log(`http://localhost:4173/confirmar/${BASE.slug}?t=${t}\nhttp://localhost:4173/confirmar/${BASE.slug}\nhttp://localhost:4173/confirmar/sin-correo-0002`)
  createServer((q, s) => { let b = ''; q.on('data', x => b += x).on('end', async () => { const u = new URL(q.url, 'http://x'); if (!u.pathname.startsWith('/confirmar/')) { s.statusCode = 204; s.end(); return }
    const r = await pide({ slug: u.pathname.split('/')[2], t: u.searchParams.get('t'), body: b ? JSON.parse(b) : undefined }); s.writeHead(r.code, r.h); s.end(r.body) }) }).listen(4173)
} else {
  let ok = 0, fail = 0
  const t = (n, c) => { c ? ok++ : (fail++, console.error('FALLA', n)) }
  const place = () => T.places[0], ultimo = () => T.provider_claims.at(-1), cuantos = () => T.provider_claims.length
  let r

  // Enlace firmado
  t('enlace bueno', ficha.enlaceValido(S, BASE.id, tok()))
  t('enlace de otra ficha no sirve', !ficha.enlaceValido(S, BASE.id, tok('otra')))
  t('enlace vencido no sirve', !ficha.enlaceValido(S, BASE.id, tok(BASE.id, Date.now() - 31 * 86400e3)))
  t('enlace alterado no sirve', !ficha.enlaceValido(S, BASE.id, tok().replace(/.$/, c => c === '0' ? '1' : '0')))
  t('sin secreto no hay enlace', ficha.firmarEnlace('', BASE.id) === null && !ficha.enlaceValido('', BASE.id, tok()))
  t('correo: solo de un reclamo revisado y no de un familiar', ficha.correoDeConfianza([{ status: 'pending', contact_email: 'a@b.com' }, { status: 'applied', claimant_role: 'familiar', contact_email: 'c@d.com' }]) === null)

  // La página
  r = await pide({ t: tok() })
  t('página 200, sin índice y sin caché', r.code === 200 && /noindex/.test(r.h['x-robots-tag']) && r.h['cache-control'] === 'no-store')
  t('enseña lo que la ficha ya dice', r.body.includes('(787) 555-0100') && r.body.includes('MMM Vital, MCS') && r.body.includes('No lo sabemos'))
  t('el nombre no mete HTML', !r.body.includes('Pérez" <b>') && r.body.includes('&lt;b&gt;'))
  t('no promociona el 7711 ni precios', !/7711|\$\d|vitrina/i.test(r.body))
  t('abrir el enlace no confirma nada', cuantos() === 2 && !T.registro_provider_status.length)
  r = await pide(); t('sin enlace ofrece enviarlo y no enseña el correo', r.body.includes('Enviarme el enlace') && !r.body.includes('oficina@ejemplo.com'))
  r = await pide({ slug: 'sin-correo-0002' }); t('sin correo guardado sale el formulario', !r.body.includes('id="pedir"') && r.body.includes('lo revisamos antes'))
  r = await pide({ t: '1.x' }); t('enlace malo avisa', r.body.includes('ya venció'))
  r = await pide({ slug: 'no-existe' }); t('ficha que no existe: 404', r.code === 404)
  T.remocion_solicitudes.push({ id: 1, slug: BASE.slug, despublicar: true }); r = await pide(); t('quien pidió salir: 410', r.code === 410)

  // 1 toque con enlace
  reinicia(); r = await pide({ body: { modo: 'bien', acepta: 'si', t: tok() } })
  t('1 toque confirma', r.json.ok && r.json.confirmada && !r.json.porRevisar)
  t('queda como la oficina, con fecha', T.registro_provider_status[0]?.accepting_patients === true && /^\d{4}-\d\d-\d\d$/.test(T.registro_provider_status[0].verified_at) && place().accepts_new_patients === true && !!place().last_verified_at)
  t('teléfono, dirección y planes no cambian', place().phone === BASE.phone && place().address === BASE.address && place().accepted_plans.join() === 'MMM Vital,MCS')
  t('guarda lo que decía antes', JSON.parse(ultimo().notes).antes.phone === BASE.phone && ultimo().status === 'applied')

  // Corregir con enlace
  reinicia(); r = await pide({ body: { modo: 'corregir', t: tok(), acepta: 'no', planes: ['MCS', 'Triple-S'], otro_plan: 'Humana', horario: 'Lunes 8 a 12', telefono: BASE.phone, direccion: BASE.address } })
  t('planes y horario salen', r.json.confirmada && !r.json.porRevisar && place().accepted_plans.join() === 'MCS,Triple-S,Humana' && place().hours === 'Lunes 8 a 12' && place().accepts_new_patients === false)
  t('planes viejos guardados', JSON.parse(ultimo().notes).antes.accepted_plans.join() === 'MMM Vital,MCS')
  reinicia(); r = await pide({ body: { modo: 'corregir', t: tok(), telefono: '787-555-0199', planes: ['MMM Vital', 'MCS'] } })
  t('teléfono nuevo espera revisión y no se sella', r.json.porRevisar && place().phone === BASE.phone && !place().last_verified_at && ultimo().corrected_phone === '787-555-0199' && ultimo().status === 'pending')
  t('avisa a Angel sin poner datos en el correo', correos.length === 1 && !correos[0].html.includes('0199'))
  reinicia(); r = await pide({ body: { modo: 'corregir', t: tok(), planes: [] } }); t('quitar todos los planes lo mira una persona', r.json.porRevisar && place().accepted_plans.length === 2)
  reinicia(); await pide({ body: { modo: 'bien', t: tok(), telefono: '787-555-0199', planes: ['X'] } }); t('"todo está bien" ignora campos escondidos', ultimo().corrected_phone === null && ultimo().accepted_plans === null)

  // Sin enlace, o con uno falso
  for (const [n, tk] of [['sin enlace', undefined], ['enlace de otra ficha', tok('otra')]]) {
    reinicia(); r = await pide({ body: { modo: 'corregir', acepta: 'no', horario: 'Cerrado', planes: ['Ninguno'], ...(tk ? { t: tk } : {}) } })
    t(`${n}: se guarda para revisar`, r.json.ok && !r.json.confirmada && ultimo().status === 'pending' && ultimo().npi === BASE.npi)
    t(`${n}: la ficha no cambia`, JSON.stringify(place()) === JSON.stringify(BASE) && !T.registro_provider_status.length && ultimo().place_id === null)
  }

  // Pedir el enlace
  reinicia(); r = await pide({ body: { accion: 'enlace' } })
  t('el enlace va al correo revisado y a nadie más', r.json.ok && correos.length === 1 && correos[0].to === 'oficina@ejemplo.com')
  const url = correos[0].html.match(/\?t=([^"&]+)/)?.[1]; t('ese enlace abre y confirma', (await pide({ body: { modo: 'bien', t: url } })).json.confirmada)
  await pide({ body: { accion: 'enlace' } }); r = await pide({ body: { accion: 'enlace' } }); t('máximo 2 correos al día por ficha', r.code === 429 && correos.length === 2)
  reinicia(); falla.correo = true; r = await pide({ body: { accion: 'enlace' } }); t('si el correo no sale, lo dice', r.json.ok === false)

  // Fallas: nunca "Listo" por algo que se perdió
  for (const [tabla, op] of [['provider_claims', 'insert'], ['registro_provider_status', 'upsert'], ['places', 'update']]) {
    reinicia(); falla[tabla] = op; r = await pide({ body: { modo: 'bien', acepta: 'si', t: tok() } }); t(`falla ${tabla}: ok false`, r.json.ok === false)
  }
  reinicia(); falla.places = 'select'; r = await pide(); t('base caída: 503', r.code === 503)
  reinicia(); for (let i = 0; i < 6; i++) await pide({ ip: '9.9.9.9', body: { modo: 'bien' } }); r = await pide({ ip: '9.9.9.9', body: { modo: 'bien' } }); t('límite por aparato', r.code === 429)
  r = await pide({ ct: 'text/plain', body: { modo: 'bien', t: tok() } }); t('otro sitio no puede contestar', r.code === 415)
  console.log(`${ok} pasaron, ${fail} fallaron`); process.exit(fail ? 1 : 0)
}
