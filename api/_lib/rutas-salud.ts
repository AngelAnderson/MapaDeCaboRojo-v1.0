import { SPECIALIST_SUBS } from './registro-subs.js'

// rutas-salud.ts — un récord, una ruta. La ÚNICA copia del mapa.
//
// POR QUÉ EXISTE (2026-09-01): este mapa vivía copiado en 3 archivos
// (api/farmacia.ts, api/negocio.ts, api/sitemap.ts). Los comentarios de cada
// copia decían "espejo EXACTO" de las otras. No lo eran:
//
//   · farmacia.ts servía 11 rutas. negocio.ts y sitemap.ts conocían 10.
//     La que faltaba, `fisiatra`, quedó con dos casas: 200 en /fisiatra/ y
//     200 en /negocio/, cada una con su propia canónica.
//   · Ninguna de las 3 normalizaba acentos, y en `places` hay 621
//     'quiropráctico' y 11 'óptica' CON tilde. Para las 3 copias esas
//     subcategorías simplemente no existían.
//
// Ese segundo detalle no era cosmético: desarmaba una guardia que YA estaba
// escrita. api/sitemap.ts se salta a propósito los proveedores con NPI en ruta
// de especialista, porque su canónica vive en registromedicopr.com y anunciarlos
// aquí es pedirle a Google que indexe una página que dice "la buena está en el
// otro dominio". Como la ruta salía `undefined` por el acento, la guardia nunca
// disparaba y 874 proveedores con NPI se anunciaban igual bajo /negocio/. O sea
// exactamente la duplicación entre dominios que la guardia existía para evitar.
//
// Regla: si tocas este mapa, lo tocas AQUÍ. No lo vuelvas a copiar.
// Verificado contra `places` el 1 sep 2026.

// Las 11 rutas de salud que api/farmacia.ts sabe renderizar. La llave es la
// subcategoría YA normalizada (minúscula, sin tilde); el valor es el prefijo.
export const RUTAS_SALUD: Record<string, string> = {
  farmacia: 'farmacia',
  dentista: 'dentista',
  veterinario: 'veterinario',
  medico: 'medico',
  hospital: 'hospital',
  laboratorio: 'laboratorio',
  optica: 'optica',
  'salud-mental': 'salud-mental',
  quiropractico: 'quiropractico',
  gimnasio: 'gimnasio',
  fisiatra: 'fisiatra',
};

// En estas rutas, un proveedor CON NPI canonicaliza a registromedicopr.com
// ("un récord, un dominio", LOCKED 30 jul 2026). Sin NPI se queda en el Mapa.
export const REG_ESPECIALISTA_TYPES = new Set([
  'medico', 'dentista', 'salud-mental', 'quiropractico', 'fisiatra', 'optica',
]);

/** minúscula + sin tilde. 'Quiropráctico' -> 'quiropractico'. */
export function sinTilde(s: unknown): string {
  return String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * La ruta canónica de un récord. Devuelve 'negocio' cuando no le toca ninguna
 * ruta de salud — nunca null, para que quien llame no tenga que decidir nada.
 */
export function rutaDeRecord(category: unknown, subcategory: unknown): string {
  if (String(category ?? '').toUpperCase() !== 'HEALTH') return 'negocio';
  return RUTAS_SALUD[sinTilde(subcategory)] || 'negocio';
}

/**
 * true si la canónica de este récord vive en registromedicopr.com, o sea si el
 * Mapa NO debe anunciarlo ni reclamarlo. Requiere NPI: sin NPI es del Mapa.
 */
export function esDelRegistro(ruta: string, npi: unknown): boolean {
  return Boolean(npi) && REG_ESPECIALISTA_TYPES.has(ruta);
}

// ── Un récord, un dominio, de verdad (28 dic 2026) ──────────────────────────
// La canónica hacia registromedicopr.com es una sugerencia, y Google no la siguió: en las 4
// semanas al 27 dic 2026, 3,035 fichas de proveedores de fuera de Cabo Rojo salieron en Google
// desde los 2 dominios a la vez (Mapa: 39,920 impresiones, 161 clics, posición 10.3; la misma
// ficha en el Registro: 51,692 impresiones, 764 clics, posición 8.1). El 301 no es una sugerencia.
//
// Va por MITADES para medirlo: se reparte por el penúltimo dígito del NPI (el último está tomado
// por la prueba del historial hasta el 18 ene 2027). El slug termina en los últimos 4 dígitos del
// NPI, así que la mitad se lee en el URL de Search Console.
//   'mitad'   -> 301 si el penúltimo dígito es par. Lectura: 28 días después de publicar.
//   'todas'   -> 301 para todas las elegibles.
//   'apagado' -> como antes. El 301 se guarda 1 día en el CDN, así que volver atrás toma 1 día.
export type Modo301 = 'mitad' | 'todas' | 'apagado'
export const MODO_301_REGISTRO: Modo301 = 'mitad'
const SUBS_DEL_REGISTRO = new Set<string>(SPECIALIST_SUBS)

/**
 * El URL del Registro a donde va esta ficha, o null si se queda en el Mapa. Solo cuando la ficha
 * del Registro existe y abre: mismas condiciones que handleEspecialista (NPI, abierta, publicada,
 * categoría del Registro). Cabo Rojo NUNCA se mueve: es el pueblo del Mapa.
 */
export function destinoRegistro(p: any, modo: Modo301 = MODO_301_REGISTRO): string | null {
  if (modo === 'apagado' || !p) return null
  const npi = String(p.npi ?? '')
  if (!/^\d{10}$/.test(npi) || !p.slug) return null
  if (String(p.category ?? '').toUpperCase() !== 'HEALTH' || !SUBS_DEL_REGISTRO.has(String(p.subcategory ?? ''))) return null
  if (p.status !== 'open' || p.visibility !== 'published' || p.fuera_de_pr === true) return null
  if (!p.municipality || sinTilde(p.municipality).trim() === 'cabo rojo') return null
  if (modo === 'mitad' && Number(npi[8]) % 2 !== 0) return null
  return `https://registromedicopr.com/especialista/${encodeURIComponent(String(p.slug))}`
}
