// registro-buscador.ts — cómo se entiende lo que la gente escribe en el buscador del Registro.
//
// POR QUÉ EXISTE (28 dic 2026): se probó el buscador con 384 búsquedas reales (350 de Google,
// 34 escritas en el sitio). Tres fallas repetidas:
//   1. Un apellido se leía como síntoma, porque se buscaba el síntoma DENTRO de la palabra:
//      "yaitza MaTOS" salía neumólogo (tos), "REYES" oftalmólogo (eye), "cabo ROJO" también (ojo).
//   2. "neurologos en ponce" no encontraba a nadie: el plural y el "en" rompían el pueblo.
//   3. La especialidad y el pueblo se buscaban dentro del NOMBRE del doctor.
//
// La lógica vive UNA vez, como texto ES5, porque corre en 2 sitios: en el teléfono del vecino
// (portada del Registro y /a-quien-voy la pegan en la página) y en el servidor (handleRegistroSearch).
// Si la tocas, corre: node scripts/test-registro-buscador.mjs

export const REGISTRO_BUSCADOR_JS = `
var BQ_VACIAS=' de del la el los las en y e o a al un una con para por que me mi mis tengo busco necesito quiero hay algun alguna buen buena buenos buenas mejor mejores dr dra drs dras doctor doctora doctores doctoras medico medicos medica especialista especialistas oficina consultorio telefono telefonos tel numero direccion horario horarios citas cita cerca near me the in of for md dmd dpm npi puerto rico pr hoy ahora abierto abierta donde queda estudio directorio lista listado hours horas 24 ';
var BQ_ALIAS={
'cardiólogo':'cardiologist cardiologia','psiquiatra':'psychiatrist psiquiatria','fisiatra':'physiatrist fisiatria','ginecólogo':'gynecologist ginecologia obgyn obstetricia obstetra','pediatra':'pediatrician pediatria pediatrico','dermatólogo':'dermatologist dermatology dermatologia','gastroenterólogo':'gastroenterologist gastroenterologia gastro','oftalmólogo':'ophthalmologist oftalmologia','ortopeda':'orthopedic orthopedist ortopedia ortopedico','neurólogo':'neurologist neurology neurologia','urólogo':'urologist urology urologia','endocrinólogo':'endocrinologist endocrinologia','nefrólogo':'nephrologist nefrologia','neumólogo':'pulmonologist neumologia pneumologo','oncólogo':'oncologist oncology oncologia hematologo hematologia','reumatólogo':'rheumatologist reumatologia','geriatra':'geriatrician geriatria','otorrinolaringólogo':'otorrino ent','infectólogo':'infectologia','alergista':'allergist inmunologo','neurocirujano':'neurosurgeon neurocirugia','radiólogo':'radiologist','psicólogo':'psychologist psicologia','optómetra':'optometrist optometria optica','podiatra':'podiatrist podiatria','dentista':'dentist dental odontologo','ortodoncista':'orthodontist ortodoncia','quiropráctico':'chiropractor quiropraxia','nutricionista':'nutritionist dietista dietitian nutricion','genetista':'genetico genetica','cirujano general':'surgeon cirugia','internista':'internist','urgent care':'urgencia urgencias','laboratorio clínico':'laboratorio laboratory lab labs','radiología':'imaging rayos sonograma mamografia mri','hospital':'hospitales','centro de diálisis':'dialysis','hospicio':'hospice','cuidado en el hogar':'homecare','hogar de envejecientes':'envejecientes ancianos hogares cuido egida','audiólogo':'audiologist audiologia','farmacia':'farmacia pharmacy','ambulancia':'ambulance ambulancias','terapeuta del habla':'habla terapia patologo logopeda speech','terapista físico':'fisioterapeuta fisioterapista terapia terapeuta','terapista ocupacional':'terapia terapeuta','consejero':'counselor consejeria','partera':'midwife','acupunturista':'acupuntura','naturópata':'naturopatia','manejo de dolor':''
};
var BQ_FLOJAS=' clinico clinica medicina general cuidado centro social cita sin interna profesional comunitaria familia asistente adultos mayores nino recien nacidos raras enfermedades examen pruebas analisis hogar oral nuclear estudios natural pareja mas x cms certificados atienden plan nariz colon recto adn gen con ';
function bqNorm(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'');}
function bqPal(s){var t=bqNorm(s).replace(/['’]/g,'').replace(/[^a-z0-9]+/g,' ').replace(/^ +| +$/g,'').replace(/(^| )de(jesus|leon)( |$)/g,'$1de $2$3');return t?t.split(' '):[];}
function bqVacia(w){return BQ_VACIAS.indexOf(' '+w+' ')>=0;}
function bqRaiz(w){if(w.length<5)return w;w=w.replace(/(es|as|os|s)$/,'');return w.replace(/[aeio]$/,'');}
function bqLev(a,b,max){
  if(Math.abs(a.length-b.length)>max)return max+1;
  var p=[],i,j;for(j=0;j<=b.length;j++)p[j]=j;
  for(i=1;i<=a.length;i++){var d=p[0];p[0]=i;for(j=1;j<=b.length;j++){var t=p[j];p[j]=Math.min(p[j]+1,p[j-1]+1,d+(a.charAt(i-1)===b.charAt(j-1)?0:1));d=t;}}
  return p[b.length];
}
// El pueblo, solo como palabra completa. "teclea": todavía está escribiendo ("mayag").
function bqPueblo(q,munis,teclea){
  var t=' '+bqPal(q).join(' ')+' ',hit=null,hn='',i,mn;
  for(i=0;i<munis.length;i++){mn=bqPal(munis[i]).join(' ');if(mn&&t.indexOf(' '+mn+' ')>=0&&mn.length>hn.length){hit=munis[i];hn=mn;}}
  if(!hit&&teclea){var s=t.replace(/^ | $/g,'');if(s.length>=4)for(i=0;i<munis.length;i++){mn=bqPal(munis[i]).join(' ');if(mn.indexOf(s)===0){hit=munis[i];hn=mn;break;}}}
  return hit?{m:hit,n:hn}:null;
}
function bqVocab(x){
  if(x._v)return x._v;
  var f=[],d=[],par=/\\(([^)]*)\\)/g,l=String(x.l||''),dentro='',m;
  while((m=par.exec(l)))dentro+=' '+m[1];
  bqPal(x.s+' '+l.replace(par,' ')+' '+(BQ_ALIAS[x.s]||'')).forEach(function(w){if(!bqVacia(w)&&w.length>2)(BQ_FLOJAS.indexOf(' '+w+' ')>=0?d:f).push(bqRaiz(w));});
  bqPal(dentro).forEach(function(w){if(!bqVacia(w)&&w.length>3)d.push(bqRaiz(w));});
  x._v={f:f,d:d};return x._v;
}
// Lee la búsqueda completa: pueblo, especialidades y lo que sobra (el nombre).
function bqLeer(q,munis,specs){
  var pu=bqPueblo(q,munis,false),todas=bqPal(q),t=' '+todas.join(' ')+' ';
  if(pu)t=t.replace(' '+pu.n+' ',' ');
  var pal=t.replace(/^ +| +$/g,'').split(' ').filter(function(w){return w&&!bqVacia(w)&&(w.length>1||/[0-9]/.test(w));});
  var mejor=0,quien=[],usadas={},exacta={};
  // Si la palabra existe tal cual, no se le busca parecido: "podiatra" no es un error de "pediatra".
  specs.forEach(function(x){var v=bqVocab(x);pal.forEach(function(w){if(v.f.indexOf(bqRaiz(w))>=0)exacta[w]=1;});});
  specs.forEach(function(x){
    var v=bqVocab(x),fu=0,fl=0,u=[];
    pal.forEach(function(w){
      var r=bqRaiz(w),k=0;
      if(w==='dolores'||w==='rosa')return;
      if(v.f.indexOf(r)>=0)k=2;
      else if(!exacta[w]&&w.length>=5&&v.f.some(function(z){return z.length>w.length&&z.indexOf(w)===0;}))k=2;
      else if(!exacta[w]&&w.length>=7&&v.f.some(function(z){return z.length>=7&&z.charAt(0)===r.charAt(0)&&bqLev(z,r,2)<=(r.length>=9?2:1);}))k=2;
      else if(v.d.indexOf(r)>=0)k=1;
      if(k===2){fu++;u.push(w);}else if(k===1){fl++;u.push(w);}
    });
    // Una palabra floja sola ("familia", "clinica") no nombra una especialidad.
    var p=fu?fu*10+fl:(fl>=2?fl:0);
    if(!p)return;
    if(p>mejor){mejor=p;quien=[x];usadas={};}else if(p===mejor)quien.push(x);else return;
    u.forEach(function(w){usadas[w]=1;});
  });
  // Primero la que se llama exactamente así: "dentista" antes que "dentista pediátrico".
  var frase=pal.map(bqRaiz).join(' ');
  quien.sort(function(a,b){function g(x){var n=bqPal(x.s).filter(function(w){return !bqVacia(w);}).map(bqRaiz);return (frase.indexOf(n.join(' '))>=0?0:1)*10+n.length;}return g(a)-g(b);});
  return {muni:pu?pu.m:null,muniN:pu?pu.n:'',pal:pal,specs:quien.slice(0,6).map(function(x){return x.s;}),nombre:pal.filter(function(w){return !usadas[w];})};
}
// Síntomas: la palabra completa o su comienzo, nunca un pedazo de adentro de un apellido.
// "colon", "bone", "eye"... también son apellidos: si hay un nombre al lado, no es un síntoma.
var BQ_APELLIDO=' colon bone regla lunar mancha callo pie ';
var BQ_CUERPO=' dolor duele duelen molestia cancer cirugia operacion examen prueba inflamado inflamada irritable problema problemas polipos infeccion piedras ardor picor ';
function bqSintomas(q,sym){
  var pal=bqPal(q),t=' '+pal.join(' ')+' ',s=pal.join(' '),out=[],u=false;
  if(s.length<3)return {s:[],u:false};
  var fuera=pal.filter(function(w){return !bqVacia(w);});
  sym.forEach(function(e){
    if(e.x&&e.x.some(function(w){return t.indexOf(' '+w)>=0;}))return;
    var hit=e.k.some(function(kw){
      var i=t.indexOf(' '+kw+' ');
      if(i<0&&kw.length>=4)i=t.indexOf(' '+kw);
      if(i>=0){
        if(BQ_APELLIDO.indexOf(' '+kw+' ')<0)return true;
        return fuera.length===1||fuera.some(function(w){return BQ_CUERPO.indexOf(' '+w+' ')>=0;});
      }
      return kw.length>=4&&s.length>=4&&(kw.indexOf(s)===0||kw.split(' ').some(function(w){return w.length>=4&&w.indexOf(s)===0;}));
    });
    if(!hit)return;
    if(e.u)u=true;
    e.s.forEach(function(z){if(out.indexOf(z)<0)out.push(z);});
  });
  return {s:out,u:u};
}
`

export type Lectura = { muni: string | null; muniN: string; pal: string[]; specs: string[]; nombre: string[] }
type Spec = { s: string; l: string }

// El mismo texto, evaluado una vez en el servidor. No recibe nada del usuario: es una constante de este archivo.
const motor = new Function(REGISTRO_BUSCADOR_JS + ';return {leer:bqLeer,sintomas:bqSintomas,pal:bqPal,raiz:bqRaiz,lev:bqLev};')() as {
  leer: (q: string, munis: string[], specs: Spec[]) => Lectura
  sintomas: (q: string, sym: any[]) => { s: string[]; u: boolean }
  pal: (s: string) => string[]
  raiz: (w: string) => string
  lev: (a: string, b: string, max: number) => number
}
export const leerBusqueda = motor.leer
export const leerSintomas = motor.sintomas
export const palabras = motor.pal

export const PUEBLOS_PR = ['Adjuntas','Aguada','Aguadilla','Aguas Buenas','Aibonito','Añasco','Arecibo','Arroyo','Barceloneta','Barranquitas','Bayamón','Cabo Rojo','Caguas','Camuy','Canóvanas','Carolina','Cataño','Cayey','Ceiba','Ciales','Cidra','Coamo','Comerío','Corozal','Culebra','Dorado','Fajardo','Florida','Guánica','Guayama','Guayanilla','Guaynabo','Gurabo','Hatillo','Hormigueros','Humacao','Isabela','Jayuya','Juana Díaz','Juncos','Lajas','Lares','Las Marías','Las Piedras','Loíza','Luquillo','Manatí','Maricao','Maunabo','Mayagüez','Moca','Morovis','Naguabo','Naranjito','Orocovis','Patillas','Peñuelas','Ponce','Quebradillas','Rincón','Río Grande','Sabana Grande','Salinas','San Germán','San Juan','San Lorenzo','San Sebastián','Santa Isabel','Toa Alta','Toa Baja','Trujillo Alto','Utuado','Vega Alta','Vega Baja','Vieques','Villalba','Yabucoa','Yauco']

// Lo que el buscador puede enseñar además de las especialidades: existe con página propia y no salía.
export const EXTRA_BUSCABLE: Spec[] = [
  { s: 'farmacia', l: 'Farmacia' },
]

export type Ficha = { id?: string; name: string; subcategory: string; municipality: string | null; phone: string | null; region?: string | null; slug: string | null }

// Ordena por lo que se parece más a lo escrito: palabras completas del nombre, el pueblo, la especialidad.
export function ordenarPorParecido<T extends Ficha>(fichas: T[], l: Lectura): T[] {
  const nota = (p: T) => {
    const n = palabras(p.name).filter(w => !['dr', 'dra', 'a'].includes(w))
    const libres = [...n] // cada palabra del nombre cuenta 1 vez: "jose velez velez" pide 2 Vélez
    let k = 0
    for (const w of l.pal) {
      let i = libres.indexOf(w)
      if (i >= 0) k += 4
      else if ((i = libres.findIndex(x => x.startsWith(w))) >= 0) k += 2
      if (i >= 0) libres.splice(i, 1)
    }
    if (l.pal.length > 1 && l.pal[0] === n[0]) k += 1 // el nombre de pila va primero
    if (l.muni && p.municipality === l.muni) k += 5
    if (l.specs.includes(p.subcategory)) k += 5
    return k
  }
  return fichas.map((p, i) => ({ p, i, k: nota(p) })).sort((a, b) => b.k - a.k || a.i - b.i).map(x => x.p)
}
