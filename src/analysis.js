export const VERSION = '0.34';
export const JOINTS = ['ojo izquierdo','ojo derecho','nariz','cuello','base de cola','hombro izquierdo','codo izquierdo','pata delantera izquierda','hombro derecho','codo derecho','pata delantera derecha','cadera izquierda','rodilla izquierda','pata trasera izquierda','cadera derecha','rodilla derecha','pata trasera derecha'];
export const LINKS = [[0,1],[0,2],[1,2],[2,3],[3,4],[3,5],[5,6],[6,7],[3,8],[8,9],[9,10],[4,11],[11,12],[12,13],[4,14],[14,15],[15,16]];
const center = b => [b[0]+b[2]/2,b[1]+b[3]/2];
export function iou(a,b) {
  const overlap=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*
    Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
  const union=a[2]*a[3]+b[2]*b[3]-overlap;
  return union>0?overlap/union:0;
}
function appearanceDistance(a,b){
  if(!a||!b||a.length!==b.length||!a.length)return null;
  let affinity=0;for(let i=0;i<a.length;i++)affinity+=Math.sqrt(Math.max(0,a[i]*b[i]));
  return Math.max(0,1-affinity/3);
}
export class Tracker {
  constructor(){this.tracks=[];this.next=1;}
  update(detections,time) {
    this.tracks=this.tracks.filter(t=>time>=t.time&&time-t.time<=(t.appearance?5:3));
    const pairs=[];
    for(const t of this.tracks) for(let i=0;i<detections.length;i++){
      const d=detections[i],b=d.bbox,a=t.bbox,ca=center(a),cb=center(b);
      const distance=Math.hypot(ca[0]-cb[0],ca[1]-cb[1])/Math.max(1,Math.hypot(a[2],a[3]));
      const overlap=iou(a,b),appearance=appearanceDistance(t.appearance,d.appearance);
      const similar=appearance!==null&&appearance<.23;
      if((time-t.time<=3&&(overlap>=.12||distance<.38))||
        (similar&&(distance<1.6||(appearance<.10&&time-t.time<=2&&distance<2.8)))){
        const penalty=appearance===null?0:appearance*2.5;
        pairs.push({t,i,cost:distance+(1-overlap)*.6+penalty});
      }
    }
    pairs.sort((a,b)=>a.cost-b.cost);
    const usedTracks=new Set(),usedDet=new Set(),result=new Array(detections.length);
    for(const {t,i} of pairs){
      if(usedTracks.has(t.id)||usedDet.has(i))continue;
      usedTracks.add(t.id);usedDet.add(i);
      const d=detections[i],appearance=appearanceDistance(t.appearance,d.appearance);
      t.bbox=d.bbox;t.time=time;t.hits=(t.hits||1)+1;
      if(d.appearance){
        t.appearance=t.appearance?t.appearance.map((v,k)=>.75*v+.25*d.appearance[k]):d.appearance.slice();
      }
      result[i]={...d,trackId:t.id,trackHits:t.hits,
        appearanceMatch:appearance===null?null:1-appearance};
    }
    for(let i=0;i<detections.length;i++) if(!result[i]){
      const d=detections[i],t={id:this.next++,bbox:d.bbox,time,hits:1,appearance:d.appearance?.slice()};
      this.tracks.push(t);result[i]={...d,trackId:t.id,trackHits:1,appearanceMatch:null};
    }
    return result;
  }
}
const visible = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.score>=0.35;
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
function pointsToward(nose,headX,headY,box,torso,maxDistance,alignment){
  if(!Array.isArray(box)||box.length!==4)return false;
  const [x,y,w,h]=box,hn=Math.hypot(headX,headY);
  if(hn<torso*.12||w<=0||h<=0)return false;
  // A person's center is often below a dog's head. Test several visible
  // regions of the projected box, keeping the distance and direction gates.
  for(const fy of [.25,.5,.75]){
    const tx=Math.max(x,Math.min(x+w,nose.x)),ty=y+h*fy;
    for(const px of [tx,x+w/2]){
      const dx=px-nose.x,dy=ty-nose.y,d=Math.hypot(dx,dy);
      if(d>torso*.25&&d<torso*maxDistance&&(headX*dx+headY*dy)/(hn*d)>alignment)return true;
    }
  }
  return false;
}
export function jointAngle(a,b,c){
  if(![a,b,c].every(visible))return null;
  const x=a.x-b.x,y=a.y-b.y,u=c.x-b.x,v=c.y-b.y,den=Math.hypot(x,y)*Math.hypot(u,v);
  return den>1e-6?Math.acos(Math.max(-1,Math.min(1,(x*u+y*v)/den)))*180/Math.PI:null;
}
export function poseSignals(points,people=[],otherDogs=[]) {
  if(!Array.isArray(points)||points.length!==17)return [];
  const nose=points[2],neck=points[3],tail=points[4];
  if(![nose,neck,tail].every(visible))return [];
  const torso=dist(neck,tail);
  if(torso<8)return [];
  const signals=[];
  const h=(neck.y-nose.y)/torso;
  if(h>0.22)signals.push('nariz elevada respecto al cuello');
  else if(h< -0.22)signals.push('nariz baja respecto al cuello');
  const horizontal=(nose.x-neck.x)/torso;
  if(horizontal>.20)signals.push('cabeza orientada hacia la derecha de la imagen');
  else if(horizontal<-.20)signals.push('cabeza orientada hacia la izquierda de la imagen');
  const paws=[7,10,13,16].map(i=>points[i]);
  if(paws.every(visible)){
    const front=(paws[0].y+paws[1].y)/2,back=(paws[2].y+paws[3].y)/2;
    if((back-front)/torso>0.30)signals.push('patas delanteras más altas en la imagen que las traseras');
  }
  const rear=[jointAngle(points[11],points[12],points[13]),jointAngle(points[14],points[15],points[16])];
  const front=[jointAngle(points[5],points[6],points[7]),jointAngle(points[8],points[9],points[10])];
  if(rear.every(a=>a!==null&&a<115)&&front.every(a=>a!==null&&a>140))
    signals.push('patas traseras flexionadas y delanteras más extendidas, compatible con estar sentado');
  else if(front.every(a=>a!==null&&a<110))
    signals.push('patas delanteras flexionadas en la imagen');
  const hx=nose.x-neck.x,hy=nose.y-neck.y,hn=Math.hypot(hx,hy);
  if(hn>torso*0.12){
    for(const p of people){
      if(pointsToward(nose,hx,hy,p.bbox,torso,2,.78)){
        signals.push('cabeza orientada aproximadamente hacia una persona en la imagen');break;
      }
    }
  }
  if(hn>torso*0.12){
    for(const d of otherDogs){
      if(pointsToward(nose,hx,hy,d.bbox,torso,4,.82)){
        signals.push('cabeza orientada aproximadamente hacia otro perro en la imagen');break;
      }
    }
  }
  return signals;
}
export function poseChange(a,b) {
  if(!a||!b||!Number.isFinite(a.trackId)||a.trackId!==b.trackId||!a.points||!b.points)return null;
  const [pa,pb]=[a.points,b.points];
  if(![pa[3],pa[4],pb[3],pb[4]].every(visible))return null;
  const sa=dist(pa[3],pa[4]),sb=dist(pb[3],pb[4]);
  if(sa<8||sb<8)return null;
  let sum=0,n=0;
  for(let i=0;i<17;i++){
    if(!visible(pa[i])||!visible(pb[i]))continue;
    sum+=Math.hypot((pa[i].x-pa[3].x)/sa-(pb[i].x-pb[3].x)/sb,
                    (pa[i].y-pa[3].y)/sa-(pb[i].y-pb[3].y)/sb);n++;
  }
  return n>=6?sum/n:null;
}
// A track is a temporary image-space association. It is not an animal identity.
export function trackOptions(rows){
  const tracks=new Map();
  for(const r of rows)for(const d of r.dogs||[]){
    if(!Number.isFinite(d.trackId))continue;
    let t=tracks.get(d.trackId);
    if(!t){t={id:d.trackId,count:0,first:r.time,last:r.time,pose:0};tracks.set(t.id,t);}
    t.count++;t.first=Math.min(t.first,r.time);t.last=Math.max(t.last,r.time);
    if(d.points?.length===17&&!r.quality?.lowLight&&!r.quality?.lowDetail)t.pose++;
  }
  return [...tracks.values()].sort((a,b)=>b.count-a.count||a.id-b.id);
}
export function chooseTrack(tracks,requested=null){
  if(Number.isFinite(requested)&&tracks.some(t=>t.id===requested))return requested;
  if(!tracks.length)return null;
  if(tracks.length===1)return tracks[0].id;
  return tracks[0].count>=tracks[1].count*1.5&&tracks[0].count>=3?tracks[0].id:null;
}
// Keep short clips dense and make the cadence explicit for longer clips.
export function samplePlan(duration,start=0,end=duration,maxSamples=120){
  if(!Number.isFinite(duration)||duration<=0)return null;
  start=Math.max(0,Math.min(duration,Number.isFinite(start)?start:0));
  end=Math.max(start,Math.min(duration,Number.isFinite(end)?end:duration));
  const span=end-start;if(span<=0)return null;
  const count=Math.max(1,Math.min(maxSamples,Math.ceil(span/(span<=60 ? .5 : .8))));
  const step=span/count;
  return {start,end,count,step,times:Array.from({length:count},(_,i)=>Math.min(duration-.001,start+(i+.5)*step))};
}
function filterSounds(labels){
  return labels.some(x=>['ladrido','ladrido breve','aullido','gruñido','gemido de perro'].includes(x))
    ? labels.filter(x=>x!=='sonido de perro') : labels;
}
function separation(a,b){
  if(!a?.bbox||!b?.bbox)return null;
  const ac=center(a.bbox),bc=center(b.bbox);
  const scale=(Math.hypot(a.bbox[2],a.bbox[3])+Math.hypot(b.bbox[2],b.bbox[3]))/2;
  return scale>1?Math.hypot(ac[0]-bc[0],ac[1]-bc[1])/scale:null;
}
// These are review suggestions grounded in nearby samples, never diagnoses.
export function phaseInterpretation(samples){
  const directed=samples.filter(s=>s.signals.some(x=>x.includes('hacia otro perro')));
  const barks=samples.filter(s=>s.sounds.some(x=>x==='ladrido'||x==='ladrido breve'));
  const close=directed.some(d=>barks.some(b=>Math.abs(d.time-b.time)<=1.6));
  if(close&&directed.length>=2)return {
    label:'Orientación y sonido próximos',
    reason:'Hay orientación estimada hacia otro perro y sonidos compatibles con ladridos en momentos próximos. Se desconoce la fuente del sonido.',
    check:'Comprueba quién ladra y si el perro se acerca, se aleja o tensa la correa.'
  };
  if(directed.length>=2)return {
    label:'Posible atención hacia otro perro',
    reason:'La cabeza se estima orientada hacia otro perro en varias muestras.',
    check:'Revisa si después se acerca, se aleja o vuelve su atención al guía.'
  };
  return null;
}
export function summarize(rows,{duration=0,marks=[],kind='video',targetId=null,range=null,sampling=null}={}) {
  const sorted=rows.filter(r=>Number.isFinite(r.time)).slice().sort((a,b)=>a.time-b.time);
  const tracks=trackOptions(sorted),selected=chooseTrack(tracks,targetId);
  let single=0,multiple=0,poseCount=0,targetCount=0,previous=null;
  const phases=[],events=[];
  const from=range?.start??0,to=range?.end??duration;
  const windowSize=Math.max(5,Math.ceil(Math.max(0,to-from)/24));
  const windows=new Map();
  for(const r of sorted){
    const dogs=r.dogs||[],dog=dogs.find(d=>d.trackId===selected)||null;
    if(dogs.length===1)single++;if(dogs.length>1)multiple++;
    if(dog)targetCount++;
    const key=Math.floor(Math.max(0,r.time-from)/windowSize);
    if(!windows.has(key))windows.set(key,{start:from+key*windowSize,end:Math.min(to||r.time+windowSize,from+(key+1)*windowSize),count:0,target:0,pose:0,signals:new Map(),changes:[],sound:[],tags:new Map(),samples:[],separations:new Map()});
    const w=windows.get(key);w.count++;if(dog)w.target++;
    const good=dog?.points?.length===17&&!r.quality?.lowLight&&!r.quality?.lowDetail;
    let labels=[];
    if(good){
      poseCount++;w.pose++;
      labels=poseSignals(dog.points,r.people||[],dogs.filter(d=>d!==dog));
      for(const label of labels){
        const e=w.signals.get(label)||{label,count:0,start:r.time,end:r.time};
        e.count++;e.end=r.time;w.signals.set(label,e);
      }
    }
    const change=previous&&dog&&good&&previous.good&&r.time>previous.time&&r.time-previous.time<=4?poseChange(previous.dog,dog):null;
    if(change!==null)w.changes.push({time:r.time,value:change});
    if(dog)for(const other of dogs.filter(d=>d!==dog)){
      const value=separation(dog,other);
      if(value===null||!Number.isFinite(other.trackId))continue;
      const e=w.separations.get(other.trackId)||[];
      e.push({time:r.time,value});w.separations.set(other.trackId,e);
    }
    if(Number.isFinite(r.audioDb))w.sound.push(r.audioDb);
    for(const tag of r.soundTags||[]){
      const z=w.tags.get(tag.label)||{count:0,max:0};z.count++;z.max=Math.max(z.max,tag.score);w.tags.set(tag.label,z);
    }
    w.samples.push({time:r.time,visible:!!dog,signals:labels,change,others:dog?Math.max(0,dogs.length-1):0,
      sounds:(r.soundTags||[]).map(t=>t.label),quality:!!good});
    previous=dog?{time:r.time,dog,good}:null;
  }
  for(const w of windows.values()){
    const evidence=[...w.signals.values()].filter(e=>kind==='photo'||e.count>=2);
    const interactions=[];
    for(const [other,values] of w.separations){
      let strongest=null;
      for(let i=0;i<values.length;i++)for(let j=i+1;j<values.length;j++){
        const first=values[i],last=values[j],dt=last.time-first.time,delta=last.value-first.value;
        if(dt>3.2)break;
        if(dt>=.4&&Math.abs(delta)>.35&&(!strongest||Math.abs(delta)>strongest.magnitude))
          strongest={other,start:first.time,end:last.time,magnitude:Math.abs(delta),direction:delta>0?'aumenta':'disminuye'};
      }
      if(strongest)interactions.push(strongest);
    }
    const changes=w.changes.filter(x=>x.value>.18);
    const repeatedChange=changes.length>=2?{count:changes.length,start:changes[0].time,end:changes.at(-1).time}:null;
    phases.push({start:w.start,end:w.end,count:w.count,target:w.target,pose:w.pose,signals:evidence,evidence,
      change:w.changes.length>=2?median(w.changes.map(x=>x.value)):null,repeatedChange,audioDb:w.sound.length?median(w.sound):null,
      sounds:filterSounds([...w.tags].filter(([,v])=>v.count>=2||v.max>=.6).map(([label])=>label)),
      samples:w.samples,interactions,interpretation:phaseInterpretation(w.samples)});
  }
  for(const m of marks)if(Number.isFinite(m.time)&&m.time>=0)events.push({time:m.time,label:String(m.label||'Estímulo')});
  const candidates=sorted.filter(r=>!r.quality?.lowLight&&!r.quality?.lowDetail)
    .map(r=>({time:r.time,dog:(r.dogs||[]).find(d=>d.trackId===selected)})).filter(r=>r.dog?.points);
  const responses=events.map(mark=>{
    const before=candidates.filter(r=>r.time>=mark.time-5&&r.time<mark.time);
    const after=candidates.filter(r=>r.time>=mark.time&&r.time<=mark.time+8);
    if(before.length<2||after.length<2)return {...mark,change:null,recovery:null};
    const baseline=before.at(-1).dog;
    const differences=after.map(r=>({time:r.time,value:poseChange(baseline,r.dog)})).filter(x=>x.value!==null);
    const first=differences.find(x=>x.value>.18),tail=differences.slice(-2);
    const recovery=first&&tail.length===2&&tail.every(x=>x.time>first.time&&x.value<.10)?tail[0].time:null;
    return {...mark,change:first?.time??null,recovery};
  });
  return {version:VERSION,kind,duration,range:{start:from,end:to},sampling,frames:sorted.length,single,multiple,poseCount,
    targetId:selected,requestedTarget:Number.isFinite(targetId)?targetId:null,targetCount,tracks,phases,events,responses};
}
export function median(values){const a=values.slice().sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:null;}
export function timeLabel(t){const s=Math.max(0,Math.floor(t||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}

