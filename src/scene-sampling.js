import {sequenceReading} from './behavior-sequences.js?v=0.33';
// Scene inference is expensive. Sample across the clip, then concentrate
// additional frames around observed movement and user-marked stimuli.
export function selectSceneRows(rows,marks=[],limit=40){
  if(!rows.length)return [];
  const sorted=rows.slice().sort((a,b)=>a.time-b.time),first=sorted[0].time,last=sorted.at(-1).time;
  const picks=new Map(),add=(i,priority)=>picks.set(i,Math.max(picks.get(i)||0,priority));
  const nearest=t=>{
    let best=0;
    for(let i=1;i<sorted.length;i++)if(Math.abs(sorted[i].time-t)<Math.abs(sorted[best].time-t))best=i;
    return best;
  };
  const baseline=Math.min(24,Math.max(1,Math.ceil((last-first)/2)+1));
  for(let i=0;i<baseline;i++)add(nearest(first+(last-first)*i/Math.max(1,baseline-1)),2);
  for(const m of marks)if(Number.isFinite(m.time)){
    sorted.forEach((r,i)=>{if(Math.abs(r.time-m.time)<=1.3)add(i,5-Math.abs(r.time-m.time)*.3);});
  }
  const ids=new Set(sorted.flatMap(r=>(r.dogs||[]).map(d=>d.trackId)));
  for(const id of ids){
    const {events}=sequenceReading(sorted,id);
    for(const e of events){
      if(!['jump','vertical','orient','pace'].includes(e.type))continue;
      const peak=e.peak??(e.start+e.end)/2;
      sorted.forEach((r,i)=>{
        const distance=Math.abs(r.time-peak);
        if(distance<=.85)add(i,(['jump','vertical'].includes(e.type)?4:3)-distance*.25);
      });
    }
  }
  return [...picks].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,limit)
    .map(([i])=>sorted[i]).sort((a,b)=>a.time-b.time);
}
