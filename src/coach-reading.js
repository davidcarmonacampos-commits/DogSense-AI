import {sequenceReading} from './behavior-sequences.js?v=0.33';
import {SCENE_LABELS} from './scene-evidence.js?v=0.33';

const timeOf=e=>Number.isFinite(e.peak)?e.peak:(e.start+e.end)/2;
const priority={jump:5,vertical:4,orient:3,pace:3,leading:2,cameraLead:1};

// Select short, overlapping views of the same event, with a baseline when no
// movement event can be established. Times are seconds in the original video.
export function coachWindows(rows,targetId,marks=[],range=null){
  if(!rows?.length)return [];
  const sorted=rows.filter(r=>Number.isFinite(r.time)).sort((a,b)=>a.time-b.time);
  if(!sorted.length)return [];
  const start=Math.max(0,range?.start??Math.max(0,sorted[0].time-.5));
  const end=range?.end??sorted.at(-1).time+.5;
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return [];
  const events=targetId==null?[]:sequenceReading(sorted,targetId,marks).events;
  const candidates=[
    ...marks.filter(m=>Number.isFinite(m.time)&&m.time>=start&&m.time<=end)
      .map(m=>({time:m.time,score:7})),
    ...events.map(e=>({time:timeOf(e),score:priority[e.type]||0}))
  ].filter(x=>Number.isFinite(x.time)).sort((a,b)=>b.score-a.score||a.time-b.time);
  const centers=[];
  for(const x of candidates)if(centers.every(t=>Math.abs(t-x.time)>=3)){
    centers.push(x.time);if(centers.length===3)break;
  }
  for(const f of [.15,.5,.85]){
    if(centers.length>=3)break;
    const t=start+(end-start)*f;
    if(centers.every(c=>Math.abs(c-t)>=2))centers.push(t);
  }
  if(!centers.length)centers.push((start+end)/2);
  return centers.sort((a,b)=>a-b).map((center,i)=>{
    const times=[-1.1,-.35,.35,1.1].map(d=>Math.max(start,Math.min(end-.01,center+d)))
      .filter((t,j,a)=>a.findIndex(v=>Math.abs(v-t)<.04)===j);
    return {id:'w'+(i+1),center,times};
  }).filter(w=>w.times.length>=2);
}

export function localCoach(rows,id,marks=[]){
  if(id==null||!rows?.length)return [];
  const {events,episodes}=sequenceReading(rows,id,marks);
  const cards=[];
  const related=(a,b)=>episodes.find(e=>e.start<=b+1&&e.end>=a-1);
  const ranked=events.slice().sort((a,b)=>(priority[b.type]||0)-(priority[a.type]||0)||a.start-b.start);
  for(const e of ranked){
    if(cards.some(c=>e.start<=c.end+1.5&&e.end>=c.start-1.5))continue;
    const scene=related(e.start,e.end);
    const marked=marks.filter(m=>Number.isFinite(m.time)&&m.time>=e.start-1.6&&m.time<=e.end+1.6);
    let observation,interpretation,advice;
    if(e.type==='jump'||e.type==='vertical'){
      observation=e.type==='jump'?'El cuerpo sube y las patas delanteras se elevan antes de bajar, un movimiento compatible con un salto.':
        'El tronco parece subir y bajar con rapidez. La perspectiva puede producir un efecto parecido.';
      interpretation='Podría ser una respuesta a lo que ocurre alrededor, un sobresalto o un movimiento de juego. Hace falta ver la dirección y lo que sucede después.';
      advice='Da espacio y observa si recupera su paso habitual. Evita acercarlo al estímulo para comprobarlo.';
    }else if(e.type==='leading'||e.type==='cameraLead'){
      observation=e.type==='leading'?'La trayectoria parece avanzar por delante de una persona que camina en la misma dirección.':
        'La cámara parece acompañar al perro mientras avanza delante.';
      interpretation='Ir por delante no permite saber si está tirando ni cómo se siente. Importa si la correa queda floja o se tensa y cómo cambia su paso.';
      advice='Observa la correa de lado. Premia los momentos en que vuelve hacia ti y la correa queda floja.';
    }else if(e.type==='orient'){
      observation='La cabeza cambia de orientación de forma marcada entre muestras próximas.';
      interpretation='Puede estar dirigiendo su atención a algo del entorno. La dirección exacta de la mirada y su emoción siguen abiertas.';
      advice='Comprueba qué había en esa dirección y si después vuelve a su actividad.';
    }else{
      observation=e.text;
      interpretation='Un cambio de ritmo puede acompañar a la atención, la exploración o un sobresalto. La causa necesita contexto.';
      advice='Compara el paso anterior y posterior. Si aumenta la tensión, ofrece distancia y deja que se calme.';
    }
    const leash=marked.find(m=>m.leashState);
    if(leash){
      observation+=' Según tu anotación, la correa estaba '+(leash.leashState==='taut'?'tirante':'floja')+'.';
      if(leash.leashState==='taut')interpretation+=' La correa tirante indica tensión en ese momento. La imagen por sí sola no indica quién la generó.';
    }
    const stimulus=marked.find(m=>SCENE_LABELS[m.kind]);
    if(stimulus){
      observation+=' Según tu marca, aparece «'+SCENE_LABELS[stimulus.kind]+'» cerca de ese momento.';
      interpretation+=' La cercanía temporal por sí sola no confirma que fuera la causa.';
    }else if(scene?.reported)observation+=' Según tu marca, había un estímulo cerca de ese momento.';
    cards.push({start:e.start,end:e.end,observation,interpretation,advice,source:'local'});
    if(cards.length===4)break;
  }
  const times=rows.map(r=>r.time).filter(Number.isFinite);
  const first=Math.min(...times),last=Math.max(...times);
  for(const m of marks){
    if(cards.length>=4)break;
    if(!Number.isFinite(m.time)||m.time<first-.85||m.time>last+.85||
      (!SCENE_LABELS[m.kind]&&!m.leashState)||cards.some(c=>m.time>=c.start-1.6&&m.time<=c.end+1.6))continue;
    let observation=SCENE_LABELS[m.kind]?'Según tu marca, aparece «'+SCENE_LABELS[m.kind]+'».':'';
    if(m.leashState)observation+=(observation?' ':'')+'Según tu anotación, la correa estaba '+(m.leashState==='taut'?'tirante':'floja')+'.';
    cards.push({start:m.time,end:m.time,observation,source:'owner',
      interpretation:'Las muestras disponibles no permiten establecer una respuesta corporal clara en ese instante.',
      advice:'Revisa unos segundos antes y después. Fíjate en la dirección del cuerpo, la correa y la vuelta a su paso habitual.'});
  }
  return cards.sort((a,b)=>a.start-b.start);
}
