// 24 dic 2026 (Angel: "los labels no deben tener un underscore, por lo menos visible al público").
// Lo que la base guarda para la máquina ("beauty_salon", 7 veces el mismo horario, un párrafo de
// 600 letras) y cómo lo lee una persona. Funciones puras: se prueban con scripts/prueba-etiquetas.mjs.

const ETIQUETAS: Record<string, string> = {
  aire_acondicionado: 'Aire acondicionado',
  auto_parts: 'Piezas de auto',
  bar_restaurant: 'Bar y restaurante',
  beauty_salon: 'Salón de belleza',
  car_wash: 'Lavado de autos',
  children_hospital: 'Hospital de niños',
  dealer_usados: 'Autos usados',
  entidad_salud: 'Servicio de salud',
  food_truck: 'Food truck',
  gas_station: 'Gasolinera',
  home_health: 'Salud en el hogar',
  hot_dog: 'Hot dogs',
  medical_building: 'Edificio médico',
  medical_supplies: 'Equipo médico',
  nursing_home: 'Hogar de envejecientes',
  pet_store: 'Tienda de mascotas',
  physical_therapy: 'Terapia física',
  psychiatric_hospital: 'Hospital psiquiátrico',
  real_estate: 'Bienes raíces',
  sala_de_emergencias: 'Sala de emergencias',
  specialty_clinic: 'Clínica especializada',
  surgical_group: 'Grupo de cirugía',
  thrift_shop: 'Tienda de segunda mano',
}

/** La subcategoría como se le enseña a la gente. Una que no conocemos: la raya pasa a espacio. */
export function etiquetaSub(sub: string | null | undefined): string {
  const s = String(sub || '').trim()
  if (!s.includes('_')) return s
  const conocida = ETIQUETAS[s.toLowerCase()]
  if (conocida) return conocida
  const t = s.replace(/_+/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const mayus = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** "07:00" → "7 AM" · "8:30 AM" → "8:30 AM" · "17:00" → "5 PM". */
function hora(h: string, m: string, ap?: string): string {
  let n = parseInt(h, 10)
  let sufijo = (ap || '').toUpperCase()
  if (!sufijo) { sufijo = n >= 12 && n < 24 ? 'PM' : 'AM'; n = n % 12 || 12 }
  return `${n}${m === '00' ? '' : `:${m}`} ${sufijo}`
}

/** El rango de un día en palabras: "8:00 AM – 5:00 PM" → "8 AM a 5 PM". */
export function rangoCorto(txt: string): string {
  const t = String(txt).replace(/[\u2009\u202f\u00a0]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/^(closed|cerrado)$/i.test(t)) return 'cerrado'
  if (/open 24 hours|abierto 24 horas/i.test(t) || /^00:00\s*[-–]\s*(00:00|23:59|24:00)$/.test(t)) return 'abierto 24 horas'
  const conAmPm = /[ap]\.?m\.?/i.test(t)
  return t
    .replace(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM)\b)?/gi, (_x, h, m, ap) =>
      ap || !conAmPm ? hora(h, m, ap) : (m === '00' ? String(parseInt(h, 10)) : `${parseInt(h, 10)}:${m}`))
    .replace(/\s*[-–—]\s*/g, ' a ')
}

/** Junta los días seguidos con el mismo horario. Entra {0..6: texto} (0 = domingo), salen líneas. */
export function agrupaHorario(porDia: Record<number, string>): string[] {
  const orden = [1, 2, 3, 4, 5, 6, 0].filter((i) => porDia[i])
  const grupos: { dias: number[]; txt: string }[] = []
  for (const i of orden) {
    const txt = rangoCorto(porDia[i])
    const g = grupos[grupos.length - 1]
    const previo = g ? g.dias[g.dias.length - 1] : -1
    if (g && g.txt === txt && (previo + 1) % 7 === i) g.dias.push(i)
    else grupos.push({ dias: [i], txt })
  }
  return grupos.map(({ dias, txt }) => {
    const a = DIAS[dias[0]], b = DIAS[dias[dias.length - 1]]
    const quien = dias.length === 7 ? 'todos los días' : dias.length === 1 ? a : dias.length === 2 ? `${a} y ${b}` : `${a} a ${b}`
    return `${mayus(quien)}: ${txt}`
  })
}

const ABREVIATURA = /(?:^|[\s(])(?:Dr|Dra|Sr|Sra|Lic|Ing|Ave|Av|Carr|Bo|Urb|Km|St|Inc|Corp|Ext|Tel|Num|Núm|Edif|Apt|Pto|Pta|[A-ZÑ])\.$/

/** Una descripción larga en párrafos cortos. La corta (hasta 280 letras) sale igual. */
export function parrafos(desc: string): string[] {
  const t = String(desc || '').trim()
  if (!t) return []
  const bloques = t.split(/\n+/).map((x) => x.trim()).filter(Boolean)
  return bloques.flatMap((b) => {
    if (b.length <= 280) return [b]
    const frases: string[] = []
    for (const f of b.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÑ¿¡0-9])/)) {
      const ult = frases.length - 1
      if (ult >= 0 && ABREVIATURA.test(frases[ult])) frases[ult] += ` ${f}`
      else frases.push(f)
    }
    const out: string[] = []
    for (const f of frases) {
      const ult = out.length - 1
      if (ult >= 0 && out[ult].length + f.length < 200) out[ult] += ` ${f}`
      else out.push(f)
    }
    return out
  })
}
