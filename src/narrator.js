import {jointAngle,poseSignals} from './analysis.js?v=0.32';
import {mapScenePoint} from './scene-motion.js?v=0.32';
import {isDogEvidence} from './dog-evidence.js?v=0.32';
import {sequenceReading} from './behavior-sequences.js?v=0.32';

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
function partialHead(d,row){
  if(!isDogEvidence(d)||row.quality?.lowLight||row.quality?.lowDetail)return null;
  const p=d.points;if(!p||![p[2],p[3]].every(q=>visible(q)&&q.score>=.45))return null;
  const [x,y,w,h]=d.bbox,scale=Math.hypot(w,h)*.42;
  if(scale<12||[p[2],p[3]].some(q=>q.x<x-w*.15||q.y<y-h*.15||q.x>x+w*1.15||q.y>y+h*1.15))return null;
  const hx=p[2].x-p[3].x,hy=p[2].y-p[3].y,hn=Math.hypot(hx,hy);
  const dx=hx/scale,dy=-hy/scale,targets=[];
  if(hn>scale*.15){
    for(const [type,items,max] of [['person',row.people||[],2.5],
      ['dog',(row.dogs||[]).filter(q=>q.trackId!==d.trackId&&isDogEvidence(q)),4]]){
      for(const item of items){
        if(!Array.isArray(item.bbox))continue;
        const [tx,ty,tw,th]=item.bbox;
        for(const fy of [.25,.5,.75]){
          const vx=Math.max(tx,Math.min(tx+tw,p[2].x))-p[2].x,vy=ty+th*fy-p[2].y;
          const dist=Math.hypot(vx,vy),align=(hx*vx+hy*vy)/(hn*dist);
          if(dist>scale*.25&&dist<scale*max&&align>.84)targets.push({type,align});
        }
      }
    }
  }
  targets.sort((a,b)=>b.align-a.align);
  const attention=targets.length&&!targets.some(t=>t.type!==targets[0].type&&targets[0].align-t.align<.06)?targets[0].type:null;
  return {head:dy>.3?'up':dy<-.3?'down':null,side:dx>.25?'right':dx<-.25?'left':null,attention};
}
function geometry(d,b,row){
  if(b)return b;
  if(!d?.bbox||row.quality?.lowLight||row.quality?.lowDetail||
    !isDogEvidence(d))return null;
  const [x,y,w,h]=d.bbox,scale=Math.hypot(w,h)*.55;
  return scale>=12?{torso:scale,center:boxCenter(d.bbox),method:'box'}:null;
}
function motion(prev,cur,a,b,previousRow,row){
  const shift=row.sceneMotion,dt=row.time-previousRow.time;
  if(!shift||a.method!==b.method||Math.abs(shift.from-previousRow.time)>.05||dt<=0||dt>2.5||
    b.torso/a.torso<.72||b.torso/a.torso>1.38)return {};
  const mapped=mapScenePoint(a.center,shift),v=vector(mapped,b.center);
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
    const toward=vector(mapped,mapScenePoint(t.before,shift));
    const targetMove=vector(mapScenePoint(t.before,shift),t.after);
    const after=distance(b.center,t.after),before=norm(toward),scale=(a.torso+b.torso)/2;
    if(before>scale*.6&&before<scale*6&&norm(targetMove)<scale*.2&&
      before-after>scale*.22&&dot(v,toward)/(before*scale)>.18){approach=t.type;break;}
  }
  return {move,approach};
}
const words={
  posture:{sit:'parece estar sentado',stand:'parece estar de pie',low:'parece mantener el cuerpo muy cerca del suelo',frontHigh:'parece tener las patas delanteras elevadas'},
  attention:{person:'orienta la cabeza aproximadamente hacia una persona',dog:'orienta la cabeza aproximadamente hacia otro perro'},
  head:{up:'mantiene el hocico elevado',down:'mantiene el hocico bajo'},
  side:{right:'orienta la cabeza hacia la derecha de la imagen',left:'orienta la cabeza hacia la izquierda de la imagen'},
  move:{right:'se desplaza hacia la derecha de la escena',left:'se desplaza hacia la izquierda de la escena',move:'se desplaza por la escena',stay:'permanece aproximadamente en la misma zona'},
  approach:{person:'parece acercarse a una persona',dog:'parece acercarse a otro perro'},
  separation:{personNear:'aparece cada vez más cerca de una persona',personFar:'aparece cada vez más separado de una persona',
    dogNear:'aparece cada vez más cerca de otro perro',dogFar:'aparece cada vez más separado de otro perro'},
  turn:{body:'cambia la orientación del tronco en la imagen'},
  sound:{ladrido:'se oyen sonidos compatibles con ladridos','ladrido breve':'se oye un sonido compatible con un ladrido breve',
    gruñido:'se oye un sonido compatible con un gruñido','gemido de perro':'se oye un sonido compatible con un gemido',
    aullido:'se oye un sonido compatible con un aullido',jadeo:'se oye un sonido compatible con jadeo'}
};
const priorities={approach:8,attention:7,separation:6,turn:5,posture:4,move:3,sound:2,head:1,side:1};
const capitalize=s=>s.charAt(0).toUpperCase()+s.slice(1);
const afterComma=s=>s.startsWith('El perro ')?'el perro '+s.slice(9):s;
export function storyTime(t){
  if(!Number.isFinite(t))return '';
  const tenths=Math.max(0,Math.round(t*10)),s=Math.floor(tenths/10);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+'.'+tenths%10;
}
// Changes in projected distance can be described even when the camera moves.
// They do not establish which subject moved or the physical distance.
function relationChanges(rows,id){
  const series=new Map(),events=[];
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id);
    if(!isDogEvidence(d)||row.quality?.lowLight||row.quality?.lowDetail)continue;
    const scale=Math.hypot(d.bbox[2],d.bbox[3])*.55;if(scale<12)continue;
    for(const [type,items] of [['person',row.people||[]],['dog',(row.dogs||[]).filter(x=>x.trackId!==id)]]){
      const options=items.filter(x=>Array.isArray(x.bbox)&&x.bbox[2]>0&&x.bbox[3]>0)
        .map(x=>({item:x,distance:distance(boxCenter(d.bbox),boxCenter(x.bbox))/scale}))
        .sort((a,b)=>a.distance-b.distance);
      if(!options.length||options[0].distance>7||
        (options.length>1&&options[1].distance-options[0].distance<.3))continue;
      const {item,distance:gap}=options[0];
      if(item.trackId==null&&options.length!==1)continue;
      const key=type+':'+(item.trackId??'single'),points=series.get(key)||[];
      points.push({time:row.time,gap,scale,otherScale:Math.hypot(item.bbox[2],item.bbox[3]),type});
      series.set(key,points);
    }
  }
  for(const points of series.values()){
    let start=0;
    while(start<points.length){
      let end=start;
      while(end+1<points.length&&points[end+1].time-points[end].time<=2.5&&
        points[end+1].time-points[start].time<=5&&
        points[end+1].scale/points[start].scale>=.75&&points[end+1].scale/points[start].scale<=1.33&&
        points[end+1].otherScale/points[start].otherScale>=.75&&points[end+1].otherScale/points[start].otherScale<=1.33)end++;
      let used=false;
      for(let j=start+2;j<=end;j++){
        const delta=points[j].gap-points[start].gap;
        if(Math.abs(delta)<.45)continue;
        let agreeing=0;
        for(let k=start+1;k<=j;k++)if((points[k].gap-points[k-1].gap)*Math.sign(delta)>0)agreeing++;
        if(agreeing/(j-start)<.67)continue;
        const type=points[start].type,value=type+(delta<0?'Near':'Far');
        events.push({type:'separation',value,start:points[start].time,end:points[j].time,count:j-start+1,score:0});
        start=j;used=true;break;
      }
      if(!used)start=Math.max(start+1,end+1);
    }
  }
  return events;
}
function bodyTurns(rows,id){
  const out=[];let chain=[];
  function flush(){
    if(chain.length>=3){
      for(let start=0;start+2<chain.length;start++){
        let total=0;
        for(let end=start+1;end<chain.length&&chain[end].time-chain[start].time<=4;end++){
          total+=chain[end].delta;
          if(end-start>=2&&Math.abs(total)>=Math.PI/6){
            const direction=Math.sign(total);
            const agreeing=chain.slice(start+1,end+1).filter(p=>p.delta*direction>=-.04).length;
            if(agreeing===end-start){
              out.push({type:'turn',value:'body',start:chain[start].time,end:chain[end].time,count:end-start+1,score:0});
              start=end-1;break;
            }
          }
        }
      }
    }
    chain=[];
  }
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id),p=d?.points;
    if(!isDogEvidence(d)||row.quality?.lowLight||row.quality?.lowDetail||
      !p||![p[3],p[4]].every(q=>visible(q)&&q.score>=.5)){flush();continue;}
    const neck=p[3],tail=p[4],size=distance(neck,tail),old=chain.at(-1),shift=row.sceneMotion;
    if(size<12){flush();continue;}
    let delta=0;
    if(old){
      if(!shift||Math.abs(shift.from-old.time)>.05||row.time-old.time>2.5||
        size/old.size<.72||size/old.size>1.38){flush();}
      else{
        const n=mapScenePoint(old.neck,shift),t=mapScenePoint(old.tail,shift);
        const a=Math.atan2(n.y-t.y,n.x-t.x),b=Math.atan2(neck.y-tail.y,neck.x-tail.x);
        delta=Math.atan2(Math.sin(b-a),Math.cos(b-a));
        if(Math.abs(delta)>Math.PI/2){flush();delta=0;}
      }
    }
    chain.push({time:row.time,neck,tail,size,delta});
  }
  flush();return out;
}
// Each event keeps the sampled times which support the wording. Identity and
// emotion are never inferred from an isolated image.
export function narrate(rows,{targetId=null,name='',kind='video',marks=[]}={}){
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
    const d=(row.dogs||[]).find(x=>x.trackId===targetId),b=body(d,row),partial=partialHead(d,row),head=b||partial;
    const g=geometry(d,b,row),current=new Set();
    if(d)visibleCount++;
    function put(type,value,score=0){if(value){add(type,value,row.time,score);current.add(type);}}
    if(b)put('posture',b.posture);
    const attention=b?.attention||partial?.attention;
    put('attention',attention);
    if(head&&!attention){
      put('head',head.head);put('side',head.side);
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
  if(kind!=='photo')runs.push(...relationChanges(sorted,targetId),...bodyTurns(sorted,targetId));
  let events=runs.filter(r=>r.count>=2||(kind==='photo'&&r.type!=='sound')||(r.type==='sound'&&r.score>=.65));
  // Prefer evidence with a clear meaning. Avoid repeating a head direction
  // immediately beside an orientation or a movement in the same interval.
  events=events.filter(r=>!(['head','side'].includes(r.type)&&events.some(q=>q.type==='attention'&&q.start<=r.end+1.5&&q.end>=r.start-1.5)));
  if(kind!=='photo'){
    const directions=events.filter(e=>e.type==='side');
    events=events.filter(e=>e.type!=='side'||e.count>=2||
      directions.some(p=>p.value!==e.value&&p.end<e.start&&e.start-p.end<=4));
    // Head direction is a fallback when a stronger observation overlaps it.
    events=events.filter(e=>e.type!=='side'||!events.some(q=>
      !['side','head','sound'].includes(q.type)&&q.start<=e.end+1&&q.end>=e.start-1));
  }
  events.sort((a,b)=>a.start-b.start||priorities[b.type]-priorities[a.type]);
  const recent=new Map();
  events=events.filter(e=>{
    const last=recent.get(e.type);
    if(last&&last.value===e.value&&e.start-last.end<8)return false;
    recent.set(e.type,e);return true;
  });
  if(kind!=='photo'){
    const anchors=events.filter(e=>e.type==='side');
    for(const anchor of anchors){
      const prior=runs.filter(e=>e.type==='side'&&e.value!==anchor.value&&e.end<anchor.start&&
        anchor.start-e.end<=2.5).at(-1);
      if(prior&&prior.count===1&&!events.some(e=>e.type==='side'&&e.start===prior.start))
        events.push({...prior,single:true});
    }
    events.sort((a,b)=>a.start-b.start||priorities[b.type]-priorities[a.type]);
  }
  if(kind!=='photo'&&!events.some(e=>e.type!=='sound')){
    // Isolated observations can still be useful when the dog is visible only
    // briefly. Label each as a single sample and avoid inferring a pattern.
    const singles=runs.filter(e=>['head','side','posture'].includes(e.type))
      .sort((a,b)=>a.start-b.start||priorities[b.type]-priorities[a.type]);
    const picked=[];
    for(const e of singles){
      if(picked.some(p=>Math.abs(p.start-e.start)<2.5))continue;
      picked.push({...e,single:true});if(picked.length===3)break;
    }
    events.push(...picked);events.sort((a,b)=>a.start-b.start||priorities[b.type]-priorities[a.type]);
  }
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
    if(e.type==='side'&&prior&&prior.count>=2&&prior.value!==e.value&&!e.single)
      text='parece girar la cabeza hacia el otro lado';
    const who=e.type==='sound'?'':(i===0?subjectStart:(isNamed?subject:'El perro'))+' ';
    const sentence=capitalize(who+text)+'.';
    return {...e,phrase:text,text:e.single?'En la muestra de '+storyTime(e.start)+', '+afterComma(sentence):sentence,evidenceTime:e.start};
  });
  const groups=[];
  for(const e of phrases){
    let g=groups.at(-1);
    if(!g||e.start-g.start>1.8||g.items.some(q=>q.type===e.type&&q.value!==e.value)){
      g={start:e.start,end:e.end,items:[]};groups.push(g);
    }
    g.end=Math.max(g.end,e.end);g.items.push(e);
  }
  const scenes=groups.map(g=>{
    const visual=g.items.filter(e=>e.type!=='sound').sort((a,b)=>priorities[b.type]-priorities[a.type]);
    const primary=visual[0],secondary=visual.find(e=>e.type!==primary?.type&&
      !(primary?.type==='approach'&&e.type==='move')&&
      !(primary?.type==='attention'&&['head','side'].includes(e.type))&&
      !(primary?.type==='separation'&&['move','approach'].includes(e.type)));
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
      if(primary.single)line='En la muestra de '+storyTime(primary.start)+', '+afterComma(line);
    }
    const sound=g.items.find(e=>e.type==='sound');
    if(sound)line+=(line?' ':'')+capitalize(sound.phrase)+'.'+(line?' No se puede atribuir ese sonido al perro con certeza.':'');
    return {start:g.start,end:g.end,evidenceTime:g.start,text:line,single:!!primary?.single,types:g.items.map(e=>e.type)};
  }).filter(g=>g.text);
  const repeated=all.filter(e=>!e.single);
  const related=(a,b)=>a.start<=b.end+2.5&&b.start<=a.end+2.5;
  const dogAttention=repeated.find(e=>e.type==='attention'&&e.value==='dog');
  const bark=all.find(e=>e.type==='sound'&&['ladrido','ladrido breve'].includes(e.value)&&dogAttention&&related(e,dogAttention));
  const person=all.find(e=>e.type==='attention'&&e.value==='person');
  const approach=all.find(e=>e.type==='approach'&&e.value==='person'&&person&&related(e,person));
  const raised=all.find(e=>e.type==='posture'&&e.value==='frontHigh'&&person&&related(e,person));
  const lowered=all.find(e=>e.type==='head'&&e.value==='down');
  const exploring=lowered&&all.some(e=>e.type==='move'&&e.value!=='stay'&&related(e,lowered));
  const movement=all.filter(e=>e.type==='move'),pauses=movement.filter(e=>e.value==='stay');
  const travel=movement.filter(e=>e.value!=='stay');
  const transition=movement.flatMap(a=>movement.filter(b=>b.start>a.end&&b.start-a.end<=3.2&&
    (a.value==='stay')!==(b.value==='stay')).map(b=>({a,b})))[0];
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
  }else if(all.some(e=>e.type==='separation')){
    const e=all.find(e=>e.type==='separation'),near=e.value.endsWith('Near');
    interpretation='Entre '+storyTime(e.start)+' y '+storyTime(e.end)+' '+(near?'disminuye':'aumenta')+
      ' la separación aparente con '+(e.value.startsWith('dog')?'otro perro':'una persona')+
      '. La perspectiva influye y no se puede atribuir el cambio a uno de los dos.';
    advice='Revisa quién se mueve, qué ocurre antes y si el perro vuelve a su actividad habitual.';
  }else if(all.some(e=>e.type==='turn')){
    const e=all.find(e=>e.type==='turn');
    interpretation='Entre '+storyTime(e.start)+' y '+storyTime(e.end)+' cambia la orientación estimada del tronco. Puede estar cambiando de dirección o de postura; revisa el vídeo para distinguirlo.';
    advice='Observa qué hay hacia ese lado y si después sigue avanzando, se detiene o vuelve al guía.';
  }else if(transition){
    const {a,b}=transition,stopping=b.value==='stay';
    interpretation='Entre '+storyTime(a.start)+' y '+storyTime(b.end)+' se aprecia un cambio de '+
      (stopping?'desplazamiento a poca variación de posición':'poca variación de posición a desplazamiento')+
      '. Es compatible con '+(stopping?'una pausa':'retomar el movimiento')+', aunque la causa no queda clara.';
    advice='Revisa qué ocurría alrededor en ese momento y si el cambio se repite en otros paseos.';
  }else if(pauses.length){
    const p=pauses[0];
    interpretation='Entre '+storyTime(p.start)+' y '+storyTime(p.end)+' se mantiene en una zona parecida tras compensar el movimiento estimado de la cámara. Puede estar haciendo una pausa o moviéndose en el sitio.';
    advice='Para distinguir descanso, espera o atención al entorno, revisa su postura y lo que hace al salir de ese tramo.';
  }else if(travel.length){
    const p=travel[0];
    interpretation='Entre '+storyTime(p.start)+' y '+storyTime(p.end)+' se estima desplazamiento respecto al fondo. Esto describe el movimiento visible; la motivación requiere más contexto.';
    advice='Revisa hacia dónde continúa, dónde se detiene y si cambia su atención al aparecer algo en el entorno.';
  }else if(repeated.some(e=>e.type==='head'||e.type==='side')){
    const e=repeated.find(e=>e.type==='head'||e.type==='side');
    interpretation='Entre '+storyTime(e.start)+' y '+storyTime(e.end)+' se repite una orientación estimada de la cabeza. Podría estar pendiente de algo en esa dirección. La imagen no identifica por sí sola el estímulo ni su emoción.';
    advice='Revisa qué había hacia ese lado y si después se acerca, se aleja o retoma lo que hacía.';
  }
  let overview='';
  if(scenes.length){
    const visual=scenes.filter(e=>e.types.some(t=>t!=='sound'));
    const chosen=visual.length>3?[visual[0],visual[Math.floor(visual.length/2)],visual.at(-1)]:
      visual.length?visual:scenes.slice(0,1);
    overview=chosen.map((e,i)=>{
      const lower=isNamed?e.text:e.text.charAt(0).toLowerCase()+e.text.slice(1);
      if(i===0)return e.start>4&&!e.single?'En el primer tramo donde se distingue con claridad, '+afterComma(lower):e.text;
      return (i===1?'Después, ':'Más adelante, ')+lower;
    }).join(' ');
    overview=capitalize(overview);
  }else if(visibleCount){
    overview='Se ha localizado al perro en algunas imágenes, pero no hay señales repetidas suficientes para contar con fiabilidad qué hace. Revisa un tramo más claro o selecciona al perro en un fotograma.';
  }else{
    overview='No se ha podido seguir al perro con suficiente claridad. Prueba un tramo donde se vea su cuerpo o márcalo en un fotograma para volver a analizar.';
  }
  if(kind==='photo'){interpretation='';advice='';}
  const episodes=kind==='video'?sequenceReading(sorted,targetId,marks).episodes:[];
  return {overview,events:phrases,scenes,episodes,interpretation,advice,subject,
    coverage:{visible:visibleCount,total:sorted.length}};
}
