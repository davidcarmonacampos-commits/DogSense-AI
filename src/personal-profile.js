import {routineMeta} from './routine-catalog.js?v=0.32';
import {CRITERIA,measureBehavior,reviewedRows,ownerCriterion as ownerDimension} from './behavior-criteria.js?v=0.32';
import {sequenceReading} from './behavior-sequences.js?v=0.32';

export const CONDITION_FIELDS=[
  ['place','Entorno',[['','Sin indicar'],['home','Casa'],['quiet','Exterior tranquilo'],['busy','Exterior con actividad'],['other','Otro lugar']]],
  ['company','Compañía',[['','Sin indicar'],['owner','Con su persona habitual'],['family','Con familia'],['stranger','Con alguien desconocido'],['alone','Solo']]],
  ['leash','Correa',[['','Sin indicar'],['on','Con correa'],['off','Sin correa en lugar seguro'],['na','No procede']]],
  ['period','Momento del día',[['','Sin indicar'],['morning','Mañana'],['afternoon','Tarde'],['night','Noche']]]
];
export function normalizeConditions(value={}){
  return Object.fromEntries(CONDITION_FIELDS.map(([key,,options])=>[key,options.some(([v])=>v===value[key])?value[key]:'']));
}
// Only compare records with explicit core conditions. Unknown contexts remain
// visible in the history and never enter a matched baseline.
export function contextKey(s,conditions){
  const c=normalizeConditions(conditions),group=routineMeta(s).group;
  if(!c.place||!c.company||!c.period||(group==='walks'&&!c.leash))return '';
  return [s.id,c.place,c.company,c.leash||'na',c.period].join('|');
}
export function conditionText(conditions){
  const c=normalizeConditions(conditions);
  return CONDITION_FIELDS.map(([key,,options])=>options.find(([v])=>v===c[key])?.[1])
    .filter(x=>x&&x!=='Sin indicar').join(' · ');
}
const median=xs=>{const a=xs.slice().sort((x,y)=>x-y),n=a.length;return n?(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2:null;};
const VISUAL_LABELS={jump:'Movimiento compatible con salto',vertical:'Elevación rápida del tronco',
  leading:'Avance por delante de una persona',cameraLead:'Avance por delante de la cámara',
  orient:'Cambio marcado de orientación',pace:'Cambio de ritmo'};

export function buildPersonalProfile(profile,plan){
  const dimensions=Object.fromEntries(CRITERIA.map(c=>[c.id,{id:c.id,name:c.name,days:[],notes:[],video:[],contexts:[]}]));
  const baselines=[],triggers=[],seen=new Set(),records=[];
  for(const s of plan||[])for(const e of s.items||[]){
    if(e.state==='duplicate'||!e.day)continue;
    const clip=e.clip,o=clip.observation||{},key=s.id+'|'+e.day;
    records.push({s,e,clip,o,key});
  }
  // One representative video per situation and day. Prefer a reviewable clip.
  records.sort((a,b)=>(b.e.state==='reviewable')-(a.e.state==='reviewable')||
    (b.clip.date||0)-(a.clip.date||0));
  const videos=new Map();
  for(const {s,e,clip,o,key} of records){
    const meta=routineMeta(s);
    const m=o.measure;
    if(m&&m.occurrences>0&&['dog','person','sound','scooter','bicycle','vehicle'].includes(m.stimulus)&&
      ['bark','pull','jump','avoid','distress','orient','vocal'].includes(m.behavior))
      triggers.push({kind:m.stimulus,source:'owner',day:e.day,scenario:s.title,clipId:clip.id});
    for(const sign of new Set(o.ownerSigns||[])){
      // Importing the lookup through the criterion module keeps owner labels
      // separate from model estimates.
      const dim=ownerDimension(s.id,sign);
      if(!dimensions[dim])continue;
      const token=dim+'|'+key+'|'+sign;
      if(seen.has(token))continue;seen.add(token);
      dimensions[dim].notes.push({day:e.day,scenario:s.title,sign,clipId:clip.id,scenarioId:s.id});
    }
    if(e.state!=='reviewable'||videos.has(key))continue;
    videos.set(key,{s,e,clip,o,meta});
  }
  for(const {s,e,clip,o,meta} of videos.values()){
    const clean=reviewedRows(clip.rows||[],clip.annotations||[],clip.report?.targetId);
    const measured=measureBehavior(clean,clip.report);
    const reading=sequenceReading(clean,clip.report.targetId,clip.marks||[]),events=reading.events;
    const signature=contextKey(s,o.conditions);
    const base={day:e.day,scenario:s.title,scenarioId:s.id,clipId:clip.id,signature,
      conditions:conditionText(o.conditions)};
    for(const m of measured.metrics||[]){
      if(m.eligible<3)continue;
      const dim=dimensions[m.criterion];if(!dim)continue;
      dim.video.push({...base,metric:m.id,label:m.label,count:m.count,eligible:m.eligible,unit:m.unit});
      if(signature)baselines.push({...base,metric:m.id,label:m.label,rate:m.count/m.eligible,unit:m.unit});
    }
    const found=new Set();
    for(const episode of reading.episodes){
      if(!['scooter','bicycle','car','motorcycle'].includes(episode.kind)||
        !events.some(v=>['jump','vertical','orient','pace'].includes(v.type)&&v.end>=episode.start&&v.start<=episode.end))continue;
      triggers.push({kind:['car','motorcycle'].includes(episode.kind)?'vehicle':episode.kind,
        source:episode.reported?'owner':'video',day:e.day,scenario:s.title,clipId:clip.id});
    }
    for(const event of events){
      if(found.has(event.type)||!VISUAL_LABELS[event.type])continue;found.add(event.type);
      const dim=dimensions[event.type==='leading'||event.type==='cameraLead'?'activity':event.type==='pace'?'activity':'response'];
      dim.video.push({...base,metric:event.type,label:VISUAL_LABELS[event.type],time:event.start});
    }
    for(const dimId of meta.dimensions){
      if(!dimensions[dimId])continue;
      if(!dimensions[dimId].contexts.includes(s.title))dimensions[dimId].contexts.push(s.title);
    }
  }
  for(const d of Object.values(dimensions))d.days=[...new Set([...d.notes,...d.video].map(x=>x.day))].sort();
  return {profileId:profile.id,dimensions:Object.values(dimensions),baselines,triggers,
    reviewedDays:[...new Set([...videos.values()].map(x=>x.e.day))].sort(),
    situations:new Set([...videos.values()].map(x=>x.s.id)).size};
}
export function compareToBaseline(profile,s,conditions,rows,report,currentId,currentDay){
  if(!currentDay)return [];
  const signature=contextKey(s,conditions);if(!signature||!profile||!report)return [];
  const current=measureBehavior(rows,report);
  if(current.ambiguous)return [];
  const out=[];
  for(const m of current.metrics||[]){
    if(m.eligible<3)continue;
    const prior=(profile.baselines||[]).filter(b=>b.signature===signature&&b.metric===m.id&&
      b.clipId!==currentId&&b.day<currentDay);
    const days=new Map();
    for(const p of prior)if(!days.has(p.day))days.set(p.day,p);
    if(days.size<2)continue;
    out.push({label:m.label,unit:m.unit,count:m.count,eligible:m.eligible,days:days.size,
      median:median([...days.values()].map(p=>p.rate)),sources:[...days.values()].map(p=>p.clipId)});
  }
  return out;
}
export function dimensionPatterns(dimension){
  const groups=new Map();
  for(const v of dimension?.video||[]){
    if(!v.signature)continue;
    const key=v.signature+'|'+v.metric;
    const group=groups.get(key)||{label:v.label,scenario:v.scenario,conditions:v.conditions,
      measured:v.count!==undefined,days:new Set(),eligible:new Set()};
    group.eligible.add(v.day);
    if(v.count===undefined||v.count>0)group.days.add(v.day);
    groups.set(key,group);
  }
  return [...groups.values()].filter(g=>g.days.size>=2)
    .sort((a,b)=>b.days.size-a.days.size).slice(0,4)
    .map(g=>({...g,days:g.days.size,eligible:g.eligible.size}));
}
export function recommendations(plan,personal){
  const dimensions=new Map((personal?.dimensions||[]).map(d=>[d.id,d]));
  const follow={dog:['dogsWalk','dogDistance','encounter'],person:['peopleWalk','visitor'],
    sound:['doorbell','streetNoise','sound'],scooter:['wheels'],bicycle:['wheels'],vehicle:['traffic','busyWalk']};
  const ranked=[];
  for(const s of plan||[]){
    if(s.skipped||s.paused)continue;
    const meta=routineMeta(s),pending=s.pending>0;
    if(!pending&&s.remaining===0)continue;
    let score=pending?100:30-s.priority*3;
    let reason=pending?'Ya hay un registro pendiente de revisar.':'Faltan días de esta rutina para comparar observaciones.';
    const trigger=(personal?.triggers||[]).filter(t=>follow[t.kind]?.includes(s.id))
      .sort((a,b)=>b.day.localeCompare(a.day))[0];
    const related=meta.dimensions.flatMap(id=>dimensions.get(id)?.notes||[]);
    const concern=related.find(n=>['bark','pull','avoid','distress','vocal','risk'].includes(n.sign));
    if(!pending&&concern&&s.days.length>0){
      score+=5;reason='En tus notas de '+concern.scenario+' aparece una señal que conviene contextualizar. Revisa solo situaciones habituales y seguras.';
    }
    const visual=meta.dimensions.flatMap(id=>dimensions.get(id)?.video||[]).find(v=>['jump','vertical','orient','pace'].includes(v.metric));
    if(!pending&&visual&&meta.flags.includes('trigger')&&!concern){
      score+=3;reason='Hay cambios de movimiento estimados en otros vídeos. Una rutina comparable puede aportar contexto.';
    }
    if(!pending&&trigger){
      score+=8;
      reason=trigger.source==='owner'?'Tus notas de '+trigger.scenario+' señalan una respuesta en ese contexto. Revisa solo situaciones habituales y seguras.':
        'En '+trigger.scenario+' el vídeo sugiere un posible estímulo próximo a un cambio de movimiento. Revisa escenas naturales comparables.';
    }
    ranked.push({scenario:s,action:pending?'review':'collect',score,reason});
  }
  return ranked.sort((a,b)=>b.score-a.score||a.scenario.days.length-b.scenario.days.length||a.scenario.title.localeCompare(b.scenario.title,'es')).slice(0,3);
}
