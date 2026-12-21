/* mapa-pueblo-v6.js (17 dic 2026, vuelta 6): el recorrido de 10 de 10.
   - MapLibre 5 (cielo y bruma en el horizonte), edificios en 3D de las teselas (adiós casco.json),
     nombres de calles y del agua desde cerca;
   - "Dame una vuelta" abre el recorrido (recorrido-v6.js, baja solo al tocarlo): 1 viaje por la costa
     con 4 capítulos, fotos del dron de Angel, cifras contadas y "abierto ahora aquí".
   La copia de antes de esta vuelta es mapa-pueblo-v6b.js.
   (17 dic 2026, vuelta 5): la 6 que se descubre.
   - 8 lugares con nombre (de places, consulta del 17 dic) en itálica, que se tocan;
   - tocar un punto abre su tarjeta: nombre, qué es, si está abierto y "Ver ficha"
     (los nombres bajan de nombres.json solo la primera vez que alguien toca);
   - 4 grupos ("qué hay") que encienden solo esos puntos: MAPA.filtro('comer'|...|null);
   - "Dame una vuelta": 4 paradas con su cuenta a menos de 1 km: MAPA.vuelta().
   La copia de antes de esta vuelta es mapa-pueblo-v6a.js.
   (16 dic 2026, vuelta 4): la 5 con el sol de verdad.
   - el relieve se ilumina desde donde está el sol en Cabo Rojo a esa hora (cálculo de NOAA
     simplificado, como SunCalc) y su sombra se alarga cuando el sol baja;
   - el atardecer empieza 60 min antes del ocaso real de hoy y acaba 20 min después;
   - en la punta de los Morrillos (costa angosta) no van las líneas paralelas (costa-v6.json).
   Lo de abajo es la nota de la v5, que sigue valiendo:
   "Cabo Rojo, ahora mismo", con acabado.
   La misma idea de la v4 (barrios con su número, la luz de la hora, lo abierto brilla,
   la entrada desde el mar) con el acabado de un mapa de autor:
   - el mar tiene orilla: agua llana más clara, un filo claro y 3 líneas paralelas
     a la costa (la costa sale de las mismas teselas: armar-costa.mjs -> costa.json);
   - la tierra es papel con grano, el relieve va callado;
   - las luces tienen núcleo y halo; de noche, como ventanas prendidas;
   - pines propios, rosa del norte, escala y crédito en texto.

   Colores: todos salen de los tokens de MapaDeCaboRojo-v1.0/DESIGN.md
   (--teal #0d9488, --teal-dark #0f766e, --coral #f97316, --coral-ink #c2410c,
   --canvas #faf9f7, --ink #1c1917, --line #e7e5e4, tintes #fff7ed / #fed7aa)
   o de mezclas de ellos, anotadas al lado.

   Uso: MAPA.montar(el,{inset, reducido}) · MAPA.hits(resultados) · MAPA.limpiar()
   ?hora=21 en la URL fuerza la hora (para las fotos). */
(function(){
  var ML='https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl';
  var guion=document.currentScript||{dataset:{}};
  var DATOS={puntos:guion.dataset.puntos||'puntos.js',pueblo:guion.dataset.pueblo||'pueblo.json',
    casco:guion.dataset.casco||'casco.json',costa:guion.dataset.costa||'costa-v6.json',
    nombres:guion.dataset.nombres||'nombres.json',ficha:guion.dataset.ficha||'/negocio/',
    recorrido:guion.dataset.recorrido||'recorrido-v6.js',musica:guion.dataset.musica||'musica-recorrido.mp3',fotos:guion.dataset.fotos||'fotos-recorrido/'};

  // ── Lo que se descubre (17 dic 2026) ────────────────────────────────────
  // Grupos de "qué hay": las categorías de places que entran en cada botón.
  var GRUPOS={comer:['FOOD','NIGHTLIFE'],pasear:['BEACH','SIGHTS','ACTIVITY'],
    servicios:['SERVICE','AUTO','SHOPPING','BEAUTY','LOGISTICS'],salud:['HEALTH','EMERGENCY']};
  var GRUPO_DE={}; Object.keys(GRUPOS).forEach(function(g){GRUPOS[g].forEach(function(c){GRUPO_DE[c]=g;});});
  var QUE_ES={FOOD:'Para comer',NIGHTLIFE:'De noche',BEACH:'Playa',SIGHTS:'Para visitar',ACTIVITY:'Para hacer',
    SERVICE:'Servicio',AUTO:'Autos',SHOPPING:'Tienda',BEAUTY:'Belleza',LOGISTICS:'Servicio',HEALTH:'Salud',
    EMERGENCY:'Emergencias',CULTURE:'Iglesias y cultura',EDUCATION:'Escuela',LODGING:'Hospedaje',Government:'Gobierno'};
  // Lugares rotulados: nombre, slug y coordenada salen de places (Cabo Rojo, published, 17 dic 2026).
  // Laguna Cartagena no está: queda en Lajas.
  var LUGARES=[
    {n:'Faro Los Morrillos',s:'faro-los-morrillos',c:[-67.1922,17.9336]},
    {n:'Playa Sucia',s:'playa-cabo-rojo',c:[-67.18904,17.93603]},
    {n:'Las Salinas',s:'las-salinas-de-cabo-rojo',c:[-67.1995,17.9566]},
    {n:'Playa El Combate',s:'playa-el-combate',c:[-67.21279,17.97664]},
    {n:'Poblado de Boquerón',s:'poblado-de-boqueron',c:[-67.1747,18.0260]},
    {n:'Playa Buyé',s:'playa-buy',c:[-67.20601,18.04024]},
    {n:'Puerto Real',s:'villa-pesquera-de-puerto-real',c:[-67.1901,18.0769]},
    {n:'Laguna Joyuda',s:'laguna-joyuda',c:[-67.1760,18.1309]}];
  // Las paradas del recorrido viven en recorrido-v6.js.

  // ── 4 luces del día ─────────────────────────────────────────────────────
  // mar = mar afuera · llana = el agua de la orilla · filo = la raya de la costa · onda = líneas paralelas
  var PALETAS={
    manana:{ // mar: --teal 70% sobre --canvas; llana: --teal 30% sobre --canvas
      mar:'#53ada4', llana:'#b6ddd8', filo:'#faf9f7', onda:'#0f766e', ondaOp:.22,
      fuera:'#ecebe8', tierra:'#faf9f7', grano:.5, carretera:'#d6d3d1', borde:'#a8a29e',
      sombra:'rgba(28,25,23,.30)', luzRelieve:'rgba(255,255,255,.55)',
      nucleo:'#0f766e', aro:'#faf9f7', halo:'#0d9488', haloOp:.16, bloom:0,
      etiqueta:'#1c1917', etiquetaSub:'#57534e', papel:'#faf9f7', nombre:'mañana',edificio:'#e2ded8',sky:'#d7ece9',horizonte:'#faf9f7',bruma:'#ecebe8'},
    dia:{    // mar: --teal; llana: --teal 45% sobre --canvas
      mar:'#0d9488', llana:'#8fcbc4', filo:'#faf9f7', onda:'#faf9f7', ondaOp:.30,
      fuera:'#ecebe8', tierra:'#faf9f7', grano:.5, carretera:'#d6d3d1', borde:'#a8a29e',
      sombra:'rgba(28,25,23,.30)', luzRelieve:'rgba(255,255,255,.6)',
      nucleo:'#0f766e', aro:'#faf9f7', halo:'#0d9488', haloOp:.16, bloom:0,
      etiqueta:'#1c1917', etiquetaSub:'#57534e', papel:'#faf9f7', nombre:'día',edificio:'#e2ded8',sky:'#cfe9e6',horizonte:'#faf9f7',bruma:'#ecebe8'},
    tarde:{  // mar: --teal-dark; llana: --teal 40% sobre #fed7aa; tierra: #fff7ed
      mar:'#0f766e', llana:'#6fb4a3', filo:'#fff7ed', onda:'#fed7aa', ondaOp:.32,
      fuera:'#f3e8de', tierra:'#fff7ed', grano:.55, carretera:'#fed7aa', borde:'#c2410c',
      sombra:'rgba(28,25,23,.24)', luzRelieve:'rgba(255,247,237,.55)',
      nucleo:'#c2410c', aro:'#fff7ed', halo:'#f97316', haloOp:.28, bloom:0,
      etiqueta:'#1c1917', etiquetaSub:'#57534e', papel:'#fff7ed', nombre:'atardecer',edificio:'#f3e1cf',sky:'#fdba74',horizonte:'#fff7ed',bruma:'#f3e8de'},
    noche:{  // mar: --teal-dark 18% sobre --ink; llana: 32%; luces: núcleo #fff7ed, halo --coral
      mar:'#122624', llana:'#1b3b37', filo:'#3c6b65', onda:'#3c6b65', ondaOp:.40,
      fuera:'#141210', tierra:'#1c1917', grano:.35, carretera:'#33302c', borde:'#57534e',
      sombra:'rgba(0,0,0,.45)', luzRelieve:'rgba(255,255,255,.05)',
      nucleo:'#fff7ed', aro:'rgba(0,0,0,0)', halo:'#f97316', haloOp:.75, bloom:.16,
      etiqueta:'#faf9f7', etiquetaSub:'#e7e5e4', papel:'#1c1917', nombre:'noche',edificio:'#2b2724',sky:'#0b1514',horizonte:'#1b3b37',bruma:'#141210'}
  };
  function horaPR(){
    var q=new URLSearchParams(location.search).get('hora');
    var s=new Date().toLocaleString('en-US',{timeZone:'America/Puerto_Rico',hour12:false,weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
    var dias={Sun:0,Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6}, p=s.split(', '), f=p[1].split('/'), hm=p[2].split(':');
    var t={h:(+hm[0])%24,m:+hm[1],dia:dias[p[0]],y:+f[2],mo:+f[0]-1,d:+f[1]};
    if(q!==null&&q!==''){ t.h=+q; t.m=40; t.dia=3; }   // miércoles a las :40, para fotos (la fecha es la de hoy)
    return t;
  }

  // ── El sol de Cabo Rojo (18.09 N, 67.15 O). Puerto Rico es UTC-4 todo el año. ──
  var LAT=18.09, LON=-67.15, RAD=Math.PI/180, E=RAD*23.4397;
  function solEn(ms){   // {az: de dónde viene la luz, en grados desde el norte; alt: grados sobre el horizonte}
    var d=ms/864e5-10957.5, M=RAD*(357.5291+.98560028*d);
    var L=M+RAD*(1.9148*Math.sin(M)+.02*Math.sin(2*M)+.0003*Math.sin(3*M))+RAD*102.9372+Math.PI;
    var dec=Math.asin(Math.sin(L)*Math.sin(E)), ra=Math.atan2(Math.sin(L)*Math.cos(E),Math.cos(L));
    var H=RAD*(280.16+360.9856235*d)+RAD*LON-ra, f=RAD*LAT;
    var alt=Math.asin(Math.sin(f)*Math.sin(dec)+Math.cos(f)*Math.cos(dec)*Math.cos(H));
    var az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(f)-Math.tan(dec)*Math.cos(f));
    return {az:(az/RAD+180+360)%360,alt:alt/RAD};
  }
  function msPR(t,h,m){ return Date.UTC(t.y,t.mo,t.d,h+4,m); }
  function ocasoDe(t){   // el minuto en que el borde de arriba del sol baja de -0.833°
    for(var k=12*60;k<21*60;k++){ if(solEn(msPR(t,0,k)).alt< -.833) return {h:Math.floor(k/60),m:k%60}; }
    return {h:18,m:0};
  }
  function paletaDe(t,o){
    var x=t.h*60+t.m, oc=o.h*60+o.m;
    return x>=300&&x<540?'manana':x>=540&&x<oc-60?'dia':x>=oc-60&&x<oc+20?'tarde':'noche';
  }
  // La luna (fórmulas de SunCalc): misma salida que solEn.
  function lunaEn(ms){
    var d=ms/864e5-10957.5, L=RAD*(218.316+13.176396*d), M=RAD*(134.963+13.064993*d), F=RAD*(93.272+13.229350*d);
    var l=L+RAD*6.289*Math.sin(M), b=RAD*5.128*Math.sin(F);
    var ra=Math.atan2(Math.sin(l)*Math.cos(E)-Math.tan(b)*Math.sin(E),Math.cos(l)), dec=Math.asin(Math.sin(b)*Math.cos(E)+Math.cos(b)*Math.sin(E)*Math.sin(l));
    var H=RAD*(280.16+360.9856235*d)+RAD*LON-ra, f=RAD*LAT;
    var alt=Math.asin(Math.sin(f)*Math.sin(dec)+Math.cos(f)*Math.cos(dec)*Math.cos(H));
    var az=Math.atan2(Math.sin(H),Math.cos(H)*Math.sin(f)-Math.tan(dec)*Math.cos(f));
    return {az:(az/RAD+180+360)%360,alt:alt/RAD};
  }
  function luzDe(t){   // dirección y fuerza de la sombra del relieve
    var s=solEn(msPR(t,t.h,t.m));
    if(s.alt<=0) return {dir:315,exa:.32,sol:s};   // de noche, la luz de siempre (arriba a la izquierda)
    return {dir:Math.round(s.az),exa:+Math.max(.24,Math.min(.5,.52-s.alt/150)).toFixed(2),sol:s};
  }

  // ¿Abierto ahora? horas = "HHMM-HHMM|..." por día (0 = domingo). Sin dato = no cuenta.
  function abierto(horas,t){
    if(!horas) return null;
    var d=horas.split('|'), hoy=d[t.dia], ayer=d[(t.dia+6)%7], ahora=t.h*100+t.m;
    function en(r,deAyer){
      if(!r) return false; if(r==='24') return !deAyer;
      var a=+r.slice(0,4), c=+r.slice(5,9);
      if(c>a) return !deAyer && ahora>=a && ahora<c;
      return deAyer ? ahora<c : ahora>=a;               // cruza medianoche
    }
    return en(hoy,false)||en(ayer,true);
  }

  var RAD_AB=null, paradaNom=null, NOMBRES=null, filtroActivo=null, tarjeta=null, cap=null, vueltaOn=false, vueltaTimer=null, lugaresEls=[];
  var map=null, listo=false, pendiente=null, opts={}, cola=[], pal=null, marcas=[], pines=[], pueblo=null, t=null, resumen=null, OCASO=null, LUZ=null;

  function cargar(src,css){ return new Promise(function(ok,mal){
    var e=document.createElement(css?'link':'script');
    if(css){e.rel='stylesheet';e.href=src;}else{e.src=src;}
    e.onload=ok;e.onerror=mal;document.head.appendChild(e);}); }

  var Z=['interpolate',['linear'],['zoom']];
  function z(){ return Z.concat([].slice.call(arguments)); }

  function estilo(P,costa){
    var noche=P.nombre==='noche';
    return {version:8,glyphs:'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sky:{'sky-color':P.sky,'horizon-color':P.horizonte,'fog-color':P.bruma,'sky-horizon-blend':.6,'horizon-fog-blend':.5,'fog-ground-blend':.82,'atmosphere-blend':0},
      sources:{omt:{type:'vector',url:'https://tiles.openfreemap.org/planet'},
        dem:{type:'raster-dem',tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],encoding:'terrarium',tileSize:256,maxzoom:12},
        barrios:{type:'geojson',data:pueblo.barrios,generateId:true},
        costa:{type:'geojson',data:costa},
        sitios:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
        hits:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
        sel:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
        anillo:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
        foco:{type:'geojson',data:{type:'FeatureCollection',features:[]}},
        haz:{type:'geojson',data:{type:'FeatureCollection',features:[]}}},
      layers:[
        {id:'fuera',type:'background',paint:{'background-color':P.fuera}},
        {id:'tierra',type:'fill',source:'barrios',paint:{'fill-color':P.tierra}},
        {id:'busca-barrio',type:'fill',source:'barrios',paint:{'fill-color':P.halo,
          'fill-opacity':['interpolate',['linear'],['coalesce',['feature-state','hits'],0],0,0,1,.14,4,.28]}},
        {id:'relieve',type:'hillshade',source:'dem',paint:{'hillshade-exaggeration':LUZ.exa,
          'hillshade-shadow-color':P.sombra,'hillshade-highlight-color':P.luzRelieve,'hillshade-accent-color':'rgba(0,0,0,0)',
          'hillshade-illumination-direction':LUZ.dir,'hillshade-illumination-anchor':LUZ.sol.alt>0?'map':'viewport'}},
        // Borde grabado: un halo de papel debajo y el punteado fino encima.
        {id:'borde-halo',type:'line',source:'barrios',paint:{'line-color':P.papel,'line-width':3.5,'line-opacity':noche?.25:.7}},
        {id:'borde-barrio',type:'line',source:'barrios',paint:{'line-color':P.borde,'line-width':.9,'line-dasharray':[3,2.5],'line-opacity':.65}},
        // El agua: el mar afuera, y los lagos y salinas en el tono de la orilla.
        {id:'mar',type:'fill',source:'omt','source-layer':'water',filter:['==',['get','class'],'ocean'],paint:{'fill-color':P.mar}},
        {id:'lagos',type:'fill',source:'omt','source-layer':'water',filter:['!=',['get','class'],'ocean'],paint:{'fill-color':P.llana}},
        // La orilla: agua llana que se desvanece mar afuera, 3 líneas paralelas y el filo.
        {id:'llana',type:'line',source:'costa',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':P.llana,
          'line-width':z(9,10,12,24,15,60),'line-offset':z(9,5,12,12,15,30),'line-blur':z(9,8,12,18,15,44),'line-opacity':.7}},
        {id:'onda-1',type:'line',source:'costa',filter:['!',['has','angosta']],layout:{'line-join':'round'},paint:{'line-color':P.onda,'line-opacity':P.ondaOp,
          'line-width':1,'line-offset':z(9,5,12,9,15,16)}},
        {id:'onda-2',type:'line',source:'costa',filter:['!',['has','angosta']],layout:{'line-join':'round'},paint:{'line-color':P.onda,'line-opacity':P.ondaOp*.7,
          'line-width':1,'line-offset':z(9,10,12,18,15,32)}},
        {id:'filo',type:'line',source:'costa',layout:{'line-join':'round'},paint:{'line-color':P.filo,
          'line-width':z(9,1,12,2,15,3),'line-opacity':noche?.7:.95}},
        {id:'carreteras',type:'line',source:'omt','source-layer':'transportation',
          filter:['in',['get','class'],['literal',['motorway','trunk','primary','secondary']]],
          layout:{'line-join':'round','line-cap':'round'},
          paint:{'line-color':P.carretera,'line-width':z(9,.6,13,2,16,6)}},
        {id:'calles',type:'line',source:'omt','source-layer':'transportation',minzoom:13.5,
          filter:['in',['get','class'],['literal',['tertiary','minor']]],
          paint:{'line-color':P.carretera,'line-width':z(13.5,.4,16,2.5),'line-opacity':.8}},
        // Nombres del agua y de las calles (letra de OpenFreeMap; los barrios siguen en Fraunces).
        {id:'agua-nombre',type:'symbol',source:'omt','source-layer':'water_name',minzoom:11,filter:['==',['geometry-type'],'Point'],
          layout:{'text-field':['get','name'],'text-font':['Noto Sans Italic'],'text-size':z(11,16,15,19),'text-letter-spacing':.06,'text-max-width':8},
          paint:{'text-color':noche?'#7fb0a9':'#e6f4f1','text-opacity':.9}},
        {id:'agua-nombre-l',type:'symbol',source:'omt','source-layer':'water_name',minzoom:11,filter:['==',['geometry-type'],'LineString'],
          layout:{'text-field':['get','name'],'text-font':['Noto Sans Italic'],'text-size':z(11,16,15,19),'text-letter-spacing':.06,'symbol-placement':'line'},
          paint:{'text-color':noche?'#7fb0a9':'#e6f4f1','text-opacity':.9}},
        {id:'calles-nombre',type:'symbol',source:'omt','source-layer':'transportation_name',minzoom:14.5,
          filter:['in',['get','class'],['literal',['primary','secondary','tertiary','minor']]],
          layout:{'symbol-placement':'line','text-field':['get','name'],'text-font':['Noto Sans Regular'],'text-size':z(14.5,15,17,17),'text-letter-spacing':.02},
          paint:{'text-color':P.etiquetaSub,'text-halo-color':P.papel,'text-halo-width':1.6}},
        // Edificios en 3D de las mismas teselas (zoom 14 en adelante).
        {id:'edificios',type:'fill-extrusion',source:'omt','source-layer':'building',minzoom:14,
          filter:['!=',['get','hide_3d'],true],
          paint:{'fill-extrusion-color':P.edificio,'fill-extrusion-height':['interpolate',['linear'],['zoom'],14,0,14.6,['coalesce',['get','render_height'],4]],
            'fill-extrusion-base':['coalesce',['get','render_min_height'],0],'fill-extrusion-opacity':.92,'fill-extrusion-vertical-gradient':true}},
        // El recorrido: el anillo de 1 km de la parada y las luces de adentro.
        {id:'anillo-fondo',type:'fill',source:'anillo',paint:{'fill-color':P.halo,'fill-opacity':0}},
        {id:'anillo',type:'line',source:'anillo',paint:{'line-color':noche?'#fed7aa':'#c2410c','line-width':2,'line-opacity':0,'line-dasharray':[2,2]}},
        {id:'busca-borde',type:'line',source:'barrios',paint:{'line-color':'#0f766e','line-width':2,
          'line-opacity':['case',['>',['coalesce',['feature-state','hits'],0],0],.9,0]}},
        // Las luces: un brillo ancho (solo de noche), el halo y el núcleo con su aro.
        {id:'bloom',type:'circle',source:'sitios',filter:['==',['get','a'],1],paint:{
          'circle-color':P.halo,'circle-blur':1,'circle-opacity':P.bloom,'circle-radius':z(9,10,12,22,15,40)}},
        {id:'halo-abierto',type:'circle',source:'sitios',filter:['==',['get','a'],1],paint:{
          'circle-color':P.halo,'circle-blur':noche?1:.6,'circle-opacity':P.haloOp,
          'circle-radius':z(9,noche?4:5,12,noche?8:9,15,noche?14:15)}},
        {id:'abierto',type:'circle',source:'sitios',filter:['==',['get','a'],1],paint:{
          'circle-color':P.nucleo,'circle-radius':z(9,noche?1.2:1.8,12,noche?2.1:3.2,15,noche?3.5:5.5),
          'circle-stroke-color':P.aro,'circle-stroke-width':noche?0:z(9,.8,12,1.5,15,2)}},
        {id:'resto',type:'circle',source:'sitios',minzoom:13.2,filter:['!=',['get','a'],1],paint:{
          'circle-color':P.borde,'circle-radius':z(13.2,1.5,16,4),'circle-opacity':.7}},
        {id:'hits-aro',type:'circle',source:'hits',paint:{'circle-color':'#0d9488','circle-opacity':.22,'circle-radius':30,'circle-blur':.8}},
        // De noche, el Faro alumbra: un haz que gira (1 vuelta cada 20 s, como su destello real).
        {id:'haz',type:'fill',source:'haz',paint:{'fill-color':'#fed7aa','fill-opacity':['get','o']}},
        {id:'foco-halo',type:'circle',source:'foco',paint:{'circle-color':noche?'#f97316':'#f97316','circle-blur':.8,'circle-opacity':0,'circle-radius':z(12,10,16,26)}},
        {id:'foco',type:'circle',source:'foco',paint:{'circle-color':noche?'#fff7ed':'#c2410c','circle-radius':z(12,3.5,16,8),'circle-opacity':0,
          'circle-stroke-color':noche?'rgba(0,0,0,0)':'#fff7ed','circle-stroke-width':2,'circle-stroke-opacity':0}},
        {id:'sel-aro',type:'circle',source:'sel',paint:{'circle-color':'rgba(0,0,0,0)','circle-radius':13,
          'circle-stroke-color':noche?'#fff7ed':'#c2410c','circle-stroke-width':3}}
      ]};
  }

  // Grano de papel: ruido fino hecho aquí mismo (0 KB de descarga).
  function grano(tinta){
    var n=96, c=document.createElement('canvas'); c.width=c.height=n;
    var x=c.getContext('2d'), d=x.createImageData(n,n), s=12345;
    function r(){ s=(s*16807)%2147483647; return s/2147483647; }
    for(var i=0;i<n*n;i++){ var v=r(); d.data[i*4]=tinta[0];d.data[i*4+1]=tinta[1];d.data[i*4+2]=tinta[2];
      d.data[i*4+3]=v>.82?Math.round((v-.82)*190):0; }
    return {width:n,height:n,data:d.data};
  }

  function sitios(){
    var abiertos=0, conHorario=0, grupos={};
    Object.keys(GRUPOS).forEach(function(g){grupos[g]={n:0,a:0};});
    var fs=(window.PUNTOS||[]).map(function(p,i){
      var a=abierto(p[5],t), g=GRUPO_DE[p[2]]||'otro'; if(p[3]&&p[5]){conHorario++; if(a) abiertos++;}
      if(p[3]&&grupos[g]){grupos[g].n++; if(a) grupos[g].a++;}
      return {type:'Feature',geometry:{type:'Point',coordinates:[p[0],p[1]]},properties:{a:a?1:0,cr:p[3],g:g,i:i}};
    });
    resumen={abiertos:abiertos,conHorario:conHorario,grupos:grupos,t:t,paleta:pal.nombre,ocaso:OCASO,luz:LUZ};
    return {type:'FeatureCollection',features:fs};
  }

  // Los nombres de los barrios van en HTML: así salen en Fraunces y Source Sans, la letra de la marca.
  function etiquetas(){
    marcas.forEach(function(m){m.remove();}); marcas=[];
    pueblo.etiquetas.features.forEach(function(f,k){
      var el=document.createElement('div'); el.className='barrio-et';
      el.innerHTML='<div class="et-in" style="transition-delay:'+(k*90)+'ms"><span class="bn">'+f.properties.nombre+'</span>'+
        '<span class="bc" data-n="'+f.properties.n+'"><b>'+f.properties.n.toLocaleString('es-PR')+'</b> sitios</span></div>';
      el.style.setProperty('--et',pal.etiqueta); el.style.setProperty('--sub',pal.etiquetaSub); el.style.setProperty('--halo',pal.papel);
      marcas.push(new maplibregl.Marker({element:el,anchor:'center',opacityWhenCovered:'1'}).setLngLat(f.geometry.coordinates).addTo(map));
      f._el=el;
    });
  }
  function mostrarEtiquetas(){ pueblo.etiquetas.features.forEach(function(f){ if(f._el) f._el.classList.add('ve'); }); }

  function acomodar(){
    if(!pueblo) return;
    var orden=pueblo.etiquetas.features.filter(function(f){return f._el;}).slice().sort(function(a,b){
      return (b.properties.nombre==='El pueblo')-(a.properties.nombre==='El pueblo') || b.properties.n-a.properties.n; });
    // El panel y las cifras también cuentan como sitio ocupado.
    var rec=document.body.classList.contains('recorriendo');
    var puestas=rec?[]:[].slice.call(document.querySelectorAll('.arriba,.pie-escena')).map(function(e){return e.getBoundingClientRect();})
      .filter(function(r){return r.width&&r.height;});
    if(!rec) orden.forEach(function(f){
      var el=f._el; if(el.classList.contains('apagada')){ el.style.visibility='hidden'; return; }
      el.style.visibility='visible'; var r=el.getBoundingClientRect(), m=6;
      var choca=puestas.some(function(q){return !(r.right+m<q.left||r.left-m>q.right||r.bottom+m<q.top||r.top-m>q.bottom);});
      if(choca) el.style.visibility='hidden'; else puestas.push(r);
    });
    // Los lugares van después de los barrios: si chocan, se esconden ellos.
    var zz=map.getZoom(), tapan=[].slice.call(document.querySelectorAll(document.body.classList.contains('recorriendo')?'.rec:not([hidden]),.mapa .maplibregl-ctrl-bottom-left':'.tarjeta:not([hidden]),.vuelta-cap:not([hidden]),.mapa .maplibregl-ctrl,.arriba'))
      .map(function(e){return e.getBoundingClientRect();});
    // En la vuelta, el lugar de la parada va primero.
    lugaresEls.slice().sort(function(a,b){ return (b.textContent===paradaNom)-(a.textContent===paradaNom); }).forEach(function(el){
      if(zz<10.2||document.body.classList.contains('buscando')||filtroActivo){ el.style.visibility='hidden'; return; }
      el.style.visibility='visible'; if(paradaNom&&el.textContent===paradaNom){ puestas.push(el.getBoundingClientRect()); return; }   // la parada del recorrido siempre se nombra
      var r=el.getBoundingClientRect(), m=2;
      var choca=puestas.concat(tapan).some(function(q){return !(r.right+m<q.left||r.left-m>q.right||r.bottom+m<q.top||r.top-m>q.bottom);});
      if(choca) el.style.visibility='hidden'; else puestas.push(r);
    });
  }
  var esperando=false;
  function acomodarLuego(){ if(esperando) return; esperando=true; requestAnimationFrame(function(){esperando=false;acomodar();}); }

  // Rosa del norte: adorno (no se toca), gira con el mapa.
  function Rosa(){}
  Rosa.prototype.onAdd=function(m){
    var d=document.createElement('div'); d.className='maplibregl-ctrl rosa'; d.setAttribute('aria-hidden','true');
    d.innerHTML='<svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="18.5" fill="none" stroke="currentColor" stroke-opacity=".25"/>'+
      '<path d="M20 5 L24 20 L20 18 L16 20 Z" fill="#c2410c"/><path d="M20 35 L16 20 L20 22 L24 20 Z" fill="currentColor" fill-opacity=".45"/>'+
      '</svg><span class="rosa-n">N</span>';
    var g=d.querySelector('svg');
    function girar(){ g.style.transform='rotate('+(-m.getBearing())+'deg)'; }
    m.on('rotate',girar); girar(); return d; };
  Rosa.prototype.onRemove=function(){};

  // Crédito en 1 línea de texto (lo pide OpenStreetMap), sin el círculo "i".
  function Credito(){}
  Credito.prototype.onAdd=function(){
    var d=document.createElement('div'); d.className='maplibregl-ctrl credito';
    d.innerHTML='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · OpenFreeMap';
    return d; };
  Credito.prototype.onRemove=function(){};

  // ── Lugares con nombre ──
  function lugares(){
    lugaresEls=LUGARES.map(function(L,k){
      var b=document.createElement('button'); b.type='button'; b.className='lugar';
      b.innerHTML='<span class="lg-p" aria-hidden="true"></span><span class="lg-n"></span>';
      b.querySelector('.lg-n').textContent=L.n; b.setAttribute('aria-label',L.n+': ver qué es');
      b.style.setProperty('--et',pal.etiqueta); b.style.setProperty('--halo',pal.papel);
      b.style.transitionDelay=(600+k*80)+'ms';
      b.addEventListener('click',function(e){ e.stopPropagation(); pausarRec(); abrirLugar(L); });
      new maplibregl.Marker({element:b,anchor:'right',offset:[6,0],opacityWhenCovered:'1'})   // el nombre va hacia el mar, al oeste
       .setLngLat(L.c).addTo(map);
      return b;
    });
  }

  // ── La tarjeta de un punto ──
  function hhmm(x){ var h=Math.floor(x/100), m=x%100, pm=h>=12&&h<24;
    return ((h%12)||12)+(m?':'+String(m).padStart(2,'0'):'')+(pm?' p. m.':' a. m.'); }
  var DIAS=['el domingo','el lunes','el martes','el miércoles','el jueves','el viernes','el sábado'];
  function estado(horas){
    if(!horas||/^\|*$/.test(horas)) return {a:null,txt:'El directorio no tiene su horario'};   // "||||||" = cerrado los 7 días: no se cree
    var d=horas.split('|'), ahora=t.h*100+t.m, hoy=d[t.dia], ayer=d[(t.dia+6)%7];
    if(hoy==='24') return {a:true,txt:'Abierto las 24 horas hoy'};
    if(abierto(horas,t)){
      var r=hoy, a=r&&r!=='24'?+r.slice(0,4):0, c=r&&r!=='24'?+r.slice(5,9):0;
      if(!(r&&r!=='24'&&(c>a?ahora>=a&&ahora<c:ahora>=a))) c=+ayer.slice(5,9);   // abierto desde ayer
      return {a:true,txt:'Abierto ahora · cierra a las '+hhmm(c%2400)};
    }
    if(hoy&&hoy!=='24'&&+hoy.slice(0,4)>ahora) return {a:false,txt:'Cerrado ahora · abre hoy a las '+hhmm(+hoy.slice(0,4))};
    for(var k=1;k<=7;k++){ var r2=d[(t.dia+k)%7]; if(!r2) continue;
      var cuando=k===1?'mañana':DIAS[(t.dia+k)%7];
      return {a:false,txt:'Cerrado ahora · abre '+cuando+(r2==='24'?', las 24 horas':' a las '+hhmm(+r2.slice(0,4)))}; }
    return {a:false,txt:'Cerrado'};
  }
  function nombres(){ return NOMBRES?Promise.resolve(NOMBRES):fetch(DATOS.nombres).then(function(r){return r.json();}).then(function(j){NOMBRES=j;return j;}); }
  function hacerTarjeta(){
    if(tarjeta) return tarjeta;
    tarjeta=document.createElement('div'); tarjeta.className='tarjeta'; tarjeta.hidden=true;
    tarjeta.setAttribute('role','dialog'); tarjeta.setAttribute('aria-live','polite');
    tarjeta.innerHTML='<button type="button" class="tj-x" aria-label="Cerrar">×</button>'+
      '<p class="tj-cat"></p><p class="tj-nm"></p><p class="tj-est"><span class="tj-dot" aria-hidden="true"></span><span class="tj-et"></span></p>'+
      '<a class="tj-ir">Ver ficha</a>';
    tarjeta.querySelector('.tj-x').addEventListener('click',cerrarTarjeta);
    ['mousedown','touchstart','wheel'].forEach(function(ev){ tarjeta.addEventListener(ev,function(e){e.stopPropagation();},{passive:true}); });
    map.getContainer().appendChild(tarjeta);
    document.addEventListener('keydown',function(e){ if(e.key!=='Escape') return;   // con una tarjeta abierta, Escape cierra solo la tarjeta
      if(tarjeta&&!tarjeta.hidden){ cerrarTarjeta(); e.tjCerrada=true; } else pararVuelta(); });
    return tarjeta;
  }
  function llenar(nombre,slug,cat,cr,horas,coord){
    var tj=hacerTarjeta(), e=estado(horas);
    tj.querySelector('.tj-cat').textContent=(QUE_ES[cat]||'Sitio')+(cr?' · Cabo Rojo':'');
    tj.querySelector('.tj-nm').textContent=nombre; tj.setAttribute('aria-label',nombre);
    tj.querySelector('.tj-et').textContent=e.txt;
    tj.querySelector('.tj-est').className='tj-est'+(e.a===true?' si':e.a===false?' no':'');
    var ir=tj.querySelector('.tj-ir'); ir.href=DATOS.ficha+encodeURIComponent(slug);
    tj.hidden=false; tj.classList.remove('entra'); void tj.offsetWidth; tj.classList.add('entra');
    map.getSource('sel').setData({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:coord},properties:{}}]});
    acomodarLuego();
  }
  function abrirPunto(i){
    var p=window.PUNTOS[i];
    nombres().then(function(N){ var x=N[i]; if(!x) return; llenar(x[0],x[1],p[2],p[3],p[5],[p[0],p[1]]); })
      .catch(function(){ /* sin nombres no hay tarjeta */ });
  }
  function abrirLugar(L){
    nombres().then(function(N){
      var i=-1; for(var k=0;k<N.length;k++){ if(N[k][1]===L.s){ i=k; break; } }
      var p=i>=0?window.PUNTOS[i]:null;
      llenar(L.n,L.s,p?p[2]:'SIGHTS',1,p?p[5]:null,L.c);
    }).catch(function(){});
  }
  function cerrarTarjeta(){ if(tarjeta) tarjeta.hidden=true; if(map&&map.getSource('sel')) map.getSource('sel').setData({type:'FeatureCollection',features:[]}); acomodarLuego(); }
  function tocar(e){
    if(document.body.classList.contains('buscando')) return;
    var q=16, pt=e.point, capas=['abierto','resto'].filter(function(l){return map.getLayer(l);});
    var fs=map.queryRenderedFeatures([[pt.x-q,pt.y-q],[pt.x+q,pt.y+q]],{layers:capas});
    if(!fs.length){ cerrarTarjeta(); return; }
    var mejor=null, dmin=1e9;
    fs.forEach(function(f){ var s=map.project(f.geometry.coordinates), d=Math.hypot(s.x-pt.x,s.y-pt.y); if(d<dmin){dmin=d;mejor=f;} });
    pausarRec(); abrirPunto(mejor.properties.i);
  }

  // ── Qué hay: un grupo encendido, los demás apagados ──
  function filtro(g){
    if(!listo) return; filtroActivo=g||null;
    var f=g?['==',['get','g'],g]:null;
    ['bloom','halo-abierto','abierto'].forEach(function(l){ map.setFilter(l,f?['all',['==',['get','a'],1],f]:['==',['get','a'],1]); });
    map.setFilter('resto',f?['all',['!=',['get','a'],1],f]:['!=',['get','a'],1]);
    map.setLayerZoomRange('resto',g?0:13.2,24);
    map.setPaintProperty('resto','circle-radius',g?z(9,2.2,13.2,3,16,5):z(13.2,1.5,16,4));
    map.setPaintProperty('resto','circle-opacity',g?.85:.7);
    // Con un grupo encendido, sus luces abiertas crecen: se ven de lejos.
    var noche=pal.nombre==='noche';
    if(!RAD_AB) RAD_AB=[map.getPaintProperty('abierto','circle-radius'),map.getPaintProperty('halo-abierto','circle-radius')];
    map.setPaintProperty('abierto','circle-radius',g?z(9,noche?2.6:3.2,12,noche?3.6:4.8,15,noche?5:7):RAD_AB[0]);
    map.setPaintProperty('halo-abierto','circle-radius',g?z(9,9,12,13,15,20):RAD_AB[1]);
    map.setPaintProperty('halo-abierto','circle-opacity',g?Math.min(.9,pal.haloOp*1.8):pal.haloOp);
    cerrarTarjeta(); acomodarLuego();
  }

  // ── Dame una vuelta ──
  function cerca(c,km){   // cuántos puntos a menos de km de c, y cuántos abiertos y de comer
    var n=0,a=0,co=0, cl=Math.cos(c[1]*RAD);
    (window.PUNTOS||[]).forEach(function(p){
      var dx=(p[0]-c[0])*111.32*cl, dy=(p[1]-c[1])*110.57; if(dx*dx+dy*dy>km*km) return;
      n++; if(abierto(p[5],t)) a++; if(GRUPO_DE[p[2]]==='comer') co++; });
    return {n:n,a:a,comer:co};
  }
  function pararVuelta(){ if(window.MAPA&&MAPA.recorrido) MAPA.recorrido.cerrar(); }
  // Tocar una luz o un lugar durante el recorrido lo pausa (no lo cierra) y abre su tarjeta encima.
  function pausarRec(){ if(window.MAPA&&MAPA.recorrido) MAPA.recorrido.tocado(); }
  // "Dame una vuelta": el recorrido baja la primera vez que alguien lo pide.
  var cargandoRec=null;
  function vuelta(){
    if(!listo||document.body.classList.contains('buscando')) return;
    if(window.MAPA.recorrido){ MAPA.recorrido.empezar(); return; }
    if(!cargandoRec) cargandoRec=cargar(DATOS.recorrido);
    cargandoRec.then(function(){ MAPA.recorrido.empezar(); });
  }
  function precargarRecorrido(){ if(!cargandoRec&&!window.MAPA.recorrido) cargandoRec=cargar(DATOS.recorrido); }

  function montar(el,o){
    opts=o||{}; t=horaPR(); OCASO=ocasoDe(t); LUZ=luzDe(t); var clave=paletaDe(t,OCASO); pal=PALETAS[clave];
    el.style.background=pal.mar; document.documentElement.setAttribute('data-luz',clave);
    var arrancar=function(){
      Promise.all([cargar(ML+'.css',true),cargar(ML+'.js'),cargar(DATOS.puntos),
        fetch(DATOS.pueblo).then(function(r){return r.json();}),
        fetch(DATOS.costa).then(function(r){return r.json();})]).then(function(r){
        pueblo=r[3];
        var cel=innerWidth<700, red=!!opts.reducido;
        var fin={center:cel?[-67.165,18.04]:[-67.155,18.045],zoom:cel?10.75:11.3,pitch:cel?35:52,bearing:-14};
        var ini=red?fin:{center:[-67.34,17.99],zoom:fin.zoom-0.9,pitch:0,bearing:8};
        map=new maplibregl.Map({container:el,style:estilo(pal,r[4]),center:ini.center,zoom:ini.zoom,pitch:ini.pitch,bearing:ini.bearing,
          attributionControl:false,maxPitch:82,fadeDuration:0,cooperativeGestures:!!opts.cooperativo});
        map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-right');
        map.addControl(new Rosa(),'top-right');
        map.addControl(new maplibregl.ScaleControl({maxWidth:96,unit:'metric'}),'bottom-left');
        map.addControl(new Credito(),'bottom-left');
        // Viñeta: los bordes bajan un poco para que el ojo vaya al pueblo.
        var vin=document.createElement('div'); vin.className='vineta'; map.getCanvasContainer().appendChild(vin);
        map.on('load',function(){
          var tinta=pal.nombre==='noche'?[255,247,237]:[28,25,23];
          map.addImage('grano',grano(tinta));
          map.addLayer({id:'grano',type:'fill',source:'barrios',paint:{'fill-pattern':'grano','fill-opacity':pal.grano}},'busca-barrio');
          map.getSource('sitios').setData(sitios());
          etiquetas(); lugares(); map.on('move',acomodarLuego);
          map.on('click',tocar);
          ['mouseenter','mouseleave'].forEach(function(ev){ ['abierto','resto'].forEach(function(l){
            map.on(ev,l,function(){ map.getCanvas().style.cursor=ev==='mouseenter'?'pointer':''; }); }); });
          ['dragstart','wheel','touchstart','mousedown'].forEach(function(ev){ map.on(ev,function(e){ if(e.originalEvent&&MAPA.recorrido) MAPA.recorrido.tocado(); }); }); map.on('resize',acomodarLuego); acomodarLuego();
          // Relieve de verdad (las lomas suben) solo en pantallas grandes: en el celular pesa.
          if(!cel){ map.addSource('dem3',{type:'raster-dem',tiles:['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],encoding:'terrarium',tileSize:256,maxzoom:12});
            map.setTerrain({source:'dem3',exaggeration:1.5}); }
          if(opts.inset){ map.setPadding(opts.inset()); }
          if(red){ mostrarEtiquetas(); document.documentElement.classList.add('lugares-ve'); }
          else { map.flyTo({center:fin.center,zoom:fin.zoom,pitch:fin.pitch,bearing:fin.bearing,duration:3200,curve:1.2,essential:false});
            map.once('moveend',mostrarEtiquetas); setTimeout(mostrarEtiquetas,4200);
            setTimeout(function(){ document.documentElement.classList.add('lugares-ve'); },3400); }
          cielo(); map.on('move',cieloLuego); map.on('resize',cieloLuego); latir();
          listo=true; el.classList.add('vivo'); window.MAPA.fin=fin;
          if(pendiente) hits(pendiente);
          cola.forEach(function(f){f(map,resumen);}); cola=[];
        });
      }).catch(function(e){ el.classList.add('sin-mapa'); console.warn('[mapa]',e); });
    };
    if(document.readyState==='complete') setTimeout(arrancar,120);
    else window.addEventListener('load',function(){setTimeout(arrancar,120);});
  }

  // ── El cielo propio (vuelta 7): sol, luna y estrellas en su sitio real, dibujados sobre el horizonte. ──
  // No es de MapLibre: es un canvas encima del mapa. Cada astro se proyecta con la cámara (giro, inclinación, margen).
  var FARO=[-67.1922,17.9336], cieloCv=null, ESTRELLAS=null, tVida=0;
  function proyectar(az,alt,W,H,foc,x0,y0,tau,giro){
    var D=(az-giro)*RAD, e=alt*RAD, f=Math.cos(e)*Math.cos(D), r=Math.cos(e)*Math.sin(D), u=Math.sin(e);
    var zc=f*Math.cos(tau)-u*Math.sin(tau), yc=f*Math.sin(tau)+u*Math.cos(tau); if(zc<.08) return null;
    return [x0+foc*r/zc, y0-foc*yc/zc];
  }
  function cielo(){
    if(!cieloCv){ cieloCv=document.createElement('canvas'); cieloCv.className='cielo'; cieloCv.setAttribute('aria-hidden','true');
      var cc=map.getCanvasContainer(); cc.insertBefore(cieloCv,map.getCanvas().nextSibling);
      var s=20261219, rnd=function(){ s=(s*16807)%2147483647; return s/2147483647; }; ESTRELLAS=[];
      for(var i=0;i<420;i++) ESTRELLAS.push([rnd()*360,1+Math.pow(rnd(),1.5)*40,.6+rnd()*1.2,.35+rnd()*.65,rnd()*6.28]); }
    var box=map.getContainer(), W=box.clientWidth, H=box.clientHeight, dpr=Math.min(2,window.devicePixelRatio||1);
    if(cieloCv.width!==Math.round(W*dpr)||cieloCv.height!==Math.round(H*dpr)){ cieloCv.width=Math.round(W*dpr); cieloCv.height=Math.round(H*dpr); cieloCv.style.width=W+'px'; cieloCv.style.height=H+'px'; }
    var g=cieloCv.getContext('2d'); g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,H);
    var pitch=map.getPitch(), pad=map.getPadding(), fov=map.getVerticalFieldOfView?map.getVerticalFieldOfView():36.87; if(!(fov>3)) fov=fov/RAD;   // grados
    var foc=(H/2)/Math.tan(fov*RAD/2), x0=W/2+((pad.left||0)-(pad.right||0))/2, y0=H/2+((pad.top||0)-(pad.bottom||0))/2, tau=(90-pitch)*RAD;
    var yh=y0-foc*Math.tan(tau); if(yh<4) return;                       // el horizonte no está en pantalla
    var giro=map.getBearing(), ms=msPR(t,t.h,t.m), noche=pal.nombre==='noche';
    g.save(); g.beginPath(); g.rect(0,0,W,yh+1); g.clip();
    if(noche){
      ESTRELLAS.forEach(function(st){ var q=proyectar(st[0],st[1],W,H,foc,x0,y0,tau,giro); if(!q||q[1]>yh-2||q[0]<0||q[0]>W) return;
        var tit=opts.reducido?1:.75+.25*Math.sin(tVida*1.7+st[4]), cerca=Math.min(1,(yh-q[1])/40);
        g.globalAlpha=Math.min(1,st[3]*tit*cerca*1.25); g.fillStyle='#faf9f7'; g.beginPath(); g.arc(q[0],q[1],st[2],0,6.2832); g.fill(); });
      var lu=lunaEn(ms); if(lu.alt>0){ var ql=proyectar(lu.az,lu.alt,W,H,foc,x0,y0,tau,giro);
        if(ql){ g.globalAlpha=1; var h1=g.createRadialGradient(ql[0],ql[1],0,ql[0],ql[1],70); h1.addColorStop(0,'rgba(250,249,247,.5)'); h1.addColorStop(.18,'rgba(250,249,247,.16)'); h1.addColorStop(1,'rgba(250,249,247,0)');
          g.fillStyle=h1; g.fillRect(ql[0]-70,ql[1]-70,140,140); g.fillStyle='#faf9f7'; g.beginPath(); g.arc(ql[0],ql[1],9,0,6.2832); g.fill(); } }
    } else {
      var so=solEn(ms); if(so.alt>-1){ var qs=proyectar(so.az,Math.max(.4,so.alt),W,H,foc,x0,y0,tau,giro);
        if(qs){ var tarde=pal.nombre==='atardecer', R=tarde?230:150, h2=g.createRadialGradient(qs[0],qs[1],0,qs[0],qs[1],R);
          h2.addColorStop(0,'rgba(255,247,237,1)'); h2.addColorStop(.07,tarde?'rgba(255,237,213,.95)':'rgba(255,247,237,.9)');
          h2.addColorStop(.22,tarde?'rgba(253,186,116,.55)':'rgba(255,247,237,.35)'); h2.addColorStop(.6,tarde?'rgba(249,115,22,.14)':'rgba(255,247,237,.08)'); h2.addColorStop(1,'rgba(249,115,22,0)');
          g.globalAlpha=1; g.fillStyle=h2; g.fillRect(qs[0]-R,qs[1]-R,R*2,R*2);
          g.fillStyle='#fffaf3'; g.beginPath(); g.arc(qs[0],qs[1],tarde?15:11,0,6.2832); g.fill();
          if(tarde){ g.restore(); g.save();      // el reflejo del sol en el mar, debajo del horizonte
            var rf=g.createLinearGradient(0,yh,0,yh+90); rf.addColorStop(0,'rgba(255,237,213,.5)'); rf.addColorStop(.5,'rgba(253,186,116,.18)'); rf.addColorStop(1,'rgba(253,186,116,0)');
            g.fillStyle=rf; g.beginPath(); g.moveTo(qs[0]-9,yh); g.lineTo(qs[0]+9,yh); g.lineTo(qs[0]+24,yh+90); g.lineTo(qs[0]-24,yh+90); g.closePath(); g.fill(); } } }
    }
    g.restore();
  }
  var cieloPend=false;
  function cieloLuego(){ if(cieloPend) return; cieloPend=true; requestAnimationFrame(function(){cieloPend=false;cielo();}); }

  // ── Lo que se mueve solo: el haz del Faro (de noche) y la orilla que respira (escritorio). ──
  function sector(c,grados,ancho,km,o){ var cl=Math.cos(c[1]*RAD), pts=[c];
    for(var a=grados-ancho;a<=grados+ancho+.01;a+=ancho/4){ var r=a*RAD; pts.push([c[0]+Math.sin(r)*km/(111.32*cl),c[1]+Math.cos(r)*km/110.57]); }
    pts.push(c); return {type:'Feature',properties:{o:o},geometry:{type:'Polygon',coordinates:[pts]}}; }
  function vida(seg){
    tVida=seg; var noche=pal.nombre==='noche';
    if(noche){ var a=(seg*18)%360;
      map.getSource('haz').setData({type:'FeatureCollection',features:[sector(FARO,a,9,4.2,.07),sector(FARO,a,4.5,3.4,.10),sector(FARO,a,1.6,2.6,.16)]}); cieloLuego(); }
    if(innerWidth>=900&&map.getLayer('onda-1')){ var d1=Math.sin(seg*.9)*1.3, d2=Math.sin(seg*.9-1.4)*1.6;
      map.setPaintProperty('onda-1','line-offset',z(9,5+d1,12,9+d1*1.6,15,16+d1*3));
      map.setPaintProperty('onda-2','line-offset',z(9,10+d2,12,18+d2*1.6,15,32+d2*3)); }
  }
  function latir(){
    if(opts.reducido){ vida(0); return; }
    var antes=0; (function paso(ts){ requestAnimationFrame(paso);
      if(window.__mapaT!=null||document.hidden||document.body.classList.contains('buscando')||ts-antes<66) return;
      antes=ts; vida(ts/1000); })(0);
  }

  function casco(){
    fetch(DATOS.casco).then(function(r){return r.json();}).then(function(g){
      map.addSource('casco',{type:'geojson',data:g});
      map.addLayer({id:'casco',type:'fill-extrusion',source:'casco',minzoom:14,paint:{
        'fill-extrusion-color':pal.nombre==='noche'?'#33302c':'#e7e5e4',
        'fill-extrusion-height':['get','h'],'fill-extrusion-opacity':.9}},'bloom');
    });
  }

  function dentro(x,y,a){ var c=false; for(var i=0,j=a.length-1;i<a.length;j=i++){var xi=a[i][0],yi=a[i][1],xj=a[j][0],yj=a[j][1];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)c=!c;} return c; }

  function pintarBarrios(feats){
    pueblo.barrios.features.forEach(function(b,k){
      var anillo=b.geometry.coordinates[0], n=feats.filter(function(f){var c=f.geometry.coordinates;return dentro(c[0],c[1],anillo);}).length;
      map.setFeatureState({source:'barrios',id:k},{hits:n});
      var et=pueblo.etiquetas.features[k]._el;
      if(et){ var bc=et.querySelector('.bc');
        bc.innerHTML=feats.length?(n?'<b>'+n+'</b> aquí':''):'<b>'+(+bc.dataset.n).toLocaleString('es-PR')+'</b> sitios';
        et.classList.toggle('apagada',!!feats.length&&!n); }
    });
    acomodarLuego();
  }

  // Pines propios: el número de la lista, en un botón que lleva a su tarjeta.
  function ponerPines(feats){
    pines.forEach(function(m){m.remove();}); pines=[];
    feats.slice().reverse().forEach(function(f){
      var i=f.properties.i, b=document.createElement('button'); b.type='button';
      b.className='pin-mapa'+(f.properties.cr?'':' lejos'); b.setAttribute('aria-label','Ver el número '+i+' de la lista');
      b.innerHTML='<span>'+i+'</span>';
      b.addEventListener('click',function(){
        var card=document.querySelector('[data-pin="'+i+'"]');
        if(card){card.scrollIntoView({behavior:opts.reducido?'auto':'smooth',block:'center'});card.classList.add('brilla');
          setTimeout(function(){card.classList.remove('brilla');},1600);}
      });
      pines.push(new maplibregl.Marker({element:b,anchor:'center'}).setLngLat(f.geometry.coordinates).addTo(map));
    });
  }

  function hits(rs){
    if(!listo){ pendiente=rs; return; } pendiente=null;
    pararVuelta(); cerrarTarjeta(); if(filtroActivo){ filtro(null); window.dispatchEvent(new CustomEvent('mapa:filtro',{detail:{g:null}})); }
    var feats=[], b=null;
    (rs||[]).forEach(function(r){ if(!(r.lat&&r.lon&&r._pin)) return;
      feats.push({type:'Feature',geometry:{type:'Point',coordinates:[r.lon,r.lat]},properties:{i:r._pin,cr:r.alcance==='cabo_rojo'}}); });
    map.getSource('hits').setData({type:'FeatureCollection',features:feats.filter(function(f){return f.properties.cr;})});
    ponerPines(feats);
    map.setPaintProperty('halo-abierto','circle-opacity',pal.haloOp*.3); map.setPaintProperty('abierto','circle-opacity',.3);
    map.setPaintProperty('bloom','circle-opacity',pal.bloom*.3);
    pintarBarrios(feats.filter(function(f){return f.properties.cr;}));
    var cr=feats.filter(function(f){return f.properties.cr;}), usar=cr.length>=3?cr:feats;
    if(!usar.length){ volver(); return; }
    usar.forEach(function(f){var c=f.geometry.coordinates; if(!b)b=new maplibregl.LngLatBounds(c,c); else b.extend(c);});
    if(opts.inset) map.setPadding(opts.inset());
    map.fitBounds(b,{padding:{top:70,bottom:70,left:70,right:100},maxZoom:usar.length>1?14:12.6,pitch:innerWidth<700?20:40,duration:opts.reducido?0:1500});
  }
  function volver(){ if(opts.inset) map.setPadding(opts.inset()); var f=window.MAPA.fin; if(f) map.easeTo({center:f.center,zoom:f.zoom,pitch:f.pitch,bearing:f.bearing,duration:opts.reducido?0:1000}); }
  function limpiar(){
    pendiente=null; if(!listo) return;
    map.getSource('hits').setData({type:'FeatureCollection',features:[]});
    pines.forEach(function(m){m.remove();}); pines=[];
    map.setPaintProperty('halo-abierto','circle-opacity',pal.haloOp); map.setPaintProperty('abierto','circle-opacity',1);
    map.setPaintProperty('bloom','circle-opacity',pal.bloom);
    pintarBarrios([]); volver();
  }

  window.MAPA={montar:montar,hits:hits,limpiar:limpiar,filtro:filtro,vuelta:vuelta,precargar:precargarRecorrido,_abrir:abrirPunto,
    // Lo de adentro que usa recorrido-v6.js.
    _int:{vida:function(s){vida(s);cielo();},sol:function(){return LUZ.sol;},map:function(){return map;},t:function(){return t;},pal:function(){return pal;},opts:function(){return opts;},
      datos:DATOS,abierto:abierto,estado:estado,grupoDe:GRUPO_DE,queEs:QUE_ES,nombres:nombres,abrirPunto:abrirPunto,
      cerrarTarjeta:cerrarTarjeta,filtro:filtro,acomodar:acomodarLuego,volver:function(){volver();},pueblo:function(){return pueblo;},
      parada:function(n){paradaNom=n;acomodarLuego();},fin:function(){return window.MAPA.fin;}},ahora:function(){return horaPR();},
    alListo:function(f){ if(listo) f(map,resumen); else cola.push(f); },
    resize:function(){ if(map) map.resize(); }};
})();
