import {reviewedRows} from './behavior-criteria.js?v=0.33';
// Color histograms are weak appearance cues. They cannot establish identity.
// References are used only after explicit confirmation for the linked profile.
function validHistogram(h){
  return Array.isArray(h)&&h.length===24&&h.every(v=>Number.isFinite(v)&&v>=0)&&
    [0,8,16].every(i=>{const sum=h.slice(i,i+8).reduce((a,b)=>a+b,0);return sum>.9&&sum<1.1;});
}
export function trackReference(rows,id){
  const hist=[];
  for(const row of rows||[]){
    if(row.quality?.lowLight||row.quality?.lowDetail)continue;
    const d=(row.dogs||[]).find(x=>x.trackId===id);
    if(validHistogram(d?.appearance))hist.push(d.appearance);
  }
  if(hist.length<3)return null;
  return {samples:hist.length,hist:Array.from({length:24},(_,i)=>hist.reduce((n,h)=>n+h[i],0)/hist.length)};
}
export function colorDistance(a,b){
  if(!validHistogram(a)||!validHistogram(b))return null;
  return Math.max(0,1-a.reduce((n,v,i)=>n+Math.sqrt(v*b[i]),0)/3);
}
export function confirmedReferences(profileId,clips,excludeId){
  const refs=[];
  for(const c of clips||[]){
    const i=c.identityConfirmed;
    if(c.id===excludeId||c.observation?.profileId!==profileId||i?.profileId!==profileId||
      !Number.isFinite(i.trackId)||c.report?.targetId!==i.trackId)continue;
    const ref=trackReference(reviewedRows(c.rows||[],c.annotations||[],i.trackId),i.trackId);
    if(ref)refs.push({...ref,clipId:c.id});
  }
  return refs;
}
export function suggestIdentity(rows,refs){
  if(!refs.length)return {status:'noReferences',candidates:[]};
  const ids=new Set((rows||[]).flatMap(r=>(r.dogs||[]).map(d=>d.trackId)));
  const candidates=[];
  for(const id of ids){
    const current=trackReference(rows,id);if(!current)continue;
    const distances=refs.map(r=>colorDistance(current.hist,r.hist)).filter(x=>x!==null).sort((a,b)=>a-b);
    if(!distances.length)continue;
    const distance=(distances[Math.floor((distances.length-1)/2)]+distances[Math.floor(distances.length/2)])/2;
    candidates.push({id,distance,samples:current.samples});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  if(!candidates.length||candidates[0].distance>.28)return {status:'unclear',candidates};
  if(candidates.length>1&&candidates[1].distance-candidates[0].distance<.04)return {status:'ambiguous',candidates};
  return {status:'suggestion',candidates,suggestedId:candidates[0].id};
}
