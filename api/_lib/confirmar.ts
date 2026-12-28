// confirmar.ts: /confirmar/{slug}, la manera más corta de que un médico confirme su ficha (28 dic 2026).
//
// Por qué existe: el formulario de /especialista/{slug} está escondido detrás de un botón, pide 14 datos
// y empieza vacío. Aquí la oficina ve lo que la ficha YA dice y contesta con 1 toque.
//
// Quién contesta de verdad. "Confirmado por la oficina" solo se escribe si la persona abrió un enlace
// firmado que se envía al correo que la oficina ya nos había dado (de un reclamo que alguien revisó).
//   - Con enlace firmado: horario, planes y "acepta pacientes" se publican. Teléfono y dirección NO:
//     siguen necesitando una segunda fuente, como siempre.
//   - Sin enlace: la respuesta se guarda para revisar y la ficha no cambia. Va con place_id en null a
//     propósito (la ficha se busca por NPI al revisarla). No lo llenes aquí.
// Abrir el enlace no confirma nada (los correos abren enlaces solos para revisarlos): hay que tocar el botón.
//
// Todo recibe sus dependencias, así se prueba sin base de datos: scripts/test-confirmar.mjs
import { createHmac, timingSafeEqual } from 'node:crypto'

export const DIAS_ENLACE = 30
export const FUENTE_ENLACE = 'enlace_oficina'
export const FUENTE_SIN_ENLACE = 'confirmar_sin_enlace'
export const PLANES_COMUNES = ['Plan Vital', 'Triple-S', 'MMM', 'MCS', 'First Medical', 'Plan de Salud Menonita', 'Medicare', 'Mapfre']

const firma = (secreto: string, placeId: string, exp: number) =>
  createHmac('sha256', secreto).update(`confirmar-ficha|v1|${placeId}|${exp}`).digest('hex').slice(0, 40)

/** Token `{vence}.{firma}`, atado a UNA ficha. Sin secreto no hay enlace. */
export function firmarEnlace(secreto: string, placeId: string, ahora = Date.now()): string | null {
  if (!secreto || !placeId) return null
  const exp = Math.floor(ahora / 1000) + DIAS_ENLACE * 86400
  return `${exp}.${firma(secreto, placeId, exp)}`
}

export function enlaceValido(secreto: string, placeId: string, token: unknown, ahora = Date.now()): boolean {
  if (!secreto || !placeId || typeof token !== 'string') return false
  const m = token.match(/^(\d{10})\.([0-9a-f]{40})$/)
  if (!m || Number(m[1]) * 1000 < ahora) return false
  return timingSafeEqual(Buffer.from(m[2]), Buffer.from(firma(secreto, placeId, Number(m[1]))))
}

const CORREO = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i
/** Solo un correo de un reclamo que una persona revisó y aplicó, dado por el médico o su oficina. */
export function correoDeConfianza(reclamos: any[]): string | null {
  for (const r of reclamos || []) {
    const c = String(r?.contact_email || '').trim()
    if (r?.status === 'applied' && !/familiar|otro/i.test(String(r?.claimant_role || '')) && CORREO.test(c)) return c
  }
  return null
}

const texto = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const igual = (a: string[], b: string[]) => {
  const n = (l: string[]) => [...new Set(l.map(x => x.toLowerCase()))].sort().join('|')
  return n(a) === n(b)
}

export function planesDe(place: any, estado: any): string[] {
  const l = estado?.plans?.length ? estado.plans : Array.isArray(place?.accepted_plans) ? place.accepted_plans : []
  return l.map((x: unknown) => texto(x, 80)).filter(Boolean)
}

export type Respuesta = {
  acepta: boolean | null
  /** null = no cambió */ planes: string[] | null
  horario: string | null
  telefono: string | null
  direccion: string | null
  /** la oficina quitó todos los planes: lo mira una persona */ sinPlanes: boolean
}

/** Compara lo que mandaron con lo que la ficha dice. Solo sale lo que cambió. */
export function leerRespuesta(b: any, place: any, estado: any): Respuesta {
  const cambiar = b?.modo === 'corregir'
  const actuales = planesDe(place, estado)
  let planes: string[] | null = null
  if (cambiar && Array.isArray(b?.planes)) {
    const otros = texto(b?.otro_plan, 200).split(/[,;]+/)
    const lista = [...new Set([...b.planes, ...otros].map((x: unknown) => texto(x, 80)).filter(Boolean))].slice(0, 30)
    if (!igual(lista, actuales)) planes = lista
  }
  const horario = cambiar ? texto(b?.horario, 300) : ''
  const tel = cambiar ? texto(b?.telefono, 40) : ''
  const dig = (s: unknown) => String(s ?? '').replace(/\D/g, '').slice(-10)
  const dir = cambiar ? texto(b?.direccion, 200) : ''
  return {
    acepta: b?.acepta === 'si' ? true : b?.acepta === 'no' ? false : null,
    planes: planes?.length ? planes : null,
    sinPlanes: planes?.length === 0,
    horario: horario && horario !== texto(place?.hours, 300) ? horario : null,
    telefono: tel && dig(tel) !== dig(place?.phone) ? tel : null,
    direccion: dir && dir.toLowerCase() !== texto(place?.address, 200).toLowerCase() ? dir : null,
  }
}

type Dep = { db: any; secreto: string; ahora?: number }

/** Guarda la respuesta. Devuelve ok:false si algo no entró: la página nunca dice "Listo" por algo que se perdió. */
export async function guardarRespuesta(dep: Dep, place: any, estado: any, b: any): Promise<{ ok: boolean; confirmada: boolean; porRevisar: boolean }> {
  const ahora = dep.ahora ?? Date.now()
  const conEnlace = enlaceValido(dep.secreto, String(place.id), b?.t, ahora)
  const r = leerRespuesta(b, place, estado)
  const porRevisar = !conEnlace || !!(r.telefono || r.direccion || r.sinPlanes)
  const hoy = new Date(ahora - 4 * 3600_000).toISOString().slice(0, 10) // Puerto Rico, UTC-4 todo el año
  const iso = new Date(ahora).toISOString()
  // El valor anterior queda guardado con la respuesta: así cualquier cambio se puede deshacer.
  const notas = {
    via: conEnlace ? 'enlace firmado al correo de la oficina' : 'página sin enlace: verificar quién es',
    ficha: place.slug,
    dijo: b?.modo === 'corregir' ? 'corrigió' : 'todo está bien',
    direccion_propuesta: r.direccion,
    quito_todos_los_planes: r.sinPlanes || undefined,
    antes: { phone: place.phone ?? null, address: place.address ?? null, hours: place.hours ?? null, accepted_plans: place.accepted_plans ?? null,
      accepts_new_patients: place.accepts_new_patients ?? null, estado: estado ?? null },
  }
  const { error } = await dep.db.from('provider_claims').insert({
    place_id: conEnlace ? place.id : null,
    npi: place.npi || null, provider_name: place.name,
    claimant_role: conEnlace ? 'oficina' : null,
    corrected_phone: r.telefono, accepted_plans: r.planes, horario: r.horario, acepta_pacientes: r.acepta,
    wants_vitrina: false, notes: JSON.stringify(notas),
    source: conEnlace ? FUENTE_ENLACE : FUENTE_SIN_ENLACE,
    status: porRevisar ? 'pending' : 'applied',
    ...(porRevisar ? {} : { revisado_at: iso, nota_revision: 'Confirmado por la oficina con su enlace.' }),
  })
  if (error) return { ok: false, confirmada: false, porRevisar }
  if (!conEnlace) return { ok: true, confirmada: false, porRevisar }

  const planes = r.planes || (estado?.plans?.length ? estado.plans : planesDe(place, null))
  const { error: e2 } = await dep.db.from('registro_provider_status').upsert({
    place_slug: place.slug,
    accepting_patients: r.acepta ?? estado?.accepting_patients ?? null,
    plans: planes.length ? planes : null,
    verified_at: hoy, verified_by: 'oficina, enlace por correo',
  }, { onConflict: 'place_slug' })
  if (e2) return { ok: false, confirmada: false, porRevisar }
  // Un teléfono o una dirección que la oficina dice que están mal no se sellan como verificados.
  const cambio: Record<string, unknown> = {}
  if (r.acepta !== null) cambio.accepts_new_patients = r.acepta
  if (!r.telefono && !r.direccion) { cambio.last_verified_at = iso; cambio.verification_source = 'oficina, enlace por correo' }
  if (Object.keys(cambio).length) {
    const { error: e3 } = await dep.db.from('places').update(cambio).eq('id', place.id)
    if (e3) return { ok: false, confirmada: false, porRevisar }
  }
  return { ok: true, confirmada: true, porRevisar }
}

const h = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const nombre = (n: unknown) => String(n || '').replace(/^Dr\(a\)\.\s*/, '').trim()

/** Correo con el enlace. Sin precios, sin ofertas. */
export function correoEnlace(place: any, url: string) {
  return {
    subject: `Tu enlace para confirmar la ficha de ${nombre(place.name)}`,
    html: `<p>Saludos,</p><p>Este es tu enlace para confirmar la ficha de <strong>${h(nombre(place.name))}</strong> en Registro Médico PR. Vas a ver lo que la ficha dice hoy y contestas con 1 toque:</p>
<p><a href="${h(url)}">Revisar y confirmar mi ficha</a></p>
<p>Sirve por ${DIAS_ENLACE} días. Si no lo pediste, no tienes que hacer nada: la ficha no cambia.</p><p>- Angel | registromedicopr.com</p>`,
  }
}

export function paginaConfirmar(o: { place: any; estado: any; token: string | null; vencido: boolean; tieneCorreo: boolean }): string {
  const { place, estado, token, vencido, tieneCorreo } = o
  const n = nombre(place.name)
  const planes = planesDe(place, estado)
  const chips = [...planes, ...PLANES_COMUNES.filter(c => !planes.some(p => p.toLowerCase() === c.toLowerCase()))]
  const fila = (k: string, v: string | null) => `<div class="fila"><dt>${k}</dt><dd${v ? '' : ' class="falta"'}>${v ? h(v) : 'No lo sabemos'}</dd></div>`
  // Contacto oculto a propósito (la dirección federal es una casa): no se enseña ni se pide aquí en público.
  const acepta = estado?.accepting_patients ?? place.accepts_new_patients ?? null
  const pedir = !token && tieneCorreo
  const radio = (v: string, l: string) => `<label class="op"><input type="radio" name="acepta" value="${v}"${(v === 'si' && acepta === true) || (v === 'no' && acepta === false) ? ' checked' : ''}><span>${l}</span></label>`
  const pregunta = `<fieldset><legend>¿Estás cogiendo pacientes nuevos?</legend><div class="ops">${radio('si', 'Sí')}${radio('no', 'No')}</div></fieldset>`
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">
<title>Confirma tu ficha | Registro Médico PR</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Source+Sans+3:wght@400;600;700&display=swap">
<style>
:root{--teal:#0f766e;--ink:#0f172a;--soft:#475569;--line:#e7e5e4;--bg:#faf9f7;--paper:#fff;--tint:#f0fdfa;--warn:#fffbeb;--warnl:#fcd34d}
@media (prefers-color-scheme:dark){:root{--teal:#0f766e;--ink:#f1f5f9;--soft:#cbd5e1;--line:#334155;--bg:#0f172a;--paper:#1e293b;--tint:#134e4a;--warn:#422006;--warnl:#a16207}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:400 18px/1.5 'Source Sans 3',system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 20px 56px}.marca{color:var(--soft);font-weight:600;margin:0 0 20px}
h1,h2{font-family:Fraunces,Georgia,serif;letter-spacing:-.02em;line-height:1.15;margin:0;text-wrap:balance}h1{font-size:2rem}h2{font-size:1.3rem}
.sub{color:var(--soft);margin:8px 0 20px}dl{margin:0 0 24px;border-top:1px solid var(--line)}
.fila{display:grid;grid-template-columns:120px 1fr;gap:12px;padding:12px 0;border-bottom:1px solid var(--line)}dt{color:var(--soft)}dd{margin:0;font-weight:600;overflow-wrap:anywhere}.falta{color:var(--soft);font-weight:400}
fieldset{border:0;margin:0 0 20px;padding:0}legend,.lab{font-weight:700;padding:0;margin:0 0 8px;display:block}
.ops{display:flex;flex-wrap:wrap;gap:10px}.op{position:relative;display:inline-flex}.op input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.op span{display:flex;align-items:center;min-height:48px;padding:0 18px;border:1.5px solid #94a3b8;border-radius:999px;background:var(--paper)}
.op input:checked+span{background:var(--teal);border-color:var(--teal);color:#fff;font-weight:700}.op input:checked+span::before{content:"✓";margin-right:8px}
.op input:focus-visible+span,button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #14b8a6;outline-offset:2px}
input[type=text],input[type=tel]{width:100%;min-height:48px;padding:10px 12px;font:inherit;color:var(--ink);background:var(--paper);border:1.5px solid #94a3b8;border-radius:10px;margin:0 0 18px}
button{font:700 19px/1.2 'Source Sans 3',system-ui,sans-serif;width:100%;min-height:56px;padding:12px 18px;border-radius:10px;cursor:pointer;border:2px solid var(--teal)}
.si{background:var(--teal);color:#fff}.si:hover{background:#115e59}.no{background:transparent;color:var(--ink);margin-top:12px}button[disabled]{opacity:.6;cursor:wait}
.nota{background:var(--warn);border:1px solid var(--warnl);border-radius:10px;padding:12px 14px;margin:0 0 20px}.error{color:#b91c1c;font-weight:700;margin:14px 0 0}
@media (prefers-color-scheme:dark){.error{color:#fca5a5}}.pie{color:var(--soft);margin-top:32px;font-size:16px}a{color:inherit}[hidden]{display:none!important}
</style></head><body><main>
<p class="marca">Registro Médico PR</p>
<div id="hoja">
<h1>¿Está bien tu ficha?</h1>
<p class="sub">Esto es lo que ven los pacientes de <strong>${h(n)}</strong>, en ${h(place.municipality || 'Puerto Rico')}.</p>
${vencido ? '<p class="nota">Ese enlace ya venció. Pide uno nuevo aquí abajo.</p>' : ''}
<dl>${fila('Teléfono', place.phone)}${fila('Dirección', place.address)}${fila('Horario', place.hours)}${fila('Planes', planes.join(', ') || null)}${pedir ? fila('Pacientes nuevos', acepta === true ? 'Sí' : acepta === false ? 'No' : null) : ''}</dl>
${pedir ? `<p>Para saber que eres tú, te enviamos un enlace al correo que la oficina ya nos dio. Lo abres y confirmas con 1 toque.</p>
<button type="button" class="si" id="pedir">Enviarme el enlace</button>
<button type="button" class="no" id="otro">Ya no uso ese correo</button>` : ''}
<form id="f"${pedir ? ' hidden' : ''}>
${token ? '' : '<p class="nota">Lo que nos digas lo revisamos antes de cambiar la ficha.</p>'}
${pregunta}
<div id="corregir" hidden>
<h2>Cambia solo lo que está mal</h2><p class="sub">Lo demás se queda igual.</p>
<label class="lab" for="tel">Teléfono para pacientes</label><input id="tel" type="tel" name="telefono" value="${h(place.phone)}" autocomplete="off">
<label class="lab" for="dir">Dirección de la oficina</label><input id="dir" type="text" name="direccion" value="${h(place.address)}" autocomplete="off">
<label class="lab" for="hor">Horario</label><input id="hor" type="text" name="horario" value="${h(place.hours)}" placeholder="Lunes a viernes, 8 AM a 4 PM" autocomplete="off">
<fieldset><legend>Planes que aceptas</legend><div class="ops">${chips.map(c => `<label class="op"><input type="checkbox" name="planes" value="${h(c)}"${planes.includes(c) ? ' checked' : ''}><span>${h(c)}</span></label>`).join('')}</div></fieldset>
<label class="lab" for="otrop">¿Otro plan?</label><input id="otrop" type="text" name="otro_plan" autocomplete="off">
</div>
<button type="submit" class="si" id="bien">Sí, todo está bien</button>
<button type="button" class="no" id="mal">Algo está mal</button>
</form>
<p class="error" id="err" role="alert" hidden></p>
<p class="pie">Confirmar es gratis. ¿No quieres estar en el registro? <a href="/especialista/${h(place.slug)}/remover">Quitar mi ficha</a></p>
</div>
<div id="fin" hidden tabindex="-1"><h1 id="finh"></h1><p class="sub" id="finp"></p><p><a href="/especialista/${h(place.slug)}">Ver la ficha</a></p></div>
</main><script>
(function(){
var U=location.pathname,T=${JSON.stringify(token || '')},modo='bien',$=function(i){return document.getElementById(i)};
if(T&&history.replaceState)history.replaceState(null,'',U);
function log(e){try{fetch('/api/mapa-pages?page=registro-log',{method:'POST',headers:{'Content-Type':'application/json'},keepalive:true,body:JSON.stringify({event:e,record:'confirmar',prov:${JSON.stringify(String(place.slug)).replace(/</g, '\\u003c')},target:T?'con_enlace':'sin_enlace'})}).catch(function(){})}catch(x){}}
function fin(a,b){$('hoja').hidden=true;$('finh').textContent=a;$('finp').textContent=b;$('fin').hidden=false;$('fin').focus();scrollTo(0,0)}
function mandar(d,btn,ok){var t=btn.textContent;btn.disabled=true;btn.textContent='Enviando…';$('err').hidden=true;d.t=T;
fetch(U,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}).then(function(r){return r.json()}).then(function(r){if(!r||!r.ok)throw r;ok(r)})
.catch(function(r){log('confirmar_error');btn.disabled=false;btn.textContent=t;$('err').textContent=r&&r.error==='espera'?'Ya lo intentaste varias veces. Espera 10 minutos y trata otra vez.':'No se guardó. Trata otra vez o escribe a angel@angelanderson.com.';$('err').hidden=false})}
log('confirmar_abierto');
if($('pedir')){$('pedir').onclick=function(){mandar({accion:'enlace'},this,function(){fin('Revisa tu correo','Te enviamos el enlace. Si no lo ves en unos minutos, mira en Spam.')})};
$('otro').onclick=function(){this.hidden=true;$('pedir').hidden=true;$('f').hidden=false}}
$('mal').onclick=function(){modo='corregir';log('confirmar_corregir');this.hidden=true;$('corregir').hidden=false;$('bien').textContent='Guardar los cambios';$('tel').focus()};
$('f').onsubmit=function(e){e.preventDefault();var f=new FormData(this),d={modo:modo,acepta:f.get('acepta')||''};
if(modo==='corregir'){['telefono','direccion','horario','otro_plan'].forEach(function(k){d[k]=f.get(k)});d.planes=f.getAll('planes')}
mandar(d,$('bien'),function(r){
if(r.confirmada&&!r.porRevisar)fin('Listo, tu ficha está confirmada','Guardamos que la confirmaste hoy. Puede tardar unas horas en verse en la página.');
else if(r.confirmada)fin('Listo, lo guardamos','El cambio de teléfono, dirección o planes lo revisamos antes de publicarlo.');
else fin('Lo recibimos','Lo revisamos antes de cambiar la ficha.')})};
})();
</script></body></html>`
}
