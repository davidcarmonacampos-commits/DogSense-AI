import {mapScenePoint} from './scene-motion.js?v=0.32';
import {isDogEvidence} from './dog-evidence.js?v=0.32';
import {SCENE_LABELS} from './scene-evidence.js?v=0.32';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const center=b=>({x:b[0]+b[2]/2,y:b[1]+b[3]/2});
const dot=(a,b)=>a.x*b.x+a.y*b.y;
const minus=(a,b)=>({x:a.x-b.x,y:a.y-b.y});
const norm=a=>Math.hypot(a.x,a.y);
const articles={scooter:'un patinete',bicycle:'una bicicleta',skateboard:'un monopatín',
  motorcycle:'una moto',car:'un coche',ball:'una pelota',wheeled:'un objeto con ruedas'};
const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')+'.'+Math.floor((t%1)*10+.001);
function point(p){return p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.score>=.5;}
function torso(d){
  const p=d.points;
  if(p&&point(p[3])&&point(p[4])){
    const scale=dist(p[3],p[4]);
    if(scale>=12)return {x:(p[3].x+p[4].x)/2,y:(p[3].y+p[4].y)/2,scale,method:'pose'};
  }
  const scale=Math.hypot(d.bbox[2],d.bbox[3])*.55;
  return scale>=12?{...center(d.bbox),scale,method:'box'}:null;
}
function frontLift(d,t){
  const p=d.points;if(!p||![p[7],p[10],p[13],p[16]].every(point))return null;
  return ((p[13].y+p[16].y)-(p[7].y+p[10].y))/(2*t.scale);
}
function objectGroups(rows,id){
  const groups=[];
  for(const row of rows){
    const dog=(row.dogs||[]).find(d=>d.trackId===id);
    if(!isDogEvidence(dog)||row.quality?.lowLight||row.quality?.lowDetail)continue;
    const dc=center(dog.bbox),scale=Math.hypot(dog.bbox[2],dog.bbox[3])*.55;
    for(const o of row.sceneObjects||[]){
      if(!SCENE_LABELS[o.kind]||!Array.isArray(o.bbox))continue;
      const c=center(o.bbox),diag=Math.hypot(o.bbox[2],o.bbox[3]);
      if(scale<12||dist(c,dc)>scale*7)continue;
      const possible=groups.filter(g=>g.kind===o.kind&&row.time>g.end&&row.time-g.end<=3.3&&
        dist(c,g.center)<Math.max(diag,g.diag)*1.5).sort((a,b)=>dist(c,a.center)-dist(c,b.center));
      const g=possible[0]||{kind:o.kind,start:row.time,end:row.time,count:0,score:0,center:c,diag};
      if(!possible.length)groups.push(g);
      g.end=row.time;g.count++;g.score=Math.max(g.score,o.score);g.center=c;g.diag=diag;
    }
  }
  return groups.filter(g=>g.count>=2||(g.score>=.45&&g.kind!=='wheeled'));
}
// Require a continuous, camera-compensated sequence for a vertical excursion.
function jumps(rows,id){
  const out=[];let chain=[];
  function flush(){
    for(let i=0;i+2<chain.length;i++){
      for(let j=i+2;j<chain.length&&chain[j].time-chain[i].time<=1.8;j++){
        let apex=i+1;
        for(let k=i+2;k<j;k++)if(chain[k].height>chain[apex].height)apex=k;
        const a=chain[i],b=chain[apex],c=chain[j],scale=(a.scale+b.scale+c.scale)/3;
        const rise=(b.height-a.height)/scale,fall=(b.height-c.height)/scale;
        const lifted=b.lift!=null&&a.lift!=null&&c.lift!=null&&b.lift-Math.max(a.lift,c.lift)>.20;
        if(rise>.22&&fall>.22&&(lifted||(rise>.4&&fall>.4&&[a,b,c].some(p=>p.lift==null)))){
          out.push({type:lifted?'jump':'vertical',start:a.time,peak:b.time,end:c.time,
            text:lifted?'Se aprecia una elevación del cuerpo y de las patas delanteras seguida de un descenso, compatible con un salto.':
              'El tronco parece subir y bajar con rapidez. Podría ser un salto o un cambio de perspectiva; las patas no se distinguen bien.'});
          i=j;break;
        }
      }
    }
    chain=[];
  }
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id),p=isDogEvidence(d)&&!row.quality?.lowLight&&!row.quality?.lowDetail?torso(d):null;
    if(!p||p.method!=='pose'){flush();continue;}
    const old=chain.at(-1),shift=row.sceneMotion;
    if(old&&(!shift||Math.abs(shift.from-old.time)>.05||row.time-old.time>.85||
      p.scale/old.scale<.75||p.scale/old.scale>1.33)){flush();}
    const prev=chain.at(-1);
    // Accumulate vertical displacement after compensating the camera at the
    // previous torso position. Positive height means upward in the image.
    const dy=prev?mapScenePoint(prev,shift).y-p.y:0;
    chain.push({time:row.time,x:p.x,y:p.y,scale:p.scale,height:(prev?.height||0)+dy,lift:frontLift(d,p)});
  }
  flush();return out;
}
function leading(rows,id){
  let previous=null,run=null;const out=[];
  function finish(){if(run&&run.count>=2)out.push(run);run=null;}
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id),p=isDogEvidence(d)&&!row.quality?.lowLight&&!row.quality?.lowDetail?torso(d):null;
    const people=row.people||[],shift=row.sceneMotion;
    let match=null;
    if(p&&previous&&shift&&Math.abs(shift.from-previous.row.time)<.05&&
      row.time-previous.row.time<=.85&&p.method===previous.p.method){
      const dt=row.time-previous.row.time,base=mapScenePoint(previous.p,shift),v=minus(p,base),speed=norm(v)/(p.scale*dt);
      if(speed>.22){
        for(const person of people){
          const old=previous.row.people?.find(q=>q.trackId!=null&&q.trackId===person.trackId);
          if(!old)continue;
          const at=center(person.bbox),pv=minus(at,mapScenePoint(center(old.bbox),shift)),gap=minus(p,at);
          if(norm(pv)/(p.scale*dt)>.12&&norm(gap)>p.scale*.45&&norm(gap)<p.scale*5&&
            dot(v,pv)/(norm(v)*norm(pv))>.65&&dot(v,gap)/(norm(v)*norm(gap))>.65){
            match=person.trackId;break;
          }
        }
      }
    }
    if(match!=null){
      if(run?.person===match&&row.time-run.end<=.85){run.end=row.time;run.count++;}
      else {finish();run={type:'leading',person:match,start:previous.row.time,end:row.time,count:1,
        text:'Parece avanzar por delante de una persona que se desplaza en la misma dirección.'};}
    }else finish();
    previous=p?{row,p}:null;
  }
  finish();return out;
}
// A following camera can keep a dog nearly fixed in the frame. Only describe
// the camera relationship when the head/body axis and background agree.
function aheadOfCamera(rows,id){
  const out=[];let previous=null,run=null;
  function finish(){if(run&&run.count>=2)out.push(run);run=null;}
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id),p=isDogEvidence(d)&&!row.quality?.lowLight&&!row.quality?.lowDetail?torso(d):null;
    const q=d?.points,forward=p?.method==='pose'&&q&&[q[2],q[3],q[4]].every(point)&&
      q[4].y-q[2].y>p.scale*.45&&Math.abs(q[3].x-q[4].x)<p.scale*.8;
    const shift=row.sceneMotion,old=previous;
    let agrees=false;
    if(forward&&old?.forward&&shift&&Math.abs(shift.from-old.row.time)<.05&&
      row.time-old.row.time>0&&row.time-old.row.time<=.85&&p.scale/old.p.scale>=.75&&p.scale/old.p.scale<=1.33){
      const base=mapScenePoint(old.p,shift);
      agrees=dist(p,old.p)<p.scale*.5&&base.y-p.y>p.scale*.12&&Math.abs(base.x-p.x)<p.scale*.6;
    }
    if(agrees){
      if(run){run.end=row.time;run.count++;}
      else run={type:'cameraLead',start:old.row.time,end:row.time,count:1,
        text:'Parece avanzar por delante de la cámara mientras esta acompaña su movimiento.'};
    }else finish();
    previous=p?{p,row,forward}:null;
  }
  finish();return out;
}
function responseChanges(rows,id){
  const out=[];let chain=[];
  const angle=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
  function flush(){
    for(let i=0;i+2<chain.length;i++){
      const [a,b,c]=chain.slice(i,i+3);
      if(a.head!=null&&b.head!=null&&c.head!=null&&angle(a.head,b.head)<.4&&angle(b.head,c.head)>.8){
        out.push({type:'orient',start:b.time,end:c.time,text:'La cabeza cambia de orientación de forma marcada.'});
      }
      if(i+3<chain.length){
        const d=chain[i+3];
        if(b.speed!=null&&c.speed!=null&&d.speed!=null){
          const before=(b.speed+c.speed)/2,after=d.speed;
          if(Math.abs(b.speed-c.speed)<.35&&Math.abs(after-before)>.65){
            out.push({type:'pace',start:b.time,end:d.time,
              text:after>before?'El desplazamiento parece acelerarse.':'El desplazamiento parece frenarse.'});
          }
        }
      }
    }
    chain=[];
  }
  for(const row of rows){
    const d=(row.dogs||[]).find(x=>x.trackId===id),p=isDogEvidence(d)&&!row.quality?.lowLight&&!row.quality?.lowDetail?torso(d):null;
    if(!p||p.method!=='pose'){flush();continue;}
    let old=chain.at(-1),shift=row.sceneMotion,dt=old?row.time-old.time:0;
    if(old&&(!shift||Math.abs(shift.from-old.time)>.05||dt<=0||dt>.85||
      p.scale/old.scale<.75||p.scale/old.scale>1.33)){flush();old=null;}
    const pts=d.points,head=pts&&[pts[2],pts[3],pts[4]].every(point)
      ?Math.atan2(pts[2].y-pts[3].y,pts[2].x-pts[3].x)-Math.atan2(pts[3].y-pts[4].y,pts[3].x-pts[4].x):null;
    const speed=old?dist(p,mapScenePoint(old,shift))/((p.scale+old.scale)/2*dt):null;
    chain.push({...p,time:row.time,head,speed});
  }
  flush();return out;
}
export function sequenceReading(rows,id,marks=[]){
  if(id==null)return {episodes:[],events:[],objects:[]};
  const sorted=(rows||[]).filter(r=>Number.isFinite(r.time)).slice().sort((a,b)=>a.time-b.time);
  const objects=objectGroups(sorted,id),events=[...jumps(sorted,id),...leading(sorted,id),...aheadOfCamera(sorted,id),...responseChanges(sorted,id)]
    .sort((a,b)=>a.start-b.start);
  for(const m of marks||[])if(Number.isFinite(m.time)&&SCENE_LABELS[m.kind]){
    if(!sorted.length||m.time<sorted[0].time-.85||m.time>sorted.at(-1).time+.85)continue;
    objects.push({kind:m.kind,start:m.time,end:m.time,count:1,reported:true});
  }
  const episodes=[];
  for(const o of objects){
    const related=events.filter(e=>e.end>=o.start-1.6&&e.start<=o.end+1.6);
    const label=articles[o.kind];
    const source=o.reported?'Según tu marca, aparece '+label:
      'En '+time(o.start)+' el detector propone '+label+' como posible estímulo';
    if(!related.length){
      episodes.push({start:o.start,end:o.end,kind:o.kind,reported:!!o.reported,
        text:source+(o.reported?' en '+time(o.start):'')+'.',
        interpretation:'No hay una reacción corporal suficientemente clara cerca de ese momento.'});
      continue;
    }
    const event=related.find(e=>e.type==='jump')||related.find(e=>e.type==='vertical')||related.find(e=>e.type==='orient')||related[0];
    const action=event.type==='jump'?'se observa un movimiento compatible con un salto':
      event.type==='vertical'?'el tronco parece subir y bajar con rapidez':
      event.type==='leading'?'parece avanzar por delante de una persona':
      event.type==='cameraLead'?'parece avanzar por delante de la cámara':
      event.type==='orient'?'se estima un cambio marcado de orientación de la cabeza':
      'se estima un cambio de ritmo';
    const activated=related.some(e=>e.type==='orient')&&related.some(e=>e.type==='pace'||e.type==='jump');
    const interpretation=event.type==='jump'
      ? 'Podría haber respondido al estímulo. Un salto aislado también puede ser juego o sobresalto. Revisa si se orienta hacia él, se aleja o recupera su paso habitual.'
      : event.type==='vertical'?'La imagen deja abierta la posibilidad de un salto. Revisa las patas y el contexto antes y después.'
      : activated?'La combinación de orientación y cambio de ritmo es compatible con un aumento de activación. No permite distinguir interés, sobresalto o malestar.':
      ['leading','cameraLead'].includes(event.type)?'La posición adelantada por sí sola no indica nerviosismo ni tensión de la correa.':
      'La coincidencia temporal sugiere una posible respuesta al estímulo. Revisa qué ocurrió antes y si recuperó su ritmo habitual.';
    const ahead=!['leading','cameraLead'].includes(event.type)&&related.some(e=>e.type==='leading')
      ? ' En ese tramo también parece avanzar por delante de una persona.':'';
    episodes.push({start:Math.min(o.start,event.start),end:Math.max(o.end,event.end),kind:o.kind,reported:!!o.reported,
      text:source+' y cerca de ese momento '+action+'.'+ahead,interpretation});
  }
  if(events.length){
    for(const e of events){
      if(episodes.some(p=>p.start<=e.end&&p.end>=e.start))continue;
      const active=e.type==='orient'&&events.some(q=>q!==e&&['orient','pace'].includes(q.type)&&
        Math.abs(q.start-e.start)<=4);
      episodes.push({start:e.start,end:e.end,text:'En '+time(e.start)+', '+e.text.charAt(0).toLowerCase()+e.text.slice(1),
      interpretation:e.type==='jump'||e.type==='vertical'?'El movimiento podría ser un salto. Sin un estímulo visible no se puede atribuir una causa.':
        ['leading','cameraLead'].includes(e.type)?'La posición adelantada por sí sola no indica nerviosismo ni tensión de la correa. Comprueba quién lleva la correa para identificar al guía.':
          active?'Los cambios próximos de orientación o ritmo podrían indicar que está más pendiente del entorno. Revisa si recupera su paso habitual y qué ocurre alrededor.':
          'El cambio puede reflejar atención o ajuste del paso. Revisa qué ocurría alrededor.'});
    }
  }
  episodes.sort((a,b)=>a.start-b.start);
  return {episodes:episodes.slice(0,8),events,objects};
}
