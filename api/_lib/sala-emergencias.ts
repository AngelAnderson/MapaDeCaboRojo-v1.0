// La ficha de una sala de emergencias no es la ficha de un negocio (24 dic 2026, plan aprobado por
// Angel: "el formato debe estar más lindo, más legible"). Quien llega aquí tiene prisa: ¿está
// abierta?, ¿qué hago si no?, ¿dónde queda? Sin "¿Es tu negocio?", sin La Vitrina, sin preguntas
// repetidas. Colores y letra del dialecto A de DESIGN.md.
//
// Reglas de los datos (no se cambian sin fuente nueva):
//  - el 787-851-2025 del rótulo NO es de la sala: es del Hospital Oasis de Vida, el de al lado.
//  - nadie ha confirmado horario ni teléfono por llamada: se dice.
//  - Mayagüez Medical Center: teléfono de mayaguezmedical.com; adultos; "llama antes de salir".
type Sala = {
  titulo: string
  horario: string
  foto: { pie: string; alt: string }
  noche: { titulo: string; hospital: string; tel: string; nota: string }
  vecino: { texto: string; tel: string }
  fuente: string
}

const SALAS: Record<string, Sala> = {
  'sala-de-emergencias-cabo-rojo': {
    titulo: 'Sala de Emergencias de Cabo Rojo',
    horario: 'Abre todos los días de 7 AM a 11 PM.',
    foto: {
      pie: 'Foto: CaboRojo.com, julio de 2026. Tócala para verla grande.',
      alt: 'Rótulos en la entrada: CRMC Sala de Emergencia, lunes a domingo de 7:00 AM a 11:00 PM. Arriba, el rótulo del Hospital Oasis de Vida.',
    },
    noche: {
      titulo: '¿Es de noche? De 11 PM a 7 AM está cerrada.',
      hospital: 'Mayagüez Medical Center',
      tel: '7876529200',
      nota: 'Para adultos. Llama antes de salir.',
    },
    vecino: {
      texto: 'En la foto hay 2 lugares. El rótulo de arriba, el que dice "24 horas", es del Hospital Oasis de Vida, el de al lado, y habla de salud mental. Llama antes de ir. Este es el teléfono del rótulo:',
      tel: '7878512025',
    },
    fuente: 'El horario sale del rótulo de la entrada (foto de julio de 2026) y de la prensa (Metro, enero de 2025). El teléfono sale del registro federal de proveedores. Todavía no lo hemos confirmado por llamada.',
  },
}

export const salaDe = (slug: string | null | undefined): Sala | null => SALAS[String(slug || '')] || null

const tel = (t: string) => `<b class="tel">${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6)}</b>`

export const SALA_LETRA = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600;700&family=Source+Sans+3:wght@400;600;700&display=swap">`

export const SALA_CSS = `
    body { background: #faf9f7; color: #1c1917; font-family: 'Source Sans 3', -apple-system, 'Segoe UI', sans-serif; }
    .container { max-width: 640px; }
    .sala { background: #fff; border-radius: 16px; overflow: hidden; box-shadow: 0 1px 2px rgba(28,25,23,.06), 0 8px 24px rgba(28,25,23,.06); margin-bottom: 1rem; }
    .sala img { display: block; width: 100%; height: auto; }
    .sala .pie { font-size: 1rem; color: #57534e; padding: .5rem 1.25rem 0; }
    .sala .cuerpo { padding: 1rem 1.25rem 1.5rem; }
    .sala h1, .bloque h2 { font-family: Fraunces, Georgia, serif; letter-spacing: -.02em; line-height: 1.2; color: #1c1917; }
    .sala h1 { font-size: 1.85rem; margin: .25rem 0 .5rem; }
    .sala .horario { font-size: 1.3rem; font-weight: 600; line-height: 1.4; }
    .sala .llamar, .bloque .boton { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 60px; width: 100%; padding: .7rem 1rem; border-radius: 10px; text-decoration: none; text-align: center; font-size: 1.2rem; font-weight: 700; line-height: 1.3; margin-top: 1rem; }
    .sala .llamar { background: #0f766e; color: #fff; }
    .bloque { background: #fff; border-radius: 16px; padding: 1.25rem; margin-bottom: 1rem; box-shadow: 0 1px 2px rgba(28,25,23,.06), 0 8px 24px rgba(28,25,23,.06); }
    .bloque h2 { font-size: 1.35rem; margin-bottom: .5rem; }
    .bloque p { font-size: 1.1rem; line-height: 1.55; }
    .bloque .linea { background: #fff; color: #0f766e; border: 2px solid #0f766e; }
    .noche { background: #1c1917; }
    .noche h2, .noche p { color: #fff; }
    .noche .rojo { background: #b91c1c; color: #fff; }
    .noche .claro { background: #fff; color: #1c1917; }
    .noche .claro span { font-weight: 400; font-size: 1.05rem; }
    .sala strong, .bloque strong { font-weight: 700; }
    .tel { white-space: nowrap; font-weight: inherit; }
    .fuente { font-size: 1rem; line-height: 1.55; color: #57534e; padding: 0 .25rem; margin: 0 0 1rem; }
    a:focus-visible { outline: 3px solid #0d9488; outline-offset: 3px; }
    @media (max-width: 480px) { .sala h1 { font-size: 1.6rem; } .sala .horario { font-size: 1.2rem; } }
`

export function salaHtml(s: Sala, d: { foto: string | null; sello: string; direccion: string; telefono: string; telClick: string; comoLlegar: string; esc: (x: string) => string }): string {
  const { esc } = d
  return `<main>
    <div class="sala">
      ${d.foto ? `<a href="${esc(d.foto)}" aria-label="Ver la foto grande"><img src="${esc(d.foto)}" alt="${esc(s.foto.alt)}" width="1067" height="600"></a>
      <p class="pie">${esc(s.foto.pie)}</p>` : ''}
      <div class="cuerpo">
        <div><span class="badge">Sala de emergencias</span> ${d.sello}</div>
        <h1>${esc(s.titulo)}</h1>
        <p class="horario">${esc(s.horario)}</p>
        ${d.telefono ? `<a class="llamar" href="tel:+1${esc(d.telefono)}" ${d.telClick}><strong>📞 Llamar al ${tel(d.telefono)}</strong></a>` : ''}
      </div>
    </div>

    <section class="bloque noche">
      <h2>${esc(s.noche.titulo)}</h2>
      <p>Si la vida corre peligro, llama al 911 a cualquier hora.</p>
      <a class="boton rojo" href="tel:911">📞 Llamar al 911</a>
      <a class="boton claro" href="tel:+1${s.noche.tel}"><strong>📞 ${esc(s.noche.hospital)}: ${tel(s.noche.tel)}</strong><span>${esc(s.noche.nota)}</span></a>
    </section>

    <section class="bloque">
      <h2>Dónde queda</h2>
      <p>${esc(d.direccion)}</p>
      <a class="boton linea" href="${esc(d.comoLlegar)}" target="_blank" rel="noopener">Cómo llegar</a>
    </section>

    <section class="bloque">
      <h2>¿Y el rótulo de 24 horas?</h2>
      <p>${esc(s.vecino.texto)}</p>
      <a class="boton linea" href="tel:+1${s.vecino.tel}"><strong>📞 Oasis de Vida: ${tel(s.vecino.tel)}</strong></a>
    </section>

    <p class="fuente">${esc(s.fuente)}</p>
  </main>`
}
