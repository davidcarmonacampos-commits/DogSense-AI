import {poseSignals,poseChange,jointAngle} from './analysis.js?v=0.32';
import {mapScenePoint} from './scene-motion.js?v=0.32';
import {EXTRA_SCENARIOS,extraCriterion} from './routine-catalog.js?v=0.32';

// Research informs what to observe. All computer-vision thresholds below are
// engineering heuristics and have not been validated as temperament measures.
export const SOURCES={
  personality:{name:'Svartberg, 2021 · Evaluación de dimensiones de personalidad',url:'https://doi.org/10.1016/j.applanim.2021.105302'},
  cbarq:{name:'Hsu y Serpell, 2003 · Cuestionario de conducta y temperamento',url:'https://doi.org/10.2460/javma.2003.223.1293'},
  consistency:{name:'Fratkin y colaboradores, 2013 · Consistencia temporal',url:'https://doi.org/10.1371/journal.pone.0054907'},
  stress:{name:'Beerda y colaboradores, 1998 · Conducta y respuestas fisiológicas',url:'https://doi.org/10.1016/S0168-1591(97)00145-7'},
  separation:{name:'Palestrini y colaboradores, 2010 · Vídeo durante ausencias',url:'https://doi.org/10.1016/j.applanim.2010.01.014'},
  play:{name:'Byosiere y colaboradores, 2016 · Juego entre perros adultos',url:'https://doi.org/10.1016/j.beproc.2016.02.007'}
};
export const CRITERIA=[
  {id:'activity',name:'Actividad y pausas',method:'Vídeo y notas',sources:['cbarq','consistency'],description:'Cambios de posición estimados en intervalos con fondo comparable y pausas registradas por el dueño.',limit:'La cámara y las oclusiones limitan el cálculo. Una pausa puede tener varios motivos.'},
  {id:'social',name:'Atención e interacción social',method:'Vídeo y notas',sources:['cbarq','personality','consistency'],description:'Orientación aparente de cabeza hacia personas o perros visibles y acercamientos anotados por el dueño.',limit:'Orientación en la imagen no confirma mirada, intención ni sociabilidad estable.'},
  {id:'response',name:'Respuesta ante estímulos',method:'Vídeo marcado y notas',sources:['cbarq','stress'],description:'Cambios posturales cerca de una marca temporal, ladridos o tirones anotados y contexto previo.',limit:'La coincidencia temporal no demuestra que el estímulo causara el cambio.'},
  {id:'return',name:'Vuelta a la actividad habitual',method:'Vídeo marcado y notas',sources:['stress','consistency'],description:'Retorno postural aproximado a una referencia previa y tiempo hasta retomar una actividad según el dueño.',limit:'Un retorno postural no demuestra recuperación emocional.'},
  {id:'avoidance',name:'Acercamiento y evitación',method:'Notas del dueño',sources:['cbarq','stress'],description:'Acercamientos, retiradas y pausas ante situaciones habituales, con el estímulo y las oportunidades observadas.',limit:'La retirada puede tener distintos motivos. Evita forzar situaciones.'},
  {id:'exploration',name:'Exploración',method:'Notas del dueño',sources:['personality','consistency'],description:'Olfateo, elección de explorar y cambios de actividad anotados en paseos ordinarios.',limit:'El hocico bajo en una imagen no confirma olfateo ni curiosidad.'},
  {id:'separation',name:'Conducta durante ausencias',method:'Vídeo y notas',sources:['separation','cbarq'],description:'Descanso, vocalizaciones o desplazamientos durante ausencias habituales observadas.',limit:'Un fragmento breve puede omitir conductas. La ansiedad por separación requiere valoración profesional.'},
  {id:'play',name:'Juego e interacción voluntaria',method:'Notas del dueño',sources:['play','personality','consistency'],description:'Quién inicia, hace pausas y se retira durante un juego habitual.',limit:'Una postura aislada no demuestra juego ni bienestar.'},
  {id:'training',name:'Respuesta a señales conocidas',method:'Notas del dueño',sources:['cbarq','consistency'],description:'Respuesta a una señal ya aprendida y número de oportunidades en condiciones descritas.',limit:'Influyen la motivación, el aprendizaje previo y el entorno. No mide inteligencia.'},
  {id:'handling',name:'Sensibilidad al manejo',method:'Notas del dueño',sources:['cbarq','stress'],description:'Acercamientos o retiradas durante cuidados rutinarios aceptados por el perro.',limit:'No se debe provocar malestar para medirlo. Consulta al veterinario ante posible dolor.'},
  {id:'safety',name:'Señales de riesgo comunicadas',method:'Notas del dueño',sources:['cbarq','stress'],description:'Incidentes o señales de riesgo anotados en su contexto, con prioridad para la seguridad.',limit:'Un vídeo no predice mordidas ni permite etiquetar a un perro como agresivo.'}
];

const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.score>=.4;
function selectedDog(row,id){
  if(row.quality?.lowLight||row.quality?.lowDetail)return null;
  const d=(row.dogs||[]).find(x=>x.trackId===id),p=d?.points;
  if(p?.length!==17||![2,3,4].every(i=>valid(p[i]))||Math.hypot(p[3].x-p[4].x,p[3].y-p[4].y)<8)return null;
  return d;
}
function selectedId(report){
  if(report?.kind!=='video'||report.targetId==null)return null;
  if((report.tracks?.length||0)>1&&report.requestedTarget==null)return null;
  return report.targetId;
}
function orderedRows(rows,report){
  const id=selectedId(report);if(id==null)return [];
  const start=report.range?.start??0,end=report.range?.end??report.duration??Infinity;
  const byTime=new Map();
  for(const row of rows||[]){
    if(!Number.isFinite(row.time)||row.time<start||row.time>end||byTime.has(row.time))continue;
    byTime.set(row.time,{row,dog:selectedDog(row,id)});
  }
  return [...byTime.values()].sort((a,b)=>a.row.time-b.row.time);
}
function posture(p,signals){
  if(![5,6,7,8,9,10,11,12,13,14,15,16].every(i=>valid(p[i])))return null;
  if(signals.some(s=>s.includes('compatible con estar sentado')))return 'sit';
  const torso=Math.hypot(p[3].x-p[4].x,p[3].y-p[4].y);
  const front=[jointAngle(p[5],p[6],p[7]),jointAngle(p[8],p[9],p[10])];
  const fy=(p[7].y+p[10].y)/2,by=(p[13].y+p[16].y)/2;
  if(Math.abs(p[3].y-p[4].y)/torso<.38&&front.every(a=>a!==null&&a>140)&&
    fy-p[3].y>torso*.35&&by-p[4].y>torso*.35)return 'stand';
  return null;
}
function motion(a,b){
  const shift=b.row.sceneMotion,dt=b.row.time-a.row.time;
  if(!a.dog||!b.dog||!shift||!Number.isFinite(shift.dx)||!Number.isFinite(shift.dy)||
    !Number.isFinite(shift.from)||Math.abs(shift.from-a.row.time)>.05||dt<=0||dt>2.5)return null;
  const p=a.dog.points,q=b.dog.points,scale=x=>Math.hypot(x[3].x-x[4].x,x[3].y-x[4].y);
  const sa=scale(p),sb=scale(q);if(sb/sa<.72||sb/sa>1.38)return null;
  const mapped=mapScenePoint({x:(p[3].x+p[4].x)/2,y:(p[3].y+p[4].y)/2},shift);
  const dx=(q[3].x+q[4].x)/2-mapped.x,dy=(q[3].y+q[4].y)/2-mapped.y;
  const speed=Math.hypot(dx,dy)/((sa+sb)/2*dt);
  return speed>.22?'moving':speed<.07?'stationary':null;
}
const METRICS={
  person:{label:'Cabeza orientada hacia una persona visible',unit:'muestras',criterion:'social'},
  dog:{label:'Cabeza orientada hacia otro perro visible',unit:'muestras',criterion:'social'},
  sit:{label:'Postura compatible con estar sentado',unit:'posturas clasificables',criterion:'activity'},
  stand:{label:'Postura compatible con estar de pie',unit:'posturas clasificables',criterion:'activity'},
  moving:{label:'Desplazamiento aparente tras compensar la cámara',unit:'intervalos clasificables',criterion:'activity'},
  stationary:{label:'Poca variación de posición estimada',unit:'intervalos clasificables',criterion:'activity'}
};
export function measureBehavior(rows,report){
  const seq=orderedRows(rows,report),stats={};
  const start=report?.range?.start??0,end=report?.range?.end??report?.duration??Infinity;
  const total=new Set((rows||[]).filter(r=>Number.isFinite(r.time)&&r.time>=start&&r.time<=end).map(r=>r.time)).size;
  function record(key,match,time){
    const s=stats[key]||{...METRICS[key],eligible:0,count:0,example:null};
    s.eligible++;if(match){s.count++;if(s.example===null)s.example=time;}stats[key]=s;
  }
  let usable=0;
  for(let i=0;i<seq.length;i++){
    const a=seq[i],d=a.dog;if(!d)continue;usable++;
    const p=d.points,signals=poseSignals(p,a.row.people||[],(a.row.dogs||[]).filter(x=>x.trackId!==d.trackId));
    // A detected object is an opportunity to review orientation in the image.
    const hasPerson=(a.row.people||[]).some(x=>Array.isArray(x.bbox)&&x.bbox[2]>0&&x.bbox[3]>0);
    const hasDog=(a.row.dogs||[]).some(x=>x.trackId!==d.trackId&&Array.isArray(x.bbox)&&x.bbox[2]>0&&x.bbox[3]>0);
    const hx=p[2].x-p[3].x,hy=p[2].y-p[3].y,torso=Math.hypot(p[3].x-p[4].x,p[3].y-p[4].y);
    if(Math.hypot(hx,hy)>torso*.12){
      if(hasPerson)record('person',signals.some(s=>s.includes('hacia una persona')),a.row.time);
      if(hasDog)record('dog',signals.some(s=>s.includes('hacia otro perro')),a.row.time);
    }
    const pose=posture(p,signals);
    if(pose)for(const key of ['sit','stand'])record(key,pose===key,a.row.time);
    if(i>0){
      const m=motion(seq[i-1],a);
      if(m)for(const key of ['moving','stationary'])record(key,m===key,a.row.time);
    }
  }
  return {usable,total,ambiguous:(report?.tracks?.length||0)>1&&report?.requestedTarget==null,
    metrics:Object.entries(stats).map(([id,s])=>({id,...s}))};
}
export function markedSequences(rows,report,marks=[]){
  const seq=orderedRows(rows,report),events=marks.filter(m=>Number.isFinite(m.time)&&m.time>=0)
    .slice().sort((a,b)=>a.time-b.time);
  return events.map((mark,i)=>{
    const start=Math.max(mark.time-4,i?events[i-1].time:0),end=Math.min(mark.time+12,events[i+1]?.time??Infinity);
    const before=seq.filter(x=>x.row.time>=start&&x.row.time<mark.time);
    const after=seq.filter(x=>x.row.time>=mark.time&&x.row.time<end);
    const base=before.slice(-2),result={time:mark.time,label:String(mark.label||'Marca'),status:'insufficient',change:null,returned:null,until:null};
    if(base.length<2||after.length<2||!base.every(x=>x.dog)||!after[0].dog||!after[1].dog)return result;
    const close=(a,b)=>b.row.time>a.row.time&&b.row.time-a.row.time<=2.5;
    const diff=(a,b)=>poseChange(a.dog,b.dog);
    const stable=diff(base[0],base[1]);
    if(!close(base[0],base[1])||mark.time-base[1].row.time>2.5||after[0].row.time-mark.time>2.5||
      !close(base[1],after[0])||!close(after[0],after[1])||stable===null||stable>=.10)return result;
    let previous=base[1],changed=null,large=0,small=0,compared=0;
    for(const x of after){
      if(!x.dog||!close(previous,x))break;
      const delta=diff(base[1],x);if(delta===null)break;
      result.until=x.row.time;compared++;
      if(!changed){
        large=delta>.18?large+1:0;
        if(large>=2){changed=previous.row.time;result.change=changed;result.status='change';}
      }else{
        small=delta<.10?small+1:0;
        if(small>=2){result.returned=previous.row.time;break;}
      }
      previous=x;
    }
    if(!changed&&compared>=2)result.status='notObserved';
    return result;
  });
}
export const STIMULI=[
  ['unknown','Sin indicar'],['dog','Otro perro'],['person','Una persona'],['sound','Un sonido'],
  ['touch','Contacto o cuidado'],['cue','Una señal conocida'],['departure','Salida del dueño'],
  ['scooter','Un patinete'],['bicycle','Una bicicleta'],['vehicle','Un vehículo'],['other','Otro']
];
const SIGN_CRITERIA={
  rest:{settle:'activity',move:'activity',distress:'avoidance'},
  walk:{sniff:'exploration',pull:'response',bark:'response',avoid:'avoidance',approach:'avoidance',risk:'safety'},
  social:{approach:'social',avoid:'avoidance',bark:'response',risk:'safety'},
  play:{play:'play',pause:'play',avoid:'avoidance',risk:'safety'},
  recovery:{settle:'return',move:'activity',distress:'avoidance'},
  alone:{settle:'separation',door:'separation',vocal:'separation',distress:'separation'},
  encounter:{orient:'social',bark:'response',pull:'response',avoid:'avoidance',approach:'avoidance',risk:'safety'},
  sound:{orient:'response',bark:'response',avoid:'avoidance',settle:'return',distress:'response'},
  meal:{eat:'activity',pause:'activity',avoid:'avoidance',risk:'safety'},
  training:{respond:'training',delayed:'training',distract:'training',avoid:'avoidance'},
  handling:{avoid:'handling',distress:'handling',risk:'safety'}
};
export function ownerCriterion(scenario,key){
  if(key==='calm')return null;
  return SIGN_CRITERIA[scenario]?.[key]||extraCriterion(EXTRA_SCENARIOS.find(s=>s.id===scenario),key)||null;
}
export function normalizeOwnerMeasure(input={}){
  const str=v=>v==null?'':String(v).trim();
  const number=v=>str(v)===''?null:Number(v);
  const behavior=str(input.behavior),stimulus=STIMULI.some(([v])=>v===input.stimulus)?input.stimulus:'unknown';
  const resumed=['yes','no'].includes(input.resumed)?input.resumed:'unknown';
  const stimulusDetail=str(input.stimulusDetail).slice(0,120);
  const opportunities=number(input.opportunities),occurrences=number(input.occurrences);
  const distance=number(input.distance),seconds=number(input.seconds);
  if(behavior&&opportunities===null&&occurrences===null)
    return {error:'Añade las oportunidades y las ocasiones con respuesta, o deja la conducta sin seleccionar.'};
  if(opportunities!==null||occurrences!==null){
    if(!behavior||!Number.isInteger(opportunities)||!Number.isInteger(occurrences)||opportunities<1||
      occurrences<0||occurrences>opportunities||opportunities>100000)
      return {error:'Indica una conducta y cantidades válidas. Las ocasiones con respuesta no pueden superar las oportunidades.'};
  }
  if(distance!==null&&(!Number.isFinite(distance)||distance<0||distance>100000))
    return {error:'La distancia debe ser un número válido en metros.'};
  if(seconds!==null&&(!Number.isFinite(seconds)||seconds<0||seconds>86400||resumed!=='yes'))
    return {error:'Indica el tiempo solo si observaste que retomó la actividad.'};
  if(!behavior&&opportunities===null&&occurrences===null&&stimulus==='unknown'&&!stimulusDetail&&resumed==='unknown'&&distance===null&&seconds===null)
    return {value:null};
  return {value:{behavior:opportunities===null?'':behavior,stimulus,stimulusDetail,opportunities,occurrences,distance,resumed,seconds}};
}
// One record per day and situation for video totals avoids treating overlapping
// clips as independent. Owner reports remain separate from visual estimates.
export function profileEvidence(plan){
  const out=Object.fromEntries(CRITERIA.map(c=>[c.id,{days:new Set(),notes:[],video:[],audio:[],counts:[],returns:[]}]));
  for(const s of plan){
    const unique=new Map(),audioUnique=new Map();
    for(const entry of s.items){
      if(entry.state==='duplicate'||!entry.day)continue;
      const o=entry.clip.observation;
      for(const sign of new Set(o.ownerSigns||[])){
        const key=ownerCriterion(s.id,sign);if(!key)continue;
        out[key].days.add(entry.day);out[key].notes.push({day:entry.day,scenario:s.title,scenarioId:s.id,sign,clipId:entry.clip.id});
      }
      const m=o.measure;
      if(m&&Number.isInteger(m.opportunities)&&m.opportunities>0&&Number.isInteger(m.occurrences)&&
        m.occurrences>=0&&m.occurrences<=m.opportunities){
        const key=ownerCriterion(s.id,m.behavior);
        if(key){out[key].days.add(entry.day);out[key].counts.push({...m,day:entry.day,scenario:s.title,scenarioId:s.id,clipId:entry.clip.id});}
      }
      if(m&&['yes','no'].includes(m.resumed)){
        out.return.days.add(entry.day);out.return.returns.push({...m,day:entry.day,scenario:s.title,clipId:entry.clip.id});
      }
      if(entry.state==='reviewable')unique.set(entry.day,entry.clip);
      if(entry.clip.report?.kind==='video'&&(entry.clip.rows||[]).some(r=>Array.isArray(r.soundTags)))audioUnique.set(entry.day,entry.clip);
    }
    for(const [day,clip] of audioUnique){
      const key=s.id==='alone'?'separation':'response';
      for(const m of measureAcoustics(clip.rows,clip.report)){
        out[key].days.add(day);out[key].audio.push({...m,day,scenario:s.title,clipId:clip.id});
      }
    }
    for(const [day,clip] of unique){
      const clean=reviewedRows(clip.rows,clip.annotations||[],clip.report?.targetId);
      const measure=measureBehavior(clean,clip.report);
      for(const m of measure.metrics){
        if(!m.eligible)continue;
        out[m.criterion].days.add(day);
        out[m.criterion].video.push({...m,day,scenario:s.title,clipId:clip.id});
      }
      const seq=markedSequences(clean,clip.report,clip.marks?.length?clip.marks:clip.report?.events||[]);
      for(const event of seq){
        if(event.status==='insufficient')continue;
        out.response.days.add(day);out.response.video.push({...event,day,scenario:s.title,clipId:clip.id});
        if(event.returned!==null){
          out.return.days.add(day);out.return.video.push({...event,day,scenario:s.title,clipId:clip.id});
        }
      }
    }
  }
  return out;
}

export function interpretEvidence(measured){
  if(measured.ambiguous)return [];
  const metrics=measured.metrics||[],out=[];
  for(const id of ['dog','person']){
    const m=metrics.find(x=>x.id===id);
    if(m?.count>=2){
      out.push({time:m.example,text:'En '+m.count+' de '+m.eligible+' muestras evaluables con '+(id==='dog'?'otro perro':'una persona')+
        ' visible, la cabeza parece orientarse hacia '+(id==='dog'?'él':'ella')+
        '. Es compatible con atención a esa presencia. Revisa si después se acerca, se aleja o continúa su actividad.'});
      break;
    }
  }
  const moving=metrics.find(x=>x.id==='moving'),still=metrics.find(x=>x.id==='stationary');
  if(moving?.count>=2&&still?.count>=2){
    out.push({time:moving.example,text:'En los intervalos clasificables aparecen desplazamientos y también poca variación de posición. Revisa dónde hace pausas y qué ocurre alrededor.'});
  }
  return out;
}
const AUDIO_METRICS=[
  {id:'bark',label:'Sonidos compatibles con ladridos',tags:['ladrido','ladrido breve']},
  {id:'whine',label:'Sonidos compatibles con gemidos de perro',tags:['gemido de perro']},
  {id:'howl',label:'Sonidos compatibles con aullidos',tags:['aullido']},
  {id:'growl',label:'Sonidos compatibles con gruñidos',tags:['gruñido']}
];
export function measureAcoustics(rows,report){
  if(report?.kind!=='video')return [];
  const start=report.range?.start??0,end=report.range?.end??report.duration??Infinity;
  const samples=new Map();
  for(const row of rows||[])if(Number.isFinite(row.time)&&row.time>=start&&row.time<=end&&Array.isArray(row.soundTags))
    samples.set(row.time,row.soundTags);
  return AUDIO_METRICS.map(m=>{
    const times=[...samples].filter(([,tags])=>tags.some(t=>m.tags.includes(t.label))).map(([t])=>t);
    return {id:m.id,label:m.label,eligible:samples.size,count:times.length,example:times[0]??null};
  }).filter(m=>m.count>0);
}
// Human corrections exclude the affected visual sample without altering the original.
export function reviewedRows(rows,annotations=[],targetId=null){
  const excluded=new Set(annotations.filter(a=>a.label==='Señal incorrecta'&&Number.isFinite(a.sampledTime)&&
    (a.targetId==null||a.targetId===targetId)).map(a=>a.sampledTime));
  if(!excluded.size)return rows||[];
  return (rows||[]).map(r=>excluded.has(r.time)?{...r,quality:{...r.quality,lowDetail:true,reviewExcluded:true}}:r);
}
