import { createClient } from '@supabase/supabase-js';
import { opcionesConPlazo } from './_lib/db-plazo.js'
import { BUSCAR_INDEX } from './_lib/buscar-index.js';
import { cargarSenal, type SenalCategoria } from './_lib/la-senal.js';
import { GoogleGenAI } from "@google/genai";

// 17 nov 2026: los correos pasan por `correo-relay` de Supabase (la RESEND_API_KEY de Vercel no servía).
const RESEND_URL = `${(process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co').trim()}/functions/v1/correo-relay`

const supabase = createClient(
  process.env.VITE_SUPABASE_URL || '',
  process.env.VITE_SUPABASE_ANON_KEY || '',
  opcionesConPlazo(20000),
);

export default async function handler(req: any, res: any) {
  const authHeader = req.headers.authorization;
  if (!process.env.CRON_SECRET || authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const job = (req.query.job as string) || '';

  try {
    switch (job) {
      case 'briefing':
        return await runBriefing(res);
      case 'maintenance':
        return await runMaintenance(res);
      case 'vibe':
        return await runVibe(res);
      case 'alertas':
        return await runAlertas(res);
      case 'dato':
        return await runDatoDelDia(res);
      case 'hpsa-refresh':
        return await runHpsaRefresh(res);
      case 'registro-qc':
        return await runRegistroQc(res);
      case 'salud-atencion':
        return await runSaludAtencion(res);
      case 'rutas':
        return await runRutas(req, res);
      case 'busquedas':
        return await runBusquedas(res);
      case 'demanda':
        return await runLaSenal(res);
      default:
        return res.status(400).json({ error: `Unknown job: ${job}. Use ?job=briefing|maintenance|vibe|alertas|dato|hpsa-refresh|registro-qc|salud-atencion|rutas|busquedas|demanda` });
    }
  } catch (error: any) {
    console.error(`Cron ${job} failed:`, error.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}

// --- Briefing ---
async function runBriefing(res: any) {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  const { data: logs } = await supabase.from('admin_logs').select('*').order('created_at', { ascending: false }).limit(50);
  const { data: places } = await supabase.from('places').select('name');

  const logText = logs ? logs.map((l: any) => `${l.action}: ${l.place_name} [${l.details}]`).join('\n') : "No data.";
  const placeText = places ? places.map((p: any) => p.name).join(', ') : "";

  const prompt = `Act as Business Analyst for Cabo Rojo Tourism App. Analyze logs: ${logText}. Inventory: ${placeText.substring(0,300)}. Generate Morning Briefing JSON { "en": "html", "es": "html" } with sections: Pulse, Trends, Actions, Opportunity.`;

  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash',
    contents: prompt,
    config: { responseMimeType: "application/json" }
  });

  await supabase.from('admin_logs').insert([{
    action: 'AI_BRIEFING',
    place_name: 'Daily Report',
    details: response.text || "{}",
    created_at: new Date().toISOString()
  }]);

  return res.status(200).json({ success: true });
}

// --- Maintenance ---
async function runMaintenance(res: any) {
  // 2026-09-02: service role. El cliente anon no tiene UPDATE en events ni DELETE en admin_logs;
  // este job fallaba con "permission denied for table events" desde el 22 jun.
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const logResult = [];

  // 1. Archive Past Events
  const now = new Date().toISOString();
  const { data: pastEvents } = await svc
    .from('events')
    .select('id, title')
    .lt('end_time', now)
    .neq('status', 'archived');

  if (pastEvents && pastEvents.length > 0) {
    const ids = pastEvents.map((e: any) => e.id);
    const { error: updateError } = await svc
      .from('events')
      .update({ status: 'archived' })
      .in('id', ids);
    if (updateError) throw updateError;

    logResult.push(`Archived ${ids.length} past events: ${pastEvents.map((e: any) => e.title).join(', ')}`);

    await svc.from('admin_logs').insert([{
      action: 'UPDATE_EVENT',
      place_name: 'System Maintenance',
      details: `Auto-archived ${ids.length} events.`,
      created_at: new Date().toISOString()
    }]);
  } else {
    logResult.push("No events to archive.");
  }

  // 2. Prune Old Logs (older than 60 days)
  const sixtyDaysAgo = new Date();
  sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
  const { error: deleteError } = await svc
    .from('admin_logs')
    .delete()
    .lt('created_at', sixtyDaysAgo.toISOString());
  if (!deleteError) {
    logResult.push("Pruned logs older than 60 days.");
  }

  return res.status(200).json({ success: true, report: logResult });
}

// --- Alertas de pueblo (registromedicopr.com/pueblo) ---
// Cierra el loop "🔔 te aviso cuando llegue uno nuevo": cruza especialistas verificados
// NUEVOS (places.created_at > suscripción) contra registro_alerts pendientes, le escribe
// al vecino UNA vez (one-shot, como TE AVISO del bot) y marca notified_at.
const ALERT_REGISTRY_SUBS = ['cardiólogo','psiquiatra','fisiatra','ginecólogo','pediatra','dermatólogo','gastroenterólogo','oftalmólogo','ortopeda','neurólogo','urólogo','endocrinólogo','nefrólogo','neumólogo','oncólogo','reumatólogo','geriatra','otorrinolaringólogo','infectólogo','alergista','medicina de emergencia','cirujano general','anestesiólogo','radiólogo','neurocirujano','cirujano plástico','cirujano torácico','coloproctólogo','manejo de dolor','psicólogo','optómetra','podiatra'];
function cleanLine(s: any): string {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
}
function maskEmail(e: string): string {
  const [u, d] = String(e || '').split('@');
  return `${(u || '').slice(0, 2)}***@${d || ''}`;
}
function escH(s: any): string {
  return String(s ?? '').replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string));
}
async function runAlertas(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const RESEND = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!RESEND) return res.status(200).json({ success: false, error: 'RESEND_API_KEY missing' });

  const { data: alerts } = await svc
    .from('registro_alerts')
    .select('id,email,municipio,specialty,created_at')
    .is('notified_at', null)
    .limit(200);
  if (!alerts || alerts.length === 0) return res.status(200).json({ success: true, notified: 0 });

  let notified = 0;
  const report: string[] = [];
  for (const a of alerts) {
    const subs = a.specialty ? [a.specialty] : ALERT_REGISTRY_SUBS;
    const { data: matches } = await svc
      .from('places')
      .select('name,subcategory,municipality,phone,slug,created_at')
      .eq('category', 'HEALTH').eq('status', 'open').eq('visibility', 'published')
      .not('npi', 'is', null).not('slug', 'is', null)
      .eq('municipality', a.municipio)
      .gt('created_at', a.created_at)
      .in('subcategory', subs)
      .limit(10);
    if (!matches || matches.length === 0) continue;

    // Claim ANTES de enviar (fail-closed): si Resend falla, el vecino pierde UN email (Angel lo
    // ve en el resumen y puede re-nullear notified_at), pero nunca recibe duplicados.
    const { error: claimErr } = await svc.from('registro_alerts')
      .update({ notified_at: new Date().toISOString() })
      .eq('id', a.id).is('notified_at', null);
    if (claimErr) { report.push(`FAIL claim ${a.id}: ${claimErr.message}`); continue; }

    const items = matches.map((m: any) =>
      `<li style="margin:6px 0"><strong>${escH(String(m.name).replace(/^Dr\(a\)\.\s*/, ''))}</strong> · ${escH(m.subcategory)}${m.phone ? ` · ${escH(m.phone)}` : ''}<br><a href="https://registromedicopr.com/especialista/${encodeURIComponent(m.slug)}" style="color:#0f766e">Ver el perfil verificado →</a></li>`
    ).join('');
    try {
      const r = await fetch(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json', 'Idempotency-Key': `alerta-pueblo-${a.id}` },
        body: JSON.stringify({
          from: 'Registro Médico PR <newsletter@mapadecaborojo.com>',
          to: cleanLine(a.email),
          reply_to: 'angel@angelanderson.com',
          subject: `Llegó ${matches.length === 1 ? 'un especialista nuevo' : `${matches.length} especialistas nuevos`} a ${cleanLine(a.municipio)}`,
          html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
<p>Me pediste que te avisara cuando apareciera ${a.specialty ? `un <strong>${escH(a.specialty)}</strong>` : 'un especialista nuevo'} verificado en <strong>${escH(a.municipio)}</strong>. Llegó:</p>
<ul style="padding-left:18px">${items}</ul>
<p style="font-size:14px;color:#475569">Antes de ir, llama y confirma que acepta tu plan y que está cogiendo pacientes nuevos. Los teléfonos y planes cambian.</p>
<p style="font-size:14px">Tu pueblo completo: <a href="https://registromedicopr.com/pueblo" style="color:#0f766e">registromedicopr.com/pueblo</a></p>
<p style="font-size:13px;color:#64748b">Esta alerta era de una sola vez: no te vuelvo a escribir a menos que la pidas de nuevo. Si quieres otra, actívala en la página de tu pueblo.<br>- Angel | Menos revolú, más sistema, mejor vida.</p>
</div>`,
        }),
      });
      if (!r.ok) { report.push(`FAIL alerta ${a.id} (${a.municipio}): HTTP ${r.status} — email NO salió, re-nullea notified_at pa' reintentar`); continue; }
    } catch (e: any) {
      report.push(`FAIL alerta ${a.id} (${a.municipio}): ${e?.message || 'fetch error'} — email NO salió, re-nullea notified_at pa' reintentar`);
      continue;
    }
    notified++;
    report.push(`OK ${maskEmail(a.email)} [${a.id}] → ${a.municipio}${a.specialty ? ` (${a.specialty})` : ''}: ${matches.length} match(es)`);
  }

  // Resumen a Angel (solo si pasó algo)
  if (report.length) {
    try {
      await fetch(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'Registro Médico PR <newsletter@mapadecaborojo.com>',
          to: 'angel@angelanderson.com',
          subject: `🔔 Alertas de pueblo: ${notified} vecino(s) notificado(s)`,
          html: `<p>${report.map(escH).join('<br>')}</p><p style="color:#64748b;font-size:12px">cron alertas · registro_alerts</p>`,
        }),
      });
    } catch { /* best-effort */ }
  }
  // Sin PII en el response HTTP (queda en logs de Vercel) — el detalle enmascarado va en el email a Angel.
  return res.status(200).json({ success: true, notified, failures: report.filter(r => r.startsWith('FAIL')).length });
}

// --- Vibe ---
async function runVibe(res: any) {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) throw new Error("Google API Key missing");

  const { data: places } = await supabase
    .from('places')
    .select('id, name, gmaps_url')
    .eq('status', 'open')
    .not('gmaps_url', 'is', null)
    .limit(50);

  if (!places || places.length === 0) return res.status(200).json({ msg: "No places found" });

  const shuffled = places.sort(() => 0.5 - Math.random()).slice(0, 3);
  const updates = [];

  for (const place of shuffled) {
    let gId = '';
    if (place.gmaps_url && place.gmaps_url.includes('place_id:')) {
      gId = place.gmaps_url.split('place_id:')[1].split('&')[0];
    }

    if (gId) {
      const gUrl = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${gId}&fields=name,reviews&language=es&key=${apiKey}`;
      const gRes = await fetch(gUrl);
      const gData = await gRes.json();

      if (gData.status === 'OK' && gData.result.reviews) {
        const reviewsText = gData.result.reviews.slice(0, 5).map((r: any) => `"${r.text}"`).join('\n');
        const prompt = `Act as "El Veci". Summarize the VIBE of "${place.name}" based on reviews: ${reviewsText}. Max 15 words. Puerto Rican Spanish. Be honest.`;

        const aiResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
        });

        const vibeSummary = aiResponse.text?.trim() || "Buen ambiente.";

        const { data: curr } = await supabase.from('places').select('amenities').eq('id', place.id).single();
        const newAmenities = { ...(curr?.amenities || {}), vibe_check: { text: vibeSummary, date: new Date().toISOString() } };

        await supabase.from('places').update({ amenities: newAmenities }).eq('id', place.id);
        updates.push(`${place.name}: ${vibeSummary}`);
      }
    }
  }

  await supabase.from('admin_logs').insert([{
    action: 'UPDATE',
    place_name: 'Vibe Cron',
    details: `Updated ${updates.length} places: ${updates.join(' | ')}`,
    created_at: new Date().toISOString()
  }]);

  return res.status(200).json({ success: true, updates });
}


// --- Dato del Día: rota un dato citable verificado a nightly_receipts (el Morning Dispatch lo lee) ---
// Distribución gratis / growth loop: cada día un récord distinto queda copy-paste-ready para FB, con backlink.
// Determinista por día del año (estable dentro del día, rota diario). Idempotente por run_date.
const DATOS_DEL_DIA: Array<{ t: string; u: string }> = [
  { t: 'El efecto fundador de Puerto Rico ha producido al menos 6 enfermedades genéticas con variante propia boricua documentada en la ciencia: Hermansky-Pudlak tipo 1 y tipo 3, síndrome TBCK, disquinesia ciliar RSPH4A, distrofia de cinturas SGCG y cáncer hereditario BRCA2. El mapa consolidado, en español y por pueblo:', u: 'https://registromedicopr.com/atlas' },
  { t: 'Puerto Rico es #1 de EE.UU. en enfermedades raras, pero tiene 2 genetistas clínicos (M.D.) que diagnostican, casi todos en el metro. La región de la montaña, donde se concentran las mutaciones fundadoras, tiene 0. La lista de quién existe, con teléfono:', u: 'https://registromedicopr.com/raras' },
  { t: 'Puerto Rico e Iowa tienen la misma población (3.2 millones). En 2024 el NIH invirtió $249 millones en Iowa y $90 millones en Puerto Rico. La misma gente, un tercio del dinero, pese al ADN founder-effect más valioso de la nación:', u: 'https://puertoricosinfiltros.com/investigacion' },
  { t: 'El síndrome de Hermansky-Pudlak (un albinismo con problemas de sangrado) aparece en 1 de cada 1,800 personas en el noroeste de Puerto Rico. 1 de cada 21 bebés del noroeste es portador. No es trivia: dibuja un mapa por pueblo:', u: 'https://registromedicopr.com/atlas' },
  { t: 'Una sola variante fundadora en el gen BRCA2 explica la mayoría del cáncer hereditario de seno y ovario en Puerto Rico. A diferencia de otras raras, esta SÍ se puede accionar: hay pruebas y prevención. Si hay varios casos en tu familia, se puede hacer algo hoy:', u: 'https://registromedicopr.com/atlas' },
  { t: 'Diagnosticar una enfermedad rara en Puerto Rico toma de 2 a 10 años. A Melissmar López Pimentel le tomó 11 hasta llegar al síndrome TBCK, el "Síndrome Boricua". Si tu familia está en esa espera, la TBCK Foundation de PR acompaña. No se atraviesa solo:', u: 'https://registromedicopr.com/raras' },
  { t: 'El registro oficial de enfermedades raras de PR (Ley 9-2025, $450K) sigue "en desarrollo": 42 enfermedades catalogadas, sin saber cuántas personas ni en qué pueblos. Mientras tanto, el mapa de quién puede diagnosticarlas ya existe, gratis. No hay que esperar al 2030:', u: 'https://puertoricosinfiltros.com/registro-raras' },
  { t: 'Una sola variante fundadora en el gen RSPH4A explica 2 de cada 3 casos de disquinesia ciliar primaria en Puerto Rico, con cerca de 1,624 personas afectadas y mayor concentración en Mayagüez. Se confunde con asma por años:', u: 'https://registromedicopr.com/atlas' },
  { t: 'Puerto Rico recibe menos financiamiento de investigación de salud por persona ($28) que Mississippi, el estado más pobre de EE.UU. ($31), pese a tener el ADN más valioso del país para entender enfermedades genéticas:', u: 'https://puertoricosinfiltros.com/investigacion' },
];

// --- Salud Atención: email semanal (lunes) con lo que necesita revisión en la data HPSA (Tier 2) ---
// El admin /admin/salud te muestra esto cuando entras; este cron te lo LLEVA sin que tengas que entrar.
// Cruce completo contra el registro (psiquiatra + dentista) para cazar discrepancias solo.
async function runSaludAtencion(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const RESEND = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const yearOf = (s: string) => parseInt(String(s || '').slice(0, 4), 10) || 0;
  const norm = (s: string) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

  const { data: rows } = await svc.from('pr_hpsa_designations').select('discipline,municipio,score,fte,shortage,last_update,manual_status').limit(400);
  const all = rows || [];
  const { data: log } = await svc.from('nightly_receipts').select('run_date,summary_md').eq('routine', 'hpsa-refresh').eq('reviewed_by_angel', false).order('run_date', { ascending: false }).limit(10);

  // Cruce completo: por disciplina, pueblos que HPSA marca 0 pero el registro SÍ tiene proveedor
  const DISC_SUBS: Record<string, string[]> = { mental: ['psiquiatra', 'psicólogo'], dental: ['dentista'] };
  const discrepancias: string[] = [];
  for (const [disc, subs] of Object.entries(DISC_SUBS)) {
    const { data: provs } = await svc.from('places').select('municipality').eq('category', 'HEALTH').in('subcategory', subs).not('npi', 'is', null);
    const towns = new Set((provs || []).map((p: any) => norm(p.municipality)));
    for (const r of all.filter((x: any) => x.discipline === disc && Number(x.fte) === 0 && x.manual_status !== 'ok')) {
      if (towns.has(norm(r.municipio))) discrepancias.push(`${r.municipio} (${disc}): HRSA dice 0, el registro tiene proveedor listado`);
    }
  }
  const stale = all.filter((r: any) => (2026 - yearOf(r.last_update)) >= 3 && r.manual_status !== 'ok');
  const pending = all.filter((r: any) => r.manual_status === 'verificar');
  const unreviewed = (log || []).length;

  const items: string[] = [];
  if (unreviewed) items.push(`🆕 <b>${unreviewed}</b> cambio(s) de HRSA sin revisar.`);
  if (discrepancias.length) items.push(`🔀 <b>${discrepancias.length}</b> discrepancia(s) HPSA vs registro:<br><small>${discrepancias.slice(0, 10).map(escH).join('<br>')}</small>`);
  if (pending.length) items.push(`⏳ <b>${pending.length}</b> fila(s) marcada(s) "verificar" pendientes: ${pending.slice(0, 8).map((r: any) => escH(r.municipio)).join(', ')}.`);
  if (stale.length) items.push(`🕰️ <b>${stale.length}</b> designación(es) sin actualizar en HRSA hace 3+ años.`);

  const runDate = new Date().toISOString().slice(0, 10);
  const bodyHtml = items.length
    ? `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
<p style="font-size:13px;color:#64748b">Salud que falta · revisión semanal · ${runDate}</p>
<h2 style="margin:6px 0">⚡ ${items.length} cosa(s) que necesitan tu atención</h2>
<ul style="padding-left:18px;line-height:1.8">${items.map(i => `<li>${i}</li>`).join('')}</ul>
<p style="margin-top:16px"><a href="https://puertoricosinfiltros.com/admin/salud" style="background:#0d9488;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Abrir el panel →</a></p>
<p style="font-size:12px;color:#94a3b8;margin-top:14px">La data se refresca sola cada trimestre. Este email te avisa entre refrescos si algo pide tu ojo. - Angel</p></div>`
    : `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
<p style="font-size:13px;color:#64748b">Salud que falta · revisión semanal · ${runDate}</p>
<h2 style="margin:6px 0;color:#166534">✅ Todo al día</h2>
<p>Sin cambios de HRSA sin revisar, sin discrepancias con el registro, sin pendientes. La data pública está sólida.</p>
<p style="font-size:12px;color:#94a3b8">- Angel | Menos revolú, más sistema, mejor vida.</p></div>`;

  if (RESEND) {
    try {
      await fetch(RESEND_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: 'Puerto Rico Sin Filtros <newsletter@mapadecaborojo.com>',
          to: 'angel@angelanderson.com',
          subject: items.length ? `⚡ Salud que falta: ${items.length} para revisar` : `✅ Salud que falta: todo al día`,
          html: bodyHtml,
        }),
      });
    } catch (e: any) { return res.status(200).json({ success: false, error: e?.message }); }
  }
  return res.status(200).json({ success: true, items: items.length, discrepancias: discrepancias.length, stale: stale.length, pending: pending.length, unreviewed });
}

// --- HPSA Refresh: re-verifica el barrido de designaciones de escasez de PR contra HRSA (trimestral) ---
// Las designaciones HPSA se revisan cada pocos años; sin esto, pr_hpsa_designations (y /salud-que-falta) se
// quedan viejas sin avisar. Este job re-jala el barrido, hace upsert, y si algo CAMBIÓ (score/FTE/nuevo/removido)
// escribe un nightly_receipt para que Angel lo revise. No publica nada solo.
async function runHpsaRefresh(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const BASE = 'https://gisportal.hrsa.gov/server/rest/services/Shortage/HealthProfessionalShortageAreas_FS/MapServer';
  const FIELDS = 'HPSA_NM,HPSA_SCORE,HPSA_FTE,HPSA_SHORTAGE,HPSA_FORMAL_RATIO,HPSA_DESIGNATION_POP,HPSA_DESIG_LAST_UPD_DT_TXT';
  const LAYERS: Array<[string, number]> = [['dental', 2], ['mental', 6], ['primary', 10]];
  const cleanMuni = (nm: string) => String(nm || '').replace(/^(LI|MUA|MUP|GEO)\s*-\s*/, '').replace(/\s+Municipio.*$/, '').trim();

  const fresh: any[] = [];
  for (const [disc, layer] of LAYERS) {
    const url = `${BASE}/${layer}/query?where=${encodeURIComponent("PRIMARY_STATE_NM='Puerto Rico'")}&outFields=${encodeURIComponent(FIELDS)}&returnGeometry=false&f=json&resultRecordCount=3000`;
    const r = await fetch(url);
    if (!r.ok) return res.status(200).json({ success: false, error: `HRSA ${disc} HTTP ${r.status}` });
    const d: any = await r.json();
    for (const f of (d.features || [])) {
      const a = f.attributes;
      fresh.push({
        discipline: disc, hpsa_name: a.HPSA_NM, municipio: cleanMuni(a.HPSA_NM),
        score: a.HPSA_SCORE, fte: a.HPSA_FTE, shortage: a.HPSA_SHORTAGE,
        ratio: a.HPSA_FORMAL_RATIO, pop: a.HPSA_DESIGNATION_POP, last_update: a.HPSA_DESIG_LAST_UPD_DT_TXT,
        refreshed_at: new Date().toISOString(),
      });
    }
  }
  if (fresh.length < 50) return res.status(200).json({ success: false, error: `barrido sospechosamente corto: ${fresh.length}` });

  // snapshot previo para detectar cambios
  const { data: prev } = await svc.from('pr_hpsa_designations').select('discipline,hpsa_name,score,fte');
  const prevMap: Record<string, any> = {};
  for (const p of (prev || [])) prevMap[`${p.discipline}|${p.hpsa_name}`] = p;
  const freshKeys = new Set(fresh.map(f => `${f.discipline}|${f.hpsa_name}`));

  const changes: string[] = [];
  for (const f of fresh) {
    const key = `${f.discipline}|${f.hpsa_name}`;
    const p = prevMap[key];
    if (!p) { changes.push(`🆕 NUEVA designación ${f.discipline}: ${f.municipio} (score ${f.score})`); continue; }
    if (p.score !== f.score) changes.push(`📊 ${f.municipio} ${f.discipline}: score ${p.score} → ${f.score}`);
    else if (Math.abs(Number(p.fte) - Number(f.fte)) > 0.01) changes.push(`👥 ${f.municipio} ${f.discipline}: proveedores ${Number(p.fte).toFixed(2)} → ${Number(f.fte).toFixed(2)}`);
  }
  for (const p of (prev || [])) {
    if (!freshKeys.has(`${p.discipline}|${p.hpsa_name}`)) changes.push(`❌ REMOVIDA designación ${p.discipline}: ${cleanMuni(p.hpsa_name)} (ya no certificada — verificar antes de citar)`);
  }

  // upsert el barrido fresco
  const { error: upErr } = await svc.from('pr_hpsa_designations')
    .upsert(fresh, { onConflict: 'discipline,hpsa_name' });
  if (upErr) return res.status(200).json({ success: false, error: `upsert: ${upErr.message}` });

  // solo escribe recibo si algo cambió (silencio = todo igual, no molesta a Angel)
  if (changes.length) {
    const runDate = new Date().toISOString().slice(0, 10);
    const summary = `🩺 **HPSA Refresh** (${runDate}) — el barrido federal de escasez médica de PR cambió en ${changes.length} punto(s). Revisar antes de que /salud-que-falta o el artículo del huracán citen números viejos:\n\n${changes.map(c => `- ${c}`).join('\n')}\n\nData ya actualizada en \`pr_hpsa_designations\`. Fuente: HRSA HPSA Find.`;
    await svc.from('nightly_receipts').insert({
      routine: 'hpsa-refresh', run_date: runDate, summary_md: summary,
      verify_sql: "SELECT discipline, count(*) FILTER (WHERE fte=0) AS en_cero, count(*) AS total FROM pr_hpsa_designations GROUP BY discipline;",
      reviewed_by_angel: false,
    });
  }
  return res.status(200).json({ success: true, refreshed: fresh.length, changes: changes.length, detail: changes.slice(0, 20) });
}

// --- LA SEÑAL (job=demanda): latido diario de la máquina de demanda pública (EL SALTO v2 · 2026-08-19) ---
// Cada día: agrega demand_signals_real (la MISMA función que renderiza /demanda), cuenta las
// lecturas de ayer de la página (api_logs), y escribe SU PROPIO recibo a nightly_receipts.
// Una máquina que no reporta es un fantasma futuro. Idempotente por run_date.
// Día malo (fuente vacía o rota): recibo de skip honesto, nunca números inventados.
// Kill switch: app_config 'la_senal'='off' → recibo de "apagada" y nada más.
async function runLaSenal(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const runDate = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Puerto_Rico' });

  // Idempotente: si ya hay recibo de hoy, no duplica.
  const { data: existing } = await svc.from('nightly_receipts')
    .select('id').eq('routine', 'la-senal').eq('run_date', runDate).limit(1);
  if (existing && existing.length) return res.status(200).json({ success: true, skipped: 'ya corrió hoy' });

  const senal = await cargarSenal(svc);

  // Métrica propia: lecturas de /demanda en las últimas 24h (humanos + bots de IA).
  let lecturas24h = 0;
  try {
    const { count } = await svc.from('api_logs')
      .select('id', { count: 'exact', head: true })
      .eq('endpoint', 'mapa-pages/demanda')
      .gte('created_at', new Date(Date.now() - 86400000).toISOString());
    lecturas24h = count || 0;
  } catch { /* la métrica no tumba el recibo */ }

  const verifySql = "SELECT category, count(*) AS n, count(*) FILTER (WHERE NOT matched) AS sin_respuesta FROM demand_signals_real WHERE created_at > now() - interval '28 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 15;";

  let summary: string;
  let ok = true;
  if (senal?.off) {
    summary = `🔕 **La Señal** (${runDate}) — apagada por app_config ('la_senal'='off'). La página /demanda se retira sola. Para prenderla: UPDATE app_config SET value='on' WHERE key='la_senal';`;
  } else if (!senal) {
    ok = false;
    summary = `⚠️ **La Señal** (${runDate}) — la fuente (demand_signals_real) vino vacía o rota. No se publicó ningún número nuevo: /demanda está enseñando su estado honesto de descanso. Si esto sale 2 días seguidos, el pipeline de señales del bot está roto (revisar antes que la página).`;
  } else {
    const top = senal.categorias.slice(0, 5).map((c: SenalCategoria) => `${c.nombre} (${c.n28})`).join(' · ');
    const huecos = senal.huecos.length
      ? senal.huecos.map((h: SenalCategoria) => `**${h.nombre}**: ${h.n28} búsquedas, ${h.sinRespuesta28} sin respuesta`).join(' · ')
      : 'ninguno esta semana';
    summary = `📡 **La Señal** (${runDate}) — /demanda respira sola.\n\n` +
      `- **${senal.total28}** búsquedas reales en 28 días (${senal.total7} en 7d) · **${senal.categorias.length}** categorías con señal · **${senal.total28 ? Math.round(100 * senal.conRespuesta28 / senal.total28) : 0}%** recibió respuesta del directorio (matched, no "resuelto")\n` +
      `- Top: ${top}\n` +
      `- 🕳️ Huecos (≥50% sin respuesta): ${huecos}\n` +
      `- 👀 Lecturas de /demanda en 24h: **${lecturas24h}**\n\n` +
      `Los huecos son munición de Vitrina: demanda real, pública y con fecha. Nada que aprobar: el molde ya está aprobado.`;
  }

  await svc.from('nightly_receipts').insert({
    routine: 'la-senal', run_date: runDate, summary_md: summary,
    verify_sql: verifySql, reviewed_by_angel: false,
  });
  return res.status(200).json({ success: ok, off: !!senal?.off, total28: senal?.total28 ?? null, categorias: senal?.categorias.length ?? null, huecos: senal?.huecos.length ?? null, lecturas24h });
}

// --- Registro QC mensual: monitor de frescura (read-only) → recibo en nightly_receipts ---
// Corre el 1ro de cada mes. NO muta data (ingesta de proveedores nuevos = skill /registro-sync manual).
// Vigila: duplicados, regiones nulas, backlog de embeddings, y que la disparidad siga intacta.
const REGISTRO_SUBS_QC = ['cardiólogo','psiquiatra','fisiatra','ginecólogo','pediatra','dermatólogo','gastroenterólogo','oftalmólogo','ortopeda','neurólogo','urólogo','endocrinólogo','nefrólogo','neumólogo','oncólogo','reumatólogo','geriatra','otorrinolaringólogo','infectólogo','alergista','medicina de emergencia','cirujano general','anestesiólogo','radiólogo','neurocirujano','cirujano plástico','cirujano torácico','coloproctólogo','manejo de dolor','psicólogo','optómetra','podiatra','dentista','internista','medicina de familia','terapeuta del habla','terapista físico','terapista ocupacional','quiropráctico','consejero','trabajador social','terapeuta de familia','nutricionista','physician assistant','enfermera practicante','audiólogo','partera','farmacéutico','hospital','cuidado en el hogar','hospicio','hogar de envejecientes','centro de diálisis','urgent care','clínica comunitaria','laboratorio clínico','radiología','ambulancia','patólogo','medicina ocupacional','hospitalista','medicina nuclear','genetista'];

// Refresca estrellas CMS Care Compare (SNF + home health). Additivo/seguro. Devuelve # actualizados.
function cmsToks(s: string): Set<string> {
  const n = String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(inc|llc|corp|psc|the|de|del|la|los|las|y|and|of|pr|puerto|rico|home|care|health|services?|servicios?|salud|hogar|centro|program|programa)\b/g, ' ')
  return new Set(n.replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2))
}
async function refreshCmsRatings(svc: any): Promise<{ updated: number; error?: string }> {
  try {
    const pull = async (ds: string, rf: string): Promise<Array<{ toks: Set<string>; val: number }>> => {
      const u = `https://data.cms.gov/provider-data/api/1/datastore/query/${ds}/0?conditions[0][property]=state&conditions[0][value]=PR&conditions[0][operator]==&limit=500`
      const d = await (await fetch(u)).json()
      const out: Array<{ toks: Set<string>; val: number }> = []
      for (const r of (d.results || [])) { const v = parseFloat(r[rf]); if (!isNaN(v)) out.push({ toks: cmsToks(r.provider_name), val: v }) }
      return out
    }
    const [snf, hh] = await Promise.all([pull('4pq5-n9py', 'overall_rating'), pull('6jpm-sxkc', 'quality_of_patient_care_star_rating')])
    let updated = 0
    for (const [sub, list, rtype] of [['hogar de envejecientes', snf, 'overall'], ['cuidado en el hogar', hh, 'quality_of_care']] as const) {
      const { data: ours } = await svc.from('places').select('id,name,cms_rating').eq('subcategory', sub).not('npi', 'is', null).eq('status', 'open').limit(500)
      for (const o of (ours || [])) {
        const ot = Array.from(cmsToks(o.name)); let best: number | null = null, bestSc = 0
        for (const c of list) { let sc = 0; for (const t of ot) if (c.toks.has(t)) sc++; if (sc > bestSc) { bestSc = sc; best = c.val } }
        if (best != null && bestSc >= 2 && Number(o.cms_rating) !== best) {
          await svc.from('places').update({ cms_rating: best, cms_rating_type: rtype, cms_rating_date: runMonth() }).eq('id', o.id); updated++
        }
      }
    }
    return { updated }
  } catch (e: any) { return { updated: 0, error: e.message } }
}
function runMonth(): string { return new Date().toISOString().slice(0, 7) }

async function runRegistroQc(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const runDate = new Date().toISOString().slice(0, 10);
  const { data: existing } = await svc.from('nightly_receipts')
    .select('id').eq('routine', 'registro-qc').eq('run_date', runDate).limit(1);
  if (existing && existing.length) return res.status(200).json({ success: true, skipped: 'already ' + runDate });

  // Conteo total scoped + integridad + disparidad ancla. Consultas simples via PostgREST (sin RPC nueva).
  const [{ count: total }, { count: nullRegion }, { count: nullEmbed }, { count: nullSlug }] = await Promise.all([
    svc.from('places').select('id', { count: 'exact', head: true }).not('npi', 'is', null).eq('status', 'open').in('subcategory', REGISTRO_SUBS_QC),
    svc.from('places').select('id', { count: 'exact', head: true }).not('npi', 'is', null).is('region', null),
    svc.from('places').select('id', { count: 'exact', head: true }).not('npi', 'is', null).is('embedding', null).in('subcategory', REGISTRO_SUBS_QC),
    svc.from('places').select('id', { count: 'exact', head: true }).not('npi', 'is', null).is('slug', null).in('subcategory', REGISTRO_SUBS_QC),
  ]);
  // Disparidad ancla (la vista pinned a 32): Loíza debe seguir ~0.8, San Juan ~68.9
  const { data: anchor } = await svc.from('v_registro_muni_ratio')
    .select('municipio,especialistas,por_10k_hab').in('municipio', ['Loíza', 'San Juan', 'Cabo Rojo']);
  const loiza = (anchor || []).find((a: any) => a.municipio === 'Loíza');
  const sj = (anchor || []).find((a: any) => a.municipio === 'San Juan');
  const disparidadOk = loiza && sj && Number(loiza.por_10k_hab) < 2 && Number(sj.por_10k_hab) > 50;

  // Auto-mantenimiento seguro: dedup (conservador, reversible) + refresh de estrellas CMS (additivo).
  let deduped = 0, dedupErr = '';
  try { const { data } = await svc.rpc('registro_dedup'); deduped = Number(data) || 0; } catch (e: any) { dedupErr = e.message; }
  const cms = await refreshCmsRatings(svc);
  const { count: cmsRated } = await svc.from('places').select('id', { count: 'exact', head: true }).not('cms_rating', 'is', null);

  const flags: string[] = [];
  if ((nullSlug || 0) > 0) flags.push(`🔴 ${nullSlug} proveedores sin slug (no tienen página)`);
  if ((nullRegion || 0) > 15) flags.push(`🟡 ${nullRegion} filas sin región (>15, revisar backfill)`);
  if ((nullEmbed || 0) > 1000) flags.push(`🟡 ${nullEmbed} sin embedding — corre \`gh workflow run regen-embeddings.yml -R AngelAnderson/Vecinoai\``);
  if (!disparidadOk) flags.push(`🔴 DISPARIDAD ROTA: la vista v_registro_muni_ratio ya no da los números ancla (Loíza<2, SJ>50). Revisar que sigue pinned a las 32.`);
  if (dedupErr) flags.push(`🟡 dedup falló: ${dedupErr}`);
  if (cms.error) flags.push(`🟡 refresh CMS falló: ${cms.error}`);

  const summary = `🩺 **Registro Médico PR — QC mensual** (${runDate})\n\n` +
    `- Total verificado (65 categorías): **${(total || 0).toLocaleString('en-US')}**\n` +
    `- Disparidad ancla: Loíza ${loiza?.por_10k_hab ?? '?'}/10k · San Juan ${sj?.por_10k_hab ?? '?'}/10k → ${disparidadOk ? '✅ intacta' : '🔴 ROTA'}\n` +
    `- Dedup: ${deduped} nuevo(s) duplicado(s) marcado(s) este mes · Estrellas CMS: ${cms.updated} actualizada(s), ${cmsRated || 0} facilidades calificadas\n` +
    `- Sin slug: ${nullSlug || 0} · sin región: ${nullRegion || 0} · sin embedding: ${nullEmbed || 0}\n\n` +
    (flags.length ? `**Acciones:**\n${flags.map(f => `- ${f}`).join('\n')}` : `✅ Todo verde. Pa' añadir proveedores nuevos de NPPES: corre el skill \`/registro-sync\`.`);

  const { error } = await svc.from('nightly_receipts').insert({
    routine: 'registro-qc', run_date: runDate, summary_md: summary,
    actions: flags, reviewed_by_angel: false,
  });
  if (error) return res.status(200).json({ success: false, error: error.message });
  return res.status(200).json({ success: true, run_date: runDate, total, flags: flags.length });
}

async function runDatoDelDia(res: any) {
  const svc = createClient(
    process.env.VITE_SUPABASE_URL || 'https://vprjteqgmanntvisjrvp.supabase.co',
    process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  );
  const now = new Date();
  const runDate = now.toISOString().slice(0, 10);
  // Idempotente: si ya hay Dato del Día de hoy, no dupliques.
  const { data: existing } = await svc.from('nightly_receipts')
    .select('id').eq('routine', 'dato-del-dia').eq('run_date', runDate).limit(1);
  if (existing && existing.length) return res.status(200).json({ success: true, skipped: 'already exists for ' + runDate });

  const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((now.getTime() - startOfYear) / 86400000);
  const pick = DATOS_DEL_DIA[dayOfYear % DATOS_DEL_DIA.length];
  const post = `${pick.t}\n\n🔗 ${pick.u}\n\n— Angel | Menos revolú, más sistema, mejor vida.`;

  const summary = `📲 **Dato del Día** (${runDate}) — copia y pega en FB/IG/WhatsApp. Cada dato con su fuente y su backlink al récord.\n\n> ${pick.t}\n> 🔗 ${pick.u}`;

  const { error } = await svc.from('nightly_receipts').insert({
    routine: 'dato-del-dia',
    run_date: runDate,
    summary_md: summary,
    drafts: [{ platform: 'facebook', text: post }],
    reviewed_by_angel: false,
  });
  if (error) return res.status(200).json({ success: false, error: error.message });
  return res.status(200).json({ success: true, run_date: runDate, dato_index: dayOfYear % DATOS_DEL_DIA.length, url: pick.u });
}

// --- Rutas vivas: guardarraíl contra el bug de clase que costó 12 records ---
// PRSF anunciaba 33 records en BUSCAR_INDEX y 12 no abrían (redirect a home por falta
// de rewrite). Sobrevivió meses porque nada miraba. Esto mira. Lee BUSCAR_INDEX, así que
// un record nuevo entra al chequeo solo — no hay segunda lista que se desincronice.
// Callado por defecto: solo escribe cuando algo se rompe. Alerta por delta, no digest.
const RUTAS_CONOCIDAS: Record<string, string> = {
  // La poda 72761fe los mando a /registro. Son records de salud y el registro es su casa,
  // asi que se respeta hasta que Angel diga lo contrario. Si algun dia se revierten, se
  // borran de aqui y el canary los empieza a vigilar solo.
  '/diabetes': 'la poda 72761fe lo mando a /registro (records de salud viven en el registro)',
  '/telemedicina': 'la poda 72761fe lo mando a /registro (records de salud viven en el registro)',
};
// Marca del SPA: si una ruta de PRSF devuelve 200 pero sirve esto, es soft-404 con el sitio
// equivocado. Ese fue el modo de fallo silencioso de /cuatro-economias antes del rewrite.
const SPA_MARK = 'El Veci — El Copiloto del Pueblo';
// Respaldo si BUSCAR_INDEX no carga. Se desincroniza con el tiempo: el email lo dice
// cuando se usa, para que se note en vez de fingir cobertura completa.
const RUTAS_RESPALDO = ['/agua','/basura','/costo-de-vida','/cuatro-economias','/cupon','/exposicion-ai','/historial','/investigacion','/luz','/no-se-mide','/prediccion','/promesas','/recuperacion','/retiro','/rompelo','/sigue-el-dinero','/trabajo'];

// Lo que PR le pregunto al record esta semana y el record no tenia. Es la unica
// cola de trabajo del sitio que no sale de una corazonada: sale de gente que vino,
// pregunto, y se fue con las manos vacias. Si no llega por email, nadie la mira.
// Los eventos 'search'/'search_no_result' se empezaron a guardar el 29 jul 2026
// (antes el whitelist de sinfiltros-log los botaba en silencio).
async function runBusquedas(res: any) {
  const RESEND = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const desde = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data, error } = await supabase
    .from('prsf_events').select('event,target,created_at')
    .in('event', ['search', 'search_no_result', 'ask'])
    .gte('created_at', desde).limit(5000);
  if (error) return res.status(500).json({ error: error.message });

  const agg: Record<string, { n: number; sin: number; ask: number }> = {};
  for (const r of (data || [])) {
    const k = String(r.target || '').trim().toLowerCase();
    if (!k) continue;
    agg[k] = agg[k] || { n: 0, sin: 0, ask: 0 };
    agg[k].n++;
    if (r.event === 'search_no_result') agg[k].sin++;
    if (r.event === 'ask') agg[k].ask++;
  }
  const filas = Object.entries(agg).sort((a, b) => (b[1].sin - a[1].sin) || (b[1].n - a[1].n));
  const sinRes = filas.filter(([, v]) => v.sin > 0);
  const conRes = filas.filter(([, v]) => v.sin === 0 && v.ask === 0).slice(0, 12);
  const preguntas = filas.filter(([, v]) => v.ask > 0).slice(0, 12);

  // Semana sin busquedas = no se manda nada. Un email vacio entrena a ignorarlo.
  if (!filas.length) return res.status(200).json({ ok: true, skipped: 'sin busquedas esta semana' });

  const tabla = (t: string, rows: [string, { n: number; sin: number; ask: number }][], nota: string) => rows.length ? `
<p style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin:22px 0 4px">${t}</p>
<p style="font-size:13px;color:#64748b;margin:0 0 8px">${nota}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${rows.map(([k, v]) => `<tr style="border-top:1px solid #e2e8f0"><td style="padding:6px 0;color:#0f172a">${escH(k)}</td><td style="padding:6px 0;text-align:right;color:#64748b;white-space:nowrap">${v.n}${v.n > 1 ? ' veces' : ' vez'}</td></tr>`).join('')}</table>` : '';

  const html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#0f172a">
<p style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#0f766e;margin:0">Puerto Rico Sin Filtros · últimos 7 días</p>
<h2 style="margin:6px 0 2px;font-size:22px">Lo que te preguntaron y no tenías</h2>
<p style="font-size:15px;color:#334155;margin:0 0 4px"><strong>${sinRes.length}</strong> búsqueda${sinRes.length === 1 ? '' : 's'} sin resultado · <strong>${filas.length}</strong> búsquedas en total.</p>
${tabla('La lista de qué construir', sinRes.slice(0, 20), 'Vinieron, preguntaron, y no encontraron. Si algo se repite, ese es el próximo récord.')}
${tabla('Le preguntaron al récord (botón de IA)', preguntas, 'Preguntas completas, no keywords. Aquí se ve cómo piensa la gente.')}
${tabla('Lo buscaron y sí estaba', conRes, 'Confirma qué está sirviendo.')}
<p style="font-size:14px;margin-top:24px"><a href="https://puertoricosinfiltros.com/sinfiltros/pulso" style="color:#0f766e;font-weight:700">Ver el pulso completo →</a></p>
<p style="font-size:13px;color:#64748b;margin-top:18px">Solo agregados, sin datos personales. Si una semana no hay búsquedas, este correo no sale.<br>- Angel | Menos revolú, más sistema, mejor vida.</p>
</div>`;

  if (!RESEND) return res.status(200).json({ ok: true, dry: true, sinResultado: sinRes.length, total: filas.length });
  const r = await fetch(RESEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Puerto Rico Sin Filtros <newsletter@mapadecaborojo.com>',
      to: 'angel@angelanderson.com',
      subject: sinRes.length ? `${sinRes.length} cosa${sinRes.length === 1 ? '' : 's'} que te preguntaron y no tenías` : `${filas.length} búsquedas esta semana, todas encontraron algo`,
      html,
    }),
  });
  return res.status(200).json({ ok: r.ok, status: r.status, sinResultado: sinRes.length, total: filas.length });
}

async function runRutas(req: any, res: any) {
  const BASE = 'https://puertoricosinfiltros.com';
  const dryRun = req?.query?.dry_run === '1';
  // BUSCAR_INDEX vive en api/_lib (archivo chico) justo para poder importarlo aqui sin
  // arrastrar mapa-pages, que tumbaba la funcion entera. Una sola lista, sin desincronizar.
  let rutas: string[] = (BUSCAR_INDEX as any[]).map(x => x.u).filter((u: string) => typeof u === 'string' && u.startsWith('/'));
  let fuente = 'BUSCAR_INDEX';
  if (!rutas.length) { rutas = RUTAS_RESPALDO; fuente = 'respaldo (BUSCAR_INDEX no cargo)'; }

  // llms.txt es la otra superficie que promete URLs, y hasta el 29 jul 2026 nadie la
  // vigilaba: tenia 4 links muertos (/activos y /demanda tiraban a home, /diabetes y
  // /telemedicina a /registro) mientras el canary daba todo verde, porque solo miraba
  // BUSCAR_INDEX. Un modelo que lea llms.txt y siga un link a home no vuelve.
  let deLlms = 0;
  try {
    const t = await fetch(`${BASE}/llms.txt`, { headers: { 'User-Agent': 'prsf-rutas-canary' } }).then(r => r.ok ? r.text() : '');
    const urls = new Set((t.match(/https:\/\/puertoricosinfiltros\.com\/[^\s)\],]*/g) || [])
      .map(u => u.replace(/[.,;]+$/, '').replace(BASE, '').split('#')[0])
      .filter(u => u.length > 1));
    const nuevas = [...urls].filter(u => !rutas.includes(u));
    rutas = rutas.concat(nuevas);
    deLlms = nuevas.length;
    if (deLlms) fuente += ` + llms.txt (${deLlms} URLs que solo viven ahi)`;
  } catch { /* si llms.txt no responde, el canary sigue con BUSCAR_INDEX */ }

  type Chk = { u: string; status: number; soft: boolean; to: string };
  const checks: Chk[] = [];
  for (let i = 0; i < rutas.length; i += 6) {
    const lote = await Promise.all(rutas.slice(i, i + 6).map(async (u: string): Promise<Chk> => {
      try {
        const r = await fetch(BASE + u, { redirect: 'manual', headers: { 'User-Agent': 'prsf-rutas-canary' } });
        let soft = false;
        if (r.status === 200) {
          const body = await r.text().catch(() => '');
          soft = body.includes(SPA_MARK);
        }
        return { u, status: r.status, soft, to: r.headers.get('location') || '' };
      } catch (e: any) {
        return { u, status: 0, soft: false, to: e?.message || 'fetch error' };
      }
    }));
    checks.push(...lote);
  }

  const rotas = checks.filter(c => (c.status !== 200 || c.soft) && !(c.u in RUTAS_CONOCIDAS));
  const conocidas = checks.filter(c => (c.status !== 200 || c.soft) && (c.u in RUTAS_CONOCIDAS));
  const resumen = { total: checks.length, ok: checks.filter(c => c.status === 200 && !c.soft).length, rotas: rotas.length, conocidas: conocidas.length };

  // Silencio cuando todo está bien. Solo escribe si algo se rompió de verdad.
  if (rotas.length && !dryRun) {
    const RESEND = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
    if (RESEND) {
      const fila = (c: Chk) => `<li style="margin:6px 0"><code>${escH(c.u)}</code> — ${c.soft ? '<strong>200 pero sirve el sitio equivocado</strong> (soft-404)' : `<strong>HTTP ${c.status}</strong>${c.to ? ` → ${escH(c.to)}` : ''}`}</li>`;
      try {
        await fetch(RESEND_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Puerto Rico Sin Filtros <newsletter@mapadecaborojo.com>',
            to: 'angel@angelanderson.com',
            reply_to: 'angel@angelanderson.com',
            subject: `🚨 ${rotas.length} récord${rotas.length === 1 ? '' : 's'} de PRSF no abre${rotas.length === 1 ? '' : 'n'}`,
            html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
<p>PRSF anuncia ${resumen.total} URLs entre el buscador y llms.txt${deLlms ? ` (${deLlms} de ellas solo viven en llms.txt)` : ''}. ${rotas.length} no abre${rotas.length === 1 ? '' : 'n'} ahora mismo:</p>
<ul style="padding-left:18px">${rotas.map(fila).join('')}</ul>
<p style="font-size:14px;color:#475569">Casi siempre es lo mismo: el handler existe y el <code>case</code> está en el switch, pero falta el rewrite en <code>vercel.json</code>, o hay un redirect a <code>/</code> que lo tapa. Un récord que no abre no se puede citar, y a Google se le está diciendo que la URL ya no existe.</p>
${conocidas.length ? `<p style="font-size:13px;color:#64748b">Conocidas y aceptadas (no cuentan): ${conocidas.map(c => `<code>${escH(c.u)}</code> — ${escH(RUTAS_CONOCIDAS[c.u])}`).join('; ')}</p>` : ''}
<p style="font-size:13px;color:#64748b">cron rutas · fuente: ${escH(fuente)}<br>- Angel | Menos revolú, más sistema, mejor vida.</p>
</div>`,
          }),
        });
      } catch { /* best-effort */ }
    }
  }

  return res.status(200).json({
    success: true, dry_run: dryRun, fuente, urls_solo_en_llms: deLlms, ...resumen,
    rotas: rotas.map(c => ({ ruta: c.u, status: c.status, soft_404: c.soft, to: c.to })),
    conocidas: conocidas.map(c => ({ ruta: c.u, status: c.status, razon: RUTAS_CONOCIDAS[c.u] })),
    email: rotas.length && !dryRun ? 'enviado si hay RESEND_API_KEY' : 'no (silencio)',
  });
}
