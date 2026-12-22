import {iou} from './analysis.js?v=0.31';

function sameRegion(a,b){
  if(iou(a,b)>.4)return true;
  const overlap=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*
    Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
  const smaller=Math.min(a[2]*a[3],b[2]*b[3]);
  const distance=Math.hypot(a[0]+a[2]/2-b[0]-b[2]/2,a[1]+a[3]/2-b[1]-b[3]/2);
  return smaller>0&&overlap/smaller>.68&&distance<Math.max(Math.hypot(a[2],a[3]),Math.hypot(b[2],b[3]))*.55;
}
// Low-scoring detections are useful for reacquisition only after a matching
// region recurs. Scores are model outputs and are not probabilities of identity.
export function dogCandidates(pred,{legacy=false}={}){
  const floor=legacy?.35:.13,high=legacy?.40:.23,kept=[];
  for(const p of (pred||[]).filter(p=>p.class==='dog'&&p.score>=floor&&
    Array.isArray(p.bbox)&&p.bbox[2]>=8&&p.bbox[3]>=8).sort((a,b)=>b.score-a.score)){
    if(kept.some(q=>sameRegion(p.bbox,q.bbox)))continue;
    if(p.score<high&&kept.filter(q=>q.score<high).length>=3)continue;
    kept.push(p);
  }
  return kept;
}
export function isDogEvidence(d){
  if(!d?.bbox)return false;
  if(d.source==='selección manual')return d.match>=.75;
  if(d.score>=.23)return true;
  return d.score>=.13&&d.trackHits>=2&&d.appearanceMatch>=.78;
}
export function needsSearch(dogs,index){
  return !dogs.some(isDogEvidence)&&index%4===0;
}
