import {sequenceReading} from './behavior-sequences.js?v=0.34';
import {SCENE_LABELS} from './scene-evidence.js?v=0.34';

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

const stamp=t=>Math.max(0,Number(t)||0);
const labelEvent=e=>{
  if(e.type==='jump')return 'Se estima que el cuerpo se eleva y baja, compatible con un salto.';
  if(e.type==='vertical')return 'El tronco sube y baja con rapidez, aunque no hay detalle suficiente para confirmar un salto.';
  if(e.type==='leading')return 'La trayectoria avanza por delante de una persona que camina en la misma dirección.';
  if(e.type==='cameraLead')return 'La cámara acompaña el avance y el perro queda delante de ella.';
  if(e.type==='orient')return 'La cabeza cambia de orientación entre muestras próximas.';
  return e.text||'El ritmo de desplazamiento parece cambiar.';
};
const unique=items=>[...new Set(items.filter(Boolean))];

// Turn separate detector signals into a short, time-ordered account. User marks
// remain explicitly attributed to the owner, and temporal proximity is never
// treated as proof of cause.
export function professionalReading(rows,id,marks=[],report={},expertScenes=null){
  if(id==null)return null;
  const valid=(rows||[]).filter(r=>Number.isFinite(r.time)).slice().sort((a,b)=>a.time-b.time);
  if(!valid.length)return null;
  const {events=[]}=sequenceReading(valid,id,marks);
  const eventList=events.slice().sort((a,b)=>a.start-b.start);
  const ownerMarks=(marks||[]).filter(m=>Number.isFinite(m.time)&&
    m.time>=(report.range?.start??valid[0].time)-.85&&m.time<=(report.range?.end??valid.at(-1).time)+.85);
  const detected=valid.flatMap(r=>(r.sceneObjects||[]).map(o=>({time:r.time,kind:o.kind,score:o.score})))
    .filter(o=>SCENE_LABELS[o.kind]);
  const timeline=[];
  for(const e of eventList){
    if(timeline.some(x=>Math.abs(x.start-e.start)<.9&&Math.abs(x.end-e.end)<1.2))continue;
    timeline.push({start:stamp(e.start),end:stamp(e.end),text:labelEvent(e),type:e.type});
    if(timeline.length>=5)break;
  }
  const stimulusLines=ownerMarks.map(m=>{
    const kind=SCENE_LABELS[m.kind],name=kind||String(m.label||'estímulo anotado por ti').slice(0,100);
    const nearby=eventList.filter(e=>Math.abs((e.start+e.end)/2-m.time)<=1.8)
      .sort((a,b)=>(priority[b.type]||0)-(priority[a.type]||0));
    const leash=m.leashState==='taut'?'Anotaste la correa tirante.':m.leashState==='loose'?'Anotaste la correa floja.':'';
    const responseCue=nearby.length?({
      jump:'un movimiento compatible con un salto',vertical:'una subida y bajada rápida del tronco',
      leading:'avance por delante de la persona',cameraLead:'avance delante de la cámara',
      orient:'un cambio de orientación de la cabeza',pace:'un cambio de ritmo'
    }[nearby[0].type]||'un cambio de conducta'):null;
    const response=nearby.length?' Cerca de esa marca, las imágenes sugieren '+responseCue+'.':
      ' En las muestras cercanas no se distingue un cambio repetido y claro.';
    return {time:stamp(m.time),text:'Según tu anotación, aparece '+name+'.'+response+(leash?' '+leash:''),
      response:nearby[0]?.type||null,leashState:m.leashState||null};
  });
  const sceneLines=detected.filter(o=>!ownerMarks.some(m=>Math.abs(m.time-o.time)<=1.5))
    .slice(0,3).map(o=>({time:o.time,text:'El detector propone '+SCENE_LABELS[o.kind]+' cerca de '+o.time.toFixed(1)+' s. Comprueba el fotograma porque puede confundir objetos.'}));
  let summary;
  if(expertScenes?.length){
    const ordered=expertScenes.slice().sort((a,b)=>a.start-b.start);
    const obs=unique(ordered.map(s=>s.observation));
    summary=obs.length===1?obs[0]:obs.length>1?obs[0].replace(/[. ]+$/,'')+'. Después, '+obs.slice(1).join(' Después, '):'No se pudo construir una lectura de esas secuencias.';
    const scenes=ordered.slice(0,4).map(s=>({start:stamp(s.start),end:stamp(s.end),
      text:s.observation,type:'expert',interpretation:s.interpretation,alternatives:s.alternatives||[],
      advice:s.advice,uncertainty:s.uncertainty,evidenceTime:s.evidenceTime}));
    const meanings=unique(expertScenes.map(s=>s.interpretation));
    const recommendations=unique(expertScenes.map(s=>s.advice));
    return {source:'ia',summary,timeline:scenes,stimulusLines,sceneLines,
      meaning:meanings.join(' '),advice:recommendations.join(' '),
      limits:coverage(report,valid.length)};
  }
  if(timeline.length){
    const lead=timeline.find(e=>e.type==='leading'||e.type==='cameraLead');
    summary=lead
      ?lead.text
      :timeline.length?timeline.slice(0,2).map(e=>e.text).join(' Después, '):
      'Durante el tramo no hay una secuencia corporal suficientemente clara para explicar cómo respondió al entorno.';
  }else{
    summary='En este tramo no hay una secuencia corporal suficientemente clara para explicar cómo respondió al entorno.';
  }
  const around=ownerMarks.map(m=>eventList.filter(e=>Math.abs((e.start+e.end)/2-m.time)<=1.8).map(e=>e.type)).flat();
  const active=around.some(x=>['jump','vertical'].includes(x))&&around.some(x=>['orient','pace'].includes(x));
  let meaning;
  if(active)meaning='La orientación y el cambio corporal aparecen cerca en el tiempo. Esto puede ser compatible con una respuesta al estímulo o más activación, pero no demuestra que el estímulo lo causara ni distingue interés, sobresalto o malestar.';
  else if(around.includes('jump'))meaning='El salto estimado puede coincidir con una respuesta, un sobresalto o juego. Un episodio aislado no basta para etiquetar reactividad.';
  else if(around.includes('orient'))meaning='El cambio de orientación puede indicar que presta atención a algo. La imagen no permite saber qué emoción siente.';
  else if(around.includes('leading')||around.includes('cameraLead'))meaning='Ir por delante no demuestra nerviosismo ni que el perro esté tirando. La tensión de correa solo se puede valorar si se ve y también depende del manejo de la persona.';
  else if(ownerMarks.length)meaning='La marca confirma el estímulo que anotaste, pero las muestras cercanas no muestran una respuesta corporal clara. Eso no demuestra que no reaccionara.';
  else meaning='La detección disponible no permite concluir si estaba nervioso, tranquilo o reactivo. Haría falta más contexto y una secuencia visual más clara.';
  const suggestions=[];
  if(ownerMarks.some(m=>m.leashState==='taut')||around.some(x=>['jump','vertical','pace'].includes(x)))
    suggestions.push('Cuando aparezca el estímulo, gana distancia antes de que aumente la tensión. Refuerza que te mire, vuelva contigo o camine con la correa floja.');
  else if(around.includes('leading')||around.includes('cameraLead'))
    suggestions.push('Observa la correa desde un lateral. Premia los momentos en que vuelve hacia ti y la correa queda floja.');
  else suggestions.push('En el próximo paseo, graba unos segundos antes y después desde una distancia segura. No acerques al perro al estímulo para provocar una respuesta.');
  suggestions.push('Si Mica deja de aceptar comida, intenta escapar o la situación se intensifica, aléjate con calma y termina la observación.');
  return {source:'local',summary,timeline,stimulusLines,sceneLines,meaning,advice:unique(suggestions).join(' '),
    limits:coverage(report,valid.length)};
}
function coverage(report,rowCount){
  const total=Number(report.frames)||rowCount,visible=Number(report.targetCount);
  const parts=[];
  if(Number.isFinite(visible)&&total>0)parts.push('Trayectoria detectada en '+visible+' de '+total+' muestras.');
  if(Number(report.sampling?.step)>1.5)parts.push('El vídeo se muestreó con intervalos amplios y puede omitir cambios breves.');
  parts.push('La detección es experimental. La orientación y el movimiento no establecen por sí solos emociones ni diagnósticos.');
  return parts.join(' ');
}
