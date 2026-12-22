import {reviewedRows} from './behavior-criteria.js?v=0.32';
import {EXTRA_SCENARIOS,extraOptions,routineMeta} from './routine-catalog.js?v=0.32';
// Suggested collection targets are practical prompts, never diagnostic thresholds.
const BASE_SCENARIOS=[
  {id:'rest',title:'Descanso en casa',context:'Descanso',priority:1,days:2,duration:'30–60 segundos',
    prompt:'Graba un momento tranquilo en el que descanse por iniciativa propia.',
    question:'¿Qué estaba pasando antes y pudo descansar después?',
    care:'Deja que descanse. Evita despertarlo o acercar la cámara a su cara.'},
  {id:'walk',title:'Paseos habituales',context:'Paseo',priority:1,days:3,duration:'1–2 minutos',
    prompt:'Graba un tramo de un paseo normal en días u horarios distintos. Si puedes, incluye su cuerpo y parte del entorno.',
    question:'¿Iba con correa? ¿Qué había alrededor y cómo siguió el paseo?',
    care:'Prioriza sujetar la correa y mirar el entorno. Otra persona puede grabar si es seguro.'},
  {id:'social',title:'Interacción en casa',context:'En casa',priority:1,days:2,duration:'30–60 segundos',
    prompt:'Graba una interacción espontánea con alguien de la familia, como un saludo tranquilo.',
    question:'¿Quién estaba presente y cómo terminó la interacción?',
    care:'Pide permiso a las personas y respeta si el perro se aparta.'},
  {id:'play',title:'Juego voluntario',context:'Juego',priority:2,days:2,duration:'30–60 segundos',
    prompt:'Si le apetece jugar, graba un juego habitual con un objeto o con su persona de confianza.',
    question:'¿Quién inició el juego y pudo hacer pausas?',
    care:'Detén el juego si el perro se aparta o muestra incomodidad.'},
  {id:'recovery',title:'Vuelta a la calma',context:'En casa',priority:2,days:2,duration:'1–3 minutos',
    prompt:'Después de una actividad normal, graba cómo se instala o vuelve a su rutina.',
    question:'¿Qué actividad terminó y qué hizo a continuación?',
    care:'No alargues ni intensifiques la actividad para obtener una reacción.'},
  {id:'alone',title:'Cuando se queda solo',context:'En casa',priority:2,days:2,duration:'2–5 minutos de una grabación existente',
    prompt:'Si suele quedarse solo sin angustia, elige un fragmento de una cámara doméstica de una ausencia habitual.',
    question:'¿Cuánto tiempo llevaba solo y qué ocurrió antes y después del fragmento?',
    care:'No provoques una ausencia ni la alargues para grabar. Si observas angustia, reduce la exposición y pide orientación profesional.'},
  {id:'encounter',title:'Encuentros durante el paseo',context:'Paseo',priority:2,days:2,duration:'30–90 segundos',
    prompt:'Si ocurre de forma natural, guarda un tramo donde se vea qué pasa antes y después de ver a otro perro o persona.',
    question:'¿A qué distancia estaban y qué hizo cuando se alejaron?',
    care:'Mantén una distancia cómoda. No busques encuentros ni provoques ladridos o tirones.'},
  {id:'sound',title:'Sonidos cotidianos',context:'En casa',priority:2,days:2,duration:'30–60 segundos',
    prompt:'Si coincide con un sonido habitual, como el timbre, guarda un fragmento que incluya lo que pasó después.',
    question:'¿Qué sonido hubo y cuánto tardó en volver a su actividad?',
    care:'No repitas sonidos que le asusten para conseguir una muestra.'},
  {id:'meal',title:'Rutina de comida',context:'En casa',priority:3,days:2,duration:'30–60 segundos',
    prompt:'Desde cierta distancia, graba una parte de su rutina habitual de comida si resulta seguro.',
    question:'¿Qué había alrededor y qué hizo al terminar?',
    care:'No toques el cuenco ni le quites comida para probar su reacción.'},
  {id:'training',title:'Señales ya conocidas',context:'En casa',priority:3,days:2,duration:'30–60 segundos',
    prompt:'Si ya practica una señal conocida y participa de buena gana, guarda un fragmento de su rutina habitual.',
    question:'¿Qué señal conocía, qué ayuda recibió y qué había alrededor?',
    care:'Usa refuerzo positivo y deja que se retire. Evita repetir la señal para completar una cifra.'},
  {id:'handling',title:'Cuidados cotidianos',context:'En casa',priority:3,days:2,duration:'20–60 segundos',
    prompt:'Si acepta un cuidado habitual, como un cepillado suave, graba desde cierta distancia.',
    question:'¿Qué cuidado era y pudo apartarse o hacer una pausa?',
    care:'Detén el contacto si se aparta o muestra incomodidad. No pruebes su reacción tocando una zona dolorosa.'}
];
export const SCENARIOS=[...BASE_SCENARIOS,...EXTRA_SCENARIOS];
const COMMON=[['calm','Parecía tranquilo'],['unclear','No estoy seguro']];
const SIGNS={
  rest:[['settle','Se tumbó o descansó'],['move','Se levantó o cambió de sitio'],['distress','Parecía incómodo']],
  walk:[['sniff','Olfateó el suelo'],['pull','Tiró de la correa'],['bark','Ladró'],['avoid','Se alejó o evitó algo'],['approach','Se acercó'],['risk','Hubo riesgo de mordida']],
  social:[['approach','Buscó contacto'],['avoid','Se apartó'],['bark','Ladró'],['risk','Hubo riesgo de mordida']],
  play:[['play','Inició o mantuvo el juego'],['pause','Hizo pausas'],['avoid','Se apartó'],['risk','Hubo riesgo de mordida']],
  recovery:[['settle','Volvió a descansar'],['move','Siguió moviéndose'],['distress','Parecía incómodo']],
  alone:[['settle','Descansó'],['door','Permaneció cerca de la puerta'],['vocal','Ladró o gimió'],['distress','Mostró señales de angustia']],
  encounter:[['orient','Se orientó hacia el estímulo'],['bark','Ladró'],['pull','Tiró de la correa'],['avoid','Se alejó'],['approach','Se acercó'],['risk','Hubo riesgo de mordida']],
  sound:[['orient','Se orientó hacia el sonido'],['bark','Ladró'],['avoid','Se alejó'],['settle','Volvió a su actividad'],['distress','Parecía incómodo']],
  meal:[['eat','Comió con normalidad'],['pause','Se detuvo'],['avoid','Se apartó'],['risk','Hubo riesgo de mordida']],
  training:[['respond','Respondió a la señal conocida'],['delayed','Respondió tras una pausa'],['distract','Se orientó a otra cosa'],['avoid','Se apartó']],
  handling:[['avoid','Se apartó del contacto'],['distress','Parecía incómodo'],['risk','Hubo riesgo de mordida']]
};
export const scenarioById=id=>SCENARIOS.find(s=>s.id===id)||null;
export function ownerOptions(id){return [...(SIGNS[id]||extraOptions(scenarioById(id))),...COMMON];}
export function ownerLabel(id,key){return ownerOptions(id).find(([v])=>v===key)?.[1]||'';}
export function localDay(date=new Date()){
  const d=date instanceof Date?date:new Date(date);
  if(!Number.isFinite(d.getTime()))return '';
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
export function validDay(day){
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const [y,m,d]=day.split('-').map(Number),date=new Date(y,m-1,d);
  return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d&&day<=localDay();
}
export function videoEvidence(clip){
  if(!clip?.report)return 'pending';
  const r=clip.report;
  if(r.kind!=='video'||r.targetId==null||!Array.isArray(clip.rows))return 'review';
  if((r.tracks?.length||0)>1&&r.requestedTarget==null)return 'review';
  const times=new Set();
  for(const row of reviewedRows(clip.rows,clip.annotations||[],r.targetId)){
    if(!Number.isFinite(row.time)||row.quality?.lowLight||row.quality?.lowDetail)continue;
    const d=(row.dogs||[]).find(x=>x.trackId===r.targetId),p=d?.points;
    if(p?.length===17&&[2,3,4].every(i=>p[i]&&Number.isFinite(p[i].x)&&Number.isFinite(p[i].y)&&p[i].score>=.4)&&
      Math.hypot(p[3].x-p[4].x,p[3].y-p[4].y)>=8)times.add(row.time);
  }
  return times.size>=2?'reviewable':'review';
}
export function planFor(profile,clips){
  const relevant=clips.filter(c=>!c.source&&c.observation?.profileId===profile.id&&scenarioById(c.observation.scenarioId))
    .sort((a,b)=>(a.date||0)-(b.date||0));
  const best=new Map(),rank={reviewable:3,pending:2,review:1};
  const entries=relevant.map(clip=>{
    const o=clip.observation;
    return {clip,scenarioId:o.scenarioId,day:validDay(o.observedOn)?o.observedOn:'',state:videoEvidence(clip)};
  });
  for(const entry of entries){
    const hash=entry.clip.observation.fingerprint;if(!hash)continue;
    const prev=best.get(hash),score=(rank[entry.state]||0)+(entry.day?0.1:0);
    if(!prev||score>prev.score)best.set(hash,{entry,score});
  }
  for(const entry of entries){
    const hash=entry.clip.observation.fingerprint;
    if(hash&&best.get(hash)?.entry!==entry)entry.state='duplicate';
  }
  const risk=entries.some(e=>(e.clip.observation.ownerSigns||[]).includes('risk'));
  const aloneDistress=entries.some(e=>routineMeta(scenarioById(e.scenarioId)).flags.includes('alone')&&
    (e.clip.observation.ownerSigns||[]).includes('distress'));
  const walkReaction=entries.some(e=>['walk','encounter'].includes(e.scenarioId)&&
    (e.clip.observation.ownerSigns||[]).some(v=>['bark','pull','avoid'].includes(v)));
  return SCENARIOS.map(s=>{
    const items=entries.filter(e=>e.scenarioId===s.id);
    const days=[...new Set(items.filter(e=>e.state==='reviewable'&&e.day).map(e=>e.day))].sort();
    const meta=routineMeta(s);
    const skipped=(profile.skippedContexts||[]).includes(s.id)||(meta.flags.includes('alone')&&profile.alone==='no');
    const paused=meta.flags.includes('alone')&&aloneDistress?'Se ha anotado angustia al quedarse solo. Evita nuevas ausencias para grabar y consulta con un profesional.':
      risk&&(['encounter','social','play','meal','handling','training'].includes(s.id)||
        meta.flags.some(f=>['social','play','trigger'].includes(f))||meta.dimensions.includes('handling')||meta.dimensions.includes('training'))?
        'Se ha anotado riesgo de mordida. Evita preparar estas situaciones y consulta con un profesional.':
      meta.dimensions.includes('handling')&&entries.some(e=>routineMeta(scenarioById(e.scenarioId)).dimensions.includes('handling')&&
        (e.clip.observation.ownerSigns||[]).includes('distress'))?
        'Has anotado incomodidad durante los cuidados. Evita repetir el contacto y consulta al veterinario si puede haber dolor.':'';
    return {...s,suggestedDays:s.days,priority:s.id==='encounter'&&walkReaction?1.5:s.priority,items,days,skipped,paused,
      pending:items.filter(e=>e.state==='pending'||e.state==='review'||(e.state==='reviewable'&&!e.day)).length,
      duplicates:items.filter(e=>e.state==='duplicate').length,remaining:Math.max(0,s.days-days.length)};
  });
}
export function nextStep(plan){
  const pending=plan.filter(p=>!p.skipped&&!p.paused&&p.pending>0).sort((a,b)=>a.priority-b.priority)[0];
  const collect=plan.filter(p=>!p.skipped&&!p.paused&&p.remaining>0&&!p.pending).sort((a,b)=>a.priority-b.priority||a.days.length-b.days.length)[0];
  if(pending&&(!collect||pending.priority<=collect.priority))return {scenario:pending,action:'review'};
  return collect?{scenario:collect,action:'collect'}:null;
}
const descriptions={
  'posture:sit':'una postura compatible con estar sentado',
  'posture:stand':'una postura compatible con estar de pie',
  'posture:low':'el cuerpo cerca del suelo',
  'posture:frontHigh':'las patas delanteras elevadas',
  'attention:person':'la cabeza orientada hacia una persona',
  'attention:dog':'la cabeza orientada hacia otro perro',
  'head:up':'el hocico elevado','head:down':'el hocico bajo',
  'move:move':'desplazamiento por la escena','move:stay':'permanencia aproximada en la misma zona',
  'approach:person':'un acercamiento aparente a una persona','approach:dog':'un acercamiento aparente a otro perro',
  'sound:ladrido':'sonidos compatibles con ladridos','sound:gruñido':'sonidos compatibles con un gruñido'
};
// Compare only one reviewed clip per day. Repetition describes samples, not traits or causes.
export function repeatedPatterns(items,storyFor){
  const days=new Map();
  for(const e of items)if(e.state==='reviewable'&&e.day&&!days.has(e.day))days.set(e.day,e.clip);
  const counts=new Map();
  for(const [day,clip] of days){
    const story=storyFor(clip),keys=new Set((story?.events||[]).map(e=>e.type+':'+e.value).filter(k=>descriptions[k]));
    for(const key of keys){
      const entry=counts.get(key)||{description:descriptions[key],days:[]};
      entry.days.push(day);counts.set(key,entry);
    }
  }
  return {dayCount:days.size,patterns:[...counts.values()].filter(x=>x.days.length>=2)
    .sort((a,b)=>b.days.length-a.days.length).slice(0,4)};
}
export async function fingerprintBlob(blob){
  if(!blob||blob.size>64*1024*1024||!globalThis.crypto?.subtle)return '';
  try{
    const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
    return [...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('');
  }catch{return '';}
}

export function ownerPatterns(scenario){
  const days=new Map();
  for(const e of scenario.items){
    if(!e.day||e.state==='duplicate')continue;
    const signs=days.get(e.day)||new Set();
    for(const key of e.clip.observation.ownerSigns||[])if(ownerLabel(scenario.id,key))signs.add(key);
    days.set(e.day,signs);
  }
  const counts=new Map();
  for(const [day,signs] of days)for(const key of signs){
    if(key==='unclear')continue;
    const entry=counts.get(key)||{label:ownerLabel(scenario.id,key),days:[]};
    entry.days.push(day);counts.set(key,entry);
  }
  return [...counts.values()].filter(x=>x.days.length>=2).sort((a,b)=>b.days.length-a.days.length);
}

// Follow-up questions use the owner's observations and preserve uncertainty.
export function contextInsight(s){
  const signs=new Set(s.items.filter(e=>e.state!=='duplicate').flatMap(e=>e.clip.observation.ownerSigns||[]));
  if(signs.has('risk'))return 'Has anotado riesgo de mordida. Mantén distancia, evita provocar situaciones parecidas y consulta con un profesional de conducta cualificado.';
  if(routineMeta(s).flags.includes('alone')&&signs.has('distress'))return 'Has anotado angustia al quedarse solo. Evita alargar las ausencias para obtener más vídeos y pide orientación veterinaria o de conducta.';
  if(signs.has('bark')||signs.has('pull')){
    if(['walk','encounter'].includes(s.id))return 'Los ladridos o tirones anotados pueden tener distintos motivos. Observa qué ocurrió antes, a qué distancia estaba el estímulo y cómo siguió el paseo. Mantén una distancia cómoda.';
    return 'Los ladridos anotados pueden tener distintos motivos. Revisa qué ocurrió antes y si el perro pudo volver a su actividad.';
  }
  if(signs.has('avoid')||signs.has('distress'))return 'Has observado que se apartó o parecía incómodo. Dale espacio y anota qué pasó antes y si pudo volver a su actividad.';
  if(signs.has('door')||signs.has('vocal'))return 'Conviene revisar cuándo empezó esa conducta y si pudo descansar durante una ausencia habitual. Evita prolongarla para grabar.';
  if(signs.has('settle')||signs.has('calm'))return 'En tus notas aparece calma o descanso. Compara qué condiciones había en esos momentos y si se repiten en otros días.';
  if(signs.has('sniff')||signs.has('approach')||signs.has('play'))return 'Has anotado exploración, acercamiento o juego. Fíjate en quién inicia la actividad y si el perro puede hacer pausas.';
  return '';
}

export function tailoredScenario(s,profile){
  if(profile.stage==='Cachorro'){
    const duration=['rest','social','play'].includes(s.id)||routineMeta(s).group==='play'?'20–40 segundos':s.duration;
    return {...s,duration,care:s.care+' En cachorros, elige momentos breves y deja que se retiren o descansen.'};
  }
  if(profile.stage==='Sénior'){
    const duration=s.id==='walk'||routineMeta(s).group==='walks'&&s.duration==='1–2 minutos'?'30–90 segundos':s.duration;
    return {...s,duration,care:s.care+' Adapta la observación a su movilidad y comodidad.'};
  }
  return s;
}
export function contextualReading(observation,story){
  const scenario=scenarioById(observation?.scenarioId);if(!scenario)return null;
  const signs=(observation.ownerSigns||[]).filter(k=>ownerLabel(scenario.id,k)&&k!=='unclear');
  const labels=[...new Set(signs)].map(k=>ownerLabel(scenario.id,k));
  const possibility=contextInsight({id:scenario.id,items:[{state:'pending',clip:{observation}}]});
  const visible=(story?.events||[]).some(e=>e.type!=='sound');
  return {
    title:scenario.title,
    notes:labels.length?'En tus notas marcaste '+labels.map(x=>'«'+x+'»').join(', ')+'.':'',
    freeNote:String(observation.notes||'').trim().slice(0,500),
    possibility,
    check:scenario.question,
    caution:!visible?'La imagen no aporta señales visuales repetidas suficientes para interpretar esta escena.':''
  };
}
// Interpret only repeated events already selected by the narrator.
export function visualReading(story,scenarioId=''){
  const events=(story?.events||[]).filter(e=>e.type!=='sound');
  const find=(type,values)=>events.find(e=>e.type===type&&values.includes(e.value));
  const move=find('move',['move','left','right']),stay=find('move',['stay']);
  const low=find('posture',['low','sit']),attention=find('attention',['person','dog']);
  const close=(a,b)=>a&&b&&a.start<=b.end+3&&b.start<=a.end+3;
  if(close(stay,low))return {time:low.start,text:'La postura estimada y la poca variación de posición son compatibles con una pausa. Para distinguir descanso de vigilancia, revisa qué ocurría alrededor y si después cambió de actividad.'};
  if(close(move,attention))return {time:attention.start,text:'El desplazamiento coincide en las muestras con una orientación de cabeza hacia '+(attention.value==='dog'?'otro perro':'una persona')+'. Podría estar pendiente de esa presencia. Revisa si se acercó, se alejó o siguió con su actividad.'};
  if(stay&&['rest','alone','recovery'].includes(scenarioId))return {time:stay.start,text:'Permanece aproximadamente en la misma zona en las muestras. Esto puede ser compatible con una pausa. Revisa la postura y lo que ocurre después para valorar si estaba descansando.'};
  if(move&&scenarioId==='walk')return {time:move.start,text:'Se estima desplazamiento durante el paseo. Para entender su ritmo, observa dónde se detiene y qué ocurre alrededor. La imagen por sí sola no indica si tira de la correa.'};
  return null;
}
