// historial-ficha.ts · "Lo que ha cambiado en esta ficha" (7 dic 2026, plan aprobado por Angel).
//
// POR QUÉ EXISTE. La lista de médicos se copia de NPPES en un fin de semana. Lo que no se copia es
// lo que guardamos con fecha: en qué ediciones de un directorio salió, cuándo cambió el teléfono,
// cuándo escribió la oficina. Estaba todo en tablas y ninguna ficha lo enseñaba.
//
// REGLAS (las mismas de la hoja de arriba; si una se rompe aquí, se rompe en público):
//   · Solo el hallazgo positivo y el cambio con fecha. Nunca "no está en el plan" ni "no acepta".
//     La única ausencia que se dice es la de MMM, con la misma frase y el mismo filtro que la caja
//     "Ojo si tienes MMM" (npi_score >= 1 y ninguna fila dudosa en la vigente): "no lo encontramos".
//   · Nunca el número viejo. Nunca la fuente cruda de availability_history: ese campo trae nombres,
//     correos y notas privadas. Aquí solo se lee la fecha.
//   · Un teléfono que pasó a vacío o salió de vacío NO es "cambió": 1,459 de los 1,652 cambios de
//     teléfono guardados al 7 dic 2026 son contactos ocultados (casa y celular de NPPES), no números
//     nuevos. Solo cuenta cuando los 10 dígitos de antes y de después existen y son distintos (126).
//   · Nunca resultados de llamadas por oficina, nunca "verificado".
//   · Si no hay ningún renglón con dato, el bloque no sale. No se escribe "sin cambios": no ver un
//     cambio no prueba que no lo hubo.
//
// Pura y sin red arriba (renglonesHistorial); la lectura (leerHistorial) falla cerrada por pieza.
// Prueba: node scripts/test-historial-ficha.mjs

export type Renglon = { fecha: string; es: string; en: string }

export type DatosHistorial = {
  /** Ediciones de MMM con cruce exacto. null = no se nombra MMM (sin fila, o la vigente es dudosa). */
  mmm: { primera: string; ultima: string } | null
  mmmVigente: string
  /** Ediciones del Plan Vital de First Medical (v2) donde aparece el NPI, p. ej. ['feb-2024','jul-2026']. */
  vitalEds: string[]
  vitalVigente: string
  /** Ediciones de Triple-S Advantage (fecha ISO) donde aparece con cruce exacto. */
  tssEds: string[]
  tssPrev: string
  tssVigente: string
  /** Fechas ISO de cambios REALES de teléfono (10 dígitos distintos, ninguno vacío). */
  telCambios: string[]
  /** Fechas ISO de reclamos de la oficina ya aplicados a la ficha. */
  oficina: string[]
  contactoOculto: boolean
}

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const MESES_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ABREV: Record<string, number> = { ene: 0, feb: 1, mar: 2, abr: 3, may: 4, jun: 5, jul: 6, ago: 7, sep: 8, oct: 9, nov: 10, dic: 11 }

/** '2027-01-01' → 'enero de 2027' / 'January 2027'. Una edición es un mes, no un día. */
export function mesEdicion(iso: string, en = false): string {
  const m = /^(\d{4})-(\d{2})/.exec(String(iso || ''))
  if (!m) return String(iso || '')
  const i = Number(m[2]) - 1
  return en ? `${MESES_EN[i]} ${m[1]}` : `${MESES_ES[i]} de ${m[1]}`
}

/** 'jul-2026' → 'julio de 2026' / 'July 2026' (así nombra las ediciones fmvital_directorio_v2). */
export function mesVital(ed: string, en = false): string {
  const m = /^([a-z]{3})-(\d{4})$/.exec(String(ed || ''))
  if (!m || !(m[1] in ABREV)) return String(ed || '')
  return en ? `${MESES_EN[ABREV[m[1]]]} ${m[2]}` : `${MESES_ES[ABREV[m[1]]]} de ${m[2]}`
}
const ordenVital = (ed: string) => { const m = /^([a-z]{3})-(\d{4})$/.exec(ed); return m && m[1] in ABREV ? Number(m[2]) * 12 + ABREV[m[1]] : -1 }

/** Fecha con día en hora de Puerto Rico (UTC-4 todo el año): '2026-12-03T02:00Z' → '2 de diciembre de 2026'. */
export function diaPR(iso: string, en = false): string {
  const t = Date.parse(String(iso || ''))
  if (!Number.isFinite(t)) return ''
  const d = new Date(t - 4 * 3600000)
  const dia = d.getUTCDate(), mes = d.getUTCMonth(), y = d.getUTCFullYear()
  return en ? `${MESES_EN[mes]} ${dia}, ${y}` : `${dia} de ${MESES_ES[mes]} de ${y}`
}

/** Los renglones, del más nuevo al más viejo. Vacío = el bloque no sale. */
export function renglonesHistorial(d: DatosHistorial): Renglon[] {
  const out: Renglon[] = []

  if (d.mmm) {
    if (d.mmm.ultima === d.mmmVigente) {
      // Entrar no se anuncia: "antes no estaba" es una ausencia que el cruce (52% de las filas) no prueba.
      if (d.mmm.primera !== d.mmm.ultima) out.push({
        fecha: d.mmmVigente,
        es: `Aparece en el directorio de MMM desde la edición de ${mesEdicion(d.mmm.primera)}. Sigue en la de ${mesEdicion(d.mmmVigente)}.`,
        en: `Listed in the MMM directory since the ${mesEdicion(d.mmm.primera, true)} edition. Still in the ${mesEdicion(d.mmmVigente, true)} one.`,
      })
    } else out.push({
      fecha: d.mmmVigente,
      es: `Estaba en el directorio de MMM de ${mesEdicion(d.mmm.ultima)}. No lo encontramos en el de ${mesEdicion(d.mmmVigente)}.`,
      en: `Was in the ${mesEdicion(d.mmm.ultima, true)} MMM directory. We could not find them in the ${mesEdicion(d.mmmVigente, true)} one.`,
    })
  }

  const vital = Array.from(new Set(d.vitalEds)).filter(e => ordenVital(e) >= 0).sort((a, b) => ordenVital(a) - ordenVital(b))
  if (vital.length >= 2 && vital.includes(d.vitalVigente) && vital[0] !== d.vitalVigente) out.push({
    fecha: `${d.vitalVigente.slice(4)}-${String(ABREV[d.vitalVigente.slice(0, 3)] + 1).padStart(2, '0')}-01`,
    es: `Aparece en el directorio del Plan Vital de First Medical desde la edición de ${mesVital(vital[0])}. Sigue en la de ${mesVital(d.vitalVigente)}.`,
    en: `Listed in the First Medical Plan Vital directory since the ${mesVital(vital[0], true)} edition. Still in the ${mesVital(d.vitalVigente, true)} one.`,
  })

  // Triple-S: solo cuando está en las 2. Estar en 2025 y no cruzar en 2027 NO se escribe (ver la ficha: de 475 así,
  // entre 134 y 476 salieron de verdad; el resto es cruce que no pegó).
  if (d.tssEds.includes(d.tssPrev) && d.tssEds.includes(d.tssVigente)) out.push({
    fecha: d.tssVigente,
    es: `Aparece en el directorio de Triple-S Advantage en la edición de 2025 y en la de 2027.`,
    en: `Listed in the Triple-S Advantage directory in both the 2025 and the 2027 editions.`,
  })

  if (!d.contactoOculto) {
    const tel = d.telCambios.filter(f => Number.isFinite(Date.parse(f))).sort()
    if (tel.length) {
      const ult = tel[tel.length - 1]
      out.push({
        fecha: ult,
        es: `El teléfono de esta ficha cambió el ${diaPR(ult)}.`,
        en: `The phone number on this page changed on ${diaPR(ult, true)}.`,
      })
    }
  }

  const ofi = d.oficina.filter(f => Number.isFinite(Date.parse(f))).sort()
  if (ofi.length) {
    const ult = ofi[ofi.length - 1]
    out.push({
      fecha: ult,
      es: `La oficina nos escribió el ${diaPR(ult)} y pusimos lo que nos dijo.`,
      en: `The office wrote to us on ${diaPR(ult, true)} and we added what they told us.`,
    })
  }

  return out.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0))
}

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const TITULO_HISTORIAL = { es: 'Lo que ha cambiado en esta ficha', en: 'What has changed on this page' }

/** El bloque HTML. '' si no hay renglones. Letra de 16px o más y contraste 4.5:1 (Mayores primero). */
export function historialHtml(rs: Renglon[], en = false): string {
  if (!rs.length) return ''
  return `<section id="historial" class="not-prose mt-6 bg-white border border-stone-200 rounded-2xl shadow-sm overflow-hidden" aria-labelledby="h-hist">
    <h2 id="h-hist" class="font-display text-[21px] font-bold text-stone-900 m-0 px-5 pt-5">${en ? TITULO_HISTORIAL.en : TITULO_HISTORIAL.es}</h2>
    <p class="m-0 px-5 pb-3 pt-0.5 text-base text-stone-700">${en ? 'What we have kept, with its date. A copy of the federal registry does not have this.' : 'Lo que hemos guardado, con su fecha. Una copia del registro federal no trae esto.'}</p>
    <ul class="m-0 p-0 list-none">${rs.map(r => `<li class="px-5 py-3.5 border-t border-stone-200 text-base text-stone-800">${esc(en ? r.en : r.es)}</li>`).join('')}</ul>
  </section>`
}

/** Filas para la versión ?md=1 (la que leen los agentes). */
export function historialFilasMd(rs: Renglon[], en = false): string[][] {
  return rs.map(r => [en ? r.en : r.es])
}

const diez = (v: any) => String(v || '').replace(/\D/g, '').slice(-10)

/**
 * Lee las 4 piezas que la ficha no tenía ya en la mano. Cada una falla cerrada: si su consulta
 * falla, esa pieza viene vacía y su renglón no sale. Nunca lanza.
 */
export async function leerHistorial(supabase: any, a: { placeId: string; npi: string; tablaVital: string; tssPrev: string; tssVigente: string }): Promise<Pick<DatosHistorial, 'vitalEds' | 'tssEds' | 'telCambios' | 'oficina'>> {
  const vacio = { data: null as any }
  const seguro = (q: any) => Promise.resolve(q).then((r: any) => (r && !r.error ? r : vacio)).catch(() => vacio)
  const [tel, ofi, vit, tss] = await Promise.all([
    seguro(supabase.from('availability_history').select('changed_at,old_value,new_value').eq('place_id', a.placeId).eq('field', 'phone').order('changed_at', { ascending: true }).limit(50)),
    seguro(supabase.from('provider_claims').select('created_at').eq('npi', a.npi).eq('status', 'applied').order('created_at', { ascending: true }).limit(20)),
    seguro(supabase.from(a.tablaVital).select('edicion').eq('npi', a.npi).limit(200)),
    seguro(supabase.from('plan_directory_snapshot').select('edition_date').eq('plan', 'Triple-S Advantage').in('edition_date', [a.tssPrev, a.tssVigente]).eq('npi', a.npi).gte('npi_score', 1).limit(200)),
  ])
  return {
    telCambios: (tel.data || []).filter((r: any) => { const x = diez(r.old_value), y = diez(r.new_value); return x.length === 10 && y.length === 10 && x !== y }).map((r: any) => String(r.changed_at)),
    oficina: (ofi.data || []).map((r: any) => String(r.created_at)),
    vitalEds: Array.from(new Set((vit.data || []).map((r: any) => String(r.edicion)))) as string[],
    tssEds: Array.from(new Set((tss.data || []).map((r: any) => String(r.edition_date).slice(0, 10)))) as string[],
  }
}
