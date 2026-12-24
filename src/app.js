import {VERSION, summarize, timeLabel, samplePlan} from './analysis.js?v=0.34';
import {VisionSession, loadDetector, poseEngine, drawOverlay} from './vision.js?v=0.34';
import * as db from './storage.js?v=0.34';
import {audioClassifier} from './audio-classifier.js?v=0.34';
import {narrate,storyTime} from './narrator.js?v=0.34';
import {createPlanUI,isVideoClip} from './plan-ui.js?v=0.34';
import {scenarioById,fingerprintBlob,contextualReading,visualReading,ownerLabel} from './observation-plan.js?v=0.34';
import {SOURCES,STIMULI,measureAcoustics,measureBehavior,markedSequences,interpretEvidence,reviewedRows} from './behavior-criteria.js?v=0.34';
import {detectorEngine} from './detector.js?v=0.34';
import {sceneDetector} from './scene-detector.js?v=0.34';
import {SCENE_LABELS} from './scene-evidence.js?v=0.34';
import {selectSceneRows} from './scene-sampling.js?v=0.34';
import {mergeTracks,restoreTracks} from './track-links.js?v=0.34';
import {professionalReading} from './coach-reading.js?v=0.34';
import {coachEndpoint,coachStatus,captureCoachFrames,requestCoach,requestCoachQuestion} from './coach-client.js?v=0.34';
import {trackReference,confirmedReferences,suggestIdentity} from './identity-reference.js?v=0.34';
async function timedCoach(signal,work){
  const child=new AbortController();
  const cancel=()=>child.abort();
  if(signal.aborted)cancel();else signal.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,95000);
  try{return await work(child.signal);}
  catch(e){if(child.signal.aborted&&!signal.aborted)throw Error('El servicio tardó demasiado.');throw e;}
  finally{clearTimeout(timer);signal.removeEventListener('abort',cancel);}
}
const $=id=>document.getElementById(id);
const video=$('video'),image=$('image'),overlay=$('overlay');
let page='home',phase='choice',mode='',epoch=0,stream=null,recording=null;
let clip=null,objectUrl=null,controller=null,liveSession=null,liveRows=[],liveStart=0,liveTimer=null,audioContext=null,analyser=null;
let marks=[],rows=[],lastSummary=null,poseOK=false,manualSeed=null,selecting=false,dragStart=null;
let speechRun=0,activeDog={name:'Mica'},pendingObservation=null,reportCoachController=null;
function guidedBanner(o){
  const box=$('guidedBanner');box.replaceChildren();box.hidden=!o;
  if(!o)return;
  const s=scenarioById(o.scenarioId);if(!s){box.hidden=true;return;}
  addText(box,'strong',o.profileName+' · '+s.title);
  addText(box,'p',s.prompt);addText(box,'p',s.care,'muted');
}
function updateDog(p){
  activeDog=p;
  $('homeTitle').textContent='Hola, '+p.name+'.';
  $('homeObserve').textContent='Observar a '+p.name+' →';
  $('captureTitle').textContent='Observa a '+p.name;
  document.querySelector('.avatar').setAttribute('aria-label','Ajustes de '+p.name);
}
async function startObservation(o,kind){
  await navigate('capture');
  pendingObservation=o;guidedBanner(o);
  const s=scenarioById(o.scenarioId);if(s)$('context').value=s.context;
  if(kind==='import'){
    $('file').accept='video/*,.mov,.mp4,.webm,.m4v';
    $('file').value='';$('file').click();
  }else await openCamera('video');
}
const planUI=createPlanUI({navigate,openSaved,startObservation,onProfileChange:updateDog});
function stopSpeech(){speechRun++;globalThis.speechSynthesis?.cancel();}
const trackLabel=id=>id===0?'Perro seleccionado':'Perro '+id;
const seedHint='Opcional si el perro es pequeño o el detector falla. Pausa el vídeo en un fotograma claro y encuadra al perro con el dedo.';
const status=s=>{$('status').textContent=s;};
function action(label,fn,disabled=false){const b=$('primaryAction');b.textContent=label;b.onclick=fn;b.disabled=disabled;}
function setPhase(p,message){
  phase=p;$('choices').hidden=p!=='choice';$('workspace').hidden=p==='choice';
  $('reviewOptions').hidden=p!=='review';
  if(p==='choice')$('choiceOptions').append($('analysisOptions'));
  if(p==='review')$('reviewModelOptions').append($('analysisOptions'));
  $('rangeOptions').hidden=mode!=='video';$('seedOptions').hidden=mode!=='video';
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
  stopSpeech();
  reportCoachController?.abort();reportCoachController=null;
  epoch++;controller?.abort();controller=null;clearTimeout(liveTimer);liveTimer=null;
  stopSelecting();manualSeed=null;resetSeedUI();
  detachMedia();clip=null;recording=null;marks=[];rows=[];lastSummary=null;liveRows=[];
  pendingObservation=null;guidedBanner(null);$('file').accept='video/*,image/*,.mov,.mp4,.webm,.m4v';
  $('report').replaceChildren();$('marksList').replaceChildren();$('progress').value=0;
  $('file').value='';$('markLabel').value='';$('markTime').value='0';$('markKind').value='';$('markLeash').value='';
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
  if(!['home','capture','diary','guide','settings','plan'].includes(id))return;
  stopSpeech();
  if(page==='capture')await leave();
  if(id!=='capture'){poseEngine.close();detectorEngine.close();sceneDetector.close();audioClassifier.close();}
  if(page==='plan'&&id!=='plan')planUI.clearSelection();
  page=id;
  document.querySelectorAll('.page').forEach(el=>{el.hidden=el.id!==id;});
  document.querySelectorAll('.bottom [data-page]').forEach(b=>{
    if(b.dataset.page===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  window.scrollTo({top:0,behavior:'auto'});
  if(id==='diary')await renderDiary();
  if(id==='plan')await planUI.render();
}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>void navigate(b.dataset.page)));
document.querySelectorAll('[data-action]').forEach(b=>b.addEventListener('click',async()=>{
  if(page!=='capture')await navigate('capture');
  if(b.dataset.action==='import'){$('file').value='';$('file').click();}
  else await openCamera(b.dataset.action);
}));
$('cancel').onclick=async()=>{
  if(phase==='analyzing'){controller?.abort();poseEngine.close();detectorEngine.close();sceneDetector.close();audioClassifier.close();return;}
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
    setPhase('camera',type==='photo'?'Encuadra a '+activeDog.name+' para hacer la foto.':'Encuadra a '+activeDog.name+' y empieza a grabar.');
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
  $('coachEnabled').checked=false;
  clip=item;guidedBanner(item.observation||null);mode=item.blob?.type?.startsWith('image/')||/\.(jpe?g|png|heic|webp)$/i.test(item.name||'')?'photo':'video';
  marks=(item.marks||[]).slice();rows=[];lastSummary=null;detachMedia();
  stopSelecting();manualSeed=null;resetSeedUI();
  $('rangeStart').value='';$('rangeEnd').value='';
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
async function acceptFile(file,source=null){
  const token=++epoch;
  mode='import';setPhase('saving','Guardando el original en el diario…');action('Guardando…',null,true);
  const observation=(!source&&pendingObservation)?{...pendingObservation}:null;
  if(observation)observation.fingerprint=await fingerprintBlob(file);
  const item={id:db.makeId(),date:Date.now(),name:file.name||'DogSense',blob:file,context:$('context').value,marks:[],source,observation};
  const saved=await persist(item);item.saved=saved;
  if(token!==epoch){if(!saved)offerDownload(item);return;}
  showClip(item,saved?'Original guardado en el diario. Puedes analizarlo.':'No se pudo guardar en el diario. Descarga una copia antes de salir.');
}
const examples={
  rome:{name:'Angry dog.webm',author:'Nicholas Gemini',page:'https://commons.wikimedia.org/wiki/File:Angry_dog.webm',
    url:'https://upload.wikimedia.org/wikipedia/commons/d/d0/Angry_dog.webm',license:'https://creativecommons.org/licenses/by-sa/3.0/'},
  play:{name:'Goldendoodle and Black Lab puppies play fighting in slow motion.webm',author:'Tim Sweet',
    page:'https://commons.wikimedia.org/wiki/File:Goldendoodle_and_Black_Lab_puppies_play_fighting_in_slow_motion.webm',
    url:'https://upload.wikimedia.org/wikipedia/commons/0/04/Goldendoodle_and_Black_Lab_puppies_play_fighting_in_slow_motion.webm',
    license:'https://creativecommons.org/licenses/by-sa/3.0/'}
};
async function loadExample(key){
  const example=examples[key];if(!example)return;
  const token=++epoch;controller?.abort();controller=new AbortController();const signal=controller.signal;
  setPhase('loading','Descargando el vídeo público de Wikimedia Commons…');action('Descargando…',null,true);
  try{
    const response=await fetch(example.url,{signal,credentials:'omit'});
    if(!response.ok)throw Error('HTTP '+response.status);
    const blob=await response.blob();if(token!==epoch)return;
    const file=new File([blob],example.name,{type:'video/webm'});
    controller=null;await acceptFile(file,{author:example.author,page:example.page,license:example.license});
  }catch(e){
    if(token!==epoch)return;
    controller=null;setPhase('choice','');$('modelStatus').textContent='No se pudo descargar el ejemplo. Puedes abrir la fuente y guardar el original.';
  }
}
document.querySelectorAll('[data-example]').forEach(b=>b.onclick=()=>void loadExample(b.dataset.example));
$('file').onchange=()=>{
  const f=$('file').files[0];if(!f)return;
  if(!f.type.startsWith('image/')&&!f.type.startsWith('video/')&&!/\.(mp4|mov|webm|m4v|jpe?g|png|heic|webp)$/i.test(f.name)){
    setPhase('choice','');$('modelStatus').textContent='Formato no reconocido. Selecciona una foto o un vídeo.';return;
  }
  if(pendingObservation&&!f.type.startsWith('video/')&&!/\.(mp4|mov|webm|m4v)$/i.test(f.name)){
    $('modelStatus').textContent='Para esta misión selecciona un vídeo.';return;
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
  const name='DogSense-'+new Date(date).toISOString().replace(/[:.]/g,'-')+(actualMime.includes('mp4')?'.mp4':'.webm');
  const draft={id,date,name,mime:actualMime,context:$('context').value,marks:[],observation:pendingObservation?{...pendingObservation}:null};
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
      const observation=draft.observation?{...draft.observation}:null;
      if(observation)observation.fingerprint=await fingerprintBlob(blob);
      const item={id,date,name,blob,context:draft.context,marks:draft.marks,observation};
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
  if(blob.size>80*1024*1024||duration>600||!globalThis.OfflineAudioContext)return null;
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
  if(Math.abs(video.currentTime-t)>.18){
    const retry=waitEvent(video,'seeked',signal);video.currentTime=t;await retry;check(signal);
    if(Math.abs(video.currentTime-t)>.18)throw Error('El navegador no pudo abrir el fotograma solicitado. Prueba a importar otra copia del vídeo.');
  }
  // Give mobile browsers a chance to present the decoded frame to canvas.
  await new Promise(resolve=>requestAnimationFrame(resolve));check(signal);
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
function resetSeedUI(){
  $('clearDog').hidden=!manualSeed;$('rangeStart').disabled=!!manualSeed;
  $('selectDog').textContent=manualSeed?'Cambiar selección':'Marcar perro en un fotograma';
  $('seedStatus').textContent=manualSeed?'Perro marcado en '+timeLabel(manualSeed.time)+'. Se analizarán hasta 120 segundos desde ese instante.':seedHint;
}
function stopSelecting(){
  selecting=false;dragStart=null;$('stage').classList.remove('selecting');
  if(phase==='review'){video.controls=true;clearOverlay();}
}
function pointerPosition(e){
  const r=overlay.getBoundingClientRect();
  return [Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))];
}
function selectionBox(a,b){
  return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])];
}
function paintSelection(a,b){
  const g=overlay.getContext('2d'),[x,y,w,h]=selectionBox(a,b);
  g.clearRect(0,0,overlay.width,overlay.height);g.strokeStyle='#d4efa3';g.lineWidth=Math.max(3,overlay.width/150);
  g.strokeRect(x*overlay.width,y*overlay.height,w*overlay.width,h*overlay.height);
}
$('selectDog').onclick=()=>{
  if(selecting){stopSelecting();resetSeedUI();return;}
  if(!video.videoWidth||!Number.isFinite(video.duration)){status('Espera a que se cargue el vídeo.');return;}
  video.pause();video.controls=false;overlay.width=video.videoWidth;overlay.height=video.videoHeight;
  selecting=true;$('stage').classList.add('selecting');
  $('selectDog').textContent='Cancelar marcado';$('seedStatus').textContent='Dibuja un recuadro alrededor del perro.';
  $('stage').scrollIntoView({block:'center',behavior:'auto'});
};
overlay.addEventListener('pointerdown',e=>{
  if(!selecting)return;e.preventDefault();dragStart=pointerPosition(e);overlay.setPointerCapture(e.pointerId);
});
overlay.addEventListener('pointermove',e=>{if(selecting&&dragStart){e.preventDefault();paintSelection(dragStart,pointerPosition(e));}});
overlay.addEventListener('pointerup',e=>{
  if(!selecting||!dragStart)return;e.preventDefault();
  const box=selectionBox(dragStart,pointerPosition(e));dragStart=null;
  if(box[2]*overlay.width<12||box[3]*overlay.height<12){$('seedStatus').textContent='El recuadro es demasiado pequeño. Inténtalo otra vez.';return;}
  manualSeed={time:video.currentTime,box};
  stopSelecting();resetSeedUI();
  $('rangeStart').value=manualSeed.time.toFixed(2);
  $('rangeEnd').value=Math.min(video.duration,manualSeed.time+120).toFixed(2);
});
overlay.addEventListener('pointercancel',()=>{dragStart=null;if(selecting)clearOverlay();});
$('clearDog').onclick=()=>{stopSelecting();manualSeed=null;resetSeedUI();$('rangeStart').value='';$('rangeEnd').value='';};
async function analyzeClip(){
  if(!clip?.blob||phase==='analyzing')return;
  const current=clip,token=epoch,seed=manualSeed;
  stopSelecting();
  controller?.abort();controller=new AbortController();const signal=controller.signal;
  video.controls=false;video.pause();rows=[];lastSummary=null;
  setPhase('analyzing','Preparando el motor de visión…');action('Analizando…',null,true);
  $('cancel').textContent='Cancelar análisis';$('progress').value=0;
  let audioPromise=null,pose=false,duration=0,range=null,sampling=null,audioStatus='Sin analizar';
  let sceneStatus='Análisis del entorno no realizado.';
  try{
    await abortable(loadDetector(n=>status('Preparando detector visual · '+n+' %')),signal);check(signal);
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
      audioPromise=$('soundModel').checked?decodeAudio(current.blob,duration):Promise.resolve(null);
      if(Number.isFinite(duration)&&duration>0){
        const rawStart=$('rangeStart').value,rawEnd=$('rangeEnd').value;
        const start=seed?seed.time:(rawStart===''?0:Number(rawStart)),end=rawEnd===''?(seed?Math.min(duration,start+120):duration):Number(rawEnd);
        if(seed&&end-start>120.05)throw Error('Con selección manual, el tramo máximo es de 120 segundos.');
        if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end>duration+.05||end<=start||start>=duration)
          throw Error('El tramo debe estar dentro de la duración del vídeo y tener un final posterior al inicio.');
        if(seed){await seek(seed.time,signal);vision.seed(video,seed.box,seed.time);}
        const plan=samplePlan(duration,start,Math.min(end,duration));
        if(seed)plan.times[0]=seed.time;
        range={start:plan.start,end:plan.end};sampling={count:plan.count,step:plan.step};
        let manualTime=seed?.time??0,manualActive=!!seed;
        for(let i=0;i<plan.count;i++){
          const t=plan.times[i];
          if(manualActive){
            while(t-manualTime>.16){
              manualTime+=.15;await seek(manualTime,signal);
              if(!vision.advanceManual(video,manualTime)){manualActive=false;break;}
            }
          }
          await seek(t,signal);
          const row=await vision.analyze(video,t,{pose});manualTime=t;check(signal);await consume(row);
          $('progress').value=(i+1)/plan.count;status('Analizando vídeo · '+Math.round(100*(i+1)/plan.count)+' %');
        }
      }else{
        status('Vídeo sin duración conocida. Analizando durante la reproducción…');
        duration=await scanContinuous(vision,signal,pose,consume);
        range={start:0,end:duration};
      }
      // Run the scene model after the body model to reduce peak memory use.
      if($('sceneModel').checked&&!$('coachEnabled').checked){poseEngine.close();detectorEngine.close();}
      if($('coachEnabled').checked)sceneStatus='Entorno revisado mediante fotogramas contextuales si el servicio está disponible.';
      else if(!$('sceneModel').checked)sceneStatus='Análisis de objetos del entorno desactivado.';
      else if(Number.isFinite(video.duration)&&video.duration>0&&rows.length){
        try{
          await abortable(sceneDetector.load(n=>status('Preparando modelo del entorno · '+n+' %')),signal);
          let done=0;
          const selected=selectSceneRows(rows,marks);
          $('progress').value=0;
          for(const row of selected){
            check(signal);await seek(row.time,signal);
            row.sceneObjects=await abortable(sceneDetector.detect(video,row.width,row.height),signal);
            row.sceneScan=true;
            $('progress').value=++done/selected.length;
            status('Relacionando estímulos y movimiento · '+Math.round(100*done/selected.length)+' %');
          }
          sceneStatus='Entorno revisado en '+done+' muestras. Las identificaciones son propuestas visuales.';
        }catch(e){check(signal);sceneStatus='El modelo del entorno no estuvo disponible o se interrumpió. Puedes marcar los estímulos y reanalizar.';}
        finally{sceneDetector.close();}
      }else sceneStatus='El entorno requiere un vídeo con duración conocida.';
      const audio=await abortable(audioPromise,signal);check(signal);
      audioStatus=!$('soundModel').checked?'Análisis acústico desactivado':audio?'Nivel sonoro medido':'Audio no disponible, incompatible o fuera del límite de 80 MB y 10 minutos';
      for(const row of rows)row.audioDb=audioLevel(audio,row.time);
      if(audio&&$('soundModel').checked){
        try{
          status('Preparando el modelo acústico…');await abortable(audioClassifier.load(),signal);
          for(let i=0;i<rows.length;i++){
            check(signal);rows[i].soundTags=await abortable(audioClassifier.classify(audio,rows[i].time),signal);
            status('Analizando sonidos · '+Math.round(100*(i+1)/rows.length)+' %');
          }
          audioStatus='Clasificación acústica por muestras';
        }catch(e){check(signal);audioStatus='Clasificación acústica interrumpida. Revisa la conexión y vuelve a intentarlo.';}
      }
    }
    check(signal);
    if(token!==epoch)return;
    const summary=summarize(rows,{duration,marks,kind:mode,range,sampling,targetId:seed?0:null});lastSummary=summary;
    let expertReading=null,coachStatusText='';
    if(mode==='video'&&$('coachEnabled').checked){
      try{
        const endpoint=coachEndpoint($('coachEndpoint').value);
        if(!endpoint)throw Error('Configura una dirección HTTPS válida del servidor.');
        if(summary.targetId==null)throw Error('Selecciona una trayectoria clara antes de interpretar.');
        const access=$('coachToken').value.trim();
        status('Comprobando el servicio de interpretación…');
        await timedCoach(signal,s=>coachStatus(endpoint,access,s));
        const windows=await captureCoachFrames(video,rows,summary.targetId,marks,range,seek,signal,p=>{
          $('progress').value=p;status('Preparando secuencias · '+Math.round(p*100)+' %');
        });
        status('Interpretando las secuencias con IA…');$('progress').removeAttribute('value');
        const scenes=await timedCoach(signal,s=>requestCoach(endpoint,access,windows,s));
        if(!scenes.length)throw Error('El servicio no devolvió escenas válidas.');
        expertReading={targetId:summary.targetId,scenes,createdAt:Date.now()};
        coachStatusText='Lectura contextual de IA sobre '+windows.length+' secuencias de fotogramas.';
      }catch(e){check(signal);sceneStatus='No se completó el análisis contextual del entorno.';coachStatusText='Lectura contextual no disponible. '+(e.message||'Inténtalo más tarde.')+' Se muestra la lectura local.';}
      finally{$('progress').value=0;}
    }
    const report={...summary,expertReading,coachStatusText,context:current.context||$('context').value,createdAt:Date.now(),poseUsed:pose,audioStatus,sceneStatus,source:current.source||null,manualSeed:seed||null,manualLost:rows.filter(r=>r.manualLost).length};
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
    video.controls=mode==='video';action('Reintentar análisis',()=>void analyzeClip());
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
function addMark(time,label,kind='',leashState=''){
  if(!Number.isFinite(time)||time<0)return;
  marks.push({time,label:label||SCENE_LABELS[kind]||'Estímulo marcado por el usuario',...(SCENE_LABELS[kind]?{kind}:{}),...(['taut','loose'].includes(leashState)?{leashState}:{})});
  marks.sort((a,b)=>a.time-b.time);renderMarks();
  if(recording&&recording.durable){recording.draft.marks=marks;void db.putDraft(recording.draft).catch(()=>{});}
  if(clip){
    clip.marks=marks;void db.patchClip(clip.id,{marks}).catch(()=>{});
    if(lastSummary){
      const updated=summarize(clip.rows||rows,{duration:lastSummary.duration,marks,kind:lastSummary.kind,range:lastSummary.range,sampling:lastSummary.sampling,targetId:lastSummary.requestedTarget});
      lastSummary={...lastSummary,...updated,expertReading:null,coachStatusText:''};clip.report=lastSummary;
      void db.patchClip(clip.id,{report:lastSummary}).catch(()=>{});renderReport(lastSummary);
    }
  }
}
$('mark').onclick=()=>{
  const t=phase==='recording'?(Date.now()-recording.start)/1000:phase==='live'?(Date.now()-liveStart)/1000:0;
  addMark(t,'Estímulo marcado por el usuario');status('Estímulo marcado en '+timeLabel(t)+'.');
};
$('addMark').onclick=()=>{
  const t=Number($('markTime').value),label=$('markLabel').value.trim(),kind=$('markKind').value,leash=$('markLeash').value;
  if((!label&&!kind&&!leash)||!Number.isFinite(t)||t<0)return;
  const duration=lastSummary?.duration;
  if(duration&&t>duration){status('El momento supera la duración del vídeo.');return;}
  addMark(t,label||SCENE_LABELS[kind]||(leash==='taut'?'Correa tirante':'Correa floja'),kind,leash);$('markLabel').value='';$('markKind').value='';$('markLeash').value='';
};
$('useMarkTime').onclick=()=>{$('markTime').value=(mode==='video'?video.currentTime:0).toFixed(1);};
function jumpTo(time){
  if(mode!=='video'||!video.src)return;
  video.pause();
  const nearest=rows.reduce((a,b)=>Math.abs(a.time-time)<Math.abs(b.time-time)?a:b,{time:Infinity});
  const show=()=>{if(Number.isFinite(nearest.time))drawOverlay(overlay,nearest);};
  if(Math.abs(video.currentTime-time)<.025)show();else {video.addEventListener('seeked',show,{once:true});video.currentTime=time;}
  $('stage').scrollIntoView({block:'center',behavior:'smooth'});
}
function updateReportTarget(report,id){
  const next={...report,...summarize(clip?.rows||rows,{duration:report.duration,marks,kind:report.kind,
    range:report.range,sampling:report.sampling,targetId:id}),version:report.version};
  lastSummary=next;if(clip){clip.report=next;void db.patchClip(clip.id,{report:next}).catch(()=>status('No se pudo guardar la selección.'));}
  renderReport(next);
}
function reportSubject(report){
  if((report.tracks?.length||0)>1&&report.requestedTarget==null)return '';
  const saved=clip?.subject;
  if(saved&&saved.trackId===report.targetId)return saved.name;
  if(clip?.observation?.profileName&&report.targetId!=null&&
    ((report.tracks?.length===1)||report.requestedTarget!=null))return planUI.nameFor(clip.observation.profileId)||clip.observation.profileName;
  return clip?.name?.startsWith('Mica-')&&report.tracks?.length===1?'Mica':'';
}
function reviewData(report){return reviewedRows(clip?.rows||rows,clip?.annotations||[],report.targetId);}
function coachSpeech(parent,scenes){
  const tools=addText(parent,'div','','tools'),button=addText(tools,'button','Escuchar lectura');
  const message=addText(parent,'p','','muted');message.setAttribute('role','status');
  button.onclick=()=>{
    if(button.dataset.playing==='true'){
      stopSpeech();button.dataset.playing='false';button.textContent='Escuchar lectura';return;
    }
    const voice=globalThis.speechSynthesis?.getVoices().filter(v=>v.localService&&/^es(?:-|_|$)/i.test(v.lang))
      .sort((a,b)=>(/^es-ES$/i.test(b.lang)?1:0)-(/^es-ES$/i.test(a.lang)?1:0))[0];
    if(!voice||!('SpeechSynthesisUtterance' in window)){message.textContent='No hay una voz española local disponible.';return;}
    stopSpeech();const run=speechRun;
    const parts=scenes.flatMap(c=>[c.observation,c.interpretation,c.advice]).filter(Boolean);
    button.dataset.playing='true';button.textContent='Detener lectura';message.textContent='';
    const finish=()=>{if(run===speechRun){button.dataset.playing='false';button.textContent='Escuchar lectura';}};
    const next=i=>{
      if(run!==speechRun)return;
      if(i>=parts.length){finish();return;}
      const u=new SpeechSynthesisUtterance(parts[i]);u.lang=voice.lang;u.voice=voice;u.rate=.95;
      u.onend=()=>next(i+1);u.onerror=finish;speechSynthesis.speak(u);
    };
    next(0);
  };
}
function renderNarrative(parent,report){
  const name=reportSubject(report);
  const provisional=(report.tracks?.length||0)>1&&report.requestedTarget==null&&report.targetId!=null;
  const target=report.targetId;
  const story=narrate(reviewData(report),{targetId:target,name,kind:report.kind,marks:clip?.marks||marks});
  let card=addText(parent,'section','','narration');
  addText(card,'p',report.kind==='photo'?'Lectura de la imagen':'Narración del comportamiento','eyebrow');
  if(provisional)addText(card,'p','Lectura provisional de la trayectoria predominante. Si aparece otro perro o el seguimiento se corta, revisa la selección del informe.','muted');
  const expert=report.expertReading?.targetId===target&&!(clip?.annotations||[]).length
    ?report.expertReading.scenes:null;
  const professional=report.kind==='video'?professionalReading(reviewData(report),target,clip?.marks||marks,report,expert):null;
  const coachCards=expert?.length?expert:[];
  if(professional){
    const overview=addText(card,'section','','coach-overview');
    addText(overview,'h3','Así transcurre el vídeo');
    addText(overview,'p',professional.summary,'story-overview');
    if(professional.timeline.length){
      addText(overview,'h4','Lo que se observa');
      for(const event of professional.timeline){
        const line=addText(overview,'div','','coach-line');
        const end=Math.abs(event.end-event.start)>.15?'–'+storyTime(event.end):'';
        addText(line,'strong',storyTime(event.start)+end);
        addText(line,'p',event.text);
        if(event.interpretation)addText(line,'p','Lectura posible · '+event.interpretation,'muted');
        if(event.alternatives?.length)addText(line,'p','También podría ser · '+event.alternatives.join(' · '),'muted');
        if(mode==='video'&&video.src){
          const view=addText(line,'button','Ver este momento');
          view.onclick=()=>jumpTo(event.evidenceTime??event.start);
        }
      }
    }
    if(professional.stimulusLines.length||professional.sceneLines.length){
      addText(overview,'h4','Estímulo y respuesta');
      for(const line of [...professional.stimulusLines,...professional.sceneLines].sort((a,b)=>a.time-b.time)){
        const item=addText(overview,'div','','coach-line');
        addText(item,'strong',storyTime(line.time));
        addText(item,'p',line.text);
        if(mode==='video'&&video.src){
          const view=addText(item,'button','Ver el estímulo');
          view.onclick=()=>jumpTo(line.time);
        }
      }
    }
    addText(overview,'h4','Qué podría significar');
    addText(overview,'p',professional.meaning);
    addText(overview,'h4','Qué probar en el paseo');
    addText(overview,'p',professional.advice);
    addText(overview,'p',professional.limits,'muted');
    const spoken={observation:professional.summary,interpretation:professional.meaning,advice:professional.advice};
    coachSpeech(overview,[spoken]);
    const more=addText(card,'details','','story-moments');
    addText(more,'summary','Señales y muestras técnicas');
    card=more;
  }
  if(coachCards.length){
    if(report.coachStatusText&&!expert?.length)addText(card,'p',report.coachStatusText,'muted');
    addText(card,'h3','Lectura de conducta');
    addText(card,'p',expert?.length?'Interpretación de IA sobre ventanas de fotogramas. Revisa las imágenes y sus límites.':
      'Lectura local basada en cambios corporales estimados. Las causas siguen siendo hipótesis.','muted');
    for(const c of coachCards){
      const item=addText(card,'div','','story-moment');
      addText(item,'strong',storyTime(c.start)+'–'+storyTime(c.end));
      addText(item,'p',c.observation,'story-overview');
      addText(item,'p','Interpretación posible · '+c.interpretation);
      if(c.alternatives?.length)addText(item,'p','Otras posibilidades · '+c.alternatives.join(' · '),'muted');
      addText(item,'p','Qué hacer · '+c.advice);
      if(c.uncertainty)addText(item,'p','Incertidumbre '+c.uncertainty,'muted');
      if(mode==='video'&&video.src){
        const view=addText(item,'button','Ver momento · '+storyTime(c.evidenceTime??c.start));
        view.onclick=()=>jumpTo(c.evidenceTime??c.start);
      }
    }
    coachSpeech(card,coachCards);
    const more=addText(card,'details','','story-moments');
    addText(more,'summary','Señales corporales y contexto adicional');card=more;
  }else if(report.coachStatusText&&!professional)addText(card,'p',report.coachStatusText,'muted');
  if(story.episodes?.length){
    addText(card,'h3','Lectura de la situación');
    for(const episode of story.episodes){
      const item=addText(card,'div','','story-moment');
      addText(item,'p',episode.text,'story-overview');
      addText(item,'p',episode.interpretation);
      if(mode==='video'&&video.src){
        const view=addText(item,'button','Ver momento · '+storyTime(episode.start));
        view.onclick=()=>jumpTo(episode.start);
      }
    }
    const body=addText(card,'details','','story-moments');
    addText(body,'summary','Otras señales corporales');addText(body,'p',story.overview,'story-overview');
  }else addText(card,'p',story.overview,'story-overview');
  if(story.coverage&&story.coverage.total){
    const {visible,total}=story.coverage;
    addText(card,'p','Perro localizado en '+visible+' de '+total+' muestras analizadas.','muted');
  }
  const reading=contextualReading(clip?.observation,story);
  if(reading&&report.kind==='video'){
    const context=addText(card,'section','','context-reading');
    addText(context,'h3','Lectura de la situación · '+reading.title);
    if(reading.notes)addText(context,'p',reading.notes);
    if(reading.freeNote)addText(context,'p','Tu nota · '+reading.freeNote,'muted');
    const m=clip?.observation?.measure;
    if(m){
      const label=ownerLabel(clip.observation.scenarioId,m.behavior);
      const stimulus=STIMULI.find(([v])=>v===m.stimulus)?.[1];
      if(label&&Number.isInteger(m.opportunities)&&m.opportunities>0)
        addText(context,'p','Según tu registro · '+label+' en '+m.occurrences+' de '+m.opportunities+' oportunidades'+
          (stimulus?' · '+stimulus:'')+'.','muted');
      if(['yes','no'].includes(m.resumed))
        addText(context,'p','Según tu registro · '+(m.resumed==='yes'?'retomó la actividad':'no retomó durante el fragmento')+
          (m.resumed==='yes'&&m.seconds!=null?' tras unos '+m.seconds+' s':'')+'.','muted');
    }
    if(reading.possibility)addText(context,'p',reading.possibility);
    if(reading.caution)addText(context,'p',reading.caution,'muted');
    addText(context,'p','Para interpretar mejor, comprueba esto. '+reading.check,'muted');
  }
  const visual=report.kind==='video'&&!story.interpretation?visualReading(story,clip?.observation?.scenarioId):null;
  if(story.interpretation||visual){
    addText(card,'h3','Qué podría indicar');
    addText(card,'p',story.interpretation||visual.text);
    if(visual&&mode==='video'&&video.src){
      const evidence=addText(card,'button','Ver señal · '+timeLabel(visual.time));
      evidence.onclick=()=>jumpTo(visual.time);
    }
  }
  if(story.advice){addText(card,'h3','Qué observar después');addText(card,'p',story.advice);}
  if(report.kind!=='photo'&&(story.scenes?.length||story.episodes?.length)){
    const tools=addText(card,'div','','tools'),listen=addText(tools,'button','Escuchar narración');
    const message=addText(card,'p','','muted');message.setAttribute('role','status');
    if(!('speechSynthesis' in window)||!('SpeechSynthesisUtterance' in window)){
      listen.disabled=true;message.textContent='La lectura en voz alta no está disponible en este navegador.';
    }else{
      speechSynthesis.getVoices();
      listen.onclick=()=>{
        if(listen.dataset.playing==='true'){
          stopSpeech();listen.dataset.playing='false';listen.textContent='Escuchar narración';return;
        }
        const voice=speechSynthesis.getVoices().filter(v=>v.localService&&/^es(?:-|_|$)/i.test(v.lang))
          .sort((a,b)=>(/^es-ES$/i.test(b.lang)?1:0)-(/^es-ES$/i.test(a.lang)?1:0))[0];
        if(!voice){message.textContent='No hay una voz española local disponible en este dispositivo.';return;}
        stopSpeech();const run=speechRun;
        const parts=[...(story.episodes?.length?story.episodes.flatMap(s=>[s.text,s.interpretation]):story.scenes.map(s=>s.text)),reading?.notes,reading?.possibility,story.interpretation,visual?.text,story.advice].filter(Boolean);
        listen.dataset.playing='true';listen.textContent='Detener narración';message.textContent='';
        const finish=()=>{if(run===speechRun){listen.dataset.playing='false';listen.textContent='Escuchar narración';}};
        const speakNext=i=>{
          if(run!==speechRun)return;
          if(i>=parts.length){finish();return;}
          const u=new SpeechSynthesisUtterance(parts[i]);u.lang=voice.lang;u.voice=voice;u.rate=.95;
          u.onend=()=>speakNext(i+1);u.onerror=()=>{finish();if(run===speechRun)message.textContent='No se pudo reproducir la voz local.';};
          speechSynthesis.speak(u);
        };
        speakNext(0);
      };
    }
    const moments=addText(card,'details','','story-moments');
    addText(moments,'summary','Ver los momentos de la narración');
    for(const scene of story.scenes){
      const item=addText(moments,'div','','story-moment');
      addText(item,'strong',storyTime(scene.start)+(scene.end-scene.start>=1?'–'+storyTime(scene.end):''));
      addText(item,'p',scene.text);
      if(mode==='video'&&video.src){
        const b=addText(item,'button','Ver momento');b.onclick=()=>jumpTo(scene.evidenceTime);
      }
    }
  }
  if(report.targetId!=null&&clip){
    const settings=addText(card,'details','','story-name');addText(settings,'summary','Personalizar el nombre');
    const label=addText(settings,'label','Nombre del perro seleccionado');
    const input=document.createElement('input');input.maxLength=32;input.value=name||'';input.placeholder='Mica';label.append(input);
    const save=addText(settings,'button','Guardar nombre');
    save.onclick=async()=>{
      const subject={name:input.value.trim(),trackId:report.targetId};
      try{await db.patchClip(clip.id,{subject});clip.subject=subject;renderReport(report);}
      catch{messageForName.textContent='No se pudo guardar el nombre en este dispositivo.';}
    };
    const messageForName=addText(settings,'p','','muted');messageForName.setAttribute('role','status');
  }
}
function renderCoachPanel(parent,report){
  if(report.kind!=='video'||!clip?.blob||
    ((report.tracks?.length||0)>1&&report.requestedTarget==null))return;
  const panel=addText(parent,'details','','story-moments');
  addText(panel,'summary',report.targetId==null?'Interpretar vídeo con IA':'Interpretar esta trayectoria con IA');
  addText(panel,'p','Revisa hasta 12 fotogramas de este perro. El servidor configurado los enviará al proveedor de IA y puede generar costes. Revisa si aparecen personas y obtén su permiso.','muted');
  if((clip.annotations||[]).length){
    addText(panel,'p','Hay correcciones guardadas. Retíralas si deseas interpretar de nuevo las imágenes originales.','muted');return;
  }
  const field=addText(panel,'label','Dirección HTTPS del servidor');
  const endpoint=document.createElement('input');endpoint.type='url';endpoint.placeholder='https://tu-servidor.example';
  endpoint.value=$('coachEndpoint').value;field.append(endpoint);
  const authLabel=addText(panel,'label','Código de acceso, si se requiere');
  const auth=document.createElement('input');auth.type='password';auth.autocomplete='off';auth.value=$('coachToken').value;authLabel.append(auth);
  let single=null;
  if(report.targetId==null){
    const label=addText(panel,'label','','check');single=document.createElement('input');single.type='checkbox';
    label.append(single,' Solo aparece un perro en el tramo');
    addText(panel,'p','La detección local no ha establecido una trayectoria. La lectura usará imágenes sin identificar al animal.','muted');
  }
  const consent=addText(panel,'label','','check');
  const agree=document.createElement('input');agree.type='checkbox';consent.append(agree,' Autorizo enviar estos fotogramas al servidor indicado');
  const button=addText(panel,'button','Interpretar trayectoria');button.disabled=true;
  const message=addText(panel,'p','','muted');message.setAttribute('role','status');
  const sync=()=>{button.disabled=!agree.checked||!coachEndpoint(endpoint.value)||(single&&!single.checked);};
  agree.onchange=sync;if(single)single.onchange=sync;
  endpoint.oninput=()=>{agree.checked=false;sync();};
  auth.oninput=()=>{agree.checked=false;sync();};
  button.onclick=async()=>{
    const origin=coachEndpoint(endpoint.value),item=clip,id=report.targetId;
    if(!origin||!agree.checked||(single&&!single.checked)||!item?.blob)return;
    const run=new AbortController();reportCoachController?.abort();reportCoachController=run;
    video.pause();video.controls=false;
    button.disabled=true;const cancel=addText(panel,'button','Cancelar');
    cancel.onclick=()=>run.abort();
    try{
      message.textContent='Comprobando conexión…';
      await timedCoach(run.signal,s=>coachStatus(origin,auth.value.trim(),s));check(run.signal);
      const windows=await captureCoachFrames(video,item.rows||rows,id,item.marks||marks,report.range,seek,run.signal,p=>{
        message.textContent='Preparando fotogramas · '+Math.round(p*100)+' %';
      });
      message.textContent='Interpretando secuencias…';
      const scenes=await timedCoach(run.signal,s=>requestCoach(origin,auth.value.trim(),windows,s));
      check(run.signal);
      if(clip!==item||item.report?.targetId!==id||!scenes.length)throw Error('La selección ha cambiado o no hay respuesta.');
      const next={...item.report,expertReading:{targetId:id,scenes,createdAt:Date.now()},
        coachStatusText:'Lectura contextual de IA sobre '+windows.length+' secuencias de fotogramas.'};
      await db.patchClip(item.id,{report:next});check(run.signal);
      item.report=next;lastSummary=next;
      $('coachEndpoint').value=origin;$('coachToken').value=auth.value.trim();
      try{localStorage.setItem('dogsense-coach-endpoint',origin);}catch{}
      reportCoachController=null;renderReport(next);
    }catch(e){message.textContent=run.signal.aborted?'Interpretación cancelada.':e.message||'No se pudo completar la interpretación.';}
    finally{if(reportCoachController===run)reportCoachController=null;if(clip===item)video.controls=true;cancel.remove();agree.checked=false;sync();}
  };
}
function renderVideoQuestionPanel(parent,report){
  if(report.kind!=='video'||!clip?.blob)return;
  const panel=addText(parent,'section','','narration video-questions');
  addText(panel,'h3','Pregúntale a DogSense sobre este vídeo');
  addText(panel,'p','El vídeo original y esta conversación quedan guardados juntos en el Diario local. El navegador puede borrar esos datos, así que conserva una copia de los vídeos importantes. Para responder, se enviará tu pregunta, hasta cuatro intercambios anteriores y un máximo de 12 fotogramas al servidor que indiques. La respuesta con IA requiere que ese servidor esté configurado.','muted');
  const setup=addText(panel,'a','Guía para conectar el servidor de IA');
  setup.href='https://github.com/davidcarmonacampos-commits/DogSense-AI/blob/main/docs/interpretacion-contextual.md';
  setup.target='_blank';setup.rel='noopener';
  if((report.tracks?.length||0)>1&&report.requestedTarget==null){
    addText(panel,'p','Elige primero el perro que quieres comentar. Así las respuestas se referirán a la trayectoria correcta.');
    return;
  }
  let history=(clip.videoQuestions||[]).filter(q=>q.targetId===report.targetId);
  for(const entry of history){
    const item=addText(panel,'div','','question-entry');
    addText(item,'p','Tú · '+entry.question,'question-user');
    addText(item,'p','DogSense · '+entry.answer);
    if(entry.observation)addText(item,'p','Qué se ve · '+entry.observation,'muted');
    if(entry.interpretation)addText(item,'p','Lectura posible · '+entry.interpretation,'muted');
    if(entry.advice)addText(item,'p','Qué hacer · '+entry.advice,'muted');
    if(entry.uncertainty)addText(item,'p','Incertidumbre · '+entry.uncertainty,'muted');
    if(Number.isFinite(entry.evidenceTime)&&video.src){
      const view=addText(item,'button','Ver fotograma · '+storyTime(entry.evidenceTime));
      view.onclick=()=>jumpTo(entry.evidenceTime);
    }
  }
  const questionLabel=addText(panel,'label','Tu pregunta sobre el vídeo');
  const question=document.createElement('textarea');question.maxLength=600;question.rows=3;
  question.placeholder='Por ejemplo, ¿qué hace Mica cuando pasa el patinete?';
  questionLabel.append(question);
  const endpointLabel=addText(panel,'label','Dirección del servidor con IA');
  const endpoint=document.createElement('input');endpoint.type='url';endpoint.placeholder='https://tu-servidor.example';
  endpoint.value=$('coachEndpoint').value;endpointLabel.append(endpoint);
  const tokenLabel=addText(panel,'label','Código de acceso, si se requiere');
  const token=document.createElement('input');token.type='password';token.autocomplete='off';token.value=$('coachToken').value;tokenLabel.append(token);
  let single=null;
  if(report.targetId==null){
    const label=addText(panel,'label','','check');single=document.createElement('input');single.type='checkbox';
    label.append(single,' Solo aparece un perro en el tramo');
    addText(panel,'p','El detector no ha enlazado una trayectoria. Se enviarán fotogramas sin recuadro de seguimiento.','muted');
  }
  const consentLabel=addText(panel,'label','','check');
  const consent=document.createElement('input');consent.type='checkbox';
  consentLabel.append(consent,' Autorizo enviar esta pregunta y los fotogramas al servidor indicado');
  const ask=addText(panel,'button','Preguntar');ask.disabled=true;
  const message=addText(panel,'p','','muted');message.setAttribute('role','status');
  const sync=()=>{ask.disabled=question.value.trim().length<2||!coachEndpoint(endpoint.value)||
    !consent.checked||(single&&!single.checked);};
  question.oninput=()=>{consent.checked=false;sync();};endpoint.oninput=()=>{consent.checked=false;sync();};
  token.oninput=()=>{consent.checked=false;sync();};consent.onchange=sync;
  if(single)single.onchange=sync;
  ask.onclick=async()=>{
    const origin=coachEndpoint(endpoint.value),item=clip,id=report.targetId,text=question.value.trim();
    if(!origin||!text||!consent.checked||(single&&!single.checked))return;
    const run=new AbortController();reportCoachController?.abort();reportCoachController=run;
    video.pause();video.controls=false;ask.disabled=true;
    const cancel=addText(panel,'button','Cancelar');cancel.onclick=()=>run.abort();
    try{
      message.textContent='Comprobando la conexión…';
      await timedCoach(run.signal,s=>coachStatus(origin,token.value.trim(),s));check(run.signal);
      const windows=await captureCoachFrames(video,item.rows||rows,id,item.marks||marks,report.range,seek,run.signal,p=>{
        message.textContent='Preparando fotogramas · '+Math.round(p*100)+' %';
      });
      const previous=(item.videoQuestions||[]).filter(q=>q.targetId===id).slice(-4)
        .map(q=>({question:q.question,answer:q.answer}));
      message.textContent='Leyendo el vídeo y preparando la respuesta…';
      const answer=await timedCoach(run.signal,s=>requestCoachQuestion(origin,token.value.trim(),text,previous,windows,s));
      check(run.signal);
      if(clip!==item||item.report?.targetId!==id)throw Error('La selección del perro ha cambiado. Vuelve a preguntar en esa trayectoria.');
      const entry={question:text,answer:answer.answer,observation:answer.observation,
        interpretation:answer.interpretation,advice:answer.advice,uncertainty:answer.uncertainty,
        evidenceTime:answer.evidenceTime,targetId:id,createdAt:Date.now()};
      const nextHistory=[...(item.videoQuestions||[]),entry];
      await db.patchClip(item.id,{videoQuestions:nextHistory});check(run.signal);
      item.videoQuestions=nextHistory;$('coachEndpoint').value=origin;$('coachToken').value=token.value.trim();
      try{localStorage.setItem('dogsense-coach-endpoint',origin);}catch{}
      reportCoachController=null;renderReport(item.report||report);
    }catch(e){message.textContent=run.signal.aborted?'Pregunta cancelada.':e.message||'No se pudo responder sobre el vídeo.';}
    finally{
      if(reportCoachController===run)reportCoachController=null;
      if(clip===item)video.controls=true;
      cancel.remove();consent.checked=false;sync();
    }
  };
}
function renderCriteria(parent,report){
  if(report.kind!=='video')return;
  const data=reviewData(report),measured=measureBehavior(data,report);
  const excluded=data.filter(r=>r.quality?.reviewExcluded).length;
  if(excluded)addText(parent,'p',excluded+' muestras visuales excluidas tras tus correcciones.','muted');
  const card=addText(parent,'section','','narration criteria-report');
  addText(card,'h3','Medidas observables');
  addText(card,'p',measured.usable+' de '+measured.total+' muestras con puntos corporales básicos evaluables. Las cifras describen las muestras, con posibles errores de detección.','muted');
  const sounds=measureAcoustics(data,report);
  if(sounds.length){
    const audio=addText(card,'details','','criteria-metrics');addText(audio,'summary','Sonidos estimados');
    addText(audio,'p','El modelo no identifica la fuente del sonido.','muted');
    for(const m of sounds){
      const row=addText(audio,'div','','story-moment');addText(row,'strong',m.label);
      addText(row,'p',m.count+' de '+m.eligible+' muestras acústicas clasificadas.');
      if(mode==='video'&&video.src){
        const b=addText(row,'button','Ver momento · '+timeLabel(m.example));b.onclick=()=>jumpTo(m.example);
      }
    }
  }
  if(measured.ambiguous){
    addText(card,'p','Selecciona la trayectoria del perro antes de interpretar estas medidas.');return;
  }
  if(!measured.metrics.length)addText(card,'p','No hay medidas comparables suficientes en este tramo.');
  for(const reading of interpretEvidence(measured)){
    addText(card,'p',reading.text);
    if(mode==='video'&&video.src){
      const b=addText(card,'button','Ver señal · '+timeLabel(reading.time));b.onclick=()=>jumpTo(reading.time);
    }
  }
  const order=['dog','person','moving','stationary','sit','stand'];
  const metrics=measured.metrics.slice().sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
  const list=addText(card,'details','','criteria-metrics');addText(list,'summary','Ver medidas y muestras');
  for(const m of metrics){
    const row=addText(list,'div','','story-moment');
    addText(row,'strong',m.label);
    addText(row,'p',m.count+' de '+m.eligible+' '+m.unit+'.');
    if(m.example!==null&&mode==='video'&&video.src){
      const b=addText(row,'button','Ver muestra · '+timeLabel(m.example));b.onclick=()=>jumpTo(m.example);
    }
  }
  addText(card,'p','Estas medidas son experimentales. La orientación no confirma emoción o intención.','muted');
}
async function recoverDogSelection(report){
  if(!clip?.blob||mode!=='video')return;
  const item=clip,prior=item.rows||rows;
  const candidate=prior.find(r=>r.candidates?.length);
  const t=candidate?.time??report.range?.start??0;
  showClip(item,'Pausa en un fotograma claro y marca al perro para repetir el análisis.');
  try{
    const signal=new AbortController().signal;
    if(video.readyState<2)await waitEvent(video,'loadeddata',signal);
    if(clip!==item||phase!=='review')return;
    await seek(Math.min(t,Math.max(0,video.duration-.01)),signal);
  }catch{status('No se pudo abrir ese fotograma. Reproduce el vídeo y elige otro.');}
  if(clip===item&&phase==='review')$('selectDog').scrollIntoView({block:'center'});
}
function renderReport(report){
  reportCoachController?.abort();reportCoachController=null;
  stopSpeech();
  const cleaned=reviewData(report);
  if(report.kind==='video'&&cleaned.some(r=>r.quality?.reviewExcluded)){
    report={...report,...summarize(cleaned,{duration:report.duration,marks:clip?.marks||report.events||[],
      kind:report.kind,range:report.range,sampling:report.sampling,targetId:report.requestedTarget}),version:report.version};
  }
  const reportRoot=$('report');let root=reportRoot;root.replaceChildren();root.hidden=false;
  addText(root,'h2',report.kind==='photo'?'Lo que se observa en la foto':
    report.targetId==null?'Lectura del vídeo':'Así se ha comportado '+(reportSubject(report)||'el perro'));
  if(report.kind==='video'&&clip?.blob&&(report.targetId==null||report.targetCount<report.frames*.6)){
    const help=addText(root,'section','','plan-callout');
    addText(help,'strong','El seguimiento tiene huecos');
    addText(help,'p','Puedes señalar al perro en un fotograma claro y repetir el análisis desde ese momento.');
    const button=addText(help,'button','Marcar perro y repetir');
    button.onclick=()=>void recoverDogSelection(report);
  }
  if(report.source){
    const credit=addText(root,'p','Vídeo de '+report.source.author+' · ','muted');
    const origin=addText(credit,'a','Fuente');origin.href=report.source.page;origin.target='_blank';origin.rel='noopener';
    credit.append(' · ');const license=addText(credit,'a','CC BY-SA 3.0');license.href=report.source.license;license.target='_blank';license.rel='noopener';
  }
  if(report.tracks?.length){
    const l=addText(root,'label','Perro que quieres seguir');
    const select=document.createElement('select');
    const auto=document.createElement('option');auto.value='auto';auto.textContent='Automático';select.append(auto);
    for(const t of report.tracks){
      const o=document.createElement('option');o.value=String(t.id);
      o.textContent=trackLabel(t.id)+' · '+t.count+' muestras · desde '+timeLabel(t.first);select.append(o);
    }
    select.value=report.requestedTarget==null?'auto':String(report.requestedTarget);
    select.onchange=()=>updateReportTarget(report,select.value==='auto'?null:Number(select.value));l.append(select);
    if(mode==='video'){
      const preview=addText(root,'button','Ver inicio de trayectoria');
      preview.onclick=()=>{
        const id=select.value==='auto'?report.targetId:Number(select.value);
        const t=report.tracks.find(x=>x.id===id);
        if(t)jumpTo(t.first);else status('Elige primero una trayectoria.');
      };
      if(report.tracks.length>1){
        const options=addText(root,'details','','story-moments');
        options.open=report.targetId==null;
        addText(options,'summary','Comparar perros detectados');
        addText(options,'p','Abre una muestra para localizar cada recuadro y elige cuál quieres seguir.','muted');
        for(const t of report.tracks.slice(0,6)){
          const item=addText(options,'div','','story-moment');
          addText(item,'strong',trackLabel(t.id)+' · '+t.count+' muestras');
          const previewStory=narrate(clip?.rows||rows,{targetId:t.id,name:trackLabel(t.id),kind:report.kind});
          addText(item,'p',previewStory.overview);
          const tools=addText(item,'div','','tools');
          const view=addText(tools,'button','Ver · '+timeLabel(t.first));view.onclick=()=>jumpTo(t.first);
          const pick=addText(tools,'button','Seguir '+trackLabel(t.id));
          pick.onclick=()=>updateReportTarget(report,t.id);
        }
        if(clip){
          const link=addText(root,'details','','story-moments');
          addText(link,'summary','Unir fragmentos del mismo perro');
          addText(link,'p','Si el seguimiento se cortó, selecciona solo las trayectorias que correspondan al mismo animal. No se pueden unir si aparecen a la vez.','muted');
          const inputs=[];
          for(const t of report.tracks){
            const label=addText(link,'label',trackLabel(t.id)+' · desde '+timeLabel(t.first));
            const input=document.createElement('input');input.type='checkbox';label.prepend(input);inputs.push({id:t.id,input});
          }
          const join=addText(link,'button','Unir seleccionados');
          join.onclick=async()=>{
            try{
              const ids=inputs.filter(x=>x.input.checked).map(x=>x.id);
              const result=mergeTracks(clip.rows||rows,ids);
              const annotations=(clip.annotations||[]).map(a=>ids.includes(a.targetId)
                ?{...a,targetId:result.target,originalTargetId:a.originalTargetId??a.targetId}:a);
              let subject=clip.subject;
              if(subject&&ids.includes(subject.trackId))subject={...subject,trackId:result.target,originalTrackId:subject.originalTrackId??subject.trackId};
              const next={...report,expertReading:null,coachStatusText:'',...summarize(result.rows,{duration:report.duration,marks:clip.marks||marks,kind:report.kind,
                range:report.range,sampling:report.sampling,targetId:result.target})};
              await db.patchClip(clip.id,{rows:result.rows,report:next,annotations,subject});
              Object.assign(clip,{rows:result.rows,report:next,annotations,subject});rows=result.rows;lastSummary=next;
              renderReport(next);status('Fragmentos unidos.');
            }catch(e){status(e.message);}
          };
        }
      }
    }
  }
  if(clip&&(clip.rows||rows).some(r=>(r.dogs||[]).some(d=>d.originalTrackId!=null))){
    const undo=addText(root,'button','Deshacer unión de trayectorias');
    undo.onclick=async()=>{
      try{
        const restored=restoreTracks(clip.rows||rows);
        const annotations=(clip.annotations||[]).map(a=>{
          if(a.originalTargetId==null)return a;
          const {originalTargetId,...rest}=a;return {...rest,targetId:originalTargetId};
        });
        let subject=clip.subject;
        if(subject?.originalTrackId!=null){const {originalTrackId,...rest}=subject;subject={...rest,trackId:originalTrackId};}
        const next={...report,expertReading:null,coachStatusText:'',...summarize(restored,{duration:report.duration,marks:clip.marks||marks,kind:report.kind,
          range:report.range,sampling:report.sampling,targetId:null})};
        await db.patchClip(clip.id,{rows:restored,report:next,annotations,subject});
        Object.assign(clip,{rows:restored,report:next,annotations,subject});rows=restored;lastSummary=next;renderReport(next);
        status('Unión deshecha.');
      }catch(e){status('No se pudo deshacer la unión. '+e.message);}
    };
  }
  renderNarrative(reportRoot,report);
  renderCoachPanel(reportRoot,report);
  renderVideoQuestionPanel(reportRoot,report);
  if(isVideoClip(clip)&&clip.observation?.profileId){
    const identity=addText(reportRoot,'details','','plan-panel');identity.id='identityPanel';
    const profileId=clip.observation.profileId,name=planUI.nameFor(profileId)||clip.observation.profileName||'este perro';
    addText(identity,'summary','Referencia visual de '+name);
    addText(identity,'p','La comparación utiliza colores del recuadro. La luz y el fondo pueden alterar el parecido. Confirma la identidad mirando el vídeo.','muted');
    const compare=addText(identity,'button','Comparar con referencias confirmadas'),message=addText(identity,'div','');
    compare.onclick=async()=>{
      compare.disabled=true;message.replaceChildren();
      try{
        const refs=confirmedReferences(profileId,await db.getClips(),clip.id);
        const match=suggestIdentity(reviewData(report),refs);
        if(match.status==='suggestion'){
          addText(message,'p','Por color, '+trackLabel(match.suggestedId)+' se parece a las referencias de '+name+'. Revisa el vídeo antes de confirmar.');
          const view=addText(message,'button','Revisar '+trackLabel(match.suggestedId));
          view.onclick=()=>updateReportTarget(report,match.suggestedId);
        }else addText(message,'p',match.status==='noReferences'?'Aún no hay referencias confirmadas de otros vídeos.':
          'El color no permite distinguir una trayectoria con claridad. Selecciónala mirando las muestras.','muted');
      }catch(e){addText(message,'p','No se pudo consultar la referencia. '+e.message,'muted');}
      finally{compare.disabled=false;}
    };
    const confirmed=clip.identityConfirmed;
    if(confirmed?.profileId===profileId&&confirmed.trackId===report.targetId){
      addText(identity,'p','Referencia confirmada para '+trackLabel(confirmed.trackId)+'.');
      const remove=addText(identity,'button','Quitar referencia');
      remove.onclick=async()=>{
        try{await db.patchClip(clip.id,{identityConfirmed:null});clip.identityConfirmed=null;renderReport(report);$('identityPanel').open=true;}
        catch(e){status('No se pudo quitar la referencia. '+e.message);}
      };
    }else if(report.targetId!=null&&((report.tracks?.length||0)<=1||report.requestedTarget!=null)){
      const ref=trackReference(reviewData(report),report.targetId);
      if(ref){
        const confirm=addText(identity,'button','Confirmar que '+trackLabel(report.targetId)+' es '+name);
        confirm.onclick=async()=>{
          const value={profileId,trackId:report.targetId,confirmedAt:Date.now()};
          try{await db.patchClip(clip.id,{identityConfirmed:value});clip.identityConfirmed=value;renderReport(report);$('identityPanel').open=true;}
          catch(e){status('No se pudo guardar la referencia. '+e.message);}
        };
      }else addText(identity,'p','No hay suficientes muestras de color revisables para guardar una referencia.','muted');
    }else addText(identity,'p','Elige primero la trayectoria del perro en el informe.','muted');
    const panel=addText(reportRoot,'details','','plan-panel');
    addText(panel,'summary','Comparar con el historial del perro');
    const load=addText(panel,'button','Consultar días anteriores'),output=addText(panel,'div','');
    load.onclick=async()=>{
      load.disabled=true;output.replaceChildren();
      try{
        const result=await planUI.comparisonFor(clip);
        if(!panel.isConnected)return;
        if(!result?.comparisons.length){
          addText(output,'p','Faltan dos días anteriores con la misma rutina y condiciones indicadas, o muestras comparables. Puedes completar las condiciones al editar el vínculo.','muted');
        }else{
          addText(output,'p','Comparación de muestras de '+result.name+' en la misma rutina y condiciones.','muted');
          for(const c of result.comparisons){
            addText(output,'p',c.label+' · ahora '+c.count+' de '+c.eligible+' '+c.unit+
              ' · mediana de días anteriores '+Math.round(c.median*100)+' % ('+c.days+' días).');
          }
          addText(output,'p','La cámara y las circunstancias pueden variar. Estas proporciones no miden personalidad ni demuestran un cambio estable.','muted');
        }
      }catch(e){addText(output,'p','No se pudo consultar el historial. '+e.message,'muted');load.disabled=false;}
    };
  }
  renderCriteria(reportRoot,report);
  if(isVideoClip(clip)){
    const link=addText(reportRoot,'button',clip.observation?'Editar situación y notas':'Vincular al plan de observación');
    link.onclick=()=>void planUI.openLink(clip.id,true);
  }
  const evidencePanel=addText(reportRoot,'details','','report-details');
  addText(evidencePanel,'summary','Datos, revisión y correcciones');
  root=evidencePanel;
  addText(root,'p','Estimaciones experimentales para revisar con las imágenes. Los identificadores son temporales.','muted');
  if(!((clip?.rows||rows).some(r=>r.sceneMotion)))
    addText(root,'p','No hay estimaciones de movimiento de la escena disponibles. Reanalizar el vídeo puede aportar información adicional si el fondo se distingue.','muted');
  const ambiguous=(report.tracks?.length||0)>1&&report.requestedTarget==null;
  if(report.targetId==null||ambiguous)addText(root,'p','Selecciona una trayectoria para revisar las señales del perro.');
  else addText(root,'p','Trayectoria seleccionada · '+trackLabel(report.targetId)+' · '+report.targetCount+' de '+report.frames+' muestras.');
  if(report.sampling?.step>3)addText(root,'p','El vídeo completo se ha muestreado de forma espaciada. Analiza un tramo más corto para estudiar reacciones rápidas.','muted');
  if(report.range&&report.kind==='video')addText(root,'p','Tramo '+timeLabel(report.range.start)+'–'+timeLabel(report.range.end)+' · paso aproximado '+(report.sampling?.step||0).toFixed(1)+' s.','muted');
  if(report.manualLost)addText(root,'p','La selección manual se perdió en '+report.manualLost+' muestras. Revisa los fotogramas o marca de nuevo al inicio de otro tramo.','muted');
  if(report.audioStatus)addText(root,'p',report.audioStatus+'.','muted');
  if(report.sceneStatus)addText(root,'p',report.sceneStatus,'muted');
  if(report.poseUsed===false)addText(root,'p','El análisis corporal no estaba disponible o se desactivó.','muted');
  const detectors=[...new Set((clip?.rows||rows).map(r=>r.detector).filter(Boolean))];
  if(detectors.length)addText(root,'p','Detector visual · '+detectors.join(', ')+'.','muted');
  if(report.kind!=='photo'&&!ambiguous){
    addText(root,'h3','Qué se observa por intervalos');
    for(const p of report.phases){
      const box=addText(root,'div','','phase');addText(box,'strong',timeLabel(p.start)+'–'+timeLabel(p.end));
      if(!p.target)addText(box,'p','La trayectoria elegida no se ha localizado en estas muestras.');
      else if(!p.pose)addText(box,'p','Perro localizado sin postura evaluable.');
      else if(p.signals.length){
        for(const e of p.signals)addText(box,'p',e.label+' · '+e.count+' muestras entre '+timeLabel(e.start)+' y '+timeLabel(e.end)+'.');
      }else addText(box,'p','Hay postura estimada, sin señales repetidas suficientes.');
      if(p.repeatedChange)addText(box,'p','Variación repetida de la postura estimada · '+p.repeatedChange.count+' cambios entre '+timeLabel(p.repeatedChange.start)+' y '+timeLabel(p.repeatedChange.end)+'. Revisa si son movimientos reales o errores de seguimiento.');
      else if(p.change!==null&&p.change>.18)addText(box,'p','Se aprecia variación en la configuración corporal estimada entre muestras.');
      for(const e of p.interactions||[])addText(box,'p','La separación aparente con '+trackLabel(e.other)+' '+e.direction+' entre '+timeLabel(e.start)+' y '+timeLabel(e.end)+'. La perspectiva influye y no se sabe cuál se movió.');
      if(p.sounds?.length)addText(box,'p','Audio compatible con '+p.sounds.join(', ')+'. Fuente sin identificar.');
      if(p.interpretation){
        addText(box,'strong',p.interpretation.label);
        addText(box,'p',p.interpretation.reason+' '+p.interpretation.check);
      }
      if(mode==='video'&&p.samples?.length){
        const tools=addText(box,'div','','tools'),pick=document.createElement('select');
        pick.setAttribute('aria-label','Muestra del intervalo');
        for(const sample of p.samples){
          const o=document.createElement('option');o.value=String(sample.time);
          o.textContent=timeLabel(sample.time)+' · '+(sample.visible?(sample.signals[0]||'perro localizado'):'sin trayectoria');pick.append(o);
        }
        const useful=p.samples.find(s=>s.visible&&s.signals.length)||p.samples.find(s=>s.visible);
        if(useful)pick.value=String(useful.time);
        tools.append(pick);
        const b=addText(tools,'button','Ver muestra');b.onclick=()=>jumpTo(Number(pick.value));
        const fix=addText(tools,'button','Corregir');fix.onclick=()=>{
          const panel=$('feedbackPanel'),time=$('feedbackTime');
          if(panel&&time){panel.open=true;time.value=Number(pick.value).toFixed(1);panel.scrollIntoView({block:'center',behavior:'smooth'});}
        };
      }
    }
  }else if(report.kind==='photo'&&report.phases?.length){
    const signals=report.phases.flatMap(p=>p.signals||[]);
    addText(root,'p',signals.length?signals.map(s=>s.label).join(' · '):'No hay señales corporales suficientes en esta imagen.');
  }
  const directed=!ambiguous&&report.phases?.some(p=>p.signals.some(s=>s.label.includes('otro perro')));
  if(directed){
    addText(root,'h3','Interpretación provisional');
    addText(root,'p','La orientación estimada es compatible con atención hacia otro perro. Para valorar reactividad, revisa si aparecen ladridos, tirones o intentos de alejarse y qué ocurre después. Si hay tensión, aumenta la distancia y evita forzar el encuentro.');
  }
  if(report.kind==='video'&&!ambiguous&&report.events?.length){
    addText(root,'h3','Cambios cerca de marcas');
    const events=markedSequences(reviewData(report),report,clip?.marks?.length?clip.marks:report.events);
    for(const e of events){
      const box=addText(root,'div','','phase');
      addText(box,'strong',timeLabel(e.time)+' · '+e.label);
      const message=e.status==='insufficient'?'Faltan muestras continuas o una referencia postural estable.':
        e.status==='notObserved'?'No se observó un cambio postural suficiente en las muestras disponibles.':
          'Cambio postural estimado en '+timeLabel(e.change)+(e.returned!==null?' y retorno aproximado en '+timeLabel(e.returned)+'.':' sin retorno confirmado en las muestras posteriores.');
      addText(box,'p',message);
      if(e.status!=='insufficient'&&video.src){
        const b=addText(box,'button','Ver marca');b.onclick=()=>jumpTo(e.time);
      }
    }
    addText(root,'p','La proximidad temporal no demuestra que la marca causara el cambio. Los umbrales son heurísticos.','muted');
  }
  addText(root,'p','El vídeo no confirma emociones, intención ni diagnóstico clínico. Si hay riesgo de mordida o cambios bruscos, consulta con un veterinario o profesional de conducta cualificado.','muted');
  const detail=addText(root,'details','');detail.id='feedbackPanel';addText(detail,'summary','Revisión y correcciones');
  addText(detail,'p','Versión '+report.version+' · '+report.frames+' muestras · '+report.multiple+' con varios perros. Las puntuaciones no son probabilidades calibradas.');
  const reviewLabel=addText(detail,'label','Interpretación general del revisor');
  const review=document.createElement('select');
  for(const name of ['Sin clasificar','Reposo','Atención','Juego','Incomodidad','Reactividad posible','Otra']){const o=document.createElement('option');o.textContent=name;review.append(o);}
  review.value=clip?.review?.label||'Sin clasificar';reviewLabel.append(review);
  const label=addText(detail,'label','Observación o corrección');
  const input=document.createElement('textarea');input.rows=3;input.value=clip?.notes||'';label.append(input);
  const save=addText(detail,'button','Guardar nota');save.onclick=async()=>{
    if(!clip)return;clip.notes=input.value;clip.review={label:review.value,source:'revisor',date:Date.now()};
    try{await db.patchClip(clip.id,{notes:clip.notes,review:clip.review});status('Nota guardada.');}
    catch{status('No se pudo guardar la nota en este dispositivo.');}
  };
  if(report.kind==='video'){
    const form=addText(detail,'div','','stack');
    addText(form,'h3','Corregir un momento concreto');
    addText(form,'p','Al marcar una señal incorrecta se excluye la muestra visual próxima de las medidas y la narración. La grabación original se conserva.','muted');
    const tl=addText(form,'label','Segundo del vídeo');
    const ti=document.createElement('input');ti.id='feedbackTime';ti.type='number';ti.min='0';ti.max=String(report.duration);ti.step='.1';ti.value=String(Math.round((report.range?.start||0)*10)/10);tl.append(ti);
    const ll=addText(form,'label','Lo que observas');
    const sel=document.createElement('select');
    for(const name of ['Atención a otro perro','Ladrido','Se acerca','Se aleja','Pausa o reposo','Juego','Señal incorrecta','Otra']){const o=document.createElement('option');o.textContent=name;sel.append(o);}ll.append(sel);
    const nl=addText(form,'label','Detalle');const note=document.createElement('textarea');note.rows=2;nl.append(note);
    const add=addText(form,'button','Guardar corrección');add.onclick=async()=>{
      const t=Number(ti.value);if(!clip||ti.value===''||!Number.isFinite(t)||t<0||t>report.duration){status('Indica un segundo válido.');return;}
      if(sel.value==='Señal incorrecta'&&ambiguous){status('Selecciona primero la trayectoria del perro.');return;}
      const nearest=(clip.rows||rows).reduce((a,b)=>Math.abs(a.time-t)<Math.abs(b.time-t)?a:b,{time:Infinity});
      const matched=Number.isFinite(nearest.time)&&Math.abs(nearest.time-t)<=Math.min(2.5,(report.sampling?.step||.8)/2+.05);
      const annotations=clip.annotations||[];
      const next=[...annotations,{time:t,label:sel.value,note:note.value,version:VERSION,targetId:report.targetId,
        sampledTime:matched?nearest.time:null,date:Date.now()}];
      try{await db.patchClip(clip.id,{annotations:next});clip.annotations=next;
        renderReport(clip.report||report);$('feedbackPanel').parentElement.open=true;$('feedbackPanel').open=true;
        status(sel.value==='Señal incorrecta'&&!matched?'Nota guardada sin una muestra cercana para excluir.':'Corrección guardada en el diario.');
      }
      catch{status('No se pudo guardar la corrección.');}
    };
    for(const [index,a] of (clip?.annotations||[]).entries()){
      const line=addText(form,'div','','story-moment');
      addText(line,'p',timeLabel(a.time)+' · '+a.label+(a.note?' · '+a.note:''));
      const remove=addText(line,'button','Quitar corrección');
      remove.onclick=async()=>{
        if(!confirm('¿Quitar esta corrección del diario?'))return;
        const next=(clip.annotations||[]).filter((_,i)=>i!==index);
        try{await db.patchClip(clip.id,{annotations:next});clip.annotations=next;
          renderReport(clip.report||report);$('feedbackPanel').parentElement.open=true;$('feedbackPanel').open=true;status('Corrección eliminada.');
        }catch{status('No se pudo quitar la corrección.');}
      };
    }
  }
  if(clip?.blob){
    const reanalyze=addText(reportRoot,'button','Reanalizar este archivo');
    reanalyze.onclick=()=>{showClip(clip,'Elige otro tramo o ajusta las opciones antes de analizar.');$('stage').scrollIntoView({block:'start'});};
  }
  const exportReport=addText(detail,'button','Exportar informe');
  exportReport.onclick=()=>{
    // Legacy response estimates are replaced by the stricter marked sequences.
    const {responses,...exported}=report;
    const criteria=report.kind==='video'?{
      version:'0.34',status:'experimental',measures:measureBehavior(reviewData(report),report),
      acoustics:measureAcoustics(clip?.rows||rows,report),
      markedSequences:markedSequences(reviewData(report),report,clip?.marks?.length?clip.marks:report.events||[])
    }:null;
    downloadItem({name:'DogSense-informe-'+Date.now()+'.json',blob:new Blob([JSON.stringify({
      report:exported,criteria,observation:clip?.observation||null,notes:clip?.notes||'',
      review:clip?.review||null,annotations:clip?.annotations||[],rows:clip?.rows||[]
    },null,2)],{type:'application/json'})});
  };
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
  $('modelStatus').textContent=$('soundModel').checked?'Se clasificará el audio al analizar.':'Clasificación acústica desactivada.';
  if(!$('soundModel').checked)audioClassifier.close();
};
$('pose').onchange=()=>{
  if(!$('pose').checked){poseOK=false;poseEngine.close();$('modelStatus').textContent='Análisis corporal desactivado.';}
  else $('modelStatus').textContent='El modelo corporal se preparará al analizar.';
};
$('useCurrent').onclick=()=>{
  if(!Number.isFinite(video.duration))return;
  const start=Math.min(video.currentTime,Math.max(0,video.duration-.1));
  $('rangeStart').value=start.toFixed(1);$('rangeEnd').value=Math.min(video.duration,start+30).toFixed(1);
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
  if(reportOnly&&item.report&&(item.report.version===VERSION||(Array.isArray(item.rows)&&Array.isArray(item.report.tracks)))){
    rows=item.rows||[];
    const report=item.report.version===VERSION?item.report:{...item.report,
      ...summarize(rows,{duration:item.report.duration,marks:item.marks||[],kind:item.report.kind,
        range:item.report.range,sampling:item.report.sampling,targetId:item.report.requestedTarget}),
      version:item.report.version};
    lastSummary=report;setPhase('done','Informe recuperado.');renderMarks();renderReport(report);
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
      if(isVideoClip(item)){
        const link=addText(tools,'button',item.observation?'Editar vínculo':'Vincular al perfil');
        link.onclick=()=>void planUI.openLink(item.id);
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
  poseEngine.close();detectorEngine.close();sceneDetector.close();audioClassifier.close();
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
// The address is a preference. Access codes and consent stay in memory.
try{
  const saved=localStorage.getItem('dogsense-coach-endpoint');
  $('coachEndpoint').value=saved||(['localhost','127.0.0.1','[::1]'].includes(location.hostname)?location.origin:'');
}catch{}
for(const id of ['coachEndpoint','coachToken']){
  $(id).addEventListener('input',()=>{
    $('coachEnabled').checked=false;$('coachConnection').textContent='Servicio sin comprobar.';
  });
}
$('checkCoach').onclick=async()=>{
  const endpoint=coachEndpoint($('coachEndpoint').value);
  if(!endpoint){$('coachConnection').textContent='Indica una dirección HTTPS válida o localhost.';return;}
  const button=$('checkCoach');button.disabled=true;$('coachConnection').textContent='Comprobando…';
  try{
    await timedCoach(new AbortController().signal,s=>coachStatus(endpoint,$('coachToken').value.trim(),s));
    $('coachConnection').textContent='Servicio preparado. Puedes activar la interpretación para este vídeo.';
    try{localStorage.setItem('dogsense-coach-endpoint',endpoint);}catch{}
  }catch(e){$('coachConnection').textContent=e.message||'No se pudo conectar.';$('coachEnabled').checked=false;}
  finally{button.disabled=false;}
};
avatar();
const sourceList=$('scienceSources');
if(sourceList)for(const source of Object.values(SOURCES)){
  const li=addText(sourceList,'li',''),a=addText(li,'a',source.name);
  a.href=source.url;a.target='_blank';a.rel='noopener';
}
void planUI.initialize();
document.querySelector('.bottom [data-page="home"]').setAttribute('aria-current','page');

