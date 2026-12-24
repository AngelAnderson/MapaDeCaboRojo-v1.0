// node scripts/prueba-etiquetas.mjs  · etiquetas, horario agrupado y párrafos (api/_lib/etiquetas.ts)
import assert from 'node:assert/strict'
import { build } from 'esbuild'
const r = await build({ entryPoints: [new URL('../api/_lib/etiquetas.ts', import.meta.url).pathname], bundle: true, format: 'esm', write: false })
const { etiquetaSub, rangoCorto, agrupaHorario, parrafos } = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'))
const todos = (t) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [i, t]))
let n = 0
const es = (a, b) => { assert.deepEqual(a, b); n++ }

es(etiquetaSub('sala_de_emergencias'), 'Sala de emergencias')
es(etiquetaSub('beauty_salon'), 'Salón de belleza')
es(etiquetaSub('cosa_nueva_rara'), 'Cosa nueva rara')
es(etiquetaSub('Refrigeración y AC'), 'Refrigeración y AC')
es(etiquetaSub(null), '')

es(rangoCorto('8:30\u202fAM\u2009\u2013\u20095:30\u202fPM'), '8:30 AM a 5:30 PM')
es(rangoCorto('07:00 – 23:00'), '7 AM a 11 PM')
es(rangoCorto('12:00 PM – 12:00 AM'), '12 PM a 12 AM')
es(rangoCorto('00:00 - 23:59'), 'abierto 24 horas')
es(rangoCorto('11:00 AM – 2:00 PM, 5:00 – 9:00 PM'), '11 AM a 2 PM, 5 a 9 PM')
es(rangoCorto('Closed'), 'cerrado')
es(rangoCorto('Por cita'), 'Por cita')

es(agrupaHorario(todos('7:00 AM - 11:00 PM')), ['Todos los días: 7 AM a 11 PM'])
es(agrupaHorario({ ...todos('8:00 AM – 5:00 PM'), 6: 'Closed', 0: 'Closed' }), ['Lunes a viernes: 8 AM a 5 PM', 'Sábado y domingo: cerrado'])
es(agrupaHorario({ ...todos('9:00 AM – 5:00 PM'), 1: 'Closed', 0: 'Closed' }), ['Lunes: cerrado', 'Martes a sábado: 9 AM a 5 PM', 'Domingo: cerrado'])
es(agrupaHorario({ 1: '08:00 – 12:00', 3: '08:00 – 12:00' }), ['Lunes: 8 AM a 12 PM', 'Miércoles: 8 AM a 12 PM'])
es(agrupaHorario({}), [])

es(parrafos('Corta. Sale igual.'), ['Corta. Sale igual.'])
const largo = 'El Dr. Juan Pérez atiende en la Carr. 101 de Cabo Rojo hace muchos años y conoce a todo el mundo. '.repeat(4).trim()
const p = parrafos(largo)
assert.ok(p.length > 1 && p.every((x) => !/(Dr|Carr)\.$/.test(x))); n++
es(p.join(' '), largo)
console.log(`etiquetas: ${n} pruebas pasan`)
