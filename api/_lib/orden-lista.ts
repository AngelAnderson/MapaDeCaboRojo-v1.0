// Orden de /registro/<especialidad>/<pueblo> (24 dic 2026).
// Antes: contestó en 30 días, sin dato, solo fallos; el resto alfabético.
// Dato (llamadas desde listas, 13 oct - 24 dic 2026, 1 por persona y teléfono, n=1,608):
//   teléfono en 3+ directorios vigentes de planes contesta 23.8% (n=969); en 0-2, 11.9% (n=639).
//   Con solo fallos pero 3+ planes: 23.0% (n=248). Sin dato y 0-2 planes: 11.9% (n=427).
// Es probabilidad de que contesten. Nunca se dice "recomendado", "mejor" ni "acepta tu plan".
export const PLANES_MIN = 3
export type Senal = { ok: number; fallos: number }
export const d10 = (v: any): string => String(v || '').replace(/\D/g, '').slice(-10)

export function rango(s: Senal | undefined, planes: number): number {
  if (s && s.ok > 0) return 0
  const fallo = !!s && s.fallos > 0
  if (planes >= PLANES_MIN) return fallo ? 2 : 1
  return fallo ? 4 : 3
}

// Sin planes (la función de la base no existe o falló) sale el orden de antes.
export function ordenarLista<T extends { phone?: any }>(lista: T[], senal: Map<string, Senal>, planes: Map<string, number>): T[] {
  return lista
    .map((p, i) => { const k = d10(p.phone); const s = senal.get(k); return { p, i, ok: s?.ok || 0, r: rango(s, planes.get(k) || 0) } })
    .sort((a, b) => a.r - b.r || (a.r === 0 ? b.ok - a.ok : 0) || a.i - b.i)
    .map(x => x.p)
}
