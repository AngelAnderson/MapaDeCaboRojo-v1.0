// Prueba de "Lo que ha cambiado en esta ficha" (7 dic 2026). Las reglas que no se pueden romper en
// público: solo el positivo, nunca el número viejo, un teléfono ocultado no es un cambio, y sin dato
// no hay bloque. Uso: node scripts/test-historial-ficha.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
const src = transformSync(readFileSync('api/_lib/historial-ficha.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code
const m = { exports: {} }; vm.runInNewContext(src, { module: m, exports: m.exports, Date, Number, Array, Set, String, Promise })
const { renglonesHistorial, historialHtml, historialFilasMd, leerHistorial, diaPR, mesEdicion, mesVital } = m.exports
let ok = 0, fail = 0
const t = (n, c) => { c ? ok++ : (fail++, console.error('FALLA', n)) }
const base = { mmm: null, mmmVigente: '2027-01-01', vitalEds: [], vitalVigente: 'jul-2026', tssEds: [], tssPrev: '2025-09-09', tssVigente: '2027-01-01', telCambios: [], oficina: [], contactoOculto: false }
const R = (x) => renglonesHistorial({ ...base, ...x })
const txt = (x) => R(x).map(r => r.es).join(' | ')

t('sin dato: 0 renglones y el bloque no sale', R({}).length === 0 && historialHtml(R({})) === '')
t('fechas: edición es mes', mesEdicion('2024-12-01') === 'diciembre de 2024' && mesVital('feb-2024') === 'febrero de 2024')
t('fecha en hora de PR (UTC-4), no UTC', diaPR('2026-12-03T02:00:00Z') === '2 de diciembre de 2026')

// MMM
t('MMM continuo', txt({ mmm: { primera: '2024-12-01', ultima: '2027-01-01' } }) === 'Aparece en el directorio de MMM desde la edición de diciembre de 2024. Sigue en la de enero de 2027.')
t('MMM solo en la vigente: entrar NO se anuncia', R({ mmm: { primera: '2027-01-01', ultima: '2027-01-01' } }).length === 0)
const salio = txt({ mmm: { primera: '2024-12-01', ultima: '2025-12-01' } })
t('MMM salió: "no lo encontramos", con las 2 ediciones', salio === 'Estaba en el directorio de MMM de diciembre de 2025. No lo encontramos en el de enero de 2027.')

// Plan Vital First Medical
t('Vital continuo desde la primera edición', txt({ vitalEds: ['jul-2026', 'feb-2024', 'feb-2026'] }).includes('Plan Vital de First Medical desde la edición de febrero de 2024. Sigue en la de julio de 2026.'))
t('Vital solo en la vigente: nada', R({ vitalEds: ['jul-2026'] }).length === 0)
t('Vital en viejas y NO en la vigente: nada (la ausencia no se publica)', R({ vitalEds: ['feb-2024', 'feb-2026'] }).length === 0)
t('Vital: ago-2026 (mal leída) no cuenta como "sigue"', R({ vitalEds: ['feb-2024', 'ago-2026'] }).length === 0)

// Triple-S
t('Triple-S en las 2 ediciones', txt({ tssEds: ['2025-09-09', '2027-01-01'] }).includes('Triple-S Advantage en la edición de 2025 y en la de 2027'))
t('Triple-S solo en 2025: nada (nunca "no aparece en 2027")', R({ tssEds: ['2025-09-09'] }).length === 0)
t('Triple-S solo en 2027: nada', R({ tssEds: ['2027-01-01'] }).length === 0)

// Teléfono y oficina
t('teléfono: sale la fecha del último cambio', txt({ telCambios: ['2026-10-22T15:00:00Z', '2026-12-03T15:00:00Z'] }) === 'El teléfono de esta ficha cambió el 3 de diciembre de 2026.')
t('teléfono con contacto oculto: nada', R({ telCambios: ['2026-12-03T15:00:00Z'], contactoOculto: true }).length === 0)
t('oficina', txt({ oficina: ['2026-12-05T14:00:00Z'] }) === 'La oficina nos escribió el 5 de diciembre de 2026 y pusimos lo que nos dijo.')

// Orden y palabras prohibidas
const todo = R({ mmm: { primera: '2024-12-01', ultima: '2025-12-01' }, vitalEds: ['feb-2024', 'jul-2026'], tssEds: ['2025-09-09', '2027-01-01'], telCambios: ['2026-12-03T15:00:00Z'], oficina: ['2026-12-05T14:00:00Z'] })
t('5 renglones, del más nuevo al más viejo', todo.length === 5 && todo.every((r, i) => i === 0 || todo[i - 1].fecha >= r.fecha))
const junto = todo.map(r => r.es + ' ' + r.en).join(' ').toLowerCase()
for (const p of ['verificad', 'acepta', 'no está en', 'fuera de la red', 'no contest', 'verified', 'accepts', 'out of network', '—'])
  t(`nunca dice "${p}"`, !junto.includes(p))
t('nunca enseña un número de teléfono', !/\d{3}[-\s.)]*\d{3}[-\s.]*\d{4}/.test(junto))
const html = historialHtml(todo)
t('html: título, 5 <li>, letra de 16px (text-base), sin letra chiquita', html.includes('Lo que ha cambiado en esta ficha') && (html.match(/<li /g) || []).length === 5 && !/text-(xs|sm|\[1[0-5])/.test(html))
t('html escapa', historialHtml([{ fecha: '2026-01-01', es: '<b>x</b>', en: '' }]).includes('&lt;b&gt;x&lt;/b&gt;'))
t('md: 1 fila por renglón', historialFilasMd(todo).length === 5)

// La lectura: qué cuenta como cambio de teléfono, y que falla cerrada
const db = (tablas) => ({ from: (tb) => { const q = { select: () => q, eq: () => q, in: () => q, gte: () => q, order: () => q, limit: () => (tablas[tb] instanceof Error ? Promise.reject(tablas[tb]) : Promise.resolve(tablas[tb] || { data: [] })) }; return q } })
const args = { placeId: 'p', npi: '1234567890', tablaVital: 'fmvital_directorio_v2', tssPrev: '2025-09-09', tssVigente: '2027-01-01' }
const h1 = await leerHistorial(db({
  availability_history: { data: [
    { changed_at: '2026-09-06T10:00:00Z', old_value: '(787) 555-0101', new_value: null },            // ocultado: no es cambio
    { changed_at: '2026-09-07T10:00:00Z', old_value: null, new_value: '787-555-0101' },               // revelado: no es cambio
    { changed_at: '2026-09-08T10:00:00Z', old_value: '(787) 555-0101', new_value: '+17875550101' },   // formato: no es cambio
    { changed_at: '2026-10-22T10:00:00Z', old_value: '(787) 555-0101', new_value: '787-555-0202' },   // cambio real
  ] },
  provider_claims: { data: [{ created_at: '2026-11-30T12:00:00Z' }] },
  fmvital_directorio_v2: { data: [{ edicion: 'feb-2024' }, { edicion: 'feb-2024' }, { edicion: 'jul-2026' }] },
  plan_directory_snapshot: { data: [{ edition_date: '2027-01-01' }, { edition_date: '2025-09-09' }] },
}), args)
t('lectura: de 4 movimientos de teléfono, 1 es cambio real', h1.telCambios.length === 1 && h1.telCambios[0].startsWith('2026-10-22'))
t('lectura: ediciones sin repetir', h1.vitalEds.length === 2 && h1.tssEds.length === 2 && h1.oficina.length === 1)
const h2 = await leerHistorial(db({ availability_history: new Error('boom'), provider_claims: { error: { message: 'x' }, data: [{ created_at: '2026-11-30' }] } }), args)
t('lectura: una consulta que falla deja su pieza vacía y no lanza', h2.telCambios.length === 0 && h2.oficina.length === 0 && h2.vitalEds.length === 0)

console.log(`${ok} pasan, ${fail} fallan`)
process.exit(fail ? 1 : 0)
