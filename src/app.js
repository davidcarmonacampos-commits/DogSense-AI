import {VERSION, summarize, timeLabel} from './analysis.js';
import {VisionSession, loadDetector, poseEngine, drawOverlay} from './vision.js';
import * as db from './storage.js';
import {audioClassifier} from './audio-classifier.js';
const $=id=>document.getElementById(id);
const video=$('video'),image=$('image'),overlay=$('overlay');
let page='home',phase='choice',mode='',epoch=0,stream=null,recording=null;
let clip=null,objectUrl=null,controller=null,liveSession=null,liveRows=[],liveStart=0,liveTimer=null,audioContext=null,analyser=null;
let marks=[],rows=[],lastSummary=null,poseOK=false;
const status=s=>{$('status').textContent=s;};
function action(label,fn,disabled=false){const b=$('primaryAction');b.textContent=label;b.onclick=fn;b.disabled=disabled;}
function setPhase(p,message){
  phase=p;$('choices').hidden=p!=='choice';$('workspace').hidden=p==='choice';
  $('mark').hidden=!['recording','live'].includes(p);
  $('markDetails').hidden=!['recording','live','review','done'].includes(p)||mode==='photo';
  $('report').hidden=p!=='done';$('progress').hidden=p!=='analyzing';
  $('download').hidden=!clip?.blob;
  if(message!==undefined)status(message);
}
function clearOverlay(){overlay.width=overlay.height=1;}
function stageSize(w,h){
  if(!w||!h)return;
  $('stage').style.aspectRatio=w+'/'+h;
  $('stage').style.width='min(100%, '+Math.round(window.innerHeight*.55*w/h)+'px)';
  $('stage').style.margin='0 auto';
}
function releaseUrl(){
  if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;
}
function stopStream(){
  if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;
  video.pause();video.srcObject=null;
  if(audioContext){audioContext.close().catch(()=>{});audioContext=null;analyser=null;}
}
function detachMedia(){
  stopStream();video.removeAttribute('src');video.load();
  image.removeAttribute('src');video.hidden=image.hidden=true;releaseUrl();clearOverlay();
}
function resetWorkspace(){
  epoch++;controller?.abort();controller=null;clearTimeout(liveTimer);liveTimer=null;
  detachMedia();clip=null;recording=null;marks=[];rows=[];lastSummary=null;liveRows=[];
  $('report').replaceChildren();$('marksList').replaceChildren();$('progress').value=0;
  $('file').value='';$('markLabel').value='';$('markTime').value='0';
  $('download').removeAttribute('href');$('download').removeAttribute('download');
  setPhase('choice','');
}
async function leave(){
  if(phase==='live')await finishLive();
  if(clip?.saved===false)offerDownload(clip);
  if(recording){
    const r=recording;status('Guardando la grabación antes de salir…');
    try{const item=await stopRecording(r);if(!item.saved)offerDownload(item);}
    catch(e){status(e.message);}
  }
  resetWorkspace();
}
async function navigate(id){
  if(!['home','capture','diary','guide','settings'].includes(id))return;
  if(page==='capture')await leave();
  page=id;
  document.querySelectorAll('.page').forEach(el=>{el.hidden=el.id!==id;});
  document.querySelectorAll('.bottom [data-page]').forEach(b=>{
    if(b.dataset.page===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  window.scrollTo({top:0,behavior:'auto'});
  if(id==='diary')await renderDiary();
}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>void navigate(b.dataset.page)));
document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',async()=>{
  if(page!=='capture')await navigate('capture');
  if(b.dataset.action==='import'){$('file').value='';$('file').click();}
  else await openCamera(b.dataset.action);
}));
$('cancel').onclick=async()=>{
  if(phase==='analyzing'){controller?.abort();poseEngine.close();audioClassifier.close();return;}
  if(recording){await finishRecording();return;}
  if(phase==='live'){await finishLive();return;}
  await leave();
};
function setCamera(){
  video.hidden=false;image.hidden=true;
  video.onloadedmetadata=()=>stageSize(video.videoWidth,video.videoHeight);
  video.srcObject=stream;video.muted=true;
  return video.play();
}
async function openCamera(type){
  if(phase!=='choice')return;
  const token=++epoch;mode=type;clip=null;marks=[];rows=[];
  setPhase('opening','Solicitando acceso a la cámara…');
  action('Abriendo cámara…',null,true);
  try{
    if(!navigator.mediaDevices?.getUserMedia)throw Error('La cámara requiere una conexión HTTPS compatible.');
    const media=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:$('audio').checked});
    if(token!==epoch){media.getTracks().forEach(t=>t.stop());return;}
    stream=media;video.controls=false;await setCamera();
    if(token!==epoch)return;
    if(type==='live'){await startLive();return;}
    setPhase('camera',type==='photo'?'Encuadra a Mica para hacer la foto.':'Encuadra a Mica y empieza a grabar.');
    action(type==='photo'?'Hacer foto':'● Empezar grabación',type==='photo'?takePhoto:startRecording);
  }catch(e){
    if(token!==epoch)return;
    stopStream();setPhase('error','No se pudo abrir la cámara. Revisa los permisos o importa un archivo. '+e.message);
    action('Volver a opciones',()=>void leave());
  }
}
function offerDownload(item){
  if(!item?.blob)return;
  const a=document.createElement('a');a.href=URL.createObjectURL(item.blob);a.download=item.name;a.textContent='Descargar '+item.name;
  a.className='button';document.body.append(a);a.scrollIntoView({block:'center'});
  setTimeout(()=>{if(!a.isConnected)URL.revokeObjectURL(a.href);},600000);
}
function downloadLink(item){
  const a=$('download');
  if(!item?.blob||!objectUrl){a.hidden=true;return;}
  a.href=objectUrl;a.download=item.name||'DogSense';a.hidden=false;
}
function showClip(item,notice='Listo para analizar.'){
  clip=item;mode=item.blob?.type?.startsWith('image/')||/\.(jpe?g|png|heic|webp)$/i.test(item.name||'')?'photo':'video';
  marks=(item.marks||[]).slice();rows=[];lastSummary=null;detachMedia();
  if(item.blob){
    objectUrl=URL.createObjectURL(item.blob);
    if(mode==='photo'){
      image.hidden=false;image.onload=()=>stageSize(image.naturalWidth,image.naturalHeight);image.src=objectUrl;
    }else{
      video.hidden=false;video.controls=true;video.onloadedmetadata=()=>stageSize(video.videoWidth,video.videoHeight);video.src=objectUrl;video.load();
    }
  }
  setPhase('review',notice);downloadLink(item);renderMarks();
  action('Analizar resultado',()=>void analyzeClip());
}
async function persist(item){
  try{await db.putClip(item);return true;}catch{return false;}
}
async function acceptFile(file){
  const token=++epoch;
  mode='import';setPhase('saving','Guardando el original en el diario…');action('Guardando…',null,true);
  const item={id:db.makeId(),date:Date.now(),name:file.name||'DogSense',blob:file,context:$('context').value,marks:[]};
  const saved=await persist(item);item.saved=saved;
  if(token!==epoch){if(!saved)offerDownload(item);return;}
  showClip(item,saved?'Original guardado en el diario. Puedes analizarlo.':'No se pudo guardar en el diario. Descarga una copia antes de salir.');
}
$('file').onchange=()=>{
  const f=$('file').files[0];if(!f)return;
  if(!f.type.startsWith('image/')&&!f.type.startsWith('video/')&&!/\.(mp4|mov|webm|m4v|jpe?g|png|heic|webp)$/i.test(f.name)){
    setPhase('choice','');$('modelStatus').textContent='Formato no reconocido. Selecciona una foto o un vídeo.';return;
  }
  void acceptFile(f);
};
function recorderMime(){
  if(!globalThis.MediaRecorder)return '';
  for(const m of ['video/mp4','video/webm;codecs=vp8,opus','video/webm;codecs=vp8','video/webm']){
    if(MediaRecorder.isTypeSupported?.(m))return m;
  }
  return '';
}
async function startRecording(){
  if(!stream||recording)return;
  if(!globalThis.MediaRecorder){status('Este navegador no permite grabar aquí. Importa un vídeo de la cámara del dispositivo.');return;}
  const token=epoch,mime=recorderMime(),id=db.makeId(),date=Date.now();
  $('primaryAction').disabled=true;
  let rec;
  try{rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);}
  catch(e){$('primaryAction').disabled=false;status('No se pudo iniciar la grabación. '+e.message);return;}
  const actualMime=rec.mimeType||mime||'video/webm';
  const name='Mica-'+new Date(date).toISOString().replace(/[:.]/g,'-')+(actualMime.includes('mp4')?'.mp4':'.webm');
  const draft={id,date,name,mime:actualMime,context:$('context').value,marks:[]};
  let durable=true;
  try{await db.putDraft(draft);}catch{durable=false;}
  if(token!==epoch){if(durable)void db.deleteDraft(id).catch(()=>{});return;}
  const state={rec,draft,chunks:[],queue:Promise.resolve(),durable,start:Date.now(),finished:null};
  state.finished=new Promise(resolve=>{
    rec.ondataavailable=e=>{
      if(!e.data.size)return;
      const index=state.chunks.length;state.chunks.push(e.data);
      if(state.durable)state.queue=state.queue.then(()=>db.putChunk(id,index,e.data)).catch(()=>{state.durable=false;});
    };
    rec.onstop=async()=>{
      await state.queue;
      const blob=new Blob(state.chunks,{type:actualMime});
      const item={id,date,name,blob,context:draft.context,marks:draft.marks};
      let saved=false;
      try{await db.finishDraft(item);saved=true;}catch{saved=await persist(item);}
      resolve({...item,saved});
    };
    rec.onerror=()=>{try{if(rec.state==='recording')rec.stop();}catch{}};
  });
  try{rec.start(2000);recording=state;marks=draft.marks;
    setPhase('recording',state.durable?'● Grabando · 0:00':'● Grabando. El guardado incremental no está disponible.');
    action('■ Terminar vídeo',()=>void finishRecording());tickRecording(state);
    state.finished.then(item=>{if(recording===state&&phase==='recording')void finishRecording(item);});
  }catch(e){$('primaryAction').disabled=false;if(durable)void db.deleteDraft(id).catch(()=>{});status('No se pudo iniciar la grabación. '+e.message);}
}
function tickRecording(state){
  if(recording!==state||phase!=='recording')return;
  status('● Grabando · '+timeLabel((Date.now()-state.start)/1000)+(state.durable?'':' · guardado incremental no disponible'));
  setTimeout(()=>tickRecording(state),500);
}
async function stopRecording(state){
  if(state.rec.state==='recording'||state.rec.state==='paused')state.rec.stop();
  return await state.finished;
}
async function finishRecording(already){
  const state=recording;if(!state)return;
  const token=epoch;setPhase('saving','Guardando el vídeo en el diario…');action('Guardando…',null,true);
  const item=already||await stopRecording(state);
  if(token!==epoch)return;
  recording=null;showClip(item,item.saved?'Vídeo guardado. Pulsa Analizar resultado.':'No se pudo guardar en el diario. Descarga el original antes de salir.');
}
async function takePhoto(){
  if(!video.videoWidth)return;
  const c=document.createElement('canvas');c.width=video.videoWidth;c.height=video.videoHeight;
  c.getContext('2d').drawImage(video,0,0);
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',.92));if(!blob){status('No se pudo capturar la foto.');return;}
  const token=epoch,item={id:db.makeId(),date:Date.now(),name:'Mica-'+Date.now()+'.jpg',blob,context:$('context').value,marks:[]};
  const saved=await persist(item);item.saved=saved;if(token!==epoch){if(!saved)offerDownload(item);return;}
  showClip(item,saved?'Foto guardada. Puedes analizarla.':'Foto disponible para descargar.');
}
function waitEvent(el,name,signal,timeout=20000){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('Cancelado','AbortError'));return;}
    const clean=()=>{clearTimeout(timer);el.removeEventListener(name,ok);el.removeEventListener('error',bad);signal?.removeEventListener('abort',abort);};
    const ok=()=>{clean();resolve();},bad=()=>{clean();reject(Error('El navegador no pudo decodificar este archivo.'));};
    const abort=()=>{clean();reject(new DOMException('Cancelado','AbortError'));};
    const timer=setTimeout(()=>{clean();reject(Error('Tiempo de lectura agotado.'));},timeout);
    el.addEventListener(name,ok,{once:true});el.addEventListener('error',bad,{once:true});signal?.addEventListener('abort',abort,{once:true});
  });
}
function check(signal){if(signal.aborted)throw new DOMException('Cancelado','AbortError');}
function abortable(promise,signal){
  check(signal);
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(new DOMException('Cancelado','AbortError'));
    signal.addEventListener('abort',abort,{once:true});
    promise.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
  });
}
async function decodeAudio(blob,duration){
  if(blob.size>80*1024*1024||duration>180||!globalThis.OfflineAudioContext)return null;
  try{
    const ctx=new OfflineAudioContext(1,1,16000);
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  }catch{return null;}
}
function audioLevel(buffer,time){
  if(!buffer)return null;
  const samples=buffer.getChannelData(0),start=Math.max(0,Math.floor((time-.12)*buffer.sampleRate));
  const end=Math.min(samples.length,start+Math.floor(.24*buffer.sampleRate));
  if(end<=start)return null;
  let sum=0;for(let i=start;i<end;i++)sum+=samples[i]*samples[i];
  return 20*Math.log10(Math.max(1e-6,Math.sqrt(sum/(end-start))));
}
async function seek(t,signal){
  check(signal);
  if(video.readyState<2)await waitEvent(video,'loadeddata',signal);
  if(Math.abs(video.currentTime-t)<.025)return;
  const ready=waitEvent(video,'seeked',signal);video.currentTime=t;await ready;check(signal);
}
async function scanContinuous(vision,signal,pose,consume){
  await video.play();
  let next=0,lastPosition=-1,lastAdvance=Date.now(),count=0;
  try{
    while(!video.ended){
      check(signal);
      const t=video.currentTime;
      if(t>lastPosition){lastPosition=t;lastAdvance=Date.now();}
      if(Date.now()-lastAdvance>20000)throw Error('La reproducción no avanza.');
      if(t>=next&&video.readyState>=2){
        video.pause();await consume(await vision.analyze(video,t,{pose}));check(signal);
        if(++count>=3600)throw Error('Se alcanzó el límite de muestras para un vídeo sin duración conocida.');
        next=t+1.5;await video.play();lastAdvance=Date.now();
      }else await new Promise(r=>setTimeout(r,120));
    }
    return Number.isFinite(video.currentTime)?video.currentTime:lastPosition;
  }finally{video.pause();}
}
async function analyzeClip(){
  if(!clip?.blob||phase==='analyzing')return;
  const current=clip,token=epoch;
  controller?.abort();controller=new AbortController();const signal=controller.signal;
  video.controls=false;video.pause();rows=[];lastSummary=null;
  setPhase('analyzing','Preparando el motor de visión…');action('Analizando…',null,true);
  $('cancel').textContent='Cancelar análisis';$('progress').value=0;
  let audioPromise=null,pose=false,duration=0;
  try{
    await abortable(loadDetector(),signal);check(signal);
    if($('pose').checked){
      try{await abortable(poseEngine.load(n=>status('Preparando modelo corporal · '+n+' %')),signal);pose=true;}
      catch(e){status('Modelo corporal no disponible. Se usará detección visual.');}
    }
    check(signal);
    const vision=new VisionSession();
    const consume=async row=>{
      check(signal);rows.push(row);drawOverlay(overlay,row);
      if(row.poseError){pose=false;status('Análisis corporal interrumpido. Se continúa con detección.');}
    };
    if(mode==='photo'){
      if(!image.complete)await waitEvent(image,'load',signal);
      await consume(await vision.analyze(image,0,{pose}));
      duration=0;
    }else{
      if(video.readyState<1)await waitEvent(video,'loadedmetadata',signal);
      duration=video.duration;
      stageSize(video.videoWidth,video.videoHeight);
      audioPromise=decodeAudio(current.blob,duration);
      if(Number.isFinite(duration)&&duration>0){
        const count=Math.min(120,Math.max(1,Math.ceil(duration/1.5)));
        for(let i=0;i<count;i++){
          const t=Math.min(Math.max(0,duration-.04),(i+.5)*duration/count);
          await seek(t,signal);
          const row=await vision.analyze(video,t,{pose});check(signal);await consume(row);
          $('progress').value=(i+1)/count;status('Analizando vídeo · '+Math.round(100*(i+1)/count)+' %');
        }
      }else{
        status('Vídeo sin duración conocida. Analizando durante la reproducción…');
        duration=await scanContinuous(vision,signal,pose,consume);
      }
      const audio=await abortable(audioPromise,signal);check(signal);
      for(const row of rows)row.audioDb=audioLevel(audio,row.time);
      if(audio&&$('soundModel').checked){
        try{
          status('Preparando el modelo acústico…');await abortable(audioClassifier.load(),signal);
          for(let i=0;i<rows.length;i++){
            check(signal);rows[i].soundTags=await abortable(audioClassifier.classify(audio,rows[i].time),signal);
            status('Analizando sonidos · '+Math.round(100*(i+1)/rows.length)+' %');
          }
        }catch(e){check(signal);status('La clasificación acústica no está disponible.');}
      }
    }
    check(signal);
    if(token!==epoch)return;
    const summary=summarize(rows,{duration,marks,kind:mode});lastSummary=summary;
    const report={...summary,context:current.context||$('context').value,createdAt:Date.now(),poseUsed:pose};
    current.report=report;current.rows=rows;current.marks=marks;
    try{await db.patchClip(current.id,{report,rows,marks});}
    catch{status('Informe disponible en pantalla. No se pudo actualizar el diario.');}
    if(token!==epoch||signal.aborted)return;
    setPhase('done','Análisis terminado.');renderReport(report);
    video.controls=mode==='video';action('Nueva observación',()=>void leave());
  }catch(e){
    if(token!==epoch)return;
    if(e.name==='AbortError'||signal.aborted){
      setPhase('review','Análisis cancelado. El original sigue disponible.');
    }else setPhase('review','No se pudo completar el análisis. '+e.message);
    action('Reintentar análisis',()=>void analyzeClip());
  }finally{
    if(token===epoch){$('cancel').textContent='Volver';video.pause();controller=null;}
  }
}
function addText(parent,tag,text,cls){
  const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;parent.append(el);return el;
}
function renderMarks(){
  const list=$('marksList');list.replaceChildren();
  for(const m of marks)addText(list,'li',timeLabel(m.time)+' · '+m.label);
}
function addMark(time,label){
  if(!Number.isFinite(time)||time<0)return;
  marks.push({time,label:label||'Estímulo marcado por el usuario'});marks.sort((a,b)=>a.time-b.time);renderMarks();
  if(recording&&recording.durable){recording.draft.marks=marks;void db.putDraft(recording.draft).catch(()=>{});}
  if(clip){
    clip.marks=marks;void db.patchClip(clip.id,{marks}).catch(()=>{});
    if(lastSummary){
      const updated=summarize(clip.rows||rows,{duration:lastSummary.duration,marks,kind:lastSummary.kind});
      lastSummary={...lastSummary,...updated};clip.report=lastSummary;
      void db.patchClip(clip.id,{report:lastSummary}).catch(()=>{});renderReport(lastSummary);
    }
  }
}
$('mark').onclick=()=>{
  const t=phase==='recording'?(Date.now()-recording.start)/1000:phase==='live'?(Date.now()-liveStart)/1000:0;
  addMark(t,'Estímulo marcado por el usuario');status('Estímulo marcado en '+timeLabel(t)+'.');
};
$('addMark').onclick=()=>{
  const t=Number($('markTime').value),label=$('markLabel').value.trim();
  if(!label||!Number.isFinite(t)||t<0)return;
  const duration=lastSummary?.duration;
  if(duration&&t>duration){status('El momento supera la duración del vídeo.');return;}
  addMark(t,label);$('markLabel').value='';
};
function renderReport(report){
  const root=$('report');root.replaceChildren();root.hidden=false;
  addText(root,'h2','Así se ha comportado Mica');
  const usable=report.phases.filter(p=>p.signals.length);
  const fraction=report.frames?report.single/report.frames:0;
  let intro;
  if(!report.frames||fraction<.5)intro='El perro no se ha localizado con suficiente continuidad. La conducta queda sin determinar.';
  else if(!usable.length)intro='Se ha localizado al perro en buena parte de las imágenes muestreadas. Las señales anatómicas disponibles no permiten interpretar su estado.';
  else{
    const labels=[...new Set(usable.flatMap(p=>p.signals.map(s=>s.label)))];
    intro='En las imágenes evaluables se estima '+labels.join(' y ')+'.';
    if(labels.some(s=>s.includes('persona')))intro+=' Esta orientación es compatible con atención hacia alguien. La mirada exacta y la intención siguen siendo inciertas.';
    else intro+=' Estas posiciones se estiman en dos dimensiones y dependen del ángulo de cámara.';
  }
  addText(root,'p',intro);
  if(report.kind!=='photo'){
    addText(root,'h3','Evolución por fases');
    for(const p of report.phases){
      let t=timeLabel(p.start)+'–'+timeLabel(p.end);
      const box=addText(root,'div','', 'phase');addText(box,'strong',t);
      if(p.single/p.count<.5)addText(box,'p','Seguimiento insuficiente o ambiguo.');
      else if(p.signals.length)addText(box,'p','Se estima '+p.signals.map(s=>s.label).join(' y ')+'.');
      else addText(box,'p','Sin señales anatómicas repetidas suficientes.');
      if(p.change!==null&&p.change>.18)addText(box,'p','La configuración corporal estimada cambia entre varias muestras.');
      if(p.change!==null&&p.change<.08)addText(box,'p','La configuración corporal estimada varía poco entre muestras.');
      if(p.audioDb!==null)addText(box,'small','Nivel sonoro relativo medido en este intervalo.');
      if(p.sounds?.length)addText(box,'p','Sonidos compatibles con '+p.sounds.join(', ')+'. La fuente no está identificada.');
    }
  }
  if(report.events?.length){
    addText(root,'h3','Estímulos anotados');
    const ul=addText(root,'ul','');
    for(const m of report.events)addText(ul,'li',timeLabel(m.time)+' · '+m.label);
    for(const r of report.responses||[]){
      const text=r.change===null?'No hay comparación corporal suficiente.':
        'Cambio corporal estimado a '+timeLabel(r.change)+(r.recovery!==null?', con retorno aproximado a la configuración previa a '+timeLabel(r.recovery):'; sin retorno confirmado.');
      addText(root,'p',timeLabel(r.time)+' · '+text);
    }
    addText(root,'p','Las marcas son humanas. La proximidad temporal no demuestra que el estímulo causara el cambio.');
  }
  addText(root,'p','La identidad del perro no se verifica automáticamente. No se puede confirmar tranquilidad, miedo, frustración ni contacto físico a partir de estas estimaciones.','muted');
  const detail=addText(root,'details','');addText(detail,'summary','Detalle técnico y revisión');
  addText(detail,'p','Versión '+report.version+' · '+report.frames+' muestras · '+report.single+' con un perro · '+report.multiple+' con varios · '+report.poseCount+' con pose estimada.');
  addText(detail,'p','Los identificadores son temporales. Las reglas corporales son experimentales y los valores del modelo no son probabilidades calibradas. El sonido no se clasifica por tipo.');
  const reviewLabel=addText(detail,'label','Interpretación del revisor');
  const review=document.createElement('select');
  for(const name of ['Sin clasificar','Reposo','Atención','Juego','Incomodidad','Otra']){const o=document.createElement('option');o.textContent=name;review.append(o);}
  review.value=clip?.review?.label||'Sin clasificar';reviewLabel.append(review);
  const label=addText(detail,'label','Observación o corrección');
  const input=document.createElement('textarea');input.rows=3;input.value=clip?.notes||'';input.placeholder='Añade contexto si lo deseas';label.append(input);
  const save=addText(detail,'button','Guardar nota');save.onclick=async()=>{
    if(!clip)return;clip.notes=input.value;clip.review={label:review.value,source:'revisor',date:Date.now()};
    try{await db.patchClip(clip.id,{notes:input.value,review:{label:review.value,source:'revisor',date:Date.now()}});status('Nota guardada.');}
    catch{status('No se pudo guardar la nota en este dispositivo.');}
  };
  const exportReport=addText(detail,'button','Exportar informe');
  exportReport.onclick=()=>downloadItem({name:'DogSense-informe-'+Date.now()+'.json',
    blob:new Blob([JSON.stringify({report,notes:clip?.notes||'',review:clip?.review||null,rows:clip?.rows||[]},null,2)],{type:'application/json'})});
}
async function startLive(){
  mode='live';liveStart=Date.now();liveRows=[];marks=[];
  liveSession=new VisionSession();const token=epoch;
  if(stream?.getAudioTracks().length){
    try{
      audioContext=new (window.AudioContext||window.webkitAudioContext)();
      analyser=audioContext.createAnalyser();analyser.fftSize=1024;
      audioContext.createMediaStreamSource(stream).connect(analyser);await audioContext.resume();
    }catch{analyser=null;}
  }
  if(token!==epoch)return;
  setPhase('live','Observando en directo. Preparando visión…');
  action('■ Parar observación',()=>void finishLive());
  const run=async()=>{
    if(token!==epoch||phase!=='live')return;
    if(document.hidden){liveTimer=setTimeout(run,1200);return;}
    try{
      const t=(Date.now()-liveStart)/1000;
      const r=await liveSession.analyze(video,t,{pose:poseOK&&$('pose').checked});
      if(token!==epoch||phase!=='live')return;
      if(r.poseError){poseOK=false;status('Modelo corporal interrumpido. Continúa la detección.');}
      if(analyser){
        const a=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(a);
        r.audioDb=20*Math.log10(Math.max(1e-6,Math.sqrt(a.reduce((s,x)=>s+x*x,0)/a.length)));
      }
      liveRows.push(r);if(liveRows.length>1200)liveRows.shift();drawOverlay(overlay,r);
      status('Observando · '+timeLabel(t)+' · '+(r.dogs.length?r.dogs.length+' perro(s) detectado(s)':'sin detección'));
      liveTimer=setTimeout(run,1500);
    }catch(e){if(token===epoch&&phase==='live'){
      status('No se pudo analizar la cámara. '+e.message);liveTimer=setTimeout(run,4000);
    }}
  };
  if($('pose').checked){
    try{await poseEngine.load(n=>status('Preparando modelo corporal · '+n+' %'));poseOK=true;}
    catch{poseOK=false;status('Modelo corporal no disponible.');}
  }
  if(token===epoch&&phase==='live')void run();
}
async function finishLive(){
  if(phase!=='live')return;
  clearTimeout(liveTimer);const duration=(Date.now()-liveStart)/1000;
  stopStream();clearOverlay();
  const report={...summarize(liveRows,{duration,marks,kind:'live'}),context:$('context').value,createdAt:Date.now(),poseUsed:poseOK};
  const item={id:db.makeId(),date:Date.now(),name:'Observación en directo',context:report.context,marks,report,rows:liveRows};
  clip=item;lastSummary=report;
  setPhase('done','Observación finalizada.');action('Nueva observación',()=>void leave());renderReport(report);
  if(!await persist(item))status('No se pudo guardar la observación en el diario.');
}
$('soundModel').onchange=()=>{
  $('modelStatus').textContent=$('soundModel').checked?'La clasificación se activará al analizar un vídeo con audio.':'Clasificación acústica desactivada.';
  if(!$('soundModel').checked)audioClassifier.close();
};
$('pose').onchange=async()=>{
  if(!$('pose').checked){poseOK=false;poseEngine.close();$('modelStatus').textContent='Análisis corporal desactivado.';return;}
  $('modelStatus').textContent='Preparando modelo corporal…';
  try{
    await poseEngine.load(n=>{$('modelStatus').textContent='Descargando modelo corporal · '+n+' %';});
    if($('pose').checked){poseOK=true;$('modelStatus').textContent='Modelo corporal preparado.';}
  }catch(e){
    $('pose').checked=false;poseOK=false;$('modelStatus').textContent='No se pudo preparar el modelo. Puedes reintentarlo. '+e.message;
  }
};
function downloadItem(item){
  if(!item.blob)return;
  const u=URL.createObjectURL(item.blob),a=document.createElement('a');a.href=u;a.download=item.name||'DogSense';
  a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);
}
async function openSaved(item,reportOnly){
  await navigate('capture');
  if(item.blob)showClip(item,'Original recuperado del diario.');
  else {clip=item;mode='live';marks=(item.marks||[]).slice();setPhase('review','Observación recuperada.');}
  if(reportOnly&&item.report?.version===VERSION){
    lastSummary=item.report;rows=item.rows||[];setPhase('done','Informe recuperado.');renderMarks();renderReport(item.report);
    action('Nueva observación',()=>void leave());
  }else if(!item.blob){
    setPhase('done','Observación sin vídeo.');action('Nueva observación',()=>void leave());
    if(item.report)renderReport(item.report);
  }
}
async function renderDiary(){
  const root=$('diaryList');root.replaceChildren();addText(root,'p','Abriendo el diario…');
  try{
    const [clips,drafts]=await Promise.all([db.getClips(),db.getDrafts()]);
    if(page!=='diary')return;
    root.replaceChildren();
    for(const d of drafts.sort((a,b)=>b.date-a.date)){
      const box=addText(root,'div','','entry');addText(box,'strong','Grabación interrumpida');
      addText(box,'p',new Date(d.date).toLocaleString('es-ES'));
      const b=addText(box,'button','Recuperar fragmentos');
      b.onclick=async()=>{b.disabled=true;try{await db.recoverDraft(d);await renderDiary();}
        catch(e){b.disabled=false;addText(box,'p',e.message);}};
      const del=addText(box,'button','Eliminar borrador');
      del.onclick=async()=>{if(confirm('¿Eliminar estos fragmentos locales?')){await db.deleteDraft(d.id);await renderDiary();}};
    }
    for(const item of clips.sort((a,b)=>b.date-a.date)){
      const box=addText(root,'div','','entry');addText(box,'strong',item.name||'Observación');
      addText(box,'p',new Date(item.date).toLocaleString('es-ES')+' · '+(item.context||'Sin contexto'));
      const tools=addText(box,'div','','tools');
      if(item.report){const b=addText(tools,'button','Ver informe');b.onclick=()=>void openSaved(item,true);}
      if(item.blob){
        const b=addText(tools,'button','Abrir / analizar');b.onclick=()=>void openSaved(item,false);
        const dl=addText(tools,'button','Descargar');dl.onclick=()=>downloadItem(item);
      }
      const del=addText(tools,'button','Eliminar');
      del.onclick=async()=>{if(confirm('¿Eliminar este elemento del diario local?')){await db.deleteClip(item.id);await renderDiary();}};
    }
    const legacy=[];
    for(const key of ['mica','dog-validation-v5']){
      try{const values=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(values))for(const value of values)legacy.push({key,value});}catch{}
    }
    if(legacy.length){
      const section=addText(root,'details','');addText(section,'summary','Anotaciones de versiones anteriores');
      for(const {key,value} of legacy){
        const row=addText(section,'div','','phase');
        addText(row,'strong',String(value.date||'Registro anterior'));
        addText(row,'p',typeof value.note==='string'?value.note:JSON.stringify(value));
        if(value.report)addText(row,'pre',JSON.stringify(value.report,null,2));
      }
      const exportButton=addText(section,'button','Exportar registros anteriores');
      exportButton.onclick=()=>downloadItem({blob:new Blob([JSON.stringify(legacy,null,2)],{type:'application/json'}),name:'DogSense-registros-anteriores.json'});
    }
    if(!clips.length&&!drafts.length&&!legacy.length)addText(root,'p','Todavía no hay observaciones guardadas.');
  }catch(e){root.replaceChildren();addText(root,'p','No se pudo abrir el diario. '+e.message);}
}
function avatar(){
  let data=null;try{data=localStorage.getItem('dogsense-avatar');}catch{}
  const preview=$('avatarPreview'),button=document.querySelector('.avatar');
  button.replaceChildren();preview.hidden=!data;
  if(data){preview.src=data;const img=document.createElement('img');img.src=data;img.alt='';button.append(img);}
  else{preview.removeAttribute('src');button.textContent='M';}
}
$('avatarFile').onchange=async()=>{
  const f=$('avatarFile').files[0];if(!f)return;
  const u=URL.createObjectURL(f);
  try{
    const im=new Image();im.src=u;await im.decode();
    const c=document.createElement('canvas'),s=Math.min(1,300/Math.max(im.width,im.height));
    c.width=Math.max(1,Math.round(im.width*s));c.height=Math.max(1,Math.round(im.height*s));
    c.getContext('2d').drawImage(im,0,0,c.width,c.height);localStorage.setItem('dogsense-avatar',c.toDataURL('image/jpeg',.8));avatar();
  }catch{alert('No se pudo guardar la foto de perfil.');}finally{URL.revokeObjectURL(u);}
};
$('removeAvatar').onclick=()=>{try{localStorage.removeItem('dogsense-avatar');}catch{}avatar();};
window.addEventListener('beforeunload',e=>{if(recording){e.preventDefault();e.returnValue='';}});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&recording)void finishRecording();
});
window.addEventListener('pagehide',()=>{
  if(recording&&recording.rec.state==='recording')try{recording.rec.stop();}catch{}
  stopStream();
});
video.addEventListener('play',()=>{if(phase==='done'||phase==='review')clearOverlay();});
function showNearbyOverlay(){
  if(phase!=='done'||!video.paused||!rows.length)return;
  const nearest=rows.reduce((a,b)=>Math.abs(a.time-video.currentTime)<Math.abs(b.time-video.currentTime)?a:b);
  if(Math.abs(nearest.time-video.currentTime)<.35)drawOverlay(overlay,nearest);else clearOverlay();
}
video.addEventListener('seeked',showNearbyOverlay);
video.addEventListener('pause',showNearbyOverlay);
avatar();
document.querySelector('.bottom [data-page="home"]').setAttribute('aria-current','page');
