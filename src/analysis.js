export const VERSION = '0.25';
export const JOINTS = ['ojo izquierdo','ojo derecho','nariz','cuello','base de cola','hombro izquierdo','codo izquierdo','pata delantera izquierda','hombro derecho','codo derecho','pata delantera derecha','cadera izquierda','rodilla izquierda','pata trasera izquierda','cadera derecha','rodilla derecha','pata trasera derecha'];
export const LINKS = [[0,1],[0,2],[1,2],[2,3],[3,4],[3,5],[5,6],[6,7],[3,8],[8,9],[9,10],[4,11],[11,12],[12,13],[4,14],[14,15],[15,16]];
const center = b => [b[0]+b[2]/2,b[1]+b[3]/2];
export function iou(a,b) {
  const overlap=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*
    Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
  const union=a[2]*a[3]+b[2]*b[3]-overlap;
  return union>0?overlap/union:0;
}
export class Tracker {
  constructor(){this.tracks=[];this.next=1;}
  update(detections,time) {
    this.tracks=this.tracks.filter(t=>time>=t.time&&time-t.time<=3);
    const pairs=[];
    for(const t of this.tracks) for(let i=0;i<detections.length;i++){
      const b=detections[i].bbox, a=t.bbox, ca=center(a), cb=center(b);
      const distance=Math.hypot(ca[0]-cb[0],ca[1]-cb[1])/Math.max(1,Math.hypot(a[2],a[3]));
      const overlap=iou(a,b);
      if(overlap>=0.12||distance<0.38) pairs.push({t,i,cost:distance+(1-overlap)*0.6});
    }
    pairs.sort((a,b)=>a.cost-b.cost);
    const usedTracks=new Set(),usedDet=new Set(),result=new Array(detections.length);
    for(const {t,i} of pairs){
      if(usedTracks.has(t.id)||usedDet.has(i))continue;
      usedTracks.add(t.id);usedDet.add(i);
      t.bbox=detections[i].bbox;t.time=time;result[i]={...detections[i],trackId:t.id};
    }
    for(let i=0;i<detections.length;i++) if(!result[i]){
      const t={id:this.next++,bbox:detections[i].bbox,time};
      this.tracks.push(t);result[i]={...detections[i],trackId:t.id};
    }
    return result;
  }
}
const visible = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.score>=0.35;
const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
export function jointAngle(a,b,c){
  if(![a,b,c].every(visible))return null;
  const x=a.x-b.x,y=a.y-b.y,u=c.x-b.x,v=c.y-b.y,den=Math.hypot(x,y)*Math.hypot(u,v);
  return den>1e-6?Math.acos(Math.max(-1,Math.min(1,(x*u+y*v)/den)))*180/Math.PI:null;
}
export function poseSignals(points,people=[]) {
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
      const [x,y,w,h]=p.bbox,dx=x+w/2-nose.x,dy=y+h/2-nose.y,d=Math.hypot(dx,dy);
      if(d>0&&d<torso*2&&(hx*dx+hy*dy)/(hn*d)>0.78){
        signals.push('cabeza orientada aproximadamente hacia una persona en la imagen');break;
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
export function summarize(rows,{duration=0,marks=[],kind='video'}={}) {
  const sorted=rows.filter(r=>Number.isFinite(r.time)).slice().sort((a,b)=>a.time-b.time);
  let single=0,multiple=0,poseCount=0,previous=null;
  const phases=[],events=[];
  const windowSize=Math.max(5,Math.ceil(duration/24));
  const windows=new Map();
  for(const r of sorted){
    const dogs=r.dogs||[],one=dogs.length===1,dog=one?dogs[0]:null;
    if(one)single++;if(dogs.length>1)multiple++;
    if(dog?.points?.length===17)poseCount++;
    const key=Math.floor(r.time/windowSize)*windowSize;
    if(!windows.has(key))windows.set(key,{start:key,end:Math.min(duration||r.time+windowSize,key+windowSize),count:0,single:0,pose:0,signals:new Map(),changes:[],sound:[],tags:new Map()});
    const w=windows.get(key);w.count++;if(one)w.single++;
    if(dog?.points?.length===17&&!r.quality?.lowLight&&!r.quality?.lowDetail){
      w.pose++;
      for(const s of poseSignals(dog.points,r.people||[])){
        const key=dog.trackId+'|'+s;w.signals.set(key,(w.signals.get(key)||0)+1);
      }
    }
    if(previous&&dog&&r.time>previous.time&&r.time-previous.time<=4){
      const change=poseChange(previous.dog,dog);
      if(change!==null)w.changes.push(change);
    }
    if(Number.isFinite(r.audioDb))w.sound.push(r.audioDb);
    for(const tag of r.soundTags||[]){
      const z=w.tags.get(tag.label)||{count:0,max:0};z.count++;z.max=Math.max(z.max,tag.score);w.tags.set(tag.label,z);
    }
    previous=dog?{time:r.time,dog}:null;
  }
  for(const w of windows.values()){
    const grouped=new Map();
    for(const [key,n] of w.signals){
      if(kind!=='photo'&&n<2)continue;
      const label=key.slice(key.indexOf('|')+1);grouped.set(label,Math.max(grouped.get(label)||0,n));
    }
    const signals=[...grouped].map(([label,count])=>({label,count}));
    phases.push({start:w.start,end:w.end,count:w.count,single:w.single,pose:w.pose,signals,
      change:w.changes.length>=2?median(w.changes):null,audioDb:w.sound.length?median(w.sound):null,
      sounds:[...w.tags].filter(([,v])=>v.count>=2||v.max>=.6).map(([label])=>label)});
  }
  for(const m of marks)if(Number.isFinite(m.time)&&m.time>=0)events.push({time:m.time,label:String(m.label||'Estímulo')});
  const responses=events.map(mark=>{
    const candidates=sorted.filter(r=>r.dogs?.length===1&&r.dogs[0].points&&!r.quality?.lowLight&&!r.quality?.lowDetail);
    const before=candidates.filter(r=>r.time>=mark.time-5&&r.time<mark.time);
    const after=candidates.filter(r=>r.time>=mark.time&&r.time<=mark.time+8);
    if(before.length<2||after.length<2)return {...mark,change:null,recovery:null};
    const baseline=before.at(-1).dogs[0],same=after.filter(r=>r.dogs[0].trackId===baseline.trackId);
    if(same.length<2||before.at(-2).dogs[0].trackId!==baseline.trackId)return {...mark,change:null,recovery:null};
    const differences=same.map(r=>({time:r.time,value:poseChange(baseline,r.dogs[0])})).filter(x=>x.value!==null);
    const first=differences.find(x=>x.value>.18);
    const tail=differences.slice(-2);
    const recovery=first&&tail.length===2&&tail.every(x=>x.time>first.time&&x.value<.10)?tail[0].time:null;
    return {...mark,change:first?.time??null,recovery};
  });
  return {version:VERSION,kind,duration,frames:sorted.length,single,multiple,poseCount,phases,events,responses};
}
export function median(values){const a=values.slice().sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:null;}
export function timeLabel(t){const s=Math.max(0,Math.floor(t||0));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
