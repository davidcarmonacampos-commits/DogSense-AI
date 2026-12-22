// OWL-ViT boxes are normalized center/size coordinates. Scores are model
// outputs and are not calibrated probabilities.
import {SCENE_PROMPTS} from './scene-prompts.js?v=0.32';
import {iou} from './analysis.js?v=0.32';
export const SCENE_LABELS={scooter:'patinete',bicycle:'bicicleta',skateboard:'monopatín',
  motorcycle:'moto',car:'coche',ball:'pelota',wheeled:'objeto con ruedas'};
const kinds=['scooter','bicycle','skateboard','motorcycle','car','ball','person','dog'];
const sigmoid=x=>1/(1+Math.exp(-x));
export function decodeScene(logits,boxes,width,height,prompts=SCENE_PROMPTS){
  if(logits.length!==576*prompts.length||boxes.length!==576*4)throw Error('Salida de escena inesperada.');
  const found=[];
  for(let i=0;i<576;i++){
    const scores=new Map();
    for(let j=0;j<prompts.length;j++){
      const score=sigmoid(logits[i*prompts.length+j]),kind=prompts[j].kind;
      if(Number.isFinite(score))scores.set(kind,Math.max(scores.get(kind)||0,score));
    }
    const ranked=kinds.map(kind=>({kind,score:scores.get(kind)||0})).sort((a,b)=>b.score-a.score);
    const top=ranked[0],second=ranked[1];
    if(!SCENE_LABELS[top.kind]||top.score<.20)continue;
    let kind=top.kind;
    // Similar wheeled objects are frequently confused. Preserve the ambiguity.
    if(['scooter','bicycle','skateboard'].includes(kind)&&second.score>top.score-.05&&
      ['scooter','bicycle','skateboard'].includes(second.kind))kind='wheeled';
    else if(top.score-second.score<.025)continue;
    const [cx,cy,w,h]=Array.from(boxes.slice(i*4,i*4+4));
    if(![cx,cy,w,h].every(Number.isFinite)||w<=0||h<=0)continue;
    const x=Math.max(0,cx-w/2),y=Math.max(0,cy-h/2),r=Math.min(1,cx+w/2),b=Math.min(1,cy+h/2);
    if(r<=x||b<=y)continue;
    const bbox=[x*width,y*height,(r-x)*width,(b-y)*height];
    if(bbox[2]<5||bbox[3]<5)continue;
    found.push({kind,score:top.score,bbox,alternatives:ranked.filter(q=>q.score>=top.score-.10&&q.kind!==top.kind)
      .map(q=>q.kind)});
  }
  const kept=[];
  for(const p of found.sort((a,b)=>b.score-a.score)){
    if(!kept.some(q=>iou(p.bbox,q.bbox)>.4))kept.push(p);
    if(kept.length>=8)break;
  }
  return kept;
}
export function shouldScanScene(time,last,marks=[],interval=1){
  if(last==null)return true;
  const near=marks.some(m=>Number.isFinite(m.time)&&Math.abs(time-m.time)<=1.3);
  return time-last>=(near ? .49 : interval-.001);
}
