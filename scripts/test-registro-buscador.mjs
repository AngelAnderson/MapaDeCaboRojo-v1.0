// Uso: node scripts/test-registro-buscador.mjs
// Búsquedas reales del Registro (Google y el buscador del sitio, 28 dic 2026) que se leían mal.
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
const m = { exports: {} }
new Function('module', 'exports', transformSync(readFileSync('api/_lib/registro-buscador.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code)(m, m.exports)
const { leerBusqueda, leerSintomas, ordenarPorParecido, REGISTRO_BUSCADOR_JS, PUEBLOS_PR, EXTRA_BUSCABLE } = m.exports
const src = readFileSync('api/mapa-pages.ts', 'utf8')
const lista = (a) => { const i = src.indexOf('= [', src.indexOf(a)) + 2; return vm.runInNewContext('(' + src.slice(i, src.indexOf('\n]', i) + 2) + ')') }
const SPECS = [...lista('const REGISTRY_SPECS:'), ...EXTRA_BUSCABLE], SYM = lista('const SYMPTOM_MAP:')
let ok = 0, fail = 0
const t = (n, c, v) => { c ? ok++ : (fail++, console.error('FALLA', n, v === undefined ? '' : JSON.stringify(v))) }
const lee = q => leerBusqueda(q, PUEBLOS_PR, SPECS)

// 1. Especialidad y pueblo, con plural, "en", acentos y errores de dedo
for (const [q, muni, spec] of [
  ['neurologos en bayamon puerto rico', 'Bayamón', 'neurólogo'], ['dentistas en manati', 'Manatí', 'dentista'],
  ['mejores psiquiatras en bayamón', 'Bayamón', 'psiquiatra'], ['otorinolaringologo mayaguez', 'Mayagüez', 'otorrinolaringólogo'],
  ['podiatras en manati', 'Manatí', 'podiatra'], ['endocrinologa ponce', 'Ponce', 'endocrinólogo'],
  ['reumatólogo en las piedras', 'Las Piedras', 'reumatólogo'], ['urologos mayaguez', 'Mayagüez', 'urólogo'],
  ['laboratorio en rio grande', 'Río Grande', 'laboratorio clínico'], ['hogares cuido cabo rojo', 'Cabo Rojo', 'hogar de envejecientes'],
  ['número de teléfono de fisiatras en ponce', 'Ponce', 'fisiatra'], ['dentista pediatrico bayamon', 'Bayamón', 'dentista pediátrico'],
  ['médico internista cerca de mi', null, 'internista'], ['terapia ocupacional', null, 'terapista ocupacional'], ['genetivista', null, 'genetista'],
]) { const l = lee(q); t(q, l.muni === muni && l.specs[0] === spec && !l.nombre.length, l) }

// 2. El nombre queda aparte de la especialidad y del pueblo
for (const [q, nombre, spec] of [
  ['dr vargas oftalmologo arecibo', 'vargas', 'oftalmólogo'], ['migdalia rosario maxilofacial ponce horario teléfono', 'migdalia rosario', 'cirujano oral'],
  ['dr miranda endocrinologist', 'miranda', 'endocrinólogo'], ['dr. david lopez', 'david lopez', undefined], ['dra dolores perez', 'dolores perez', undefined],
  ['gastroenterologo dr. henry dejesus', 'henry jesus', 'gastroenterólogo'],
]) { const l = lee(q); t(q, l.nombre.join(' ') === nombre && l.specs[0] === spec, l) }

// 3. Un apellido no es un síntoma
for (const q of ['maria matos', 'dr reyes', 'cabo rojo', 'melissa colon', 'nicole rivera bone', 'gabriel santos', 'psiquiatra near me', 'reumatólogo en las piedras', 'dr angel rivera santos nefrologo', 'gastroenterologo cabo rojo'])
  t('sin síntoma: ' + q, leerSintomas(q, SYM).s.length === 0, leerSintomas(q, SYM).s)
// 4. Y un síntoma sigue siendo un síntoma
for (const [q, s] of [['tos', 'neumólogo'], ['me duele la rodilla', 'ortopeda'], ['dolor de espalda', 'fisiatra'], ['colon', 'gastroenterólogo'], ['colon irritable', 'gastroenterólogo'], ['ojo rojo', 'oftalmólogo'], ['dolor en los ojos', 'oftalmólogo'], ['diabetes', 'endocrinólogo'], ['parkinson', 'neurólogo'], ['mi hijo tiene fiebre', 'pediatra'], ['no puedo dormir ansiedad', 'psiquiatra'], ['ansied', 'psiquiatra'], ['alergias', 'alergista'], ['dolor de pecho', 'cardiólogo'], ['pie', 'podiatra']])
  t('síntoma: ' + q, leerSintomas(q, SYM).s.includes(s), leerSintomas(q, SYM).s)
t('pecho avisa del 911', leerSintomas('dolor de pecho', SYM).u === true)

// 5. El que se llama igual sale primero
const F = (name, municipality, subcategory = 'dentista') => ({ name, municipality, subcategory, phone: null, slug: null })
t('orden', ordenarPorParecido([F('Angelisse Droz Colon', 'Ponce'), F('Angel Colon', 'Lajas')], lee('angel colon'))[0].name === 'Angel Colon')
t('orden por pueblo', ordenarPorParecido([F('Ana Ruiz', 'Ponce'), F('Ana Ruiz', 'Lajas')], lee('ana ruiz lajas'))[0].municipality === 'Lajas')

t('apellido repetido', ordenarPorParecido([F('Dr(a). Alejandro Jose Loyola Velez', 'Isabela'), F('Dr(a). Jose D Velez Alicea', 'Adjuntas'), F('Dr(a). Jose Gabriel Velez Velez', 'San Germán')], lee('dr jose velez velez'))[0].municipality === 'San Germán')
t('nombre de pila primero', ordenarPorParecido([F('Dr(a). Abimael Jose Velez Velez', 'Cayey'), F('Dr. Jose Velez Velez', 'San Germán')], lee('jose velez velez'))[0].municipality === 'San Germán')

// 6. Todas las palabras de la guía de síntomas se siguen reconociendo solas
for (const e of SYM) for (const k of e.k) { const r = leerSintomas(k, SYM); if (!e.s.some(s => r.s.includes(s)) && !(e.x || []).some(x => k.includes(x))) t('guía: ' + k, false, r.s); else ok++ }

// 7. Lo que se pega en la página es JavaScript que corre en un teléfono viejo (sin =>, let, const, ``)
t('ES5', !/=>|\blet \b|\bconst \b|`/.test(REGISTRO_BUSCADOR_JS)); new vm.Script(REGISTRO_BUSCADOR_JS)
console.log(`${ok} pasaron, ${fail} fallaron`); process.exit(fail ? 1 : 0)
