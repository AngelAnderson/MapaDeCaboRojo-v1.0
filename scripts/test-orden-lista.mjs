// Uso: node scripts/test-orden-lista.mjs
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { transformSync } from 'esbuild'
const m = { exports: {} }
vm.runInNewContext(transformSync(readFileSync('api/_lib/orden-lista.ts', 'utf8'), { loader: 'ts', format: 'cjs' }).code, { module: m, exports: m.exports })
const { ordenarLista, rango } = m.exports
let ok = 0, fail = 0
const t = (n, c) => { c ? ok++ : (fail++, console.error('FALLA', n)) }
const L = 'abcdefg'.split('').map((n, i) => ({ n, phone: `(787) 555-000${i}` })), k = i => `787555000${i}`
const S = new Map([[k(1), { ok: 0, fallos: 2 }], [k(2), { ok: 1, fallos: 3 }], [k(4), { ok: 0, fallos: 1 }], [k(6), { ok: 4, fallos: 0 }]])
const P = new Map([[k(3), 3], [k(4), 5], [k(5), 2]])
const o = (s, p, l = L) => ordenarLista(l, s, p).map(x => x.n).join('')
t('orden completo', o(S, P) === 'gcdeafb')
t('sin datos, igual', o(new Map(), new Map()) === 'abcdefg')
t('sin planes = orden de antes', o(S, new Map()) === 'gcadfbe')
t('nadie se pierde ni se repite', new Set(ordenarLista(L, S, P)).size === L.length)
t('2 planes no suben, 3 sí', rango(undefined, 2) === 3 && rango(undefined, 3) === 1)
t('sin teléfono no rompe', o(S, P, [{ n: 'x' }, ...L]) === 'gcdexafb')
t('no cambia la lista original', L.map(x => x.n).join('') === 'abcdefg')
console.log(`${ok} pasaron, ${fail} fallaron`); process.exit(fail ? 1 : 0)
