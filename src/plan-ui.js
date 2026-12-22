import * as db from './storage.js?v=0.32';
import {SCENARIOS,scenarioById,localDay,validDay,planFor,nextStep,repeatedPatterns,fingerprintBlob,ownerOptions,ownerPatterns,contextInsight,tailoredScenario} from './observation-plan.js?v=0.32';
import {narrate} from './narrator.js?v=0.32';
import {CRITERIA,SOURCES,STIMULI,ownerCriterion,normalizeOwnerMeasure,profileEvidence,reviewedRows} from './behavior-criteria.js?v=0.32';
import {GROUPS,routineMeta} from './routine-catalog.js?v=0.32';
import {CONDITION_FIELDS,normalizeConditions,buildPersonalProfile,recommendations,compareToBaseline,dimensionPatterns} from './personal-profile.js?v=0.32';

const el=(parent,tag,text='',cls='')=>{
  const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;parent.append(n);return n;
};
const button=(parent,text,fn,cls='')=>{
  const b=el(parent,'button',text,cls);b.type='button';b.onclick=()=>void fn(b);return b;
};
const field=(parent,label,tag='input')=>{
  const l=el(parent,'label',label),n=document.createElement(tag);n.setAttribute('aria-label',label);l.append(n);return n;
};
function option(select,value,label){
  const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);
}
let memoryId=null;
function storedId(){try{return localStorage.getItem('dogsense-active-profile')||memoryId;}catch{return memoryId;}}
function storeId(id){memoryId=id;try{localStorage.setItem('dogsense-active-profile',id);}catch{}}
export function isVideoClip(c){
  if(!c?.blob||c.source)return false;
  return c.blob.type?.startsWith('video/')||/\.(mp4|mov|webm|m4v)$/i.test(c.name||'');
}
const stateText={pending:'Sin analizar',review:'Necesita revisión',reviewable:'Con señales para revisar',duplicate:'Copia de otro archivo'};
function dateLabel(day){
  if(!day)return 'Fecha sin indicar';
  const [y,m,d]=day.split('-').map(Number);return new Date(y,m-1,d).toLocaleDateString('es-ES');
}
export function createPlanUI({navigate,openSaved,startObservation,onProfileChange}){
  let active=null,profiles=[],selection=null,linkId=null,returnToReport=false,run=0;
  const root=document.getElementById('planContent');
  async function load(){
    profiles=await db.getProfiles();
    if(!profiles.length){
      const initial={id:'mica',name:'Mica',stage:'Sin indicar',alone:'unknown',skippedContexts:[],createdAt:Date.now()};
      await db.putProfile(initial);profiles=[initial];
    }
    active=profiles.find(p=>p.id===storedId())||profiles[0];
    storeId(active.id);onProfileChange?.(active);
    return active;
  }
  async function initialize(){
    try{await load();}catch{}
  }
  function selectProfile(id){
    const p=profiles.find(x=>x.id===id);if(!p)return;
    active=p;storeId(id);onProfileChange?.(p);selection=null;
  }
  function profileForm(parent,profile=null){
    const box=el(parent,'details','','plan-panel');
    el(box,'summary',profile?'Editar perfil de '+profile.name:'Añadir otro perro');
    const f=el(box,'form','','stack');
    const name=field(f,'Nombre');name.maxLength=32;name.required=true;name.value=profile?.name||'';
    const stage=field(f,'Etapa de vida (opcional)','select');
    for(const v of ['Sin indicar','Cachorro','Adulto','Sénior'])option(stage,v,v);
    stage.value=profile?.stage||'Sin indicar';
    const alone=field(f,'¿Suele quedarse solo con tranquilidad?','select');
    for(const [v,t] of [['unknown','Sin indicar'],['yes','Sí'],['no','No o no suele quedarse solo']])option(alone,v,t);
    alone.value=profile?.alone||'unknown';
    const save=el(f,'button',profile?'Guardar perfil':'Crear perfil','primary');save.type='submit';
    const message=el(f,'p','','muted');message.setAttribute('role','status');
    f.onsubmit=async e=>{
      e.preventDefault();const n=name.value.trim();if(!n){message.textContent='Escribe un nombre.';return;}
      save.disabled=true;
      try{
        const p={...(profile||{}),id:profile?.id||db.makeId(),name:n,stage:stage.value,alone:alone.value,
          skippedContexts:profile?.skippedContexts||[],createdAt:profile?.createdAt||Date.now()};
        await db.putProfile(p);storeId(p.id);selection=null;await render();
      }catch(err){message.textContent='No se pudo guardar el perfil. '+err.message;save.disabled=false;}
    };
  }
  async function setSkipped(id,value){
    const next=new Set(active.skippedContexts||[]);
    if(value)next.add(id);else next.delete(id);
    const p={...active,skippedContexts:[...next]};
    await db.putProfile(p);selection=null;await render();
  }
  function contextPicker(parent,chosen){
    const select=field(parent,'Situación','select');
    for(const [id,title] of GROUPS){
      const group=document.createElement('optgroup');group.label=title;select.append(group);
      for(const s of SCENARIOS.filter(s=>routineMeta(s).group===id))option(group,s.id,s.title);
    }
    select.value=chosen||SCENARIOS[0].id;return select;
  }
  function detail(parent,scenario,existing=null){
    scenario=tailoredScenario(scenario,active);
    const box=el(parent,'section','','plan-panel stack');
    el(box,'h2',existing?'Vincular vídeo existente':scenario.title);
    const prompt=el(box,'p',scenario.prompt);
    const duration=el(box,'p','Duración orientativa · '+scenario.duration,'muted');
    const care=el(box,'p',scenario.care,'safety-note');
    const f=el(box,'form','','stack');
    const situation=existing?contextPicker(f,existing.observation?.scenarioId||scenario.id):null;
    const date=field(f,'Día de la grabación');date.type='date';date.max=localDay();
    date.value=existing?(existing.observation?.observedOn||''):localDay();
    el(f,'p','Si no recuerdas la fecha, déjala vacía. Así no contará como un día distinto.','muted');
    const question=el(f,'div','','stack');
    const note=field(question,scenario.question+' (opcional)','textarea');note.rows=3;note.maxLength=500;
    note.value=existing?.observation?.notes||'';
    const conditions=el(f,'details','','plan-panel');
    el(conditions,'summary','Condiciones para comparar días');
    el(conditions,'p','Opcional. Indica lo que sabes del contexto para comparar escenas parecidas.','muted');
    const conditionInputs={};
    for(const [key,label,options] of CONDITION_FIELDS){
      const input=field(conditions,label,'select');
      for(const [v,t] of options)option(input,v,t);
      input.value=existing?.observation?.conditions?.[key]||'';conditionInputs[key]=input;
    }
    const signBox=el(f,'fieldset','','sign-options');
    el(signBox,'legend','¿Qué viste tú? (opcional)');
    el(signBox,'p','Marca solo lo que observaste. Estas notas se guardan separadas de las estimaciones del vídeo.','muted');
    const signList=el(signBox,'div','','sign-list');
    function fillSigns(id,selected=[]){
      signList.replaceChildren();
      for(const [key,label] of ownerOptions(id)){
        const l=el(signList,'label','','check'),input=document.createElement('input');
        input.type='checkbox';input.value=key;input.checked=selected.includes(key);
        l.append(input,document.createTextNode(label));
      }
    }
    fillSigns(scenario.id,existing?.observation?.ownerSigns||[]);
    const extra=el(f,'details','','plan-panel');
    el(extra,'summary','Añadir medidas opcionales');
    el(extra,'p','Cuenta ocasiones comparables. Por ejemplo, de tres encuentros habituales, en dos ladró. Registra una respuesta como máximo por oportunidad. Deja en blanco lo que no observaste.','muted');
    const savedMeasure=existing?.observation?.measure||{};
    const behavior=field(extra,'Conducta que estás contando','select');
    function fillBehaviors(id,value=''){
      behavior.replaceChildren();option(behavior,'','Sin contar');
      for(const [key,label] of ownerOptions(id))if(ownerCriterion(id,key))option(behavior,key,label);
      behavior.value=value;
    }
    fillBehaviors(scenario.id,savedMeasure.behavior||'');
    const opportunities=field(extra,'Oportunidades observadas');opportunities.type='number';opportunities.min='1';opportunities.step='1';
    const occurrences=field(extra,'Oportunidades en las que ocurrió');occurrences.type='number';occurrences.min='0';occurrences.step='1';
    const stimulus=field(extra,'Estímulo principal','select');for(const [v,t] of STIMULI)option(stimulus,v,t);
    const stimulusDetail=field(extra,'Detalle del estímulo o señal (opcional)');stimulusDetail.maxLength=120;
    stimulusDetail.value=savedMeasure.stimulusDetail||'';
    const distance=field(extra,'Distancia aproximada en metros, si la conoces');distance.type='number';distance.min='0';distance.step='any';
    const resumed=field(extra,'¿Volvió a la actividad anterior?','select');
    for(const [v,t] of [['unknown','Sin observar'],['yes','Sí'],['no','No durante el fragmento']])option(resumed,v,t);
    const seconds=field(extra,'Segundos hasta retomar, si lo observaste');seconds.type='number';seconds.min='0';seconds.step='any';
    for(const [input,key] of [[opportunities,'opportunities'],[occurrences,'occurrences'],[distance,'distance'],[seconds,'seconds']])
      input.value=savedMeasure[key]??'';
    stimulus.value=savedMeasure.stimulus||'unknown';resumed.value=savedMeasure.resumed||'unknown';
    function toggleSeconds(){seconds.disabled=resumed.value!=='yes';if(seconds.disabled)seconds.value='';}
    resumed.onchange=toggleSeconds;toggleSeconds();
    if(situation)situation.onchange=()=>{
      const s=tailoredScenario(scenarioById(situation.value),active);
      question.querySelector('label').firstChild.textContent=s.question+' (opcional)';
      note.setAttribute('aria-label',s.question+' (opcional)');
      prompt.textContent=s.prompt;duration.textContent='Duración orientativa · '+s.duration;care.textContent=s.care;
      fillSigns(s.id,existing?.observation?.scenarioId===s.id?existing.observation.ownerSigns||[]:[]);
      const m=existing?.observation?.scenarioId===s.id?savedMeasure:{};
      fillBehaviors(s.id,m.behavior||'');
      for(const [input,key] of [[opportunities,'opportunities'],[occurrences,'occurrences'],[distance,'distance'],[seconds,'seconds']])
        input.value=m[key]??'';
      stimulus.value=m.stimulus||'unknown';stimulusDetail.value=m.stimulusDetail||'';resumed.value=m.resumed||'unknown';toggleSeconds();
    };
    const tools=el(f,'div','','tools'),msg=el(f,'p','','muted');msg.setAttribute('role','status');
    function observation(){
      if(date.value&&!validDay(date.value)){msg.textContent='Elige una fecha válida que no sea futura.';return null;}
      const s=scenarioById(situation?.value||scenario.id);
      const measured=normalizeOwnerMeasure({behavior:behavior.value,opportunities:opportunities.value,
        occurrences:occurrences.value,stimulus:stimulus.value,stimulusDetail:stimulusDetail.value,distance:distance.value,resumed:resumed.value,seconds:seconds.value});
      if(measured.error){extra.open=true;msg.textContent=measured.error;return null;}
      return {profileId:active.id,profileName:active.name,scenarioId:s.id,observedOn:date.value,notes:note.value.trim(),
        conditions:normalizeConditions(Object.fromEntries(Object.entries(conditionInputs).map(([k,v])=>[k,v.value]))),
        ownerSigns:[...signList.querySelectorAll('input:checked')].map(i=>i.value),measure:measured.value};
    }
    if(existing){
      const save=el(tools,'button','Guardar vínculo','primary');save.type='submit';
      async function returnFromLink(observation){
        const reopen=returnToReport&&existing.report;
        selection=null;linkId=null;returnToReport=false;
        if(reopen)await openSaved({...existing,observation},true);
        else await navigate('diary');
      }
      button(tools,'Quitar vínculo',async()=>{
        await db.patchClip(existing.id,{observation:null});await returnFromLink(null);
      },'subtle');
      f.onsubmit=async e=>{
        e.preventDefault();const o=observation();if(!o)return;save.disabled=true;
        try{
          o.fingerprint=existing.observation?.fingerprint||await fingerprintBlob(existing.blob);
          await db.patchClip(existing.id,{observation:o});
          await returnFromLink(o);
        }catch(err){msg.textContent='No se pudo vincular. '+err.message;save.disabled=false;}
      };
    }else{
      for(const [label,kind] of [['Grabar vídeo','video'],['Subir un vídeo','import']]){
        button(tools,label,async()=>{
          const o=observation();if(o)await startObservation(o,kind);
        },kind==='video'?'primary':'');
      }
      f.onsubmit=e=>e.preventDefault();
    }
    button(tools,'Cerrar',async()=>{selection=null;linkId=null;await render();});
  }
  function showItems(parent,scenario){
    for(const entry of scenario.items.slice().reverse()){
      const line=el(parent,'div','','plan-item');
      el(line,'strong',dateLabel(entry.day)+' · '+stateText[entry.state]);
      el(line,'p',entry.clip.name||'Vídeo','muted');
      button(line,entry.state==='reviewable'&&!entry.day?'Añadir fecha':entry.state==='pending'?'Analizar vídeo':'Abrir vídeo',
        ()=>entry.state==='reviewable'&&!entry.day?openLink(entry.clip.id):openSaved(entry.clip,!!entry.clip.report));
    }
  }
  function showPatterns(parent,scenario){
    const result=repeatedPatterns(scenario.items,c=>narrate(reviewedRows(c.rows||[],c.annotations||[],c.report?.targetId),{targetId:c.report?.targetId,name:active.name}));
    const owner=ownerPatterns(scenario);
    if(result.dayCount<2&&!owner.length)return;
    const box=el(parent,'div','','pattern-box');
    el(box,'strong','Comparación de días');
    for(const p of owner)el(box,'p','Según tus notas, en '+p.days.length+' días distintos marcaste «'+p.label+'».');
    if(result.dayCount<2)return;
    el(box,'strong','Señales estimadas en los vídeos');
    if(!result.patterns.length)el(box,'p','Todavía no aparecen señales repetidas comparables en días distintos.');
    for(const p of result.patterns)el(box,'p','En '+p.days.length+' de '+result.dayCount+' días con señales revisables aparece esta señal estimada · '+p.description+'.');
    el(box,'p','Las escenas y la cámara pueden variar. Revisa las imágenes y el contexto antes de sacar conclusiones.','muted');
  }
  let profileClips=new Map();
  function personalPanel(parent,personal){
    const panel=el(parent,'details','','plan-panel');
    el(panel,'summary','Perfil longitudinal de '+active.name);
    el(panel,'p','Compara señales y notas de días distintos. Las tendencias dependen de la situación y de la calidad de las grabaciones.','muted');
    el(panel,'p',personal.reviewedDays.length+' días con vídeo revisable · '+personal.situations+' situaciones.');
    for(const dim of personal.dimensions){
      if(!dim.notes.length&&!dim.video.length)continue;
      const box=el(panel,'details','','criterion-item');el(box,'summary',dim.name);
      for(const p of dimensionPatterns(dim)){
        el(box,'p','Repetición estimada · '+p.label+' · '+p.days+
          (p.measured?' de '+p.eligible+' días evaluables':' días con señal observada')+' · '+p.scenario+'.');
        el(box,'p',p.conditions,'muted');
      }
      const signs=new Map();
      for(const n of dim.notes){
        const label=ownerOptions(n.scenarioId).find(([k])=>k===n.sign)?.[1];if(!label)continue;
        const key=n.scenarioId+'|'+n.sign;
        const item=signs.get(key)||{label,scenario:n.scenario,days:new Set(),id:n.clipId};
        item.days.add(n.day);signs.set(key,item);
      }
      for(const n of [...signs.values()].sort((a,b)=>b.days.size-a.days.size).slice(0,5))
        el(box,'p','Según tus notas · '+n.label+' · '+n.scenario+' · '+n.days.size+' día(s).');
      const records=dim.video.slice().sort((a,b)=>b.day.localeCompare(a.day));
      for(const v of records.slice(0,5)){
        const row=el(box,'div','','story-moment');
        el(row,'p','Vídeo · '+dateLabel(v.day)+' · '+v.scenario+' · '+v.label+
          (v.eligible!==undefined?' · '+v.count+' de '+v.eligible+' '+v.unit:' · señal estimada')+'.');
        if(v.conditions)el(row,'p',v.conditions,'muted');
        const c=profileClips.get(v.clipId);
        if(c)button(row,'Abrir registro',()=>openSaved(c,!!c.report),'subtle');
      }
      if(records.length>5)el(box,'p','Hay más muestras en los registros de cada situación.','muted');
    }
    if(!personal.reviewedDays.length&&!personal.dimensions.some(d=>d.notes.length))
      el(panel,'p','Aún faltan registros vinculados para describir tendencias.','muted');
    el(panel,'p','Este perfil organiza evidencias de tu perro. El detector visual conserva sus pesos y puede equivocarse.','safety-note');
  }
  function criteriaPanel(parent,plan){
    const panel=el(parent,'details','','plan-panel criteria-panel');
    el(panel,'summary','Perfil de criterios observables');
    el(panel,'p','Consulta las medidas y notas por dimensión. Las muestras del vídeo y las observaciones del dueño se muestran por separado.','muted');
    let ready=false;
    panel.ontoggle=()=>{
      if(!panel.open||ready)return;ready=true;
      const evidence=profileEvidence(plan);
      const clips=new Map(plan.flatMap(s=>s.items.map(e=>[e.clip.id,e.clip])));
      function source(parent,id){
        const clip=clips.get(id);if(clip)button(parent,'Abrir registro',()=>openSaved(clip,!!clip.report),'subtle');
      }
      for(const c of CRITERIA){
        const d=el(panel,'details','','criterion-item');el(d,'summary',c.name);
        el(d,'p',c.method,'muted');el(d,'p',c.description);
        const e=evidence[c.id];
        if(!e.days.size)el(d,'p','Sin registros comparables todavía.','muted');
        else el(d,'p',e.days.size+' día(s) con registros disponibles.','progress-label');
        const notes=new Map();
        for(const n of e.notes){
          const key=n.scenarioId+'|'+n.sign;
          const item=notes.get(key)||{label:ownerOptions(n.scenarioId).find(([v])=>v===n.sign)?.[1],scenario:n.scenario,days:new Set()};
          item.days.add(n.day);notes.set(key,item);
        }
        for(const n of notes.values())el(d,'p','Según tus notas · '+n.scenario+' · '+n.label+' en '+n.days.size+' día(s).');
        for(const m of e.counts){
          const label=ownerOptions(m.scenarioId).find(([v])=>v===m.behavior)?.[1]||m.behavior;
          const stim=STIMULI.find(([v])=>v===m.stimulus)?.[1]||'Sin indicar';
          const line=el(d,'div','','story-moment');
          el(line,'p','Según tus notas · '+dateLabel(m.day)+' · '+label+' · '+m.occurrences+' de '+m.opportunities+' oportunidades · '+stim+
            (m.distance!==null&&m.distance!==undefined?' · '+m.distance+' m aproximados':'')+
            (m.stimulusDetail?' · '+m.stimulusDetail:'')+'.');
          source(line,m.clipId);
        }
        for(const m of e.returns){
          const line=el(d,'div','','story-moment');
          el(line,'p','Según tus notas · '+dateLabel(m.day)+' · '+(m.resumed==='yes'?'retomó la actividad':'no retomó durante el fragmento')+
            (m.resumed==='yes'&&m.seconds!=null?' tras unos '+m.seconds+' s':'')+'.');
          source(line,m.clipId);
        }
        for(const a of e.audio)el(d,'p','Audio del entorno · '+dateLabel(a.day)+' · '+a.scenario+' · '+a.label+' en '+a.count+' de '+a.eligible+' muestras clasificadas. Fuente sin identificar.');
        for(const v of e.video){
          const text=v.eligible!==undefined?v.label+' · '+v.count+' de '+v.eligible+' '+v.unit:
            v.status==='change'?'Cambio postural tras una marca'+(v.returned!==null?' y retorno aproximado':' sin retorno observado en el tramo'):
              'Sin cambio postural suficiente en las muestras disponibles';
          const line=el(d,'div','','story-moment');
          el(line,'p','Vídeo · '+dateLabel(v.day)+' · '+v.scenario+' · '+text+'.');
          source(line,v.clipId);
        }
        el(d,'p',c.limit,'safety-note');
        for(const id of c.sources){
          const a=el(d,'a',SOURCES[id].name);a.href=SOURCES[id].url;a.target='_blank';a.rel='noopener';
          el(d,'br');
        }
      }
    };
  }
  async function render(){
    const token=++run;
    root.replaceChildren();el(root,'p','Abriendo el perfil…','muted');
    try{
      await load();const clips=await db.getClips();
      if(token!==run)return;
      root.replaceChildren();
      const profilePanel=el(root,'section','','plan-panel stack');
      const picker=field(profilePanel,'Perro seleccionado','select');
      for(const p of profiles)option(picker,p.id,p.name);
      picker.value=active.id;picker.onchange=async()=>{selectProfile(picker.value);await render();};
      el(profilePanel,'p',active.stage==='Sin indicar'?'Etapa de vida sin indicar':active.stage,'muted');
      profileForm(profilePanel,active);profileForm(profilePanel);
      if(linkId){
        const c=clips.find(x=>x.id===linkId&&isVideoClip(x));
        if(c){
          el(root,'p','Vídeo seleccionado · '+c.name,'muted');
          detail(root,scenarioById(c.observation?.scenarioId)||SCENARIOS[0],c);return;
        }
        linkId=null;
      }
      const plan=planFor(active,clips),personal=buildPersonalProfile(active,plan);
      profileClips=new Map(clips.map(c=>[c.id,c]));
      const suggestions=recommendations(plan,personal),next=suggestions[0]||nextStep(plan);
      const covered=plan.filter(s=>s.days.length>0),days=new Set(covered.flatMap(s=>s.days));
      const summary=el(root,'section','','plan-panel');
      el(summary,'h2','Lo que sabemos hasta ahora');
      if(covered.length){
        el(summary,'p','Hay señales para revisar en '+covered.length+' situación(es) y '+days.size+' día(s) distintos.');
        el(summary,'p',covered.map(s=>s.title).join(' · '),'muted');
      }else el(summary,'p','Todavía no hay vídeos con señales suficientes vinculados a este perfil. Empieza por una rutina sencilla.');
      el(summary,'p','Las observaciones describen escenas concretas. Para entender cambios, compara el contexto y tus notas.','muted');
      personalPanel(root,personal);
      criteriaPanel(root,plan);
      const intro=el(root,'section','','narration');
      el(intro,'p','SIGUIENTE PASO','eyebrow');
      if(next){
        el(intro,'h2',next.scenario.title);
        el(intro,'p',next.action==='review'?'Ya hay un vídeo pendiente de analizar o revisar. Empieza por ese registro.':next.scenario.prompt);
        if(next.reason)el(intro,'p',next.reason,'muted');
        button(intro,next.action==='review'?'Revisar registro':'Preparar vídeo',async()=>{
          if(next.action==='review'){
            const item=next.scenario.items.find(x=>['pending','review'].includes(x.state)||(x.state==='reviewable'&&!x.day));
            if(item?.state==='reviewable'&&!item.day)await openLink(item.clip.id);
            else if(item)await openSaved(item.clip,!!item.clip.report);
          }else{selection=next.scenario.id;await render();root.querySelector('.plan-detail')?.scrollIntoView({block:'start'});}
        },'primary');
        for(const suggestion of suggestions.slice(1)){
          const item=el(intro,'div','','story-moment');
          el(item,'strong',suggestion.scenario.title);el(item,'p',suggestion.reason,'muted');
          button(item,suggestion.action==='review'?'Revisar registro':'Preparar vídeo',async()=>{
            if(suggestion.action==='review'){
              const record=suggestion.scenario.items.find(x=>['pending','review'].includes(x.state)||(x.state==='reviewable'&&!x.day));
              if(record?.state==='reviewable'&&!record.day)await openLink(record.clip.id);
              else if(record)await openSaved(record.clip,!!record.clip.report);
            }else{selection=suggestion.scenario.id;await render();root.querySelector('.plan-detail')?.scrollIntoView({block:'start'});}
          },'subtle');
        }
      }else el(intro,'p','Has cubierto las sugerencias activas. Puedes añadir observaciones cuando surjan nuevas situaciones.');
      el(root,'h2','Situaciones para conocer a '+active.name);
      el(root,'p','Son objetivos orientativos. Repetir en días distintos ayuda a comparar situaciones. Las copias idénticas de hasta 64 MB se cuentan una vez. La cantidad de vídeos no establece un diagnóstico.','muted');
      if(selection){
        const s=plan.find(x=>x.id===selection);
        if(s){const holder=el(root,'div','','plan-detail');detail(holder,s);}
      }
      const filters=el(root,'div','','plan-panel stack');
      const search=field(filters,'Buscar una rutina');search.type='search';search.placeholder='Patinete, descanso, saludo…';
      const category=field(filters,'Filtrar por grupo','select');option(category,'','Todos los grupos');
      for(const [id,title] of GROUPS)option(category,id,title);
      const groups=[];
      for(const [id,title] of GROUPS){
        const group=el(root,'details','','plan-panel');
        const items=plan.filter(s=>routineMeta(s).group===id);
        el(group,'summary',title+' · '+items.length+' rutinas');
        group.open=id==='home';
        const cards=[];groups.push({group,cards,id});
        for(const s of items){
          const card=el(group,'section','','plan-panel');
          cards.push({card,search:(s.title+' '+s.prompt+' '+s.context).toLocaleLowerCase('es')});
          el(card,'h3',s.title);
          el(card,'p',s.skipped?'Omitida':s.days.length+' días revisables · '+s.suggestedDays+' sugeridos','progress-label');
          if(s.paused)el(card,'p',s.paused,'safety-note');
          if(!s.skipped&&!s.paused){
            el(card,'p',tailoredScenario(s,active).duration,'muted');
            if(s.pending)el(card,'p',s.pending+' registro(s) por analizar o revisar.','muted');
            if(s.duplicates)el(card,'p',s.duplicates+' copia(s) sin contar.','muted');
            const tools=el(card,'div','','tools');
            button(tools,'Preparar vídeo',async()=>{selection=s.id;await render();root.querySelector('.plan-detail')?.scrollIntoView({block:'start'});});
            button(tools,'Omitir',()=>setSkipped(s.id,true),'subtle');
          }else if(s.paused){
            el(card,'p','Puedes revisar los registros existentes.','muted');
          }else if(!(routineMeta(s).flags.includes('alone')&&active.alone==='no')){
            button(card,'Volver a incluir',()=>setSkipped(s.id,false),'subtle');
          }else el(card,'Puedes cambiar esta opción al editar el perfil.','muted');
          const insight=contextInsight(s);
          if(insight&&!s.paused)el(card,'p',insight,'safety-note');
          if(s.items.length){
            const details=el(card,'details');el(details,'summary','Registros y comparación');
            showItems(details,s);showPatterns(details,s);
          }
        }
      }
      function filterGroups(){
        const q=search.value.trim().toLocaleLowerCase('es');
        for(const {group,cards,id} of groups){
          let count=0;
          for(const item of cards){item.card.hidden=!!q&&!item.search.includes(q);if(!item.card.hidden)count++;}
          group.hidden=(!!category.value&&category.value!==id)||!count;
          if(q||category.value)group.open=!group.hidden;
          else group.open=id==='home';
        }
      }
      search.oninput=filterGroups;category.onchange=filterGroups;
      el(root,'p','Los perfiles y vídeos quedan en este navegador. Las señales son estimaciones experimentales. Ante cambios bruscos, dolor o riesgo de mordida, consulta con un veterinario o profesional de conducta cualificado.','muted');
    }catch(err){
      if(token!==run)return;
      root.replaceChildren();el(root,'p','No se pudo abrir la guía local. '+err.message);
      button(root,'Reintentar',render);
    }
  }
  async function openLink(id,fromReport=false){
    const c=(await db.getClips()).find(x=>x.id===id);
    const p=profiles.find(x=>x.id===c?.observation?.profileId);
    if(p){active=p;storeId(p.id);onProfileChange?.(p);}
    selection=null;linkId=id;returnToReport=fromReport;await navigate('plan');
  }
  async function comparisonFor(clip){
    const o=clip?.observation;if(!o?.profileId||!o.observedOn||!clip.report)return null;
    const allProfiles=await db.getProfiles(),profile=allProfiles.find(p=>p.id===o.profileId);
    const scenario=scenarioById(o.scenarioId);if(!profile||!scenario||!validDay(o.observedOn))return null;
    const plan=planFor(profile,await db.getClips()),personal=buildPersonalProfile(profile,plan);
    const clean=reviewedRows(clip.rows||[],clip.annotations||[],clip.report.targetId);
    return {name:profile.name,comparisons:compareToBaseline(personal,scenario,o.conditions,clean,clip.report,clip.id,o.observedOn)};
  }
  return {initialize,render,openLink,comparisonFor,getActive:()=>active,nameFor:id=>profiles.find(p=>p.id===id)?.name,clearSelection:()=>{selection=null;linkId=null;returnToReport=false;}};
}
