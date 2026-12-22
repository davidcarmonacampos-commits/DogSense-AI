import {Tracker, iou, LINKS} from './analysis.js?v=0.32';
import {detectorEngine} from './detector.js?v=0.32';
import {ManualTracker,grayPixels} from './manual-tracker.js?v=0.32';
import {SceneMotion} from './scene-motion.js?v=0.32';
import {dogCandidates,isDogEvidence,needsSearch} from './dog-evidence.js?v=0.32';
const scripts=new Map();
function script(url){
  if(!scripts.has(url))scripts.set(url,new Promise((resolve,reject)=>{
    const el=document.createElement('script');el.src=url;el.onload=resolve;
    el.onerror=()=>{el.remove();scripts.delete(url);reject(Error('No se pudo cargar una biblioteca de visión.'));};
    document.head.append(el);
  }));
  return scripts.get(url);
}
let detectorPromise=null;
function loadLegacyDetector(){
  if(!detectorPromise)detectorPromise=(async()=>{
    await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
    try{await tf.ready();return await cocoSsd.load({base:'mobilenet_v2'});}
    catch(e){await tf.setBackend('cpu');await tf.ready();return await cocoSsd.load({base:'mobilenet_v2'});}
  })().catch(e=>{detectorPromise=null;throw e;});
  return detectorPromise;
}
let preferredDetector=null;
export function loadDetector(progress){
  if(!preferredDetector)preferredDetector=detectorEngine.load(progress).then(()=>detectorEngine)
    .catch(()=>loadLegacyDetector()).catch(e=>{preferredDetector=null;throw e;});
  return preferredDetector;
}
class PoseEngine {
  constructor(){this.worker=null;this.pending=new Map();this.next=0;this.ready=null;this.progress=()=>{};}
  request(type,rgba){
    if(!this.worker){
      this.worker=new Worker(new URL('./pose-worker.js?v=0.32',import.meta.url));
      this.worker.onmessage=({data})=>{
        if(data.type==='progress'){this.progress(data.value);return;}
        const p=this.pending.get(data.id);if(!p)return;
        clearTimeout(p.timer);this.pending.delete(data.id);
        if(data.type==='error')p.reject(Error(data.error));else p.resolve(data);
      };
      this.worker.onerror=()=>this.close(Error('Falló el proceso de análisis corporal.'));
    }
    const id=++this.next;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(Error('El modelo corporal tardó demasiado.')),180000);
      this.pending.set(id,{resolve,reject,timer});
      try{this.worker.postMessage({id,type,rgba},rgba?[rgba]:[]);}
      catch(e){clearTimeout(timer);this.pending.delete(id);reject(e);}
    });
  }
  load(progress){
    if(progress)this.progress=progress;
    if(!this.ready)this.ready=this.request('init').catch(e=>{this.close(e);throw e;});
    return this.ready;
  }
  async infer(rgba){await this.load();return (await this.request('infer',rgba)).points;}
  close(error=Error('Análisis corporal cancelado.')){
    this.worker?.terminate();this.worker=null;this.ready=null;
    for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();
  }
}
export const poseEngine=new PoseEngine();
const canvas=()=>document.createElement('canvas');
function quality(source){
  const c=canvas();c.width=64;c.height=48;const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(source,0,0,64,48);
  const a=g.getImageData(0,0,64,48).data,l=new Float32Array(64*48);
  let sum=0,edge=0;
  for(let i=0;i<l.length;i++){l[i]=.299*a[4*i]+.587*a[4*i+1]+.114*a[4*i+2];sum+=l[i];}
  for(let y=1;y<48;y++)for(let x=1;x<64;x++){const i=y*64+x;edge+=Math.abs(l[i]-l[i-1])+Math.abs(l[i]-l[i-64]);}
  const brightness=sum/l.length,detail=edge/(2*63*47);
  return {brightness,detail,lowLight:brightness<30,lowDetail:detail<3};
}
function appearance(source,box){
  const c=canvas();c.width=c.height=12;const g=c.getContext('2d',{willReadFrequently:true});
  g.drawImage(source,...box,0,0,12,12);
  const a=g.getImageData(0,0,12,12).data,hist=Array(24).fill(0);
  let count=0;
  for(let y=1;y<11;y++)for(let x=1;x<11;x++){
    if(((x-5.5)/5.5)**2+((y-5.5)/5.5)**2>1)continue;
    const k=4*(y*12+x);count++;
    for(let ch=0;ch<3;ch++)hist[ch*8+Math.min(7,a[k+ch]>>5)]++;
  }
  return hist.map(v=>v/count);
}
function clampBox(b,w,h){
  const x=Math.max(0,b[0]),y=Math.max(0,b[1]),r=Math.min(w,b[0]+b[2]),d=Math.min(h,b[1]+b[3]);
  return [x,y,Math.max(0,r-x),Math.max(0,d-y)];
}
async function cropDogs(model,c,rect,threshold=.13){
  const [x,y,tw,th]=rect, tile=canvas();tile.width=480;tile.height=480;
  const g=tile.getContext('2d'),scale=Math.min(480/tw,480/th),ox=(480-tw*scale)/2,oy=(480-th*scale)/2;
  g.fillStyle='#808080';g.fillRect(0,0,480,480);g.drawImage(c,x,y,tw,th,ox,oy,tw*scale,th*scale);
  const hits=[];
  for(const p of await model.detect(tile,30,threshold)){
    if(p.class!=='dog'||p.score<(model===detectorEngine ? threshold : .4))continue;
    const [a,b,d,e]=p.bbox,raw=[x+(a-ox)/scale,y+(b-oy)/scale,d/scale,e/scale];
    const left=Math.max(x,raw[0]),top=Math.max(y,raw[1]);
    const right=Math.min(x+tw,raw[0]+raw[2]),bottom=Math.min(y+th,raw[1]+raw[3]);
    const box=[left,top,right-left,bottom-top];
    if(box[2]>0&&box[3]>0)hits.push({...p,bbox:box,source:'recorte'});
  }
  return hits;
}
async function tileDogs(model,c,index){
  const w=c.width,h=c.height,tw=Math.max(1,Math.round(w*.60)),th=Math.max(1,Math.round(h*.65)),out=[];
  const rects=model===detectorEngine
    ? [[0,0,tw,th],[(w-tw)/2,0,tw,th],[w-tw,0,tw,th],[0,h-th,tw,th],[(w-tw)/2,h-th,tw,th],[w-tw,h-th,tw,th]]
    : [[0,(h-th)/2,tw,th],[(w-tw)/2,(h-th)/2,tw,th],[w-tw,(h-th)/2,tw,th]];
  // Search all regions first, then rotate through pairs to limit mobile work.
  const column=Math.floor(index/4-1)%3;
  const search=index===0||model!==detectorEngine?rects:[rects[column],rects[column+3]];
  for(const rect of search)
    out.push(...await cropDogs(model,c,rect));
  const kept=[];
  for(const p of out.sort((a,b)=>b.score-a.score))if(!kept.some(q=>iou(p.bbox,q.bbox)>.4))kept.push(p);
  return kept;
}
async function recoverNear(model,c,bbox){
  const [x,y,w,h]=bbox,pad=2.2;
  const rect=clampBox([x+w/2-w*pad/2,y+h/2-h*pad/2,w*pad,h*pad],c.width,c.height);
  if(rect[2]<16||rect[3]<16)return [];
  return (await cropDogs(model,c,rect,.13)).filter(p=>iou(p.bbox,bbox)>.05)
    .sort((a,b)=>(b.score+iou(b.bbox,bbox)*.2)-(a.score+iou(a.bbox,bbox)*.2)).slice(0,1);
}
async function estimate(c,bbox){
  const [x,y,w,h]=bbox,side=Math.max(w,h)*1.25,left=x+w/2-side/2,top=y+h/2-side/2;
  const crop=canvas();crop.width=crop.height=256;
  const g=crop.getContext('2d',{willReadFrequently:true});g.fillStyle='black';g.fillRect(0,0,256,256);
  g.drawImage(c,left,top,side,side,0,0,256,256);
  const rgba=g.getImageData(0,0,256,256).data;
  return (await poseEngine.infer(rgba.buffer)).map(p=>({...p,x:left+p.x*side/256,y:top+p.y*side/256}));
}
export class VisionSession{
  constructor(){this.tracker=new Tracker();this.peopleTracker=new Tracker();this.sceneMotion=new SceneMotion();this.index=0;this.frame=canvas();this.lastBoxes=[];this.manual=null;this.small=canvas();}
  manualImage(source){
    const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;
    const c=this.small,scale=Math.min(1,200/Math.max(sw,sh));
    c.width=Math.max(1,Math.round(sw*scale));c.height=Math.max(1,Math.round(sh*scale));
    const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(source,0,0,c.width,c.height);
    return {pixels:grayPixels(g.getImageData(0,0,c.width,c.height).data),w:c.width,h:c.height};
  }
  advanceManual(source,time){
    if(!this.manual)return null;
    const {pixels,w,h}=this.manualImage(source);return this.manual.update(pixels,w,h,time);
  }
  seed(source,normalized,time){
    const {pixels,w,h}=this.manualImage(source),box=[normalized[0]*w,normalized[1]*h,normalized[2]*w,normalized[3]*h];
    const tracker=new ManualTracker();
    if(!tracker.seed(pixels,w,h,box,time))throw Error('La selección tiene poco detalle. Elige un fotograma más claro.');
    this.manual=tracker;this.manualSeed={time,box:normalized};
  }
  async analyze(source,time,{pose=false}={}){
    const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;
    if(!sw||!sh)throw Error('La imagen todavía no está disponible.');
    const ratio=Math.min(1,960/Math.max(sw,sh)),c=this.frame;
    c.width=Math.max(1,Math.round(sw*ratio));c.height=Math.max(1,Math.round(sh*ratio));
    c.getContext('2d').drawImage(source,0,0,c.width,c.height);
    const q=quality(c),model=await loadDetector(),legacy=model!==detectorEngine;
    const pred=await model.detect(c,50,legacy?.35:.13);
    let candidates=dogCandidates(pred,{legacy}).map(p=>({...p,source:'global'}));
    if(!this.manual&&!candidates.some(p=>p.score>=(legacy?.4:.23))){
      for(const old of this.lastBoxes.slice(0,2)){
        if(time<old.time||time-old.time>2.5)continue;
        const found=await recoverNear(model,c,old.bbox);
        candidates=dogCandidates([...candidates,...found],{legacy});
      }
    }
    if(!this.manual&&needsSearch(candidates,this.index)){
      const tiles=await tileDogs(model,c,this.index);
      candidates=dogCandidates([...candidates,...tiles],{legacy});
    }
    const tracked=this.tracker.update(candidates.map(p=>({...p,appearance:appearance(c,p.bbox)})),time);
    let dogs=tracked.filter(isDogEvidence);
    this.lastBoxes=dogs.map(d=>({bbox:d.bbox,time}));
    this.index++;
    let manualLost=false;
    if(this.manual){
      const {pixels,w,h}=this.manualImage(source),match=this.manual.update(pixels,w,h,time);
      if(match){
        const [x,y,bw,bh]=match.box,box=[x*c.width/w,y*c.height/h,bw*c.width/w,bh*c.height/h];
        dogs=dogs.filter(d=>iou(d.bbox,box)<.25);
        dogs.unshift({class:'dog',bbox:box,trackId:0,source:'selección manual',score:null,match:match.similarity});
      }else manualLost=true;
    }
    const people=this.peopleTracker.update(pred.filter(p=>p.class==='person'&&p.score>=.4)
      .map(p=>({bbox:p.bbox,score:p.score,appearance:appearance(c,p.bbox)})),time);
    const sceneMotion=this.sceneMotion.update(c,time,[...dogs,...people].map(d=>d.bbox));
    let poseError=null;
    if(pose){
      for(const d of dogs.slice().sort((a,b)=>(b.trackId===0)-(a.trackId===0)||(b.score||0)-(a.score||0)).slice(0,2)){
        try{d.points=await estimate(c,d.bbox);}
        catch(e){poseError=e.message;break;}
      }
    }
    return {time,dogs,people,sceneMotion,quality:q,width:c.width,height:c.height,poseError,manualLost,
      candidates:tracked.filter(d=>!isDogEvidence(d)).map(({bbox,score})=>({bbox,score})),
      detector:model.name||'COCO-SSD'};
  }
}
export function drawOverlay(canvas,row){
  const g=canvas.getContext('2d');canvas.width=row.width;canvas.height=row.height;
  g.lineWidth=Math.max(2,row.width/450);g.font=Math.max(12,row.width/65)+'px system-ui';
  for(const o of row.sceneObjects||[]){
    const [x,y,w,h]=o.bbox;
    g.strokeStyle='#ffae70';g.fillStyle='#ffae70';g.setLineDash([6,4]);g.strokeRect(x,y,w,h);g.setLineDash([]);
    g.fillText('Posible '+({scooter:'patinete',bicycle:'bicicleta',skateboard:'monopatín',motorcycle:'moto',car:'coche',ball:'pelota',wheeled:'objeto con ruedas'}[o.kind]||'estímulo'),x,Math.max(14,y-5));
  }
  for(const d of row.candidates||[]){
    const [x,y,w,h]=d.bbox;g.strokeStyle='#ffcb74';g.fillStyle='#ffcb74';
    g.setLineDash([6,5]);g.strokeRect(x,y,w,h);g.setLineDash([]);
    g.fillText('Posible perro',x,Math.max(14,y-5));
  }
  for(const d of row.dogs){
    const [x,y,w,h]=d.bbox;g.strokeStyle='#b9ef83';g.fillStyle='#b9ef83';g.strokeRect(x,y,w,h);
    g.fillText(d.trackId===0?'Selección':'Perro '+d.trackId,x,Math.max(14,y-5));
    if(!d.points)continue;
    g.strokeStyle='#ffe194';g.fillStyle='#ffe194';
    for(const [a,b] of LINKS){let p=d.points[a],q=d.points[b];if(p.score<.35||q.score<.35)continue;g.beginPath();g.moveTo(p.x,p.y);g.lineTo(q.x,q.y);g.stroke();}
    for(const p of d.points)if(p.score>=.35){g.beginPath();g.arc(p.x,p.y,Math.max(2,row.width/240),0,2*Math.PI);g.fill();}
  }
}
