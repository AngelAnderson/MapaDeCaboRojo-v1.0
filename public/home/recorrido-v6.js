/* recorrido-v6.js (17 dic 2026, vuelta 6): el recorrido de "Dame una vuelta".
   1 solo viaje por la costa con 4 capítulos (Miradero, Poblado de Boquerón, Faro Los Morrillos, el pueblo).
   Todo sale del tiempo T: la cámara, la tarjeta, las cifras, el anillo. Así, en vivo corre con el reloj
   del navegador y, para el video, el grabador fija T cuadro por cuadro (MAPA.recorrido.cuadro(T)).
   Fotos: Banco de Fotos de Angel (catalogo.json), sin gente y con el lugar del catálogo:
     miradero = lr-20211118-03debd96 (Cabo Rojo, Miradero) · boqueron = lr-20211123-0ec49756 (Boquerón, Cabo Rojo)
     faro = lr-20220817-898f5537 (Cabo Rojo; punta con faro) · pueblo = lr-20191126-d8e63cbe · pueblo-noche = lr-20211125-01162e68
   Coordenadas: places (Poblado de Boquerón, Faro Los Morrillos, Plaza Dr. Ramón Emeterio Betances y Alacán)
   y la etiqueta del barrio Miradero de pueblo.json. */
(function(){
  var I=MAPA._int, map=I.map(), D=I.datos, RAD=Math.PI/180;
  var noche=I.pal().nombre==='noche', red=!!I.opts().reducido;
  var mir=(I.pueblo().etiquetas.features.filter(function(f){return f.properties.nombre==='Miradero';})[0]||{});
  var barrioN=function(nom){ var f=I.pueblo().etiquetas.features.filter(function(f){return f.properties.nombre===nom;})[0]; return f?f.properties.n:null; };
  var PARADAS=[
    {n:'Miradero',sub:(barrioN('Miradero')||'').toLocaleString('es-PR')+' sitios en el mapa: el barrio con más',
      c:(mir.geometry&&mir.geometry.coordinates)||[-67.172,18.095],foto:'miradero',b:-38,z:14.2,p:64},
    {n:'Poblado de Boquerón',sub:'Barrio Boquerón: '+(barrioN('Boquerón')||'').toLocaleString('es-PR')+' sitios en el mapa',
      c:[-67.1747,18.0260],foto:'boqueron',b:-8,z:14.6,p:66},
    {n:'Faro Los Morrillos',sub:'La punta suroeste de Puerto Rico',
      c:[-67.1922,17.9336],foto:'faro',b:32,z:15.1,p:70},
    {n:'El pueblo',sub:'Plaza Dr. Ramón Emeterio Betances y Alacán',
      c:[-67.1461,18.0870],foto:noche?'pueblo-noche':'pueblo',b:-24,z:15.6,p:66}];
  // Al atardecer, Miradero y el Faro miran al sol: la cámara se inclina hasta ver el horizonte.
  var SOL=I.sol();
  if(I.pal().nombre==='atardecer'&&SOL.alt>-1){ [0,2].forEach(function(k){ PARADAS[k].b=SOL.az-13; PARADAS[k].p=innerWidth<900?76:80; PARADAS[k].z-=.25; }); }
  else if(noche){ PARADAS[2].p=innerWidth<900?76:80; PARADAS[2].b=205; PARADAS[2].z-=.2; }   // de noche el Faro mira al mar: estrellas y el haz
  var MUSICA={src:(D.musica||'musica-recorrido.mp3'),credito:'Música: “Heartwarming”, de Kevin MacLeod (incompetech.com), licencia Creative Commons Atribución 4.0'}, audio=null, conMusica=false;
  var VIAJE=4.4, PARADA=6.8, ENTRA=3.6, SALE=3.4, FINAL=3.0, GIRO=26;

  // ── el tiempo ──
  var tramos=[], T=0, TOTAL=0;
  function armar(ini){
    tramos=[]; var A=ini, t0=0;
    PARADAS.forEach(function(P,k){
      var B={center:P.c,zoom:P.z,pitch:P.p,bearing:P.b};
      var d=k===0?ENTRA:VIAJE;
      tramos.push({tipo:'viaje',t0:t0,d:d,A:A,B:B,k:k}); t0+=d;
      tramos.push({tipo:'parada',t0:t0,d:PARADA,k:k,P:P,B:B}); t0+=PARADA;
      A={center:P.c,zoom:P.z+.3,pitch:P.p,bearing:P.b+GIRO};
    });
    var f=I.fin(); var V={center:f.center,zoom:f.zoom+.15,pitch:Math.min(60,f.pitch+6),bearing:f.bearing};
    tramos.push({tipo:'viaje',t0:t0,d:SALE,A:A,B:V,k:4}); t0+=SALE;
    tramos.push({tipo:'final',t0:t0,d:FINAL,B:V}); t0+=FINAL;
    TOTAL=t0;
  }
  function tramoEn(T){ for(var i=0;i<tramos.length;i++){ var s=tramos[i]; if(T<s.t0+s.d) return s; } return tramos[tramos.length-1]; }

  // ── la cámara ──
  function cub(x){ return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2; }
  function seno(x){ return -(Math.cos(Math.PI*x)-1)/2; }
  function lerp(a,b,x){ return a+(b-a)*x; }
  function merc(c){ var y=Math.log(Math.tan(Math.PI/4+c[1]*RAD/2)); return [c[0],y]; }
  function demerc(m){ return [m[0],(2*Math.atan(Math.exp(m[1]))-Math.PI/2)/RAD]; }
  function ang(a,b,x){ var d=((b-a)%360+540)%360-180; return a+d*x; }
  function km(a,b){ var cl=Math.cos(a[1]*RAD), dx=(b[0]-a[0])*111.32*cl, dy=(b[1]-a[1])*110.57; return Math.sqrt(dx*dx+dy*dy); }
  function camara(T){
    var s=tramoEn(T), u=Math.max(0,Math.min(1,(T-s.t0)/s.d));
    if(s.tipo==='viaje'){
      if(red){ var X=u<.5?s.A:s.B; return {center:X.center,zoom:X.zoom,pitch:X.pitch,bearing:X.bearing}; }
      var e=cub(u), ma=merc(s.A.center), mb=merc(s.B.center), arco=Math.max(.35,Math.min(1.7,km(s.A.center,s.B.center)/7));
      return {center:demerc([lerp(ma[0],mb[0],e),lerp(ma[1],mb[1],e)]),zoom:lerp(s.A.zoom,s.B.zoom,e)-arco*Math.sin(Math.PI*u),
        pitch:lerp(s.A.pitch,s.B.pitch,e)-14*Math.sin(Math.PI*u),bearing:ang(s.A.bearing,s.B.bearing,e)};
    }
    if(s.tipo==='parada'){
      if(red) return {center:s.B.center,zoom:s.B.zoom,pitch:s.B.pitch,bearing:s.B.bearing};
      var g=seno(u); return {center:s.B.center,zoom:s.B.zoom+.3*g,pitch:s.B.pitch,bearing:s.B.bearing+GIRO*g};
    }
    return {center:s.B.center,zoom:s.B.zoom,pitch:s.B.pitch,bearing:s.B.bearing};
  }

  // ── los datos de cada parada ──
  var t=I.t(), N=null, datos=[];
  function cercaDe(P){
    var n=0,a=0,co=0, lista=[];
    (window.PUNTOS||[]).forEach(function(p,i){
      var d=km(P.c,[p[0],p[1]]); if(d>1) return; n++;
      if(I.grupoDe[p[2]]==='comer') co++;
      if(I.abierto(p[5],t)){ a++; var dup=lista.some(function(o){return o.p[0]===p[0]&&o.p[1]===p[1];});   // 2 filas en el mismo punto: se nombra 1
        if(!dup) lista.push({i:i,d:d,p:p}); }
    });
    lista.sort(function(x,y){return x.d-y.d;});
    return {n:n,a:a,comer:co,abiertos:lista,pts:lista.map(function(x){return {type:'Feature',geometry:{type:'Point',coordinates:[x.p[0],x.p[1]]},properties:{}};})};
  }
  function circulo(c,rkm){ var cl=Math.cos(c[1]*RAD), pts=[];
    for(var i=0;i<=72;i++){ var a=i/72*2*Math.PI; pts.push([c[0]+Math.cos(a)*rkm/(111.32*cl),c[1]+Math.sin(a)*rkm/110.57]); }
    return {type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Polygon',coordinates:[pts]},properties:{}}]}; }

  // ── la tarjeta ──
  var el=null, contenido=-2, pausa=false, vivo=false, loop=null, PAD=null, grabando=false;
  function esc(s){ return String(s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function hacer(){
    el=document.createElement('div'); el.className='rec'; el.setAttribute('role','region'); el.setAttribute('aria-label','Recorrido por Cabo Rojo');
    el.innerHTML='<div class="rec-barra" aria-hidden="true">'+PARADAS.map(function(){return '<span class="rec-seg"><i></i></span>';}).join('')+'</div>'+
      '<button type="button" class="rec-mus" aria-pressed="false"><span aria-hidden="true">♪</span> Música</button>'+
      '<button type="button" class="rec-x" aria-label="Cerrar el recorrido">×</button>'+
      '<div class="rec-cuerpo"></div>'+
      '<div class="rec-mando"><button type="button" data-a="ant"><span aria-hidden="true">◀</span> Anterior</button>'+
      '<button type="button" data-a="pausa" class="rec-pausa"><span aria-hidden="true">❚❚</span> Pausa</button>'+
      '<button type="button" data-a="sig">Siguiente <span aria-hidden="true">▶</span></button></div>';
    el.querySelector('.rec-x').addEventListener('click',cerrar);
    el.querySelector('.rec-mus').addEventListener('click',function(){ musica(!conMusica); });
    el.querySelector('.rec-mando').addEventListener('click',function(e){ var b=e.target.closest('button'); if(!b) return;
      var a=b.dataset.a; if(a==='pausa') ponerPausa(!pausa); else if(a==='sig') saltar(1); else saltar(-1); });
    ['mousedown','touchstart','wheel'].forEach(function(ev){ el.addEventListener(ev,function(e){e.stopPropagation();},{passive:true}); });
    map.getContainer().appendChild(el);
  }
  // La música está apagada hasta que alguien toca "Música". Se acuerda de la última vez.
  function musica(si){
    conMusica=si; try{ localStorage.setItem('mapa-musica',si?'1':'0'); }catch(e){}
    var b=el&&el.querySelector('.rec-mus'); if(b) b.setAttribute('aria-pressed',si?'true':'false');
    if(si){ if(!audio){ audio=new Audio(MUSICA.src); audio.volume=.55; audio.preload='auto'; }
      if(vivo&&!pausa){ var pr=audio.play(); if(pr&&pr.catch) pr.catch(function(){ conMusica=false; if(b) b.setAttribute('aria-pressed','false'); }); } }
    else if(audio) audio.pause();
  }
  function foto(P){ return D.fotos+P.foto+'.webp'; }
  function pintarContenido(k){
    var c=el.querySelector('.rec-cuerpo'); contenido=k;
    if(k===-1){
      c.innerHTML='<div class="rec-txt rec-intro"><p class="rec-k">Un recorrido</p><p class="rec-nm">Cabo Rojo, ahora mismo</p>'+
        '<p class="rec-sub">4 lugares, de Miradero al pueblo. En cada uno, lo que hay a menos de 1 km y lo que está abierto a esta hora.</p>'+
        '<p class="rec-cred">'+esc(MUSICA.credito)+'</p></div>';
      return;
    }
    if(k===4){
      var tn=0,ta=0; datos.forEach(function(x){tn+=x.n;ta+=x.a;});
      c.innerHTML='<div class="rec-txt rec-intro"><p class="rec-k">Fin del recorrido</p><p class="rec-nm">Eso es Cabo Rojo, ahora mismo</p>'+
        '<p class="rec-sub">'+tn.toLocaleString('es-PR')+' sitios a menos de 1 km de los 4 lugares · '+ta+' abiertos ahora.</p>'+
        '<div class="rec-fin"><button type="button" class="rec-busca">¿Qué buscas?</button><button type="button" class="rec-otra">Ver otra vez</button></div>'+
        '<p class="rec-cred">Fotos: Angel Anderson. '+esc(MUSICA.credito)+'</p></div>';
      c.querySelector('.rec-busca').addEventListener('click',function(){ cerrar(); var q=document.getElementById('q'); if(q){ q.focus({preventScroll:false}); } });
      c.querySelector('.rec-otra').addEventListener('click',function(){ T=0; if(audio) audio.currentTime=0; ponerPausa(false); if(!loop) correr(); });
      return;
    }
    var P=PARADAS[k], x=datos[k];
    var ab=x.abiertos.slice(0,innerWidth<900?1:innerHeight<820?2:3).map(function(o){ var nm=N&&N[o.i]?N[o.i][0]:'Sitio'; var m=Math.max(50,Math.round(o.d*1000/50)*50);
      return '<li><button type="button" data-i="'+o.i+'"><span class="ab-n">'+esc(nm)+'</span><span class="ab-d">a '+m+' m</span></button></li>'; }).join('');
    c.innerHTML='<figure class="rec-foto"><img src="'+foto(P)+'" alt="'+esc(P.n)+', foto desde el dron" decoding="async"><figcaption>Foto: Angel Anderson, con su dron</figcaption></figure>'+
      '<div class="rec-txt"><p class="rec-k">Capítulo '+(k+1)+' de 4</p><p class="rec-nm">'+esc(P.n)+'</p><p class="rec-sub">'+esc(P.sub)+'</p>'+
      '<div class="rec-cifras"><div><b data-n="'+x.n+'">0</b><span>sitios a menos de 1 km</span></div>'+
      '<div><b data-n="'+x.a+'">0</b><span>abiertos ahora</span></div><div><b data-n="'+x.comer+'">0</b><span>para comer</span></div></div>'+
      (x.a?'<p class="rec-ab-t">Abierto ahora aquí</p><ul class="rec-ab">'+ab+'</ul>':'<p class="rec-ab-t">Ahora mismo no hay nada abierto a menos de 1 km.</p>')+'</div>';
    [].forEach.call(c.querySelectorAll('.rec-ab button'),function(b){ b.addEventListener('click',function(){ ponerPausa(true); I.abrirPunto(+b.dataset.i); }); });
  }

  // ── pintar un instante T ──
  var anilloK=-1, focoK=-1, atenuado=false;
  function atenuar(si){ if(si===atenuado) return; atenuado=si; var P=I.pal();
    map.setPaintProperty('abierto','circle-opacity',si?.3:1); map.setPaintProperty('halo-abierto','circle-opacity',si?P.haloOp*.3:P.haloOp);
    map.setPaintProperty('bloom','circle-opacity',si?P.bloom*.3:P.bloom); }
  function pintar(T){
    var s=tramoEn(T), u=Math.max(0,Math.min(1,(T-s.t0)/s.d));
    map.jumpTo(Object.assign(camara(T),{padding:PAD}));
    // qué capítulo se ve y con cuánta opacidad (se cambia en la mitad de cada viaje)
    var k, op=1;
    if(s.tipo==='viaje'){ k=u<.5?(s.k===0?-1:s.k-1):s.k; op=red?(u<.5?1:1):Math.abs(Math.cos(Math.PI*u)); if(s.k===0&&u<.5) k=-1; }
    else if(s.tipo==='parada'){ k=s.k; } else { k=4; }
    if(k!==contenido) pintarContenido(k);
    el.querySelector('.rec-cuerpo').style.opacity=red?1:op.toFixed(3);
    // la tarjeta entra en el primer medio segundo y se mueve 12 px hacia arriba
    var en=red?1:Math.min(1,T/.55), ee0=1-Math.pow(1-en,3); el.style.opacity=ee0.toFixed(3); el.style.transform=en<1?'translateY('+(12*(1-ee0)).toFixed(1)+'px)':'';
    // la foto se acerca despacio durante todo su capítulo
    var img=el.querySelector('.rec-foto img');
    if(img&&k>=0&&k<4){ var ini=tramos[k*2].t0+tramos[k*2].d/2, fin=tramos[k*2+2].t0+tramos[k*2+2].d/2, w=Math.max(0,Math.min(1,(T-ini)/(fin-ini)));
      img.style.transform=red?'none':'scale('+(1.05+.09*w).toFixed(4)+') translate('+(-1.2*w).toFixed(2)+'%,'+(-.8*w).toFixed(2)+'%)'; }
    // las cifras cuentan desde que llega
    if(k>=0&&k<4){ var lleg=tramos[k*2+1].t0, cu=red?1:Math.max(0,Math.min(1,(T-lleg+.2)/1.4)), ee=1-Math.pow(1-cu,3);
      [].forEach.call(el.querySelectorAll('.rec-cifras b'),function(b){ b.textContent=Math.round(+b.dataset.n*ee).toLocaleString('es-PR'); }); }
    // la barra
    [].forEach.call(el.querySelectorAll('.rec-seg i'),function(b,j){ var a=tramos[j*2].t0, z=tramos[j*2+1].t0+tramos[j*2+1].d;
      b.style.transform='scaleX('+Math.max(0,Math.min(1,(T-a)/(z-a))).toFixed(4)+')'; });
    // el anillo y las luces de la parada
    var kp=s.tipo==='parada'?s.k:-1;
    if(kp>=0){
      var r=red?1:1-Math.pow(1-Math.min(1,u/.22),3);
      if(anilloK!==kp||r<1||anilloK===-2){ map.getSource('anillo').setData(circulo(PARADAS[kp].c,Math.max(.05,r))); anilloK=r<1?-2:kp; }
      var o=Math.min(1,u/.12)*Math.min(1,(1-u)/.1);
      map.setPaintProperty('anillo','line-opacity',.9*o); map.setPaintProperty('anillo-fondo','fill-opacity',(noche?.10:.08)*o);
      if(focoK!==kp){ map.getSource('foco').setData({type:'FeatureCollection',features:datos[kp].pts}); focoK=kp;
        map.getSource('sel').setData({type:'FeatureCollection',features:[{type:'Feature',geometry:{type:'Point',coordinates:PARADAS[kp].c},properties:{}}]}); }
      map.setPaintProperty('foco','circle-opacity',o); map.setPaintProperty('foco','circle-stroke-opacity',o); map.setPaintProperty('foco-halo','circle-opacity',.55*o);
      atenuar(true); I.parada(PARADAS[kp].n);
    } else {
      map.setPaintProperty('anillo','line-opacity',0); map.setPaintProperty('anillo-fondo','fill-opacity',0);
      map.setPaintProperty('foco','circle-opacity',0); map.setPaintProperty('foco','circle-stroke-opacity',0); map.setPaintProperty('foco-halo','circle-opacity',0);
      if(focoK!==-1){ map.getSource('sel').setData({type:'FeatureCollection',features:[]}); focoK=-1; }
      atenuar(s.tipo==='viaje'&&s.k>0&&s.k<4); I.parada(null);
    }
  }

  // ── el reloj ──
  var pintado=-1;
  function correr(){
    var antes=performance.now();
    (function paso(ahora){
      if(!vivo){ loop=null; return; }
      var dt=Math.min(.05,(ahora-antes)/1000); antes=ahora;
      if(!pausa) T=Math.min(TOTAL,T+dt);
      if(T!==pintado){ pintar(T); pintado=T; }   // en pausa no se redibuja: no gasta batería
      if(T>=TOTAL&&!pausa){ loop=null; return; }
      loop=requestAnimationFrame(paso);
    })(antes);
  }
  function ponerPausa(si){ pausa=si; if(audio&&conMusica){ if(si) audio.pause(); else { var pp=audio.play(); if(pp&&pp.catch) pp.catch(function(){}); } } var b=el.querySelector('.rec-pausa');
    b.innerHTML=si?'<span aria-hidden="true">▶</span> Sigue':'<span aria-hidden="true">❚❚</span> Pausa'; if(!si&&!loop&&vivo) correr(); }
  function saltar(dir){
    var k=Math.floor(T>=tramos[1].t0?(function(){ for(var j=PARADAS.length-1;j>=0;j--){ if(T>=tramos[j*2+1].t0-.01) return j; } return 0; })():-1);
    var n=Math.max(0,Math.min(PARADAS.length-1,k+dir)); if(dir<0&&k<0) n=0;
    T=tramos[n*2+1].t0; if(!loop&&vivo){ pintar(T); if(!pausa) correr(); }
  }
  function tecla(e){
    if(!vivo) return;
    if(e.key==='Escape'){ if(e.tjCerrada||document.querySelector('.tarjeta:not([hidden])')) return; cerrar(); } else if(e.key==='ArrowRight') saltar(1); else if(e.key==='ArrowLeft') saltar(-1);
    else if(e.key===' '&&e.target===document.body){ e.preventDefault(); ponerPausa(!pausa); }
  }

  function calcularPad(){
    var m=map.getContainer().getBoundingClientRect(), r=el.getBoundingClientRect();
    if(innerWidth>=900) return {top:40,bottom:40,left:Math.max(40,r.right-m.left+40),right:40};
    return {top:30,bottom:Math.round(m.height*.68)+16,left:20,right:20};   // la tarjeta llega a 68% del mapa
  }
  function empezar(o){
    o=o||{}; grabando=!!o.grabar;
    if(vivo) cerrar(true);
    I.cerrarTarjeta(); I.filtro(null);
    document.body.classList.add('recorriendo');
    if(!el) hacer(); el.hidden=false; contenido=-2;
    datos=PARADAS.map(cercaDe);
    PARADAS.forEach(function(P){ var im=new Image(); im.src=foto(P); });
    var c=map.getCenter(); armar({center:[c.lng,c.lat],zoom:map.getZoom(),pitch:map.getPitch(),bearing:map.getBearing()});
    T=0; pausa=false; vivo=true; anilloK=-1; focoK=-1;
    if(grabando) window.__mapaT=0;
    var quiere=false; try{ quiere=localStorage.getItem('mapa-musica')==='1'; }catch(e){}
    if(quiere&&!grabando){ musica(true); if(audio) audio.currentTime=0; }
    pintarContenido(-1); PAD=calcularPad();
    window.dispatchEvent(new CustomEvent('mapa:vuelta',{detail:{activa:true}}));
    document.addEventListener('keydown',tecla);
    return I.nombres().then(function(n){ N=n; if(contenido>=0&&contenido<4) pintarContenido(contenido); if(!grabando) correr(); });
  }
  function cerrar(sinVolver){
    if(!vivo) return; vivo=false; if(loop) cancelAnimationFrame(loop); loop=null; if(audio) audio.pause();
    if(el) el.hidden=true; document.body.classList.remove('recorriendo');
    ['anillo','foco','sel'].forEach(function(s){ map.getSource(s).setData({type:'FeatureCollection',features:[]}); });
    atenuar(false); I.parada(null); document.removeEventListener('keydown',tecla);
    window.dispatchEvent(new CustomEvent('mapa:vuelta',{detail:{activa:false}}));
    if(sinVolver!==true){ map.setPadding({top:0,bottom:0,left:0,right:0}); I.volver(); }
    I.acomodar();
  }
  // Para el grabador: fija el tiempo, pinta y espera a que el mapa termine de dibujar.
  function cuadro(T2){
    T=T2; window.__mapaT=T2; pintar(T); I.vida(T2+7);
    return new Promise(function(ok){ var listo=false, fin=function(){ if(listo) return; listo=true;
        requestAnimationFrame(function(){ requestAnimationFrame(ok); }); };
      map.once('idle',fin); map.triggerRepaint(); setTimeout(fin,8000); });
  }
  MAPA.recorrido={empezar:empezar,cerrar:cerrar,cuadro:cuadro,total:function(){return TOTAL;},
    tocado:function(){ if(vivo&&!grabando) ponerPausa(true); },activo:function(){return vivo;}};
})();
