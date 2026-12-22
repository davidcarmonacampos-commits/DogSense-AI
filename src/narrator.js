import {jointAngle,poseSignals} from './analysis.js?v=0.27';

const visible=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.score>=.4;
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const boxCenter=b=>({x:b[0]+b[2]/2,y:b[1]+b[3]/2});
const mean=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const vector=(a,b)=>({x:b.x-a.x,y:b.y-a.y});
const norm=v=>Math.hypot(v.x,v.y);
const dot=(a,b)=>a.x*b.x+a.y*b.y;
function body(d,row){
  if(!d?.points||d.points.length!==17||row.quality?.lowLight||row.quality?.lowDetail)return null;
  const p=d.points;if(![p[2],p[3],p[4]].every(visible))return null;
  const torso=distance(p[3],p[4]);if(torso<8)return null;
  const signals=poseSignals(p,row.people||[],(row.dogs||[]).filter(x=>x!==d));
  const head=(p[3].y-p[2].y)/torso,side=(p[2].x-p[3].x)/torso;
  const horizontal=Math.abs(p[3].y-p[4].y)/torso<.38;
  const paws=[7,10,13,16].map(i=>p[i]);
  const front=[jointAngle(p[5],p[6],p[7]),jointAngle(p[8],p[9],p[10])];
  let posture=null;
  if(signals.some(s=>s.includes('compatible con estar sentado')))posture='sit';
  else if(paws.every(visible)){
    const fy=(paws[0].y+paws[1].y)/2,by=(paws[2].y+paws[3].y)/2;
    if((by-fy)/torso>.48&&fy<p[3].y+torso*.7)posture='frontHigh';
    else if(horizontal&&front.every(a=>a!==null&&a>140)&&
      fy-p[3].y>torso*.35&&by-p[4].y>torso*.35)posture='stand';
    else if(horizontal&&Math.abs(fy-p[3].y)<torso*.38&&Math.abs(by-p[4].y)<torso*.38&&
      front.every(a=>a!==null&&a<120))posture='low';
  }
  let attention=null;
  if(signals.some(s=>s.includes('hacia otro perro')))attention='dog';
  else if(signals.some(s=>s.includes('hacia una persona')))attention='person';
  return {torso,center:mean(p[3],p[4]),method:'pose',posture,attention,
    head:head>.25?'up':head<-.25?'down':null,
    side:side>.22?'right':side<-.22?'left':null};
}
function geometry(d,b,row){
  if(b)return b;
  if(!d?.bbox||row.quality?.lowLight||row.quality?.lowDetail||
    !((d.score>=.35)||(d.source==='selección manual'&&d.match>=.75)))return null;
  const [x,y,w,h]=d.bbox,scale=Math.hypot(w,h)*.55;
  return scale>=12?{torso:scale,center:boxCenter(d.bbox),method:'box'}:null;
}
function motion(prev,cur,a,b,previousRow,row){
  const shift=row.sceneMotion,dt=row.time-previousRow.time;
  if(!shift||a.method!==b.method||Math.abs(shift.from-previousRow.time)>.05||dt<=0||dt>2.5||
    b.torso/a.torso<.72||b.torso/a.torso>1.38)return {};
  const v=vector(a.center,b.center);v.x-=shift.dx;v.y-=shift.dy;
  const speed=norm(v)/((a.torso+b.torso)/2*dt);
  let move=null;
  if(speed>(a.method==='box'?.38:.22))move=Math.abs(v.x)>Math.abs(v.y)*.9?(v.x>0?'right':'left'):'move';
  else if(speed<(a.method==='box'?.10:.07))move='stay';
  let approach=null;
  const targets=[];
  if(previousRow.people?.length===1&&row.people?.length===1)
    targets.push({type:'person',before:boxCenter(previousRow.people[0].bbox),after:boxCenter(row.people[0].bbox)});
  const otherPrev=(previousRow.dogs||[]).filter(x=>x.trackId!==prev.trackId);
  const otherNow=(row.dogs||[]).filter(x=>x.trackId!==cur.trackId);
  if(otherPrev.length===1&&otherNow.length===1&&otherPrev[0].trackId===otherNow[0].trackId)
    targets.push({type:'dog',before:boxCenter(otherPrev[0].bbox),after:boxCenter(otherNow[0].bbox)});
  for(const t of targets){
    const toward=vector(a.center,t.before),targetMove=vector(t.before,t.after);
    targetMove.x-=shift.dx;targetMove.y-=shift.dy;
    const after=distance(b.center,t.after),before=norm(toward),scale=(a.torso+b.torso)/2;
    if(before>scale*.6&&before<scale*6&&norm(targetMove)<scale*.2&&
      before-after>scale*.22&&dot(v,toward)/(before*scale)>.18){approach=t.type;break;}
  }
  return {move,approach};
}
const words={
  posture:{sit:'parece estar sentado',stand:'parece estar de pie',low:'parece mantener el cuerpo muy cerca del suelo',frontHigh:'parece tener las patas delanteras elevadas'},
  attention:{person:'parece prestar atención a una persona',dog:'parece prestar atención a otro perro'},
  head:{up:'mantiene el hocico elevado',down:'mantiene el hocico bajo'},
  side:{right:'orienta la cabeza hacia la derecha de la imagen',left:'orienta la cabeza hacia la izquierda de la imagen'},
  move:{right:'se desplaza hacia la derecha de la escena',left:'se desplaza hacia la izquierda de la escena',move:'se desplaza por la escena',stay:'permanece aproximadamente en la misma zona'},
  approach:{person:'parece acercarse a una persona',dog:'parece acercarse a otro perro'},
  sound:{ladrido:'se oyen sonidos compatibles con ladridos','ladrido breve':'se oye un sonido compatible con un ladrido breve',
    gruñido:'se oye un sonido compatible con un gruñido','gemido de perro':'se oye un sonido compatible con un gemido',
    aullido:'se oye un sonido compatible con un aullido',jadeo:'se oye un sonido compatible con jadeo'}
};
const priorities={approach:6,attention:5,posture:4,move:3,sound:2,head:1,side:1};
const capitalize=s=>s.charAt(0).toUpperCase()+s.slice(1);
export function storyTime(t){
  if(!Number.isFinite(t))return '';
  const tenths=Math.max(0,Math.round(t*10)),s=Math.floor(tenths/10);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+'.'+tenths%10;
}
// Each event keeps the sampled times which support the wording. Identity and
// emotion are never inferred from an isolated image.
export function narrate(rows,{targetId=null,name='',kind='video'}={}){
  const subject=String(name||'').trim().slice(0,32)||'el perro';
  const subjectStart=capitalize(subject),isNamed=subject!=='el perro';
  const sorted=(rows||[]).filter(r=>Number.isFinite(r.time)).slice().sort((a,b)=>a.time-b.time);
  if(targetId==null)return {overview:'No hay una trayectoria clara del perro para narrar lo ocurrido. Si aparecen varios perros, elige primero cuál quieres seguir.',events:[],interpretation:'',advice:'',subject};
  const runs=[],active=new Map();let previous=null,visibleCount=0;
  function add(type,value,t,score=0){
    if(!value||!words[type]?.[value])return;
    const old=active.get(type);
    if(old&&old.value===value&&t-old.end<=2.5){old.end=t;old.count++;old.score=Math.max(old.score,score);}
    else {const run={type,value,start:t,end:t,count:1,score};runs.push(run);active.set(type,run);}
  }
  for(const row of sorted){
    const d=(row.dogs||[]).find(x=>x.trackId===targetId),b=body(d,row),g=geometry(d,b,row),current=new Set();
    if(d)visibleCount++;
    function put(type,value,score=0){if(value){add(type,value,row.time,score);current.add(type);}}
    if(b){
      put('posture',b.posture);put('attention',b.attention);
      if(!b.attention){put('head',b.head);if(!b.head)put('side',b.side);}
    }
    if(g&&previous?.geometry&&previous.dog.trackId===d.trackId){
      const m=motion(previous.dog,d,previous.geometry,g,previous.row,row);
      put('move',m.move);put('approach',m.approach);
    }
    const sounds=(row.soundTags||[]).filter(s=>words.sound[s.label]).sort((a,b)=>b.score-a.score);
    if(sounds.length)put('sound',sounds[0].label,sounds[0].score);
    for(const k of active.keys())if(!current.has(k))active.delete(k);
    previous=g?{dog:d,geometry:g,row}:null;
  }
  let events=runs.filter(r=>r.count>=2||(kind==='photo'&&r.type!=='sound')||(r.type==='sound'&&r.score>=.65));
  // Prefer evidence with a clear meaning. Avoid repeating a head direction
  // immediately beside an orientation or a movement in the same interval.
  events=events.filter(r=>!(['head','side'].includes(r.type)&&events.some(q=>q.type==='attention'&&q.start<=r.end+1.5&&q.end>=r.start-1.5)));
  if(kind!=='photo'){
    const directions=events.filter(e=>e.type==='side');
    events=events.filter(e=>e.type!=='side'||directions.some(p=>p.value!==e.value&&p.end<e.start&&e.start-p.end<=4));
  }
  events.sort((a,b)=>a.start-b.start||priorities[b.type]-priorities[a.type]);
  const recent=new Map();
  events=events.filter(e=>{
    const last=recent.get(e.type);
    if(last&&last.value===e.value&&e.start-last.end<8)return false;
    recent.set(e.type,e);return true;
  });
  const all=events.slice();
  if(events.length>10){
    const chosen=new Set([0,events.length-1]);
    const start=events[0].start,end=events.at(-1).end,span=Math.max(1,end-start);
    for(let i=0;i<8;i++){
      const lo=start+span*i/8,hi=start+span*(i+1)/8;
      const candidates=events.map((e,j)=>({e,j})).filter(({e,j})=>!chosen.has(j)&&e.start>=lo&&e.start<=hi)
        .sort((a,b)=>priorities[b.e.type]-priorities[a.e.type]||b.e.count-a.e.count);
      if(candidates.length)chosen.add(candidates[0].j);
    }
    events=events.filter((_,i)=>chosen.has(i));
  }
  const phrases=events.map((e,i)=>{
    let text=words[e.type][e.value];
    if(kind==='photo'&&e.type==='attention')text='parece tener la cabeza orientada hacia '+(e.value==='dog'?'otro perro':'una persona');
    const prior=runs.filter(q=>q.type===e.type&&q.end<e.start&&e.start-q.end<=4).at(-1);
    if(e.type==='posture'&&e.value==='frontHigh'&&prior&&prior.value!=='frontHigh')text='parece elevar las patas delanteras';
    if(e.type==='posture'&&e.value==='stand'&&prior&&['sit','low'].includes(prior.value))text='parece incorporarse hasta quedar de pie';
    if(e.type==='posture'&&e.value==='sit'&&prior&&prior.value==='stand')text='parece pasar de estar de pie a sentarse';
    if(e.type==='side'&&prior&&prior.value!==e.value)text='parece girar la cabeza hacia el otro lado';
    const who=e.type==='sound'?'':(i===0?subjectStart:(isNamed?subject:'El perro'))+' ';
    return {...e,phrase:text,text:capitalize(who+text)+'.',evidenceTime:e.start};
  });
  const groups=[];
  for(const e of phrases){
    let g=groups.at(-1);
    if(!g||e.start-g.start>1.8){g={start:e.start,end:e.end,items:[]};groups.push(g);}
    g.end=Math.max(g.end,e.end);g.items.push(e);
  }
  const scenes=groups.map(g=>{
    const visual=g.items.filter(e=>e.type!=='sound').sort((a,b)=>priorities[b.type]-priorities[a.type]);
    const primary=visual[0],secondary=visual.find(e=>e.type!==primary?.type&&
      !(primary?.type==='approach'&&e.type==='move')&&
      !(primary?.type==='attention'&&['head','side'].includes(e.type)));
    let line='';
    if(primary){
      line=subjectStart+' '+primary.phrase;
      if(secondary){
        let next=secondary.phrase;
        if(primary.phrase.startsWith('parece ')){
          next=next.replace(/^parece /,'').replace(/^mantiene /,'mantener ').replace(/^se desplaza /,'desplazarse ')
            .replace(/^permanece /,'permanecer ').replace(/^orienta /,'orientar ');
        }
        line+=' y '+next;
      }
      line+='.';
    }
    const sound=g.items.find(e=>e.type==='sound');
    if(sound)line+=(line?' ':'')+capitalize(sound.phrase)+'.'+(line?' No se puede atribuir ese sonido al perro con certeza.':'');
    return {start:g.start,end:g.end,evidenceTime:g.start,text:line,types:g.items.map(e=>e.type)};
  }).filter(g=>g.text);
  const related=(a,b)=>a.start<=b.end+2.5&&b.start<=a.end+2.5;
  const dogAttention=all.find(e=>e.type==='attention'&&e.value==='dog');
  const bark=all.find(e=>e.type==='sound'&&['ladrido','ladrido breve'].includes(e.value)&&dogAttention&&related(e,dogAttention));
  const person=all.find(e=>e.type==='attention'&&e.value==='person');
  const approach=all.find(e=>e.type==='approach'&&e.value==='person'&&person&&related(e,person));
  const raised=all.find(e=>e.type==='posture'&&e.value==='frontHigh'&&person&&related(e,person));
  const lowered=all.find(e=>e.type==='head'&&e.value==='down');
  const exploring=lowered&&all.some(e=>e.type==='move'&&e.value!=='stay'&&related(e,lowered));
  let interpretation='',advice='';
  if(dogAttention&&bark){
    interpretation='La orientación hacia otro perro coincide con sonidos compatibles con ladridos. Podría estar reaccionando al encuentro; el audio no permite saber quién ladra ni distinguir miedo, excitación o intención de atacar.';
    advice='Si esto ocurre durante el paseo, aumenta la distancia y observa si recupera su actividad habitual. Evita forzar el encuentro.';
  }else if(dogAttention&&all.some(e=>e.type==='approach'&&e.value==='dog'&&related(e,dogAttention))){
    interpretation='La orientación y el acercamiento aparente son compatibles con interés por el otro perro. La intención y el grado de comodidad siguen siendo inciertos.';
  }else if(dogAttention){
    interpretation='La orientación repetida sugiere atención hacia otro perro. Para saber cómo responde, conviene observar si se acerca, se aleja o vuelve su atención al guía.';
  }else if(raised){
    interpretation='Las patas delanteras aparecen elevadas mientras la cabeza se orienta hacia una persona. Podría estar buscando interacción; la imagen no confirma que haya contacto.';
  }else if(approach){
    interpretation='La orientación y la aproximación a una persona son compatibles con interés por interactuar. El motivo concreto no se puede establecer solo con estas imágenes.';
  }else if(person){
    interpretation='La orientación repetida sugiere atención hacia una persona. Haría falta más contexto para saber si busca contacto, comida u otra cosa.';
  }else if(exploring){
    interpretation='El hocico bajo coincide con desplazamiento. Podría estar explorando el entorno, aunque las imágenes no permiten confirmar que esté olfateando.';
  }else if(all.filter(e=>e.type==='move'&&e.value!=='stay').length>=2){
    interpretation='Se aprecia actividad cambiante en la escena. Con estas imágenes no se puede distinguir exploración, juego o incomodidad.';
  }
  let overview='';
  if(scenes.length){
    const visual=scenes.filter(e=>e.types.some(t=>t!=='sound'));
    const chosen=visual.length>3?[visual[0],visual[Math.floor(visual.length/2)],visual.at(-1)]:
      visual.length?visual:scenes.slice(0,1);
    overview=chosen.map((e,i)=>{
      const lower=isNamed?e.text:e.text.charAt(0).toLowerCase()+e.text.slice(1);
      if(i===0)return e.start>4?'En el primer tramo donde se distingue con claridad, '+lower:e.text;
      return (i===1?'Después, ':'Más adelante, ')+lower;
    }).join(' ');
    overview=capitalize(overview);
  }else if(visibleCount){
    overview='Se ha localizado al perro en algunas imágenes, pero no hay señales repetidas suficientes para contar con fiabilidad qué hace. Revisa un tramo más claro o selecciona al perro en un fotograma.';
  }else{
    overview='No se ha podido seguir al perro con suficiente claridad. Prueba un tramo donde se vea su cuerpo o márcalo en un fotograma para volver a analizar.';
  }
  if(kind==='photo'){interpretation='';advice='';}
  return {overview,events:phrases,scenes,interpretation,advice,subject};
}
