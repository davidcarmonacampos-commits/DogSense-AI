import {Tracker, iou, LINKS} from './analysis.js';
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
export function loadDetector(){
  if(!detectorPromise)detectorPromise=(async()=>{
    await script('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    await script('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
    try{await tf.ready();return await cocoSsd.load({base:'mobilenet_v2'});}
    catch(e){await tf.setBackend('cpu');await tf.ready();return await cocoSsd.load({base:'mobilenet_v2'});}
  })().catch(e=>{detectorPromise=null;throw e;});
  return detectorPromise;
}
class PoseEngine {
  constructor(){this.worker=null;this.pending=new Map();this.next=0;this.ready=null;this.progress=()=>{};}
  request(type,rgba){
    if(!this.worker){
      this.worker=new Worker(new URL('./pose-worker.js',import.meta.url));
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
function clampBox(b,w,h){
  const x=Math.max(0,b[0]),y=Math.max(0,b[1]),r=Math.min(w,b[0]+b[2]),d=Math.min(h,b[1]+b[3]);
  return [x,y,Math.max(0,r-x),Math.max(0,d-y)];
}
async function cropDogs(model,c,rect){
  const [x,y,tw,th]=rect, tile=canvas();tile.width=480;tile.height=480;
  const g=tile.getContext('2d'),scale=Math.min(480/tw,480/th),ox=(480-tw*scale)/2,oy=(480-th*scale)/2;
  g.fillStyle='#808080';g.fillRect(0,0,480,480);g.drawImage(c,x,y,tw,th,ox,oy,tw*scale,th*scale);
  const hits=[];
  for(const p of await model.detect(tile,20,.25)){
    if(p.class!=='dog'||p.score<.4)continue;
    const [a,b,d,e]=p.bbox,raw=[x+(a-ox)/scale,y+(b-oy)/scale,d/scale,e/scale];
    const left=Math.max(x,raw[0]),top=Math.max(y,raw[1]);
    const right=Math.min(x+tw,raw[0]+raw[2]),bottom=Math.min(y+th,raw[1]+raw[3]);
    const box=[left,top,right-left,bottom-top];
    if(box[2]>0&&box[3]>0)hits.push({...p,bbox:box,source:'recorte'});
  }
  return hits;
}
async function tileDogs(model,c){
  const w=c.width,h=c.height,tw=Math.max(1,Math.round(w*.65)),th=Math.max(1,Math.round(h*.75)),out=[];
  for(const [x,y] of [[0,(h-th)/2],[(w-tw)/2,(h-th)/2],[w-tw,(h-th)/2]])
    out.push(...await cropDogs(model,c,[x,y,tw,th]));
  const kept=[];
  for(const p of out.sort((a,b)=>b.score-a.score))if(!kept.some(q=>iou(p.bbox,q.bbox)>.4))kept.push(p);
  return kept;
}
async function recoverNear(model,c,bbox){
  const [x,y,w,h]=bbox,pad=1.65;
  const rect=clampBox([x+w/2-w*pad/2,y+h/2-h*pad/2,w*pad,h*pad],c.width,c.height);
  if(rect[2]<16||rect[3]<16)return [];
  return (await cropDogs(model,c,rect)).filter(p=>iou(p.bbox,bbox)>.08).sort((a,b)=>b.score-a.score).slice(0,1);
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
  constructor(){this.tracker=new Tracker();this.index=0;this.frame=canvas();this.lastBox=null;}
  async analyze(source,time,{pose=false}={}){
    const sw=source.videoWidth||source.naturalWidth||source.width,sh=source.videoHeight||source.naturalHeight||source.height;
    if(!sw||!sh)throw Error('La imagen todavía no está disponible.');
    const ratio=Math.min(1,960/Math.max(sw,sh)),c=this.frame;
    c.width=Math.max(1,Math.round(sw*ratio));c.height=Math.max(1,Math.round(sh*ratio));
    c.getContext('2d').drawImage(source,0,0,c.width,c.height);
    const q=quality(c),model=await loadDetector(),pred=await model.detect(c,30,.2);
    let dogs=pred.filter(p=>p.class==='dog'&&p.score>=.35).map(p=>({...p,source:'global'}));
    if(!dogs.length&&this.lastBox&&time-this.lastBox.time<=3&&time>=this.lastBox.time)
      dogs=await recoverNear(model,c,this.lastBox.bbox);
    if(!dogs.length&&this.index%3===0)dogs=await tileDogs(model,c);
    this.lastBox=dogs.length===1?{bbox:dogs[0].bbox,time}:null;
    this.index++;
    dogs=this.tracker.update(dogs,time);
    const people=pred.filter(p=>p.class==='person'&&p.score>=.5).map(p=>({bbox:p.bbox,score:p.score}));
    let poseError=null;
    if(pose){
      for(const d of dogs.slice().sort((a,b)=>b.score-a.score).slice(0,2)){
        try{d.points=await estimate(c,d.bbox);}
        catch(e){poseError=e.message;break;}
      }
    }
    return {time,dogs,people,quality:q,width:c.width,height:c.height,poseError};
  }
}
export function drawOverlay(canvas,row){
  const g=canvas.getContext('2d');canvas.width=row.width;canvas.height=row.height;
  g.lineWidth=Math.max(2,row.width/450);g.font=Math.max(12,row.width/65)+'px system-ui';
  for(const d of row.dogs){
    const [x,y,w,h]=d.bbox;g.strokeStyle='#b9ef83';g.fillStyle='#b9ef83';g.strokeRect(x,y,w,h);
    g.fillText('Perro '+d.trackId,x,Math.max(14,y-5));
    if(!d.points)continue;
    g.strokeStyle='#ffe194';g.fillStyle='#ffe194';
    for(const [a,b] of LINKS){let p=d.points[a],q=d.points[b];if(p.score<.35||q.score<.35)continue;g.beginPath();g.moveTo(p.x,p.y);g.lineTo(q.x,q.y);g.stroke();}
    for(const p of d.points)if(p.score>=.35){g.beginPath();g.arc(p.x,p.y,Math.max(2,row.width/240),0,2*Math.PI);g.fill();}
  }
}
