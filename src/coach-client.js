import {coachWindows} from './coach-reading.js?v=0.34';

export function coachEndpoint(value){
  if(!value?.trim())return null;
  try{
    const u=new URL(value);
    if(u.username||u.password||u.search||u.hash||u.pathname!=='/')return null;
    const loop=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
    if(u.protocol!=='https:'&&!(u.protocol==='http:'&&loop))return null;
    return u.origin;
  }catch{return null;}
}
export async function coachStatus(endpoint,token='',signal){
  const res=await fetch(endpoint+'/api/status',{headers:token?{Authorization:'Bearer '+token}:{},signal,cache:'no-store'});
  if(!res.ok)throw Error('El servicio no está disponible o requiere acceso.');
  const data=await res.json();
  if(data.service!=='dogsense-coach'||data.ready!==true)throw Error('El servicio de interpretación no está preparado.');
  return data;
}
export async function captureCoachFrames(video,rows,id,marks,range,seek,signal,onProgress=()=>{}){
  const windows=coachWindows(rows,id,marks,range);
  if(!windows.length)throw Error('No hay una trayectoria clara para interpretar.');
  const canvas=document.createElement('canvas'),out=[];
  const w=video.videoWidth,h=video.videoHeight;
  if(!w||!h)throw Error('No se pudo leer el tamaño del vídeo.');
  const scale=Math.min(1,800/Math.max(w,h));
  canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('No se pudo preparar la imagen.');
  const total=windows.reduce((n,x)=>n+x.times.length,0);let done=0;
  for(const win of windows){
    const frames=[];
    for(const t of win.times){
      await seek(t,signal);
      if(signal?.aborted)throw new DOMException('Cancelado','AbortError');
      ctx.drawImage(video,0,0,canvas.width,canvas.height);
      const nearest=rows.reduce((a,b)=>Math.abs(a.time-t)<Math.abs(b.time-t)?a:b);
      const dog=id==null?null:(nearest.dogs||[]).find(d=>d.trackId===id);
      const box=dog?.bbox&&nearest.width&&nearest.height&&Math.abs(nearest.time-t)<=.8
        ?dog.bbox.map((v,i)=>Math.max(0,Math.min(1,v/(i%2?nearest.height:nearest.width)))):null;
      frames.push({time:Number(t.toFixed(2)),box,image:canvas.toDataURL('image/jpeg',.72)});
      onProgress(++done/total);
    }
    const notes=marks.filter(m=>Number.isFinite(m.time)&&Math.abs(m.time-win.center)<=2)
      .map(m=>({time:m.time,label:String(m.label||'').slice(0,100),leashState:m.leashState||null}));
    out.push({id:win.id,frames,notes});
  }
  return out;
}
export async function requestCoach(endpoint,token,windows,signal){
  const res=await fetch(endpoint+'/api/coach',{method:'POST',headers:{'Content-Type':'application/json',
    ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({windows}),signal});
  if(!res.ok)throw Error(res.status===401?'El servicio requiere un código de acceso.':
    res.status===429?'El servicio está ocupado. Prueba más tarde.':'El servicio no pudo interpretar los fotogramas.');
  const data=await res.json();
  if(!Array.isArray(data.scenes))throw Error('Respuesta de interpretación inválida.');
  return data.scenes.filter(s=>windows.some(w=>w.id===s.window_id)).map(s=>{
    const win=windows.find(w=>w.id===s.window_id);
    const i=Number.isInteger(s.evidence_frame)&&s.evidence_frame>=0&&s.evidence_frame<win.frames.length?s.evidence_frame:0;
    return {...s,start:win.frames[0].time,end:win.frames.at(-1).time,evidenceTime:win.frames[i].time};
  });
}

export async function requestCoachQuestion(endpoint,token,question,history,windows,signal){
  const res=await fetch(endpoint+'/api/ask',{method:'POST',headers:{'Content-Type':'application/json',
    ...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify({question,history,windows}),signal});
  if(!res.ok)throw Error(res.status===401?'El servicio requiere un código de acceso.':
    res.status===429?'El servicio está ocupado. Prueba más tarde.':'El servicio no pudo responder sobre el vídeo.');
  const data=await res.json();
  const window=windows.find(w=>w.id===data.window_id);
  if(!window||!Number.isInteger(data.evidence_frame)||data.evidence_frame<0||data.evidence_frame>=window.frames.length||
    !['baja','media','alta'].includes(data.uncertainty)||
    !['answer','observation','interpretation','advice'].every(k=>typeof data[k]==='string'&&data[k].length>0))
    throw Error('Respuesta inválida del servicio.');
  return {...data,evidenceTime:window.frames[data.evidence_frame].time};
}

